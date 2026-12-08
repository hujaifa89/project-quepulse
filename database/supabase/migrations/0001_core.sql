-- QueuePulse Core Migration (0001_core.sql)
-- Source of truth: docs/ERD.md, docs/TRD.md, docs/SECURITY.md, docs/WAIT-TIME-ALGORITHM.md
-- Security invariants:
--   - RLS enabled on every public table
--   - Default privileges revoked from PUBLIC, anon, authenticated
--   - anon has ZERO table privileges and may EXECUTE only public.get_public_token_status(text)
--   - authenticated has SELECT-only table privileges (plus self-only UPDATE(full_name) on profiles)
--   - All queue mutations go through SECURITY DEFINER RPCs with SET search_path = ''

begin;

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (pg_catalog.char_length(pg_catalog.btrim(full_name)) between 1 and 120),
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default pg_catalog.now()
);

create table public.organizations (
  id uuid primary key default extensions.gen_random_uuid(),
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 2 and 120),
  timezone text not null default 'Asia/Dhaka' check (pg_catalog.char_length(pg_catalog.btrim(timezone)) between 1 and 64),
  default_service_minutes integer not null default 7 check (default_service_minutes between 1 and 120),
  near_turn_threshold integer not null default 3 check (near_turn_threshold between 1 and 20),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default pg_catalog.now()
);

create table public.organization_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'receptionist')),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (org_id, user_id)
);

create table public.queue_sessions (
  id uuid primary key default extensions.gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 120),
  session_date date not null,
  status text not null default 'open' check (status in ('open', 'paused', 'closed')),
  version bigint not null default 1 check (version >= 1),
  last_token_number integer not null default 0 check (last_token_number >= 0),
  last_seq integer not null default 0 check (last_seq >= 0),
  public_channel text not null unique default pg_catalog.replace(extensions.gen_random_uuid()::text, '-', ''),
  paused_at timestamptz,
  closed_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default pg_catalog.now(),
  check ((status <> 'closed') or (closed_at is not null))
);

create table public.queue_tokens (
  id uuid primary key default extensions.gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  session_id uuid not null references public.queue_sessions (id) on delete cascade,
  token_number integer not null check (token_number >= 1),
  sort_seq integer not null check (sort_seq >= 1),
  public_code text not null unique default pg_catalog.replace(extensions.gen_random_uuid()::text, '-', ''),
  label text check (label is null or pg_catalog.char_length(label) <= 60),
  status text not null default 'waiting' check (status in ('waiting', 'serving', 'completed', 'skipped', 'cancelled')),
  interrupted boolean not null default false,
  serving_started_at timestamptz,
  finished_at timestamptz,
  skipped_reason text check (skipped_reason is null or pg_catalog.char_length(skipped_reason) <= 120),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default pg_catalog.now(),
  unique (session_id, token_number),
  unique (session_id, sort_seq),
  check (
    (status = 'waiting' and serving_started_at is null and finished_at is null)
    or (status = 'serving' and serving_started_at is not null and finished_at is null)
    or (status in ('completed', 'skipped') and serving_started_at is not null and finished_at is not null and finished_at >= serving_started_at)
    or (status = 'cancelled' and finished_at is not null)
  )
);

