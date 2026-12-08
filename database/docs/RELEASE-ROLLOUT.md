# QueuePulse Database Rollout & Safety Runbook (DB-7)

> **CRITICAL RULE:** Never run `supabase db reset`, `supabase db push`, or destructive SQL against staging or production without explicit approval from the project owner and a verified pre-migration backup.

---

## 1. Migration Review Checklist (Order, Locks & Destructive-Statement Audit)

Apply migrations strictly in lexicographical order from `database/`:

| Order | Migration File | Transaction | Destructive Statements | Lock Profile | Evidence / Notes |
|---|---|---|---|---|---|
| 1 | `0001_core.sql` | `BEGIN ... COMMIT` | None (`DROP TRIGGER IF EXISTS` only on new triggers; zero `DROP TABLE`, `TRUNCATE`, `DELETE`, `DROP COLUMN`) | `ACCESS EXCLUSIVE` on newly created tables only (zero existing traffic lock) | Verified in `release-checklist.test.mjs` & `migration-smoke.test.mjs` |
| 2 | `0002_advisor_fixes.sql` | `BEGIN ... COMMIT` | `DROP POLICY IF EXISTS` immediately replaced by `CREATE POLICY` inside same transaction on `public.profiles` | Brief `ACCESS EXCLUSIVE` on `profiles` during policy swap; `SHARE` lock on `queue_tokens`, `service_events`, `audit_logs` during `CREATE INDEX` | Safe on greenfield/low-traffic tables; if a live prod table exceeds ~100k rows, split `CREATE INDEX CONCURRENTLY` outside a transaction block |
| 3 | `0003_p1_features.sql` | `BEGIN ... COMMIT` | None (`CREATE OR REPLACE FUNCTION/VIEW`, `REVOKE`/`GRANT`) | Brief metadata lock on views/routines; non-blocking to reads outside commit boundary | Verified in `p1-features.test.mjs` & `release-checklist.test.mjs` |
| 4 | `0004_fix_greatest_expr.sql` | `BEGIN ... COMMIT` | None (`CREATE OR REPLACE FUNCTION`, `REVOKE`/`GRANT` only) | Brief routine metadata lock; replaces `pg_catalog.greatest(...)` with SQL `greatest(...)` in place | Verified in unit SQL keyword check & `release-checklist.test.mjs` |

### Pre-Push Gate Evidence (Local Sandbox Status)
- **Static SQL, RLS, privilege-revocation, projection-whitelist, and migration-safety suite (`node --test database/tests/db/*.test.mjs`)**: Verified locally.
- **TypeScript schema compilation (`tsc --noEmit`) & Vite build (`npm run build`)**: Verified locally.
- **Live local Postgres apply, 20-iteration concurrency, 10k-row `EXPLAIN ANALYZE`, WebSocket Realtime test, and Supabase Advisors (`supabase db lint`)**: **Not yet executed** in this container (Docker, Supabase CLI, and `psql` are unavailable here; must be run on a workstation with Docker + Supabase CLI before staging push).

---

## 2. Rollback / Down Notes per Migration

### Down Note — `0001_core.sql`
> **WARNING:** Destructive (drops all schema data). Only restore from pre-migration backup on an existing environment; use the SQL below **only** to tear down a failed greenfield install before traffic:
```sql
begin;
drop trigger if exists trg_queue_changed on public.queue_sessions;
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.get_public_token_status(text);
drop function if exists public.set_session_status(uuid, text, bigint, uuid);
drop function if exists public.advance_queue(uuid, text, bigint, uuid, text);
drop function if exists public.issue_token(uuid, text, uuid);
drop function if exists public.open_session(uuid, text, uuid);
drop function if exists public.create_organization(text, text, integer, integer);
drop table if exists public.audit_logs;
drop table if exists public.service_events;
drop table if exists public.queue_tokens;
drop table if exists public.queue_sessions;
drop table if exists public.organization_members;
drop table if exists public.organizations;
drop table if exists public.profiles;
drop schema if exists private cascade;
commit;
```

