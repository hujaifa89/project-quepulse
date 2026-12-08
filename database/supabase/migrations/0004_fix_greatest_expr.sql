-- QueuePulse — Patch Migration 0004: Fix PostgreSQL GREATEST(...) expressions
-- In PostgreSQL, GREATEST() is a built-in SQL language expression (MinMaxExpr),
-- NOT a pg_catalog function. Calling pg_catalog.greatest(...) raises SQLSTATE 42883.
-- This idempotent patch replaces advance_queue, set_session_status, and
-- get_public_token_status in place without touching any existing data.

begin;

create or replace function public.advance_queue(
  p_session_id uuid,
  p_action text,
  p_expected_version bigint,
  p_idempotency_key uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
  v_session public.queue_sessions%rowtype;
  v_existing_audit public.audit_logs%rowtype;
  v_serving public.queue_tokens%rowtype;
  v_has_serving boolean := false;
  v_next public.queue_tokens%rowtype;
  v_has_next boolean := false;
  v_duration integer;
  v_is_valid boolean;
  v_invalid_reason text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_session_id is null
     or p_action not in ('complete', 'skip')
     or p_expected_version is null
     or p_idempotency_key is null then
    raise exception 'VALIDATION';
  end if;

  if v_reason is not null and pg_catalog.char_length(v_reason) > 120 then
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
    if v_existing_audit.action <> ('queue.' || p_action) then
      raise exception 'VALIDATION';
    end if;

    select * into v_serving
    from public.queue_tokens
    where session_id = p_session_id
      and status = 'serving'
    limit 1;

    v_has_serving := found;

    return pg_catalog.jsonb_build_object(
      'replayed', true,
      'session', private.session_snapshot(v_session),
      'finished_token_id', nullif(v_existing_audit.details ->> 'finished_token_id', '')::uuid,
      'serving_token', case when v_has_serving then private.token_snapshot(v_serving) else null end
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

  select * into v_serving
  from public.queue_tokens
  where session_id = p_session_id
    and status = 'serving'
  for update;
  v_has_serving := found;

  select * into v_next
  from public.queue_tokens
  where session_id = p_session_id
    and status = 'waiting'
  order by sort_seq asc
  limit 1
  for update;
  v_has_next := found;

  if p_action = 'skip' then
    if not v_has_serving then
      raise exception 'NOTHING_TO_SKIP';
    end if;

    update public.queue_tokens
    set
      status = 'skipped',
      finished_at = v_now,
      skipped_reason = v_reason
    where id = v_serving.id;
  else
    -- p_action = 'complete'
    if not v_has_serving and not v_has_next then
      raise exception 'NO_WAITING_TOKEN';
    end if;

    if v_has_serving then
      update public.queue_tokens
      set
        status = 'completed',
        finished_at = v_now
      where id = v_serving.id;

      v_duration := greatest(
        0,
        pg_catalog.floor(extract(epoch from (v_now - v_serving.serving_started_at)))::integer
      );

      if v_serving.interrupted then
        v_is_valid := false;
        v_invalid_reason := 'interrupted';
      elsif v_duration < 30 then
        v_is_valid := false;
        v_invalid_reason := 'too_short';
      elsif v_duration > 5400 then
        v_is_valid := false;
        v_invalid_reason := 'too_long';
      else
        v_is_valid := true;
        v_invalid_reason := null;
      end if;

      insert into public.service_events (
        org_id, session_id, token_id, started_at, ended_at, duration_seconds, is_valid, invalid_reason
      )
      values (
        v_session.org_id,
        v_session.id,
        v_serving.id,
        v_serving.serving_started_at,
        v_now,
        v_duration,
        v_is_valid,
        v_invalid_reason
      );
    end if;
  end if;

  if v_has_next then
    update public.queue_tokens
    set
      status = 'serving',
      serving_started_at = v_now
    where id = v_next.id
    returning * into v_next;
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
    'queue.' || p_action,
    coalesce(v_serving.id, v_next.id),
    p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'finished_token_id', case when v_has_serving then v_serving.id else null end,
      'next_serving_token_id', case when v_has_next then v_next.id else null end,
      'reason', v_reason
    )
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session),
    'finished_token_id', case when v_has_serving then v_serving.id else null end,
    'serving_token', case when v_has_next then private.token_snapshot(v_next) else null end
  );
end;
$$;