create table public.service_events (
  id uuid primary key default extensions.gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  session_id uuid not null references public.queue_sessions (id) on delete cascade,
  token_id uuid not null unique references public.queue_tokens (id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at >= started_at),
  duration_seconds integer not null check (duration_seconds >= 0),
  is_valid boolean not null,
  invalid_reason text,
  created_at timestamptz not null default pg_catalog.now(),
  check ((is_valid and invalid_reason is null) or (not is_valid and invalid_reason is not null))
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  session_id uuid references public.queue_sessions (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (pg_catalog.char_length(pg_catalog.btrim(action)) between 1 and 80),
  token_id uuid references public.queue_tokens (id) on delete set null,
  idempotency_key uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

create index idx_organization_members_user_id
  on public.organization_members (user_id);

-- ADR-006: at most one active (open or paused) session per organization
create unique index uq_queue_sessions_active_org
  on public.queue_sessions (org_id)
  where status in ('open', 'paused');

create index idx_queue_sessions_org_date
  on public.queue_sessions (org_id, session_date desc);

-- At most one currently serving token per session
create unique index uq_queue_tokens_serving_session
  on public.queue_tokens (session_id)
  where status = 'serving';

create index idx_queue_tokens_session_status_seq
  on public.queue_tokens (session_id, status, sort_seq);

create index idx_service_events_org_valid_ended
  on public.service_events (org_id, ended_at desc)
  where is_valid = true;

create unique index uq_audit_logs_session_idempotency
  on public.audit_logs (session_id, idempotency_key)
  where session_id is not null and idempotency_key is not null;

create unique index uq_audit_logs_org_action_idempotency
  on public.audit_logs (org_id, action, idempotency_key)
  where idempotency_key is not null;

create index idx_audit_logs_org_created
  on public.audit_logs (org_id, created_at desc);

-- ============================================================================
-- 3. PRIVATE MEMBERSHIP & TRIGGER HELPERS
-- ============================================================================

create or replace function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function private.is_org_owner(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
  );
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'full_name', pg_catalog.split_part(coalesce(new.email, 'Staff'), '@', 1), 'Staff'));
  if pg_catalog.char_length(v_name) = 0 then
    v_name := 'Staff';
  end if;
  v_name := pg_catalog.left(v_name, 120);

  insert into public.profiles (id, full_name)
  values (new.id, v_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.notify_queue_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Best-effort broadcast signal {v: version} on q:<public_channel>.
  -- Never fails or rolls back the queue transaction if realtime.send is unavailable.
  if pg_catalog.to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      perform realtime.send(
        pg_catalog.jsonb_build_object('v', new.version),
        'queue_changed',
        'q:' || new.public_channel,
        false
      );
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_queue_changed on public.queue_sessions;
create trigger trg_queue_changed
  after insert or update of version on public.queue_sessions
  for each row execute function private.notify_queue_changed();

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.queue_sessions enable row level security;
alter table public.queue_tokens enable row level security;
alter table public.service_events enable row level security;
alter table public.audit_logs enable row level security;

-- profiles: self read and self update (column grant restricts update to full_name)
create policy profiles_select_self
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy profiles_update_self
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- organizations: members read; owners update 4 settings columns (via column grant)
create policy organizations_select_member
  on public.organizations for select
  to authenticated
  using (private.is_org_member(id));

create policy organizations_update_owner
  on public.organizations for update
  to authenticated
  using (private.is_org_owner(id))
  with check (private.is_org_owner(id));

-- organization_members: members read
create policy organization_members_select_member
  on public.organization_members for select
  to authenticated
  using (private.is_org_member(org_id));

-- queue_sessions, queue_tokens, service_events: members read only
create policy queue_sessions_select_member
  on public.queue_sessions for select
  to authenticated
  using (private.is_org_member(org_id));

create policy queue_tokens_select_member
  on public.queue_tokens for select
  to authenticated
  using (private.is_org_member(org_id));

create policy service_events_select_member
  on public.service_events for select
  to authenticated
  using (private.is_org_member(org_id));

-- audit_logs: owners read only
create policy audit_logs_select_owner
  on public.audit_logs for select
  to authenticated
  using (private.is_org_owner(org_id));

-- ============================================================================
-- 5. PRIVILEGE HARDENING
-- ============================================================================

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all routines in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

-- authenticated: SELECT only on tenant tables, plus strictly scoped column UPDATEs
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select on public.organizations to authenticated;
grant update (name, timezone, default_service_minutes, near_turn_threshold) on public.organizations to authenticated;

grant select on public.organization_members to authenticated;
grant select on public.queue_sessions to authenticated;
grant select on public.queue_tokens to authenticated;
grant select on public.service_events to authenticated;
grant select on public.audit_logs to authenticated;

-- ============================================================================
-- 6. SECURITY DEFINER RPC FUNCTIONS
-- ============================================================================

create or replace function private.session_snapshot(p_session public.queue_sessions)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', p_session.id,
    'org_id', p_session.org_id,
    'name', p_session.name,
    'session_date', p_session.session_date,
    'status', p_session.status,
    'version', p_session.version,
    'last_token_number', p_session.last_token_number,
    'last_seq', p_session.last_seq,
    'public_channel', p_session.public_channel,
    'paused_at', p_session.paused_at,
    'closed_at', p_session.closed_at,
    'created_at', p_session.created_at
  );
