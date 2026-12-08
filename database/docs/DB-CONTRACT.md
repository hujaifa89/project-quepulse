# QueuePulse Database Contract (`db-v1.1` — includes P0 `db-v1` + P1)

**Migrations:** `database/supabase/migrations/0001_core.sql`, `0002_advisor_fixes.sql`, `0003_p1_features.sql`  
**Seed (DEV ONLY):** `database/supabase/seed.sql`  
**Manual Retention Script:** `database/supabase/scripts/purge_older_than_12_months.sql`  
**Types:** `database/types/database.ts`  
**Status:** Authoritative P0 + P1 database contract. Static SQL, grant, projection, index, and TypeScript checks verified locally; live Postgres execution pending Docker/Supabase CLI availability.

---

## 1. Error Codes (Postgres `RAISE EXCEPTION` → Backend `mapDbError`)

Every staff RPC checks authentication and tenant membership before validating state transitions or versions, raising single-token exception messages mapped by Backend to the shared `TEAM-PROMPTS §0` error codes:

| Postgres Exception Message | Shared `ErrorCode` | HTTP | Trigger Condition |
|---|---|---|---|
| `UNAUTHENTICATED` | `UNAUTHENTICATED` | 401 | `auth.uid()` is null |
| `NOT_FOUND` | `NOT_FOUND` | 404 | Target org/session missing OR caller is not a member of `org_id` (no existence oracle) |
| `VALIDATION` | `VALIDATION` | 400 | Null/empty/out-of-bounds parameter, invalid IANA timezone, or reusing an `idempotency_key` for a different action |
| `SESSION_ALREADY_ACTIVE` | `SESSION_ALREADY_ACTIVE` | 409 | `open_session` when the org already has an `open` or `paused` session |
| `SESSION_CLOSED` | `SESSION_CLOSED` | 409 | `issue_token` or `advance_queue` on a `closed` session |
| `SESSION_PAUSED` | `SESSION_PAUSED` | 409 | `advance_queue` while session is `paused` |
| `STALE_VERSION` | `STALE_VERSION` | 409 | `p_expected_version <> queue_sessions.version` (when not an idempotent replay) |
| `NO_WAITING_TOKEN` | `NO_WAITING_TOKEN` | 409 | `advance_queue('complete')` when neither a `serving` nor `waiting` token exists |
| `NOTHING_TO_SKIP` | `NOTHING_TO_SKIP` | 409 | `advance_queue('skip')` when no token is currently `serving` |
| `INVALID_TRANSITION` | `INVALID_TRANSITION` | 409 | `set_session_status` from `closed`, or setting `status = current_status` |

*(Backend also uses `RATE_LIMITED` [429] for edge/route throttling and `INTERNAL` [500] for unexpected DB/network failures without exposing Postgres internals.)*

---

## 2. Shared JSON Snapshot Shapes

### `SessionSnapshot`
```json
{
  "id": "uuid",
  "org_id": "uuid",
  "name": "Evening Chamber",
  "session_date": "2026-11-27",
  "status": "open",
  "version": 1,
  "last_token_number": 0,
  "last_seq": 0,
  "public_channel": "32-hex-chars",
  "paused_at": null,
  "closed_at": null,
  "created_at": "2026-11-27T08:00:00.000Z"
}
```

### `TokenSnapshot`
```json
{
  "id": "uuid",
  "org_id": "uuid",
  "session_id": "uuid",
  "token_number": 1,
  "sort_seq": 1,
  "public_code": "32-hex-chars",
  "label": "Patient 1",
  "status": "waiting",
  "interrupted": false,
  "serving_started_at": null,
  "finished_at": null,
  "skipped_reason": null,
  "created_at": "2026-11-27T08:01:00.000Z"
}
```

---

## 3. RPC Specifications

All staff mutations execute as `SECURITY DEFINER` with `SET search_path = ''`, run inside one ACID Postgres transaction, acquire `FOR UPDATE` locks on the parent row (`organizations` or `queue_sessions`), write `audit_logs`, and increment `queue_sessions.version` on every state change.

