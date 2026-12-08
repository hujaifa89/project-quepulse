-- QueuePulse Migration 0003: P1 Database Features
-- Features:
--   - public.recall_token (skipped -> waiting at end via new sort_seq)
--   - public.cancel_token (waiting -> cancelled)
--   - public.undo_last_action (<= 30 s, restores previous states, removes service_event, audited, latest action only)
--   - public.add_member (owner-only linking of an existing Auth user by user_id)
--   - public.get_org_reports (owner-only real-row aggregates: tokens/day, avg service, avg wait, peak hours)
--   - public.admin_overview & public.admin_org_summary (service_role ONLY; revoked from public/anon/authenticated)

begin;

-- ============================================================================
-- 1. P1 QUEUE MUTATION RPCS
-- ============================================================================

-- 1.1 recall_token: skipped -> waiting at end of queue via new sort_seq (token_number preserved)
create or replace function public.recall_token(
  p_token_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token public.queue_tokens%rowtype;
  v_session public.queue_sessions%rowtype;
  v_existing_audit public.audit_logs%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_token_id is null or p_expected_version is null or p_idempotency_key is null then
    raise exception 'VALIDATION';
  end if;

  select * into v_token
  from public.queue_tokens
  where id = p_token_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_session
  from public.queue_sessions
  where id = v_token.session_id
  for update;

  if not found or not private.is_org_member(v_session.org_id) then
    raise exception 'NOT_FOUND';
  end if;

  -- Lock target token row after session lock
  select * into v_token
  from public.queue_tokens
  where id = p_token_id
  for update;

  select * into v_existing_audit
  from public.audit_logs
  where session_id = v_session.id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing_audit.action <> 'token.recall' then
      raise exception 'VALIDATION';
    end if;

    return pg_catalog.jsonb_build_object(
      'replayed', true,
      'session', private.session_snapshot(v_session),
      'token', private.token_snapshot(v_token)
    );
  end if;

  if v_session.version <> p_expected_version then
    raise exception 'STALE_VERSION';
  end if;

  if v_session.status = 'closed' then
    raise exception 'SESSION_CLOSED';
  end if;

  if v_token.status <> 'skipped' then
    raise exception 'INVALID_TRANSITION';
  end if;

  update public.queue_sessions
  set
    last_seq = last_seq + 1,
    version = version + 1
  where id = v_session.id
  returning * into v_session;

  update public.queue_tokens
  set
    status = 'waiting',
    sort_seq = v_session.last_seq,
    interrupted = false,
    serving_started_at = null,
    finished_at = null,
    skipped_reason = null
  where id = v_token.id
  returning * into v_token;

  insert into public.audit_logs (org_id, session_id, actor_id, action, token_id, idempotency_key, details)
  values (
    v_session.org_id,
    v_session.id,
    v_uid,
    'token.recall',
    v_token.id,
    p_idempotency_key,
    pg_catalog.jsonb_build_object('token_number', v_token.token_number, 'new_sort_seq', v_token.sort_seq)
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session),
    'token', private.token_snapshot(v_token)
  );
end;
$$;

-- 1.2 cancel_token: waiting -> cancelled
create or replace function public.cancel_token(
  p_token_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_token public.queue_tokens%rowtype;
  v_session public.queue_sessions%rowtype;
  v_existing_audit public.audit_logs%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_token_id is null or p_expected_version is null or p_idempotency_key is null then
    raise exception 'VALIDATION';
  end if;

  select * into v_token
  from public.queue_tokens
  where id = p_token_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_session
  from public.queue_sessions
  where id = v_token.session_id
  for update;

  if not found or not private.is_org_member(v_session.org_id) then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_token
  from public.queue_tokens
  where id = p_token_id
  for update;

  select * into v_existing_audit
  from public.audit_logs
  where session_id = v_session.id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing_audit.action <> 'token.cancel' then
      raise exception 'VALIDATION';
    end if;

    return pg_catalog.jsonb_build_object(
      'replayed', true,
      'session', private.session_snapshot(v_session),
      'token', private.token_snapshot(v_token)
    );
  end if;

  if v_session.version <> p_expected_version then
    raise exception 'STALE_VERSION';
  end if;

  if v_session.status = 'closed' then
    raise exception 'SESSION_CLOSED';
  end if;

  if v_token.status <> 'waiting' then
    raise exception 'INVALID_TRANSITION';
  end if;

  update public.queue_tokens
  set
    status = 'cancelled',
    finished_at = v_now
  where id = v_token.id
  returning * into v_token;

  update public.queue_sessions
  set version = version + 1
  where id = v_session.id
  returning * into v_session;

  insert into public.audit_logs (org_id, session_id, actor_id, action, token_id, idempotency_key, details)
  values (
    v_session.org_id,
    v_session.id,
    v_uid,
    'token.cancel',
    v_token.id,
    p_idempotency_key,
    pg_catalog.jsonb_build_object('token_number', v_token.token_number)
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session),
    'token', private.token_snapshot(v_token)
  );