### Down Note — `0002_advisor_fixes.sql`
Non-destructive (drops added FK indexes and restores original `auth.uid()` policy expressions):
```sql
begin;
drop index if exists public.idx_audit_logs_token_id;
drop index if exists public.idx_audit_logs_session_id;
drop index if exists public.idx_service_events_session_id;
drop index if exists public.idx_queue_tokens_org_id;

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
commit;
```

### Down Note — `0003_p1_features.sql`
Non-destructive (removes P1 RPCs and admin views without altering any P0 table data):
```sql
begin;
drop view if exists public.admin_org_summary;
drop view if exists public.admin_overview;
drop function if exists public.get_org_reports(uuid, integer);
drop function if exists public.add_member(uuid, uuid, text);
drop function if exists public.undo_last_action(uuid, bigint, uuid);
drop function if exists public.cancel_token(uuid, bigint, uuid);
drop function if exists public.recall_token(uuid, bigint, uuid);
commit;
```

### Down Note — `0004_fix_greatest_expr.sql`
Non-destructive function-body patch (`advance_queue`, `set_session_status`, `get_public_token_status`); no tables or data are altered. To revert, re-apply the prior function definitions from `0001_core.sql` inside a `BEGIN ... COMMIT` block (note: `greatest(...)` without `pg_catalog.` is required on PostgreSQL).

---

## 3. Pre-Migration Backup & Export Procedure (Production)

Run **before** any production `supabase db push` or manual maintenance script (`database/supabase/scripts/purge_older_than_12_months.sql`):

1. **Dashboard Snapshot Check:** In Supabase Dashboard → *Database → Backups*, confirm the latest automated daily backup (or PITR checkpoint) completed cleanly and record its timestamp.
2. **Manual Logical Export (`pg_dump`):** Use the direct/session pooler Postgres connection string from Supabase Dashboard (*Settings → Database*, never commit credentials):
   ```bash
   mkdir -p backups
   pg_dump "$PROD_DIRECT_PG_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --file="backups/queuepulse_prod_$(date -u +%Y%m%dT%H%M%SZ).dump"

   # Also capture schema-only diff reference:
   pg_dump "$PROD_DIRECT_PG_URL" \
     --schema-only \
     --schema=public \
     --schema=private \
     --file="backups/queuepulse_prod_schema_$(date -u +%Y%m%dT%H%M%SZ).sql"
   ```
3. **Verify Archive Integrity:**
   ```bash
   pg_restore --list backups/queuepulse_prod_*.dump | head -n 40
   ```
4. **Keep backup file outside the Git working tree** (never commit `.dump` or `.sql` backups with data).

---

## 4. Step-by-Step MANUAL Setup: Staging & Production Supabase Projects

> **Working Directory Note:** Supabase config and migrations live under `database/supabase/`. Run all `supabase` CLI commands from **`database/`** (so `database/supabase/config.toml` and `database/supabase/migrations/` resolve cleanly).

### Step A — Create Cloud Projects
1. Log into the Supabase Dashboard and create **two separate projects**:
   - `queuepulse-staging` (for Preview deployments & integration verification)
   - `queuepulse-prod` (for Production only — never share credentials with Preview)
2. Select the region closest to users in Bangladesh (`ap-southeast-1` Singapore recommended).
3. Store database passwords and project refs in your team password manager; never commit `.env*` files.

### Step B — Link & Push to Staging (`queuepulse-staging`)
1. Authenticate and link CLI from `database/`:
   ```bash
   cd database
   npx supabase login
   npx supabase link --project-ref <STAGING_PROJECT_REF>
   ```
2. Preview pending migrations without applying:
   ```bash
   npx supabase db push --dry-run
   ```
3. Obtain owner confirmation, then push migrations to staging:
   ```bash
   npx supabase db push
   ```
