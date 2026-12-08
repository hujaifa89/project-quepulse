# QueuePulse API Contract (`api-v1.1` — P0 + P1)

**Schemas & Types:** `lib/contracts/*`  
**Database Dependency:** `database/docs/DB-CONTRACT.md` (`db-v1` + `0003_p1_features.sql`)  
**Postman Skeleton:** `postman/QueuePulse.postman_collection.json`

---

## 1. Error Envelope & HTTP Status Mapping

Every error response uses the uniform shape `{ "error": { "code": "<ErrorCode>", "message": "<string>" } }`:

| `ErrorCode` | HTTP | Description |
|---|---|---|
| `VALIDATION` | 400 | Request path, query, or JSON body failed Zod / DB validation |
| `UNAUTHENTICATED` | 401 | Missing, expired, or invalid Supabase Auth session (`getUser()`) |
| `NOT_FOUND` | 404 | Resource does not exist, caller is not a tenant member (no existence oracle), or public link is invalid/expired (>12 h) |
| `SESSION_ALREADY_ACTIVE` | 409 | Organization already has an `open` or `paused` session |
| `SESSION_CLOSED` | 409 | Target session is `closed` (terminal) |
| `SESSION_PAUSED` | 409 | `advance_queue` attempted while session is `paused` |
| `STALE_VERSION` | 409 | `expectedVersion` does not match `queue_sessions.version` |
| `NO_WAITING_TOKEN` | 409 | `advance_queue('complete')` when neither serving nor waiting token exists |
| `NOTHING_TO_SKIP` | 409 | `advance_queue('skip')` when no token is currently `serving` |
| `INVALID_TRANSITION` | 409 | Invalid session transition (`closed -> *`, `same -> same`) |
| `RATE_LIMITED` | 429 | Public/auth edge rate limit exceeded |
| `INTERNAL` | 500 | Unhandled server/DB error (Postgres internals never leaked) |

*(Note: HTTP `403` is reserved in `ApiHttpStatus` for future team-approved P1 owner policies; P0 always returns `404 NOT_FOUND` on cross-tenant/non-member access per `TRD §4`.)*

Example error JSON:
```json
{
  "error": {
    "code": "STALE_VERSION",
    "message": "Queue was updated by another operator. Please refresh and try again."
  }
}
```

---

## 2. Authentication, Idempotency & Realtime Rules

- **Staff routes:** Authenticated via verified Supabase JWT (`supabase.auth.getUser()`). Route Handlers invoke Postgres RPCs **with the user's JWT** — never with `SUPABASE_SERVICE_ROLE_KEY`.
- **Idempotency:** Clients generate `idempotencyKey = crypto.randomUUID()` **once per user intent** and reuse the exact key on network retry (`replayed: true` returned safely without duplicating transitions).
- **Realtime signal:** Staff mutations best-effort emit `{ "v": session.version }` (`event: "queue_changed"`) on Broadcast topic `q:<session.public_channel>`. Clients always re-fetch authoritative state and retain jittered 10–15 s polling.

---

## 3. Endpoints

### 3.1 `GET /api/health`
- **Auth:** None
- **Response `200`:**
  ```json
  {
    "ok": true,
    "timestamp": "2026-11-27T08:30:00.000Z"
  }
  ```

### 3.2 `POST /api/orgs`
- **Auth:** Authenticated staff (`supabase.auth.getUser()`)
- **RPC:** `create_organization`
- **Request JSON:**
  ```json
  {
    "name": "Dr. Karim's Chamber, Mirpur 10",
    "timezone": "Asia/Dhaka",
    "defaultServiceMinutes": 7,
    "nearTurnThreshold": 3
  }
  ```
  - Bounds: `name` 2..120 chars; `timezone` valid IANA zone (default `'Asia/Dhaka'`); `defaultServiceMinutes` int 1..120 (default `7`); `nearTurnThreshold` int 1..20 (default `3`).