end;
$$;

-- 1.3 undo_last_action: <= 30 s window, latest queue.complete/queue.skip action only
create or replace function public.undo_last_action(
  p_session_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_session public.queue_sessions%rowtype;
  v_existing_audit public.audit_logs%rowtype;
  v_last_audit public.audit_logs%rowtype;
  v_finished_id uuid;
  v_next_id uuid;
  v_restored_serving public.queue_tokens%rowtype;
  v_has_serving boolean := false;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_session_id is null or p_expected_version is null or p_idempotency_key is null then
    raise exception 'VALIDATION';
  end if;

  select * into v_session
  from public.queue_sessions
  where id = p_session_id
  for update;

  if not found or not private.is_org_member(v_session.org_id) then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_existing_audit
  from public.audit_logs
  where session_id = p_session_id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing_audit.action <> 'queue.undo' then
      raise exception 'VALIDATION';
    end if;

    select * into v_restored_serving
    from public.queue_tokens
    where session_id = p_session_id
      and status = 'serving'
    limit 1;
    v_has_serving := found;

    return pg_catalog.jsonb_build_object(
      'replayed', true,
      'session', private.session_snapshot(v_session),
      'undone_action', v_existing_audit.details ->> 'undone_action',
      'serving_token', case when v_has_serving then private.token_snapshot(v_restored_serving) else null end
    );
  end if;

  if v_session.version <> p_expected_version then
    raise exception 'STALE_VERSION';
  end if;

  if v_session.status = 'closed' then
    raise exception 'SESSION_CLOSED';
  end if;

  if v_session.status = 'paused' then
    raise exception 'SESSION_PAUSED';
  end if;

  -- Only the immediately latest session action may be undone, and only if queue.complete or queue.skip
  select * into v_last_audit
  from public.audit_logs
  where session_id = p_session_id
  order by id desc
  limit 1;

  if not found or v_last_audit.action not in ('queue.complete', 'queue.skip') then
    raise exception 'INVALID_TRANSITION';
  end if;

  if (v_now - v_last_audit.created_at) > interval '30 seconds' then
    raise exception 'INVALID_TRANSITION';
  end if;

  v_finished_id := nullif(v_last_audit.details ->> 'finished_token_id', '')::uuid;
  v_next_id := nullif(v_last_audit.details ->> 'next_serving_token_id', '')::uuid;

  -- Revert newly promoted serving token back to waiting FIRST to preserve uq_queue_tokens_serving_session
  if v_next_id is not null then
    update public.queue_tokens
    set
      status = 'waiting',
      serving_started_at = null,
      finished_at = null
    where id = v_next_id
      and session_id = p_session_id
      and status = 'serving';

    if not found then
      raise exception 'INVALID_TRANSITION';
    end if;
  end if;

  -- Remove any service_event recorded by the undone complete and restore serving token
  if v_finished_id is not null then
    delete from public.service_events
    where token_id = v_finished_id
      and session_id = p_session_id;

    update public.queue_tokens
    set
      status = 'serving',
      finished_at = null,
      skipped_reason = null
    where id = v_finished_id
      and session_id = p_session_id
      and status in ('completed', 'skipped')
    returning * into v_restored_serving;

    if not found then
      raise exception 'INVALID_TRANSITION';
    end if;
    v_has_serving := true;
  end if;

  update public.queue_sessions
  set version = version + 1
  where id = p_session_id
  returning * into v_session;

  insert into public.audit_logs (org_id, session_id, actor_id, action, token_id, idempotency_key, details)
  values (
    v_session.org_id,
    v_session.id,
    v_uid,
    'queue.undo',
    coalesce(v_finished_id, v_next_id),
    p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'undone_audit_id', v_last_audit.id,
      'undone_action', v_last_audit.action,
      'restored_serving_token_id', v_finished_id,
      'reverted_waiting_token_id', v_next_id
    )
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session),
    'undone_action', v_last_audit.action,
    'serving_token', case when v_has_serving then private.token_snapshot(v_restored_serving) else null end
  );