### 3.1 `public.create_organization`
- **Grant:** `authenticated`
- **Parameters:**
  - `p_name text` (trimmed, length `2..120`)
  - `p_timezone text default 'Asia/Dhaka'` (must exist in `pg_timezone_names`)
  - `p_default_service_minutes integer default 7` (`1..120`)
  - `p_near_turn_threshold integer default 3` (`1..20`)
- **Return JSON:**
  ```json
  {
    "id": "uuid",
    "name": "string",
    "timezone": "Asia/Dhaka",
    "default_service_minutes": 7,
    "near_turn_threshold": 3,
    "role": "owner",
    "created_at": "timestamptz"
  }
  ```
- **Side effects:** Ensures caller `profiles` row exists, inserts `organizations`, inserts `organization_members (role='owner')`, writes `audit_logs ('org.create')`.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`.

### 3.2 `public.open_session`
- **Grant:** `authenticated` (member of `p_org_id`)
- **Parameters:**
  - `p_org_id uuid`
  - `p_name text` (trimmed, length `1..120`)
  - `p_idempotency_key uuid default null`
- **Return JSON:**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." }
  }
  ```
- **Idempotency behavior:** Locks `organizations` row first; if `p_idempotency_key` matches a prior `session.open` audit row for `p_org_id`, returns `{ replayed: true, session }` without creating a second session.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `SESSION_ALREADY_ACTIVE`.

### 3.3 `public.issue_token`
- **Grant:** `authenticated` (member of session's org)
- **Parameters:**
  - `p_session_id uuid`
  - `p_label text default null` (trimmed; blank becomes `null`; max length `60`)
  - `p_idempotency_key uuid default null`
- **Return JSON:**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." },
    "token": { "...TokenSnapshot..." }
  }
  ```
- **Idempotency & state behavior:** Locks `queue_sessions` row first, checks membership, then checks `(session_id, idempotency_key)`. Same key returns `{ replayed: true, session, token }`; reusing a key from a non-`token.issue` action raises `VALIDATION`. Allowed while `open` or `paused`; rejected if `closed`. Increments `last_token_number`, `last_seq`, and `version` by 1.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `SESSION_CLOSED`.

### 3.4 `public.advance_queue`
- **Grant:** `authenticated` (member of session's org)
- **Parameters:**
  - `p_session_id uuid`
  - `p_action text` (`'complete' | 'skip'`)
  - `p_expected_version bigint` (required)
  - `p_idempotency_key uuid` (required)
  - `p_reason text default null` (trimmed; blank becomes `null`; max length `120`)
- **Return JSON (identical keys on fresh and replay):**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." },
    "finished_token_id": "uuid-or-null",
    "serving_token": { "...TokenSnapshot-or-null..." }
  }
  ```
- **Idempotency & `expected_version` behavior:**
  1. Locks `queue_sessions` row `FOR UPDATE`.
  2. Checks org membership (`NOT_FOUND` before leaking version/status).
  3. Checks `(session_id, idempotency_key)` **before** checking `p_expected_version` so network retries with the original `expected_version` return `{ replayed: true, session, finished_token_id, serving_token }` instead of `STALE_VERSION`. Reusing a key for a different action raises `VALIDATION`.
  4. Enforces `v_session.version = p_expected_version` (`STALE_VERSION` otherwise), then `status = 'open'` (`SESSION_CLOSED` / `SESSION_PAUSED`).
- **State & `service_events` side effects:**
  - `'complete'`: finishes current `serving` token as `'completed'`, inserts `service_events` (`is_valid = true` iff `not interrupted` and `30 <= duration_seconds <= 5400`, else `invalid_reason` in `'interrupted' | 'too_short' | 'too_long'`), promotes lowest-`sort_seq` `'waiting'` token to `'serving'`, increments `version`.
  - `'skip'`: requires active `'serving'` token (`NOTHING_TO_SKIP`), marks it `'skipped'` (no `service_events` row), promotes next `'waiting'` token to `'serving'`, increments `version`.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `STALE_VERSION`, `SESSION_CLOSED`, `SESSION_PAUSED`, `NO_WAITING_TOKEN`, `NOTHING_TO_SKIP`.