- **Response `201`:**
  ```json
  {
    "org": {
      "id": "22222222-2222-2222-2222-222222222221",
      "name": "Dr. Karim's Chamber, Mirpur 10",
      "timezone": "Asia/Dhaka",
      "default_service_minutes": 7,
      "near_turn_threshold": 3,
      "role": "owner",
      "created_at": "2026-11-27T08:00:00.000Z"
    }
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `500 INTERNAL`.

### 3.3 `POST /api/orgs/:id/sessions`
- **Auth:** Authenticated member of `:id`
- **RPC:** `open_session`
- **Request JSON:**
  ```json
  {
    "name": "Evening Chamber",
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440000"
  }
  ```
  - Bounds: `:id` UUID; `name` 1..120 chars; `idempotencyKey` optional UUID.
- **Response `201` (`200` when `replayed: true`):**
  ```json
  {
    "replayed": false,
    "session": {
      "id": "33333333-3333-3333-3333-333333333331",
      "org_id": "22222222-2222-2222-2222-222222222221",
      "name": "Evening Chamber",
      "session_date": "2026-11-27",
      "status": "open",
      "version": 1,
      "last_token_number": 0,
      "last_seq": 0,
      "public_channel": "11112222333344445555666677778888",
      "paused_at": null,
      "closed_at": null,
      "created_at": "2026-11-27T08:05:00.000Z"
    }
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 SESSION_ALREADY_ACTIVE`, `500 INTERNAL`.

### 3.4 `POST /api/sessions/:id/tokens`
- **Auth:** Authenticated member of session's org
- **RPC:** `issue_token`
- **Request JSON:**
  ```json
  {
    "label": "Room 2 / Walk-in",
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440001"
  }
  ```
  - Bounds: `:id` UUID; `label` optional/nullable 0..60 chars (empty trims to `null`; **never enter medical info**); `idempotencyKey` optional UUID.
- **Response `201` (`200` when `replayed: true`):**
  ```json
  {
    "replayed": false,
    "session": {
      "id": "33333333-3333-3333-3333-333333333331",
      "org_id": "22222222-2222-2222-2222-222222222221",
      "name": "Evening Chamber",
      "session_date": "2026-11-27",
      "status": "open",
      "version": 2,
      "last_token_number": 1,
      "last_seq": 1,
      "public_channel": "11112222333344445555666677778888",
      "paused_at": null,
      "closed_at": null,
      "created_at": "2026-11-27T08:05:00.000Z"
    },
    "token": {
      "id": "44444444-4444-4444-4444-444444444401",
      "org_id": "22222222-2222-2222-2222-222222222221",
      "session_id": "33333333-3333-3333-3333-333333333331",
      "token_number": 1,
      "sort_seq": 1,
      "public_code": "aaaa0000000000000000000000000001",
      "label": "Room 2 / Walk-in",
      "status": "waiting",
      "interrupted": false,
      "serving_started_at": null,
      "finished_at": null,
      "skipped_reason": null,
      "created_at": "2026-11-27T08:06:00.000Z"
    }
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 SESSION_CLOSED`, `500 INTERNAL`.

### 3.5 `POST /api/sessions/:id/advance`
- **Auth:** Authenticated member of session's org
- **RPC:** `advance_queue`
- **Request JSON:**
  ```json
  {
    "action": "complete",
    "expectedVersion": 2,
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440002",
    "reason": null
  }
  ```
  - Bounds: `action` `'complete' | 'skip'`; `expectedVersion` int >= 1; `idempotencyKey` UUID; `reason` optional/nullable 0..120 chars.
- **Response `200`:**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." },
    "finished_token_id": null,
    "serving_token": { "...TokenSnapshot-or-null..." }
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 STALE_VERSION | SESSION_PAUSED | SESSION_CLOSED | NO_WAITING_TOKEN | NOTHING_TO_SKIP`, `500 INTERNAL`.

### 3.6 `POST /api/sessions/:id/status`
- **Auth:** Authenticated member of session's org
- **RPC:** `set_session_status`
- **Request JSON:**
  ```json
  {
    "status": "paused",
    "expectedVersion": 3,
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440003"
  }
  ```
- **Response `200`:**
  ```json
  {
    "replayed": false,
    "session": { "...SessionSnapshot..." }
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 STALE_VERSION | INVALID_TRANSITION`, `500 INTERNAL`.

### 3.7 `GET /api/sessions/:id/state`
- **Auth:** Authenticated member of session's org (RLS SELECT only)
- **Response `200`:**
  ```json
  {
    "org": {
      "id": "22222222-2222-2222-2222-222222222221",
      "name": "Dr. Karim's Chamber, Mirpur 10",
      "timezone": "Asia/Dhaka",
      "default_service_minutes": 7,
      "near_turn_threshold": 3
    },
    "session": { "...SessionSnapshot..." },
    "serving_token": { "...TokenSnapshot-or-null..." },
    "waiting_tokens": [],
    "waiting_count": 0,
    "recent_service_durations_sec": [360, 420, 480]
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `500 INTERNAL`.

### 3.8 `GET /api/public/token/:code`
- **Auth:** None (`anon` RPC `get_public_token_status`)
- **Headers:** `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`
- **Response `200` (exact 16-key projection whitelist — no extra fields allowed):**
  ```json
  {
    "found": true,
    "org_name": "Dr. Karim's Chamber, Mirpur 10",
    "channel": "11112222333344445555666677778888",
    "session_status": "open",
    "session_version": 12,
    "token_number": 6,
    "token_status": "waiting",
    "serving_number": 5,
    "serving_elapsed_seconds": 180,
    "people_ahead": 0,
    "sample_size": 3,
    "avg_service_seconds": 420,
    "service_stddev_seconds": 60,
    "default_service_seconds": 420,
    "near_turn_threshold": 3,
    "server_time": "2026-11-27T08:30:00.000Z"
  }
  ```
- **Errors:**
  - `404 NOT_FOUND` (generic for malformed, unknown, or expired >12 h after session close — **no existence oracle**)
  - `429 RATE_LIMITED`
  - `500 INTERNAL`

---

## 4. Public Endpoint Security, Rate Limiting & Bundle Audit (`BE-4`)

### 4.1 Security Headers & CSP (`next.config.mjs` & `lib/server/securityHeaders.ts`)
Both `/api/public/*` and `/q/*` enforce:
- `Cache-Control: no-store`
- `X-Robots-Tag: noindex, nofollow`
- `Referrer-Policy: no-referrer`
- `X-Content-Type-Options: nosniff`
- `Content-Security-Policy` (`default-src 'none'; frame-ancestors 'none'` on `/api/public/*`; strict self/Supabase CSP on `/q/*`).

### 4.2 Platform Rate-Limit Rule for `/q/*` and `/api/public/*`
- **Primary (Platform / Edge WAF):** Configure rate limiting on `/q/*` and `/api/public/*` at the edge before application compute (e.g., **Vercel Firewall Rate Limiting** when deploying to Vercel — **verify current Vercel plan eligibility and rule limits before enabling, as WAF Rate Limiting availability depends on plan tier**; or Cloudflare WAF / Cloud Run edge rate limiting when self-hosted).
- **Recommended Threshold Starting Point:** Per-IP sliding window on `/api/public/*` (`<= 120 req/min` per IP returning HTTP `429` with `Retry-After` and JSON `{ error: { code: "RATE_LIMITED", message } }`) and `/q/*` (`<= 60 req/min` per IP) so normal 10–15 s patient polling never throttles while automated scanning/enumeration is blocked.
- **In-Process Defense-in-Depth:** `lib/server/rateLimit.ts` provides a sliding-window limiter on `GET /api/public/token/:code` for single-instance/dev deployments (note: distributed edge/WAF limits remain mandatory across multi-instance serverless deployments).

### 4.3 Production Bundle & Git History Secret Scan (`SEC-05`)
Run after `npm run build`:
```bash
npm run security:scan
```
`lib/server/scan-secrets.mjs` scans `dist/` and (when inside a Git repository) Git commit metadata & diff history for `SUPABASE_SERVICE_ROLE_KEY`, `"role": "service_role"`, credentialed Postgres URIs, API keys, and PEM private keys, exiting non-zero on any match.

---

## 5. P1 Endpoints & Server-Only Platform Admin (`api-v1.1`)

### 5.1 Pause / Resume / Close Wiring (`POST /api/sessions/:id/status`)
Already active from `api-v1`: accepts `status: "open" | "paused" | "closed"`, `expectedVersion`, and `idempotencyKey`. Transitions `open <-> paused` and `open|paused -> closed` (terminal). Broadcasts `{ v }` on `queue_changed`.

### 5.2 `POST /api/tokens/:id/recall`
- **Auth:** Authenticated member of token's org (`owner` or `receptionist`)
- **RPC:** `recall_token`
- **Behavior:** Moves a `skipped` token back to `waiting` at the tail of the queue (`sort_seq = session.last_seq + 1`), preserving `token_number`. Emits `{ v }` on `queue_changed` when `!replayed`.
- **Request JSON:**
  ```json
  {
    "expectedVersion": 5,
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440010"
  }
  ```
- **Response `200`:** `{ "replayed": false, "session": { "...SessionSnapshot..." }, "token": { "...TokenSnapshot..." } }`
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 STALE_VERSION | SESSION_CLOSED | INVALID_TRANSITION`, `500 INTERNAL`.

### 5.3 `POST /api/tokens/:id/cancel`
- **Auth:** Authenticated member of token's org (`owner` or `receptionist`)
- **RPC:** `cancel_token`
- **Behavior:** Moves a `waiting` token to terminal `cancelled`. Emits `{ v }` on `queue_changed` when `!replayed`.
- **Request JSON:**
  ```json
  {
    "expectedVersion": 6,
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440011"
  }
  ```
- **Response `200`:** `{ "replayed": false, "session": { "...SessionSnapshot..." }, "token": { "...TokenSnapshot..." } }`
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 STALE_VERSION | SESSION_CLOSED | INVALID_TRANSITION`, `500 INTERNAL`.

### 5.4 `POST /api/sessions/:id/undo`
- **Auth:** Authenticated member of session's org (`owner` or `receptionist`)
- **RPC:** `undo_last_action`
- **Behavior:** Within `<= 30 seconds`, undoes the immediately latest session action if it was `queue.complete` or `queue.skip`, restoring the prior `serving` token, reverting any promoted waiting token, and removing the corresponding `service_events` record. Emits `{ v }` on `queue_changed` when `!replayed`.
- **Request JSON:**
  ```json
  {
    "expectedVersion": 7,
    "idempotencyKey": "550e8400-e29b-41d4-a716-446655440012"
  }
  ```
- **Response `200`:** `{ "replayed": false, "session": { "...SessionSnapshot..." }, "undone_action": "queue.complete", "serving_token": { "...TokenSnapshot-or-null..." } }`
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `409 STALE_VERSION | SESSION_CLOSED | SESSION_PAUSED | INVALID_TRANSITION`, `500 INTERNAL`.

### 5.5 `POST /api/orgs/:id/members` *(Owner-Only)*
- **Auth:** Authenticated **owner** of `:id`. Both `receptionist` callers and non-members receive `404 NOT_FOUND` (no role or existence oracle).
- **RPC:** `add_member`
- **Request JSON:**
  ```json
  {
    "userId": "22222222-2222-4222-8222-222222222222",
    "role": "receptionist"
  }
  ```
- **Response `201` (`200` if already linked):**
  ```json
  {
    "added": true,
    "org_id": "11111111-1111-4111-8111-111111111111",
    "user_id": "22222222-2222-4222-8222-222222222222",
    "role": "receptionist",
    "created_at": "2026-11-27T08:00:00.000Z"
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `500 INTERNAL`.

### 5.6 `GET /api/orgs/:id/reports` *(Owner-Only)*
- **Auth:** Authenticated **owner** of `:id`. Receptionists and non-members receive `404 NOT_FOUND`.
- **RPC:** `get_org_reports`
- **Query:** `?days=30` (optional integer `1..365`, default `30`).
- **Response `200`:**
  ```json
  {
    "org_id": "11111111-1111-4111-8111-111111111111",
    "timezone": "Asia/Dhaka",
    "window_days": 30,
    "total_tokens": 12,
    "avg_service_seconds": 380,
    "avg_wait_seconds": 640,
    "tokens_per_day": [
      {
        "day": "2026-11-27",
        "total_tokens": 12,
        "completed_tokens": 10,
        "skipped_tokens": 1,
        "cancelled_tokens": 1
      }
    ],
    "peak_hours": [{ "hour": 18, "token_count": 7 }]
  }
  ```
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `500 INTERNAL`.

### 5.7 `GET /api/orgs/:id/audit` *(Owner-Only)*
- **Auth:** Authenticated **owner** of `:id` (checked via `organization_members` + RLS on `audit_logs`). Receptionists and non-members receive `404 NOT_FOUND`.
- **Query:** `?limit=50` (optional integer `1..100`, default `50`).
- **Response `200`:** `{ "org_id": "<uuid>", "logs": [ { "id": 1, "org_id": "...", "session_id": "...", "actor_id": "...", "action": "queue.complete", "token_id": "...", "idempotency_key": "...", "details": {}, "created_at": "..." } ] }`
- **Errors:** `400 VALIDATION`, `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `500 INTERNAL`.

### 5.8 Server-Only Platform Admin (`GET /api/admin/overview` & `lib/server/admin/*`)
- **Isolation:** All service-role logic (`SUPABASE_SERVICE_ROLE_KEY`, `createAdminServiceClient`, `requirePlatformAdmin`, `getPlatformAdminOverview`) lives strictly inside `lib/server/admin/**` and `/app/api/admin/**`, guarded with `import 'server-only'`.
- **Runtime note:** Node/TSX server processes must run with `--conditions=react-server` (configured in `package.json` `dev`/`start`/`test:*` scripts), while browser/Vite builds omit `react-server` so any accidental client import fails at compile time.
- **Auth:** `401 UNAUTHENTICATED` without session; `404 NOT_FOUND` if `profiles.is_platform_admin !== true` (zero existence oracle).
- **Headers:** `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.
- **Response `200`:** `{ "overview": AdminOverviewRow, "organizations": AdminOrgSummaryRow[] }` (backed by `admin_overview` & `admin_org_summary` views, `service_role` only).