end;
$$;

-- ============================================================================
-- 2. OWNER-ONLY MEMBER LINKING & REPORTS
-- ============================================================================

-- 2.1 add_member: owner-only linking of an existing Auth user by user_id
create or replace function public.add_member(
  p_org_id uuid,
  p_user_id uuid,
  p_role text default 'receptionist'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org public.organizations%rowtype;
  v_target_user auth.users%rowtype;
  v_member public.organization_members%rowtype;
  v_added boolean := false;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_org_id is null or p_user_id is null or p_role not in ('receptionist', 'owner') then
    raise exception 'VALIDATION';
  end if;

  -- Non-members and non-owners receive NOT_FOUND (no existence/role oracle)
  if not private.is_org_owner(p_org_id) then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_org
  from public.organizations
  where id = p_org_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_target_user
  from auth.users
  where id = p_user_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  insert into public.profiles (id, full_name)
  values (
    v_target_user.id,
    pg_catalog.left(
      coalesce(
        nullif(pg_catalog.btrim(v_target_user.raw_user_meta_data ->> 'full_name'), ''),
        nullif(pg_catalog.split_part(coalesce(v_target_user.email, ''), '@', 1), ''),
        'Staff'
      ),
      120
    )
  )
  on conflict (id) do nothing;

  insert into public.organization_members (org_id, user_id, role)
  values (p_org_id, p_user_id, p_role)
  on conflict (org_id, user_id) do nothing
  returning * into v_member;

  if found then
    v_added := true;
    insert into public.audit_logs (org_id, actor_id, action, details)
    values (
      p_org_id,
      v_uid,
      'member.add',
      pg_catalog.jsonb_build_object('target_user_id', p_user_id, 'role', p_role)
    );
  else
    select * into v_member
    from public.organization_members
    where org_id = p_org_id
      and user_id = p_user_id;
  end if;

  return pg_catalog.jsonb_build_object(
    'added', v_added,
    'org_id', v_member.org_id,
    'user_id', v_member.user_id,
    'role', v_member.role,
    'created_at', v_member.created_at
  );
end;
$$;

-- 2.2 get_org_reports: owner-only aggregates from real rows
create or replace function public.get_org_reports(
  p_org_id uuid,
  p_days integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org public.organizations%rowtype;
  v_since timestamptz;
  v_tokens_per_day jsonb;
  v_peak_hours jsonb;
  v_avg_service_seconds integer;
  v_avg_wait_seconds integer;
  v_total_tokens integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_org_id is null or p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'VALIDATION';
  end if;

  -- Non-members and non-owners receive NOT_FOUND
  if not private.is_org_owner(p_org_id) then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_org
  from public.organizations
  where id = p_org_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  v_since := pg_catalog.now() - pg_catalog.make_interval(days => p_days);

  select pg_catalog.count(*)::integer
  into v_total_tokens
  from public.queue_tokens t
  where t.org_id = p_org_id
    and t.created_at >= v_since;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'day', d.day,
        'total_tokens', d.total_tokens,
        'completed_tokens', d.completed_tokens,
        'skipped_tokens', d.skipped_tokens,
        'cancelled_tokens', d.cancelled_tokens
      )
      order by d.day desc
    ),
    '[]'::jsonb
  )
  into v_tokens_per_day
  from (
    select
      (t.created_at at time zone v_org.timezone)::date as day,
      pg_catalog.count(*)::integer as total_tokens,
      pg_catalog.count(*) filter (where t.status = 'completed')::integer as completed_tokens,
      pg_catalog.count(*) filter (where t.status = 'skipped')::integer as skipped_tokens,
      pg_catalog.count(*) filter (where t.status = 'cancelled')::integer as cancelled_tokens
    from public.queue_tokens t
    where t.org_id = p_org_id
      and t.created_at >= v_since
    group by (t.created_at at time zone v_org.timezone)::date
  ) d;

  select pg_catalog.round(pg_catalog.avg(se.duration_seconds))::integer
  into v_avg_service_seconds
  from public.service_events se
  where se.org_id = p_org_id
    and se.is_valid = true
    and se.ended_at >= v_since;

  select pg_catalog.round(
    pg_catalog.avg(extract(epoch from (t.serving_started_at - t.created_at)))
  )::integer
  into v_avg_wait_seconds
  from public.queue_tokens t
  where t.org_id = p_org_id
    and t.created_at >= v_since
    and t.serving_started_at is not null
    and t.serving_started_at >= t.created_at;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'hour', h.hour,
        'token_count', h.token_count
      )
      order by h.token_count desc, h.hour asc
    ),
    '[]'::jsonb
  )
  into v_peak_hours
  from (
    select
      extract(hour from (t.created_at at time zone v_org.timezone))::integer as hour,
      pg_catalog.count(*)::integer as token_count
    from public.queue_tokens t
    where t.org_id = p_org_id
      and t.created_at >= v_since
    group by extract(hour from (t.created_at at time zone v_org.timezone))::integer
  ) h;

  return pg_catalog.jsonb_build_object(
    'org_id', v_org.id,
    'timezone', v_org.timezone,
    'window_days', p_days,
    'total_tokens', coalesce(v_total_tokens, 0),
    'avg_service_seconds', v_avg_service_seconds,
    'avg_wait_seconds', v_avg_wait_seconds,
    'tokens_per_day', v_tokens_per_day,
    'peak_hours', v_peak_hours
  );
