-- QueuePulse Migration 0002: Supabase Performance & Advisor Fixes
-- Adds indexes for cascading foreign keys and wraps auth.uid() in (select auth.uid())
-- to eliminate auth_rls_initplan per-row re-evaluation warnings.

begin;

-- 1. Resolve auth_rls_initplan on private helpers and profiles policies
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
      and m.user_id = (select auth.uid())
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
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- 2. Foreign-key covering indexes for cascading deletes and joins (unindexed_foreign_keys advisor)
create index if not exists idx_queue_tokens_org_id
  on public.queue_tokens (org_id);

create index if not exists idx_service_events_session_id
  on public.service_events (session_id);

create index if not exists idx_audit_logs_session_id
  on public.audit_logs (session_id)
  where session_id is not null;

create index if not exists idx_audit_logs_token_id
  on public.audit_logs (token_id)
  where token_id is not null;

commit;
