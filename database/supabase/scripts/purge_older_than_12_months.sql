-- ============================================================================
-- MANUAL RETENTION PURGE SCRIPT (ADR-014 — NOT AUTOMATIC)
-- Deletes closed sessions, tokens, service_events, and audit_logs older than 12 months.
--
-- SAFETY PROCEDURE BEFORE RUNNING:
--   1. Take a verified pg_dump / Supabase snapshot backup first.
--   2. Run Step 1 (DRY RUN) to inspect exact row counts to be purged.
--   3. Obtain explicit project-owner approval before running Step 2 against staging/prod.
-- ============================================================================

-- STEP 1: DRY RUN (read-only preview)
select
  (select pg_catalog.count(*) from public.queue_sessions
    where status = 'closed' and closed_at < pg_catalog.now() - interval '12 months') as sessions_to_purge,
  (select pg_catalog.count(*) from public.queue_tokens t
    join public.queue_sessions s on s.id = t.session_id
    where s.status = 'closed' and s.closed_at < pg_catalog.now() - interval '12 months') as tokens_to_purge,
  (select pg_catalog.count(*) from public.service_events se
    where se.ended_at < pg_catalog.now() - interval '12 months') as service_events_to_purge,
  (select pg_catalog.count(*) from public.audit_logs a
    where a.created_at < pg_catalog.now() - interval '12 months') as audit_logs_to_purge;

-- STEP 2: EXECUTE PURGE (uncomment manually inside an explicit maintenance window)
/*
begin;

-- Delete aged audit logs and service events first
delete from public.audit_logs
where created_at < pg_catalog.now() - interval '12 months';

delete from public.service_events
where ended_at < pg_catalog.now() - interval '12 months';

-- Deleting closed sessions cascades remaining child queue_tokens
delete from public.queue_sessions
where status = 'closed'
  and closed_at < pg_catalog.now() - interval '12 months';

commit;
*/