end;
$$;

-- ============================================================================
-- 3. PLATFORM-ADMIN READ-ONLY VIEWS (SERVICE-ROLE ONLY)
-- ============================================================================

create or replace view public.admin_overview as
select
  (select pg_catalog.count(*)::integer from public.organizations) as total_organizations,
  (select pg_catalog.count(*)::integer from public.queue_sessions where status in ('open', 'paused')) as active_sessions,
  (select pg_catalog.count(*)::integer from public.queue_sessions where created_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'UTC')) as sessions_today_utc,
  (select pg_catalog.count(*)::integer from public.queue_tokens where created_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'UTC')) as tokens_today_utc,
  (select pg_catalog.count(*)::integer from public.service_events where is_valid = true and ended_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'UTC')) as valid_services_today_utc,
  (select pg_catalog.count(*)::integer from public.service_events where is_valid = false and invalid_reason = 'interrupted' and ended_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'UTC')) as interrupted_services_today_utc,
  pg_catalog.now() as generated_at;

create or replace view public.admin_org_summary as
select
  o.id as org_id,
  o.name as org_name,
  o.timezone,
  o.created_at,
  (select pg_catalog.count(*)::integer from public.organization_members m where m.org_id = o.id) as member_count,
  (select s.status from public.queue_sessions s where s.org_id = o.id and s.status in ('open', 'paused') limit 1) as active_session_status,
  (select pg_catalog.count(*)::integer from public.queue_tokens t where t.org_id = o.id and t.created_at >= pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'UTC')) as tokens_today_utc
from public.organizations o;

-- ============================================================================
-- 4. PRIVILEGES & EXECUTE GRANTS
-- ============================================================================

revoke all on function public.recall_token(uuid, bigint, uuid) from public, anon, authenticated;
revoke all on function public.cancel_token(uuid, bigint, uuid) from public, anon, authenticated;
revoke all on function public.undo_last_action(uuid, bigint, uuid) from public, anon, authenticated;
revoke all on function public.add_member(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.get_org_reports(uuid, integer) from public, anon, authenticated;

grant execute on function public.recall_token(uuid, bigint, uuid) to authenticated;
grant execute on function public.cancel_token(uuid, bigint, uuid) to authenticated;
grant execute on function public.undo_last_action(uuid, bigint, uuid) to authenticated;
grant execute on function public.add_member(uuid, uuid, text) to authenticated;
grant execute on function public.get_org_reports(uuid, integer) to authenticated;

-- Platform-admin views: strictly service_role ONLY (never exposed to anon or authenticated)
revoke all on public.admin_overview from public, anon, authenticated;
revoke all on public.admin_org_summary from public, anon, authenticated;
grant select on public.admin_overview to service_role;
grant select on public.admin_org_summary to service_role;

commit;