### 3.5 `public.set_session_status`
- **Grant:** `authenticated` (member of session's org)
- **Parameters:**
  - `p_session_id uuid`
  - `p_status text` (`'open' | 'paused' | 'closed'`)
  - `p_expected_version bigint` (required)
  - `p_idempotency_key uuid` (required)
- **Return JSON:**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." }
  }
  ```
- **Idempotency & `expected_version` behavior:** Same lock → membership → idempotency-before-version order as `advance_queue`.
- **Transition rules:**
  - `open -> paused`: sets `paused_at = now()`, sets any active `serving` token `interrupted = true`, increments `version`.
  - `paused -> open`: clears `paused_at = null`, increments `version`.
  - `open|paused -> closed`: terminal; marks any `serving` token `completed` + `interrupted = true` + invalid `service_events` (`invalid_reason = 'interrupted'`); marks all `waiting` tokens `cancelled`; sets `closed_at = now()`; increments `version`.
  - `closed -> *` or `same -> same`: `INVALID_TRANSITION`.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `STALE_VERSION`, `INVALID_TRANSITION`.

### 3.6 `public.get_public_token_status`
- **Grant:** `anon`, `authenticated` (**only** routine callable by `anon`)
- **Parameters:** `p_code text` (32 lowercase hex chars after trim/lower)
- **Invalid / Unknown / Expired (>12 h after `closed_at`) Return JSON:**
  ```json
  { "found": false }
  ```
- **Found Key Whitelist (exact 16 keys — no extra fields permitted):**
  `found`, `org_name`, `channel`, `session_status`, `session_version`, `token_number`, `token_status`, `serving_number`, `serving_elapsed_seconds`, `people_ahead`, `sample_size`, `avg_service_seconds`, `service_stddev_seconds`, `default_service_seconds`, `near_turn_threshold`, `server_time`.
- **Privacy & Projection Rules:**
  - Never returns `label`, internal UUIDs (`org_id`, `session_id`, `token_id`, `created_by`), `public_code`, `audit_logs`, or individual durations.
  - `serving_number` and `serving_elapsed_seconds` are `null` whenever `session_status` is `'paused'` or `'closed'`, or when no token is `'serving'`.
  - `sample_size`, `avg_service_seconds`, and `service_stddev_seconds` are computed from up to the latest 5 valid `service_events` of the org within the last 30 days, applying median `/3..*3` outlier trimming when `N >= 4`. If trimmed `sample_size < 3`, `service_stddev_seconds` is `0` (estimator falls back to `default_service_seconds`).

### 3.7 `public.recall_token` (P1)
- **Grant:** `authenticated` (member of token's org)
- **Parameters:** `p_token_id uuid`, `p_expected_version bigint`, `p_idempotency_key uuid`
- **Return JSON:** `{ "replayed": boolean, "session": SessionSnapshot, "token": TokenSnapshot }`
- **Behavior:** Requires `token.status = 'skipped'` and `session.status <> 'closed'`. Increments `session.last_seq` and `session.version`; sets token `status = 'waiting'`, `sort_seq = session.last_seq`, clears timestamps/`skipped_reason`, preserves `token_number`, and writes `'token.recall'` audit row.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `STALE_VERSION`, `SESSION_CLOSED`, `INVALID_TRANSITION`.

### 3.8 `public.cancel_token` (P1)
- **Grant:** `authenticated` (member of token's org)
- **Parameters:** `p_token_id uuid`, `p_expected_version bigint`, `p_idempotency_key uuid`
- **Return JSON:** `{ "replayed": boolean, "session": SessionSnapshot, "token": TokenSnapshot }`
- **Behavior:** Requires `token.status = 'waiting'` and `session.status <> 'closed'`. Sets token `status = 'cancelled'`, `finished_at = now()`, increments `session.version`, writes `'token.cancel'` audit row.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `STALE_VERSION`, `SESSION_CLOSED`, `INVALID_TRANSITION`.

### 3.9 `public.undo_last_action` (P1)
- **Grant:** `authenticated` (member of session's org)
- **Parameters:** `p_session_id uuid`, `p_expected_version bigint`, `p_idempotency_key uuid`
- **Return JSON:** `{ "replayed": boolean, "session": SessionSnapshot, "undone_action": "queue.complete" | "queue.skip", "serving_token": TokenSnapshot | null }`
- **Behavior:** Checks that the latest `audit_logs` row for `p_session_id` is `'queue.complete'` or `'queue.skip'` created within the last `30 seconds` (`INVALID_TRANSITION` otherwise). Reverts newly promoted serving token back to `'waiting'`, deletes any `service_events` row created for the undone completion, restores finished token back to `'serving'` (preserving original `serving_started_at` and `interrupted`), bumps `session.version`, and logs `'queue.undo'`.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`, `STALE_VERSION`, `SESSION_CLOSED`, `SESSION_PAUSED`, `INVALID_TRANSITION`.