create or replace function public.set_session_status(
  p_session_id uuid,
  p_status text,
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
  v_serving public.queue_tokens%rowtype;
  v_duration integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_session_id is null
     or p_status not in ('open', 'paused', 'closed')
     or p_expected_version is null
     or p_idempotency_key is null then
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
    if v_existing_audit.action <> ('session.' || p_status) then
      raise exception 'VALIDATION';
    end if;

    return pg_catalog.jsonb_build_object(
      'replayed', true,
      'session', private.session_snapshot(v_session)
    );
  end if;

  if v_session.version <> p_expected_version then
    raise exception 'STALE_VERSION';
  end if;

  if v_session.status = 'closed' then
    raise exception 'INVALID_TRANSITION';
  end if;

  if v_session.status = p_status then
    raise exception 'INVALID_TRANSITION';
  end if;

  if p_status = 'paused' then
    update public.queue_tokens
    set interrupted = true
    where session_id = p_session_id
      and status = 'serving';

    update public.queue_sessions
    set
      status = 'paused',
      paused_at = v_now,
      version = version + 1
    where id = p_session_id
    returning * into v_session;
  elsif p_status = 'open' then
    update public.queue_sessions
    set
      status = 'open',
      paused_at = null,
      version = version + 1
    where id = p_session_id
    returning * into v_session;
  else
    -- p_status = 'closed' (terminal)
    select * into v_serving
    from public.queue_tokens
    where session_id = p_session_id
      and status = 'serving'
    for update;

    if found then
      update public.queue_tokens
      set
        status = 'completed',
        interrupted = true,
        finished_at = v_now
      where id = v_serving.id;

      v_duration := greatest(
        0,
        pg_catalog.floor(extract(epoch from (v_now - v_serving.serving_started_at)))::integer
      );

      insert into public.service_events (
        org_id, session_id, token_id, started_at, ended_at, duration_seconds, is_valid, invalid_reason
      )
      values (
        v_session.org_id,
        v_session.id,
        v_serving.id,
        v_serving.serving_started_at,
        v_now,
        v_duration,
        false,
        'interrupted'
      );
    end if;

    update public.queue_tokens
    set
      status = 'cancelled',
      finished_at = v_now
    where session_id = p_session_id
      and status = 'waiting';

    update public.queue_sessions
    set
      status = 'closed',
      closed_at = v_now,
      version = version + 1
    where id = p_session_id
    returning * into v_session;
  end if;

  insert into public.audit_logs (org_id, session_id, actor_id, action, idempotency_key, details)
  values (
    v_session.org_id,
    v_session.id,
    v_uid,
    'session.' || p_status,
    p_idempotency_key,
    pg_catalog.jsonb_build_object('status', v_session.status, 'version', v_session.version)
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session)
  );
end;
$$;

create or replace function public.get_public_token_status(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_code text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_code, '')));
  v_token public.queue_tokens%rowtype;
  v_session public.queue_sessions%rowtype;
  v_org public.organizations%rowtype;
  v_serving_number integer;
  v_serving_elapsed_seconds integer;
  v_people_ahead integer;
  v_sample_size integer;
  v_avg_service_seconds integer;
  v_service_stddev_seconds integer;
begin
  if v_code !~ '^[0-9a-f]{32}$' then
    return pg_catalog.jsonb_build_object('found', false);
  end if;

  select * into v_token
  from public.queue_tokens
  where public_code = v_code;

  if not found then
    return pg_catalog.jsonb_build_object('found', false);
  end if;

  select * into v_session
  from public.queue_sessions
  where id = v_token.session_id;

  if not found then
    return pg_catalog.jsonb_build_object('found', false);
  end if;

  if v_session.status = 'closed'
     and v_session.closed_at is not null
     and v_now > v_session.closed_at + interval '12 hours' then
    return pg_catalog.jsonb_build_object('found', false);
  end if;

  select * into v_org
  from public.organizations
  where id = v_token.org_id;

  if not found then
    return pg_catalog.jsonb_build_object('found', false);
  end if;

  if v_session.status = 'open' then
    select
      t.token_number,
      greatest(0, pg_catalog.floor(extract(epoch from (v_now - t.serving_started_at)))::integer)
    into v_serving_number, v_serving_elapsed_seconds
    from public.queue_tokens t
    where t.session_id = v_session.id
      and t.status = 'serving'
    limit 1;
  else
    v_serving_number := null;
    v_serving_elapsed_seconds := null;
  end if;

  if v_token.status = 'waiting' then
    select pg_catalog.count(*)::integer
    into v_people_ahead
    from public.queue_tokens t
    where t.session_id = v_session.id
      and t.status = 'waiting'
      and t.sort_seq < v_token.sort_seq;
  else
    v_people_ahead := 0;
  end if;

  with recent as (
    select se.duration_seconds::numeric as d
    from public.service_events se
    where se.org_id = v_org.id
      and se.is_valid = true
      and se.ended_at >= v_now - interval '30 days'
    order by se.ended_at desc
    limit 5
  ),
  stats as (
    select
      pg_catalog.count(*)::integer as n,
      pg_catalog.percentile_cont(0.5) within group (order by d)::numeric as med
    from recent
  ),
  trimmed as (
    select r.d
    from recent r
    cross join stats s
    where s.n < 4 or (r.d >= (s.med / 3.0) and r.d <= (s.med * 3.0))
  )
  select
    pg_catalog.count(*)::integer,
    coalesce(pg_catalog.round(pg_catalog.avg(d))::integer, null),
    coalesce(pg_catalog.round(pg_catalog.stddev_samp(d))::integer, 0)
  into v_sample_size, v_avg_service_seconds, v_service_stddev_seconds
  from trimmed;

  return pg_catalog.jsonb_build_object(
    'found', true,
    'org_name', v_org.name,
    'channel', v_session.public_channel,
    'session_status', v_session.status,
    'session_version', v_session.version,
    'token_number', v_token.token_number,
    'token_status', v_token.status,
    'serving_number', v_serving_number,
    'serving_elapsed_seconds', v_serving_elapsed_seconds,
    'people_ahead', v_people_ahead,
    'sample_size', coalesce(v_sample_size, 0),
    'avg_service_seconds', v_avg_service_seconds,
    'service_stddev_seconds', case when coalesce(v_sample_size, 0) >= 3 then coalesce(v_service_stddev_seconds, 0) else 0 end,
    'default_service_seconds', v_org.default_service_minutes * 60,
    'near_turn_threshold', v_org.near_turn_threshold,
    'server_time', v_now
  );
end;
$$;

revoke all on function public.advance_queue(uuid, text, bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.set_session_status(uuid, text, bigint, uuid) from public, anon, authenticated;
revoke all on function public.get_public_token_status(text) from public, anon, authenticated;

grant execute on function public.advance_queue(uuid, text, bigint, uuid, text) to authenticated;
grant execute on function public.set_session_status(uuid, text, bigint, uuid) to authenticated;
grant execute on function public.get_public_token_status(text) to anon, authenticated;

commit;