$$;

create or replace function private.token_snapshot(p_token public.queue_tokens)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', p_token.id,
    'org_id', p_token.org_id,
    'session_id', p_token.session_id,
    'token_number', p_token.token_number,
    'sort_seq', p_token.sort_seq,
    'public_code', p_token.public_code,
    'label', p_token.label,
    'status', p_token.status,
    'interrupted', p_token.interrupted,
    'serving_started_at', p_token.serving_started_at,
    'finished_at', p_token.finished_at,
    'skipped_reason', p_token.skipped_reason,
    'created_at', p_token.created_at
  );
$$;

-- 6.1 create_organization
create or replace function public.create_organization(
  p_name text,
  p_timezone text default 'Asia/Dhaka',
  p_default_service_minutes integer default 7,
  p_near_turn_threshold integer default 3
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_tz text := pg_catalog.btrim(coalesce(p_timezone, 'Asia/Dhaka'));
  v_org public.organizations%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if pg_catalog.char_length(v_name) < 2 or pg_catalog.char_length(v_name) > 120 then
    raise exception 'VALIDATION';
  end if;

  if p_default_service_minutes is null or p_default_service_minutes < 1 or p_default_service_minutes > 120 then
    raise exception 'VALIDATION';
  end if;

  if p_near_turn_threshold is null or p_near_turn_threshold < 1 or p_near_turn_threshold > 20 then
    raise exception 'VALIDATION';
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    raise exception 'VALIDATION';
  end if;

  -- Ensure profile exists even if auth hook was bypassed in test environments
  insert into public.profiles (id, full_name)
  values (v_uid, 'Staff')
  on conflict (id) do nothing;

  insert into public.organizations (
    name, timezone, default_service_minutes, near_turn_threshold, created_by
  )
  values (
    v_name, v_tz, p_default_service_minutes, p_near_turn_threshold, v_uid
  )
  returning * into v_org;

  insert into public.organization_members (org_id, user_id, role)
  values (v_org.id, v_uid, 'owner');

  insert into public.audit_logs (org_id, actor_id, action, details)
  values (
    v_org.id,
    v_uid,
    'org.create',
    pg_catalog.jsonb_build_object('name', v_org.name, 'timezone', v_org.timezone)
  );

  return pg_catalog.jsonb_build_object(
    'id', v_org.id,
    'name', v_org.name,
    'timezone', v_org.timezone,
    'default_service_minutes', v_org.default_service_minutes,
    'near_turn_threshold', v_org.near_turn_threshold,
    'role', 'owner',
    'created_at', v_org.created_at
  );
end;
$$;

-- 6.2 open_session
create or replace function public.open_session(
  p_org_id uuid,
  p_name text,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_org public.organizations%rowtype;
  v_existing_audit public.audit_logs%rowtype;
  v_session public.queue_sessions%rowtype;
  v_session_date date;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_org_id is null or pg_catalog.char_length(v_name) < 1 or pg_catalog.char_length(v_name) > 120 then
    raise exception 'VALIDATION';
  end if;

  if not private.is_org_member(p_org_id) then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_org
  from public.organizations
  where id = p_org_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing_audit
    from public.audit_logs
    where org_id = p_org_id
      and action = 'session.open'
      and idempotency_key = p_idempotency_key;

    if found then
      select * into v_session
      from public.queue_sessions
      where id = v_existing_audit.session_id;

      return pg_catalog.jsonb_build_object(
        'replayed', true,
        'session', private.session_snapshot(v_session)
      );
    end if;
  end if;

  if exists (
    select 1
    from public.queue_sessions
    where org_id = p_org_id
      and status in ('open', 'paused')
  ) then
    raise exception 'SESSION_ALREADY_ACTIVE';
  end if;

  v_session_date := (pg_catalog.now() at time zone v_org.timezone)::date;

  insert into public.queue_sessions (
    org_id, name, session_date, status, version, last_token_number, last_seq, created_by
  )
  values (
    p_org_id, v_name, v_session_date, 'open', 1, 0, 0, v_uid
  )
  returning * into v_session;

  insert into public.audit_logs (org_id, session_id, actor_id, action, idempotency_key, details)
  values (
    p_org_id,
    v_session.id,
    v_uid,
    'session.open',
    p_idempotency_key,
    pg_catalog.jsonb_build_object('name', v_session.name, 'session_date', v_session.session_date)
  );

  return pg_catalog.jsonb_build_object(
    'replayed', false,
    'session', private.session_snapshot(v_session)
  );
end;
$$;

-- 6.3 issue_token
create or replace function public.issue_token(
  p_session_id uuid,
  p_label text default null,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_label text := nullif(pg_catalog.btrim(coalesce(p_label, '')), '');
  v_session public.queue_sessions%rowtype;
  v_existing_audit public.audit_logs%rowtype;
  v_token public.queue_tokens%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_session_id is null then
    raise exception 'VALIDATION';
  end if;

  if v_label is not null and pg_catalog.char_length(v_label) > 60 then
    raise exception 'VALIDATION';
  end if;

  select * into v_session
  from public.queue_sessions
  where id = p_session_id
  for update;

  if not found or not private.is_org_member(v_session.org_id) then
    raise exception 'NOT_FOUND';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing_audit
    from public.audit_logs
    where session_id = p_session_id
      and idempotency_key = p_idempotency_key;

    if found then
      if v_existing_audit.action <> 'token.issue' then
        raise exception 'VALIDATION';
      end if;

      select * into v_token
      from public.queue_tokens
      where id = v_existing_audit.token_id;

      return pg_catalog.jsonb_build_object(
        'replayed', true,
        'session', private.session_snapshot(v_session),
        'token', private.token_snapshot(v_token)
      );
    end if;
  end if;

  if v_session.status = 'closed' then
    raise exception 'SESSION_CLOSED';
  end if;

  update public.queue_sessions
  set
    last_token_number = last_token_number + 1,
    last_seq = last_seq + 1,
    version = version + 1
  where id = p_session_id
  returning * into v_session;

  insert into public.queue_tokens (
    org_id, session_id, token_number, sort_seq, label, status, created_by
  )
  values (
    v_session.org_id,
    v_session.id,
    v_session.last_token_number,
    v_session.last_seq,
    v_label,
    'waiting',
    v_uid
  )
  returning * into v_token;

  insert into public.audit_logs (org_id, session_id, actor_id, action, token_id, idempotency_key, details)
  values (
    v_session.org_id,
    v_session.id,
    v_uid,
    'token.issue',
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

-- 6.4 advance_queue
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

-- 6.5 set_session_status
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

-- 6.6 get_public_token_status (anon-callable minimal projection)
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

  -- Links expire 12 hours after session close (generic not-found, no oracle)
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

  -- Hide serving numbers when session is paused or closed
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

  -- Last <= 5 valid service events in the last 30 days, with N >= 4 median outlier trim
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

-- ============================================================================
-- 7. FUNCTION EXECUTE GRANTS
-- ============================================================================

revoke all on function public.create_organization(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.open_session(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.issue_token(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.advance_queue(uuid, text, bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.set_session_status(uuid, text, bigint, uuid) from public, anon, authenticated;
revoke all on function public.get_public_token_status(text) from public, anon, authenticated;

grant execute on function public.create_organization(text, text, integer, integer) to authenticated;
grant execute on function public.open_session(uuid, text, uuid) to authenticated;
grant execute on function public.issue_token(uuid, text, uuid) to authenticated;
grant execute on function public.advance_queue(uuid, text, bigint, uuid, text) to authenticated;
grant execute on function public.set_session_status(uuid, text, bigint, uuid) to authenticated;

-- anon executes ONLY get_public_token_status
grant execute on function public.get_public_token_status(text) to anon, authenticated;

commit;
