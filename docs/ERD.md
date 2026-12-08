# ERD — QueuePulse

> Synced with `database/supabase/migrations/0001_core.sql`, `0002_advisor_fixes.sql`, `0003_p1_features.sql`, and `database/docs/DB-CONTRACT.md` (`db-v1.1`).

```mermaid
erDiagram
  PROFILES ||--o{ ORGANIZATION_MEMBERS : "belongs via"
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : "has"
  ORGANIZATIONS ||--o{ QUEUE_SESSIONS : "runs"
  QUEUE_SESSIONS ||--o{ QUEUE_TOKENS : "contains"
  QUEUE_TOKENS ||--o| SERVICE_EVENTS : "measured by"
  ORGANIZATIONS ||--o{ AUDIT_LOGS : "records"
  QUEUE_TOKENS ||--o{ NOTIFICATION_EVENTS : "triggers (P2)"

  PROFILES {
    uuid id PK "= auth.users.id"
    text full_name
    boolean is_platform_admin
    timestamptz created_at
  }
  ORGANIZATIONS {
    uuid id PK
    text name
    text timezone "default Asia/Dhaka"
    int default_service_minutes
    int near_turn_threshold
    uuid created_by FK
    timestamptz created_at
  }
  ORGANIZATION_MEMBERS {
    uuid org_id PK, FK
    uuid user_id PK, FK
    text role "owner or receptionist"
    timestamptz created_at
  }
  QUEUE_SESSIONS {
    uuid id PK
    uuid org_id FK
    text name
    date session_date
    text status "open, paused, closed"
    bigint version
    int last_token_number
    int last_seq
    text public_channel UK
    timestamptz paused_at
    timestamptz closed_at
    uuid created_by FK
  }
  QUEUE_TOKENS {
    uuid id PK
    uuid org_id FK
    uuid session_id FK
    int token_number "unique per session"
    int sort_seq
    text public_code UK
    text label "staff only"
    text status "waiting, serving, completed, skipped, cancelled"
    boolean interrupted
    timestamptz serving_started_at
    timestamptz finished_at
    text skipped_reason
    uuid created_by FK
  }
  SERVICE_EVENTS {
    uuid id PK
    uuid org_id FK
    uuid session_id FK
    uuid token_id FK, UK
    timestamptz started_at
    timestamptz ended_at
    int duration_seconds
    boolean is_valid
    text invalid_reason
  }
  AUDIT_LOGS {
    bigint id PK
    uuid org_id FK
    uuid session_id FK
    uuid actor_id FK
    text action
    uuid token_id
    uuid idempotency_key
    jsonb details
    timestamptz created_at
  }
  NOTIFICATION_EVENTS {
    uuid id PK "P2 - deferred migration"
    uuid org_id FK
    uuid token_id FK
    text channel "inpage, webpush, sms"
    text status "queued, sent, failed, suppressed"
    text dedupe_key UK
    int attempts
    timestamptz created_at
  }
```

## Entity Detail
| Entity | Constraints / Indexes (`0001_core.sql`) | Ownership & Access | Retention |
|---|---|---|---|
| `profiles` | PK = `auth.users.id`; `full_name` length `1..120`; `is_platform_admin` not user-updatable (column grant `UPDATE(full_name)`) | Self read / self update `full_name` | Life of account |
| `organizations` | `name` `2..120`; `timezone` in `pg_timezone_names`; `default_service_minutes` `1..120`; `near_turn_threshold` `1..20` | Members read; owners update 4 settings columns | Until org deletion |
| `organization_members` | PK `(org_id, user_id)`; role in `('owner', 'receptionist')`; `idx_organization_members_user_id` | Members read; writes RPC-only | Until removal |
| `queue_sessions` | Status check; `uq_queue_sessions_active_org` (1 `open\|paused` per org); unique `public_channel`; `idx_queue_sessions_org_date`; `closed => closed_at not null` | Members read; RPC-only writes | 12 months (ADR-014) |
| `queue_tokens` | Unique `(session_id, token_number)` and `(session_id, sort_seq)`; `uq_queue_tokens_serving_session` (1 `serving` per session); status/timestamp check; `idx_queue_tokens_session_status_seq` | Members read; RPC-only writes; public only via `get_public_token_status` | 12 months |
| `service_events` | Unique `(token_id)`; `ended_at >= started_at`; `is_valid <=> invalid_reason is null`; `idx_service_events_org_valid_ended` | Members read; RPC-only | 12 months, then aggregates only |
| `audit_logs` | Partial unique `uq_audit_logs_session_idempotency` and `uq_audit_logs_org_action_idempotency`; `idx_audit_logs_org_created` | Owners read only; RPC-only writes | 12 months |
| `notification_events` (P2) | Deferred migration (`0002+` only if P2 approved) | Server only | 90 days |

## Tenant Boundary & Public Projection
- Every tenant-owned table carries `org_id` (denormalized onto `queue_tokens` and `service_events` for O(1) RLS predicates via `private.is_org_member(org_id)` and `private.is_org_owner(org_id)`).
- Cross-tenant access is denied both by PostgREST RLS (`SELECT` returns 0 rows) and by `SECURITY DEFINER` RPCs (raising `NOT_FOUND`, never `FORBIDDEN`, to avoid existence leaks).
- `anon` has zero table/sequence grants and can execute **only** `public.get_public_token_status(p_code)`, which returns `{ "found": false }` for malformed/missing/expired (>12 h post-close) links or the exact 16-key projection (aggregate `sample_size`, `avg_service_seconds`, `service_stddev_seconds` after `N >= 4` median trim; never individual durations or `label`).
- Timestamp strategy: all `timestamptz` stored in UTC; `organizations.timezone` used to derive `session_date` and UI display. Deletion: `organizations` cascade cleanly; `audit_logs.actor_id` sets null on user delete.