4. Verify in staging SQL Editor / CLI:
   - `select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;` (every table must show `true`)
   - `select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated');` (`anon` must have 0 rows)
   - `select routine_name from information_schema.routine_privileges where specific_schema = 'public' and grantee = 'anon';` (only `get_public_token_status`)
   - Run Supabase Security & Performance Advisors (`Dashboard → Advisors` or `npx supabase inspect db lint`).

### Step C — Re-run DB Verification Suite Against Staging (After Approval)
> **Safety Note:** `database/tests/db/local-supabase.mjs` enforces `assertLoopbackSupabaseUrlResolved` to block accidental remote runs by default.
To verify staging **after explicit owner approval** without weakening the loopback guard permanently:
1. Run local Docker verification first (`supabase start && supabase db reset && SUPABASE_URL=http://127.0.0.1:54321 ... node --test database/tests/db/*.test.mjs`).
2. For staging smoke verification, test against `https://<STAGING_PROJECT_REF>.supabase.co` from a dedicated ephemeral staging runner or one-time approved verification script (using disposable test orgs and verifying full teardown afterward), and record exact results in `docs/TEST-RESULTS.md`.

### Step D — Promote to Production (`queuepulse-prod`) — REQUIRES EXPLICIT OWNER APPROVAL
1. Complete all staging gates (`DB-1`..`DB-6` tests, API tests, E2E smoke, `TEST-RESULTS.md` sign-off).
2. Obtain explicit approval from the project owner.
3. Run Section 3 (**Pre-Migration Backup & Export Procedure**) against `queuepulse-prod`.
4. Link and dry-run from `database/`:
   ```bash
   cd database
   npx supabase link --project-ref <PROD_PROJECT_REF>
   npx supabase db push --dry-run
   npx supabase db push
   ```
5. Never run `supabase db reset` or `database/supabase/seed.sql` (`DEV ONLY`) against staging or production.

---

## 5. Auth Redirect URL Allow-List Checklist

Verify in **Supabase Dashboard → Authentication → URL Configuration** for **both** `queuepulse-staging` and `queuepulse-prod`:

| Environment | Site URL | Redirect URLs Allow-List | Status |
|---|---|---|---|
| **Local (`database/supabase/config.toml`)** | `http://localhost:3000` | `http://localhost:3000/api/auth/callback` (add `http://localhost:3000/auth/callback` if client callback is also used) | Configured in `config.toml` |
| **Staging (`queuepulse-staging`)** | `https://<staging-preview-domain>` | `https://<staging-preview-domain>/api/auth/callback`, plus exact Vercel preview branch URLs (avoid `*` open wildcards) | **Manual verify in Dashboard** |
| **Production (`queuepulse-prod`)** | `https://<production-domain>` | `https://<production-domain>/api/auth/callback` ONLY (strictly no `localhost` or preview wildcards) | **Manual verify in Dashboard** |

Additional Auth checks before pilot:
- Confirm custom SMTP provider (built-in Supabase email sender is rate-limited — verify current limits).
- Confirm password minimum length (`>= 8` chars) and email confirmation toggle match `FEATURES.md` (`F-01`).

---

## 6. Backups & Plan Availability Checklist

Verify in **Supabase Dashboard → Organization Billing / Database Backups** before live clinic onboarding:

- [ ] **Plan selected:** Confirm whether `queuepulse-prod` is on Supabase Free or Pro (Free tier pauses inactive projects after 7 days and does **not** provide automated daily backups or PITR — unsuitable for live clinics).
- [ ] **Daily backups verified:** Automated daily backups enabled and retention window recorded.
- [ ] **PITR evaluated:** Point-in-Time Recovery enabled if required for pilot SLA; test restore verified on staging.
- [ ] **12-month retention (`ADR-014`):** Schedule manual review of `database/supabase/scripts/purge_older_than_12_months.sql` (dry-run first, owner sign-off required).