### 3.10 `public.add_member` (P1, Owner-only)
- **Grant:** `authenticated` (checked via `private.is_org_owner(p_org_id)`; non-members and receptionists receive `NOT_FOUND`)
- **Parameters:** `p_org_id uuid`, `p_user_id uuid` (existing `auth.users.id`), `p_role text default 'receptionist'` (`'receptionist' | 'owner'`)
- **Return JSON:** `{ "added": boolean, "org_id": uuid, "user_id": uuid, "role": OrgRole, "created_at": timestamptz }`
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`.

### 3.11 `public.get_org_reports` (P1, Owner-only)
- **Grant:** `authenticated` (checked via `private.is_org_owner(p_org_id)`; non-members and receptionists receive `NOT_FOUND`)
- **Parameters:** `p_org_id uuid`, `p_days integer default 30` (`1..365`)
- **Return JSON:** `{ org_id, timezone, window_days, total_tokens, avg_service_seconds, avg_wait_seconds, tokens_per_day: [...], peak_hours: [...] }` computed from real rows in `queue_tokens` and valid `service_events` grouped in `organizations.timezone`.
- **Errors:** `UNAUTHENTICATED`, `VALIDATION`, `NOT_FOUND`.

---

## 4. Table, Column & Routine Grants Summary

RLS is enabled (`rowsecurity = true`) on every `public` table, and default privileges in `public` are revoked from `PUBLIC`, `anon`, and `authenticated`.

| Object | `anon` | `authenticated` | `service_role` |
|---|---|---|---|
| `profiles` | None | `SELECT` (self), `UPDATE (full_name)` (self; `is_platform_admin` locked) | Full (server/local test only) |
| `organizations` | None | `SELECT` (member), `UPDATE (name, timezone, default_service_minutes, near_turn_threshold)` (owner) | Full |
| `organization_members` | None | `SELECT` (member) | Full |
| `queue_sessions` | None | `SELECT` (member) | Full |
| `queue_tokens` | None | `SELECT` (member) | Full |
| `service_events` | None | `SELECT` (member) | Full |
| `audit_logs` | None | `SELECT` (owner only) | Full |
| `admin_overview`, `admin_org_summary` (views) | Denied | Denied | `SELECT` (server `/admin` only) |
| Staff P0 + P1 RPCs (`create_organization`, `open_session`, `issue_token`, `advance_queue`, `set_session_status`, `recall_token`, `cancel_token`, `undo_last_action`, `add_member`, `get_org_reports`) | Denied | `EXECUTE` (tenant/role checks inside RPC) | `EXECUTE` |
| `get_public_token_status` | `EXECUTE` | `EXECUTE` | `EXECUTE` |

---

## 5. Timestamp, Timezone & Realtime Rules

1. **Storage:** All timestamp columns (`created_at`, `paused_at`, `closed_at`, `serving_started_at`, `finished_at`, `started_at`, `ended_at`) use `timestamptz` (UTC).
2. **`session_date`:** Derived server-side at session creation via `(pg_catalog.now() at time zone organizations.timezone)::date` (default `Asia/Dhaka`).
3. **Client clock skew:** `get_public_token_status` returns `server_time` (UTC) alongside `serving_elapsed_seconds` so public UI elapsed timers do not drift from client device clocks.
4. **Realtime Broadcast (`trg_queue_changed`):** Fires `AFTER INSERT OR UPDATE OF version ON public.queue_sessions`, checks `to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null`, and sends `{ "v": version }` on event `'queue_changed'`, topic `'q:' || public_channel` inside `EXCEPTION WHEN OTHERS THEN NULL`. Because `realtime.send` is unverified in a live Docker-less environment here, Backend should emit a best-effort server-side Broadcast after RPC success and Frontend must retain jittered 10–15 s polling while visible and online.
