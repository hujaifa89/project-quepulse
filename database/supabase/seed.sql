-- ============================================================================
-- DEV ONLY SEED SCRIPT — DO NOT RUN AGAINST STAGING OR PRODUCTION
-- QueuePulse Local Development Fixture (2 orgs, 3 users, 1 open session, tokens, service_events)
-- ============================================================================

do $$
declare
  -- Org 1: Dr. Karim's Chamber, Mirpur 10 (owner + receptionist, active open session)
  v_org1_id uuid := '22222222-2222-2222-2222-222222222221';
  v_org1_owner_id uuid := '11111111-1111-1111-1111-111111111111';
  v_org1_rec_id uuid := '11111111-1111-1111-1111-111111111112';
  v_session1_id uuid := '33333333-3333-3333-3333-333333333331';

  -- Org 2: Dhanmondi Diagnostic Dental (idle second tenant for isolation testing)
  v_org2_id uuid := '22222222-2222-2222-2222-222222222222';
  v_org2_owner_id uuid := '11111111-1111-1111-1111-111111111113';

  -- Sample Tokens in Org 1 Open Session
  v_tok1_id uuid := '44444444-4444-4444-4444-444444444401';
  v_tok2_id uuid := '44444444-4444-4444-4444-444444444402';
  v_tok3_id uuid := '44444444-4444-4444-4444-444444444403';
  v_tok4_id uuid := '44444444-4444-4444-4444-444444444404';
  v_tok5_id uuid := '44444444-4444-4444-4444-444444444405';
  v_tok6_id uuid := '44444444-4444-4444-4444-444444444406';

  v_now timestamptz := pg_catalog.now();
begin
  -- Hard safety guard: refuse non-local databases
  if pg_catalog.current_database() not in ('postgres', 'queuepulse_local') then
    raise exception 'DEV ONLY seed refused on database %', pg_catalog.current_database();
  end if;

  -- Local-only synthetic Auth users (on_auth_user_created populates public.profiles)
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values
    (
      v_org1_owner_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'owner@karimchamber.local',
      '$2a$10$7EqJtq98hPqEX7fNZaFWoO5rN9Q5xV6q4Z8mK1rK7tW9B8xQ4Y1iW',
      v_now,
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Dr. M. Karim"}'::jsonb,
      v_now - interval '2 days',
      v_now - interval '2 days'
    ),
    (
      v_org1_rec_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'receptionist@karimchamber.local',
      '$2a$10$7EqJtq98hPqEX7fNZaFWoO5rN9Q5xV6q4Z8mK1rK7tW9B8xQ4Y1iW',
      v_now,
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Rafi Ahmed"}'::jsonb,
      v_now - interval '2 days',
      v_now - interval '2 days'
    ),
    (
      v_org2_owner_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'owner@dhanmondidental.local',
      '$2a$10$7EqJtq98hPqEX7fNZaFWoO5rN9Q5xV6q4Z8mK1rK7tW9B8xQ4Y1iW',
      v_now,
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Dr. Nusrat Jahan"}'::jsonb,
      v_now - interval '1 day',
      v_now - interval '1 day'
    )
  on conflict (id) do nothing;

  -- Ensure profiles exist even if trigger was disabled during bulk restore
  insert into public.profiles (id, full_name, is_platform_admin)
  values
    (v_org1_owner_id, 'Dr. M. Karim', false),
    (v_org1_rec_id, 'Rafi Ahmed', false),
    (v_org2_owner_id, 'Dr. Nusrat Jahan', false)
  on conflict (id) do nothing;

  -- 2 Organizations
  insert into public.organizations (
    id, name, timezone, default_service_minutes, near_turn_threshold, created_by
  )
  values
    (v_org1_id, 'Dr. Karim''s Chamber, Mirpur 10', 'Asia/Dhaka', 7, 3, v_org1_owner_id),
    (v_org2_id, 'Dhanmondi Diagnostic Dental', 'Asia/Dhaka', 10, 3, v_org2_owner_id)
  on conflict (id) do nothing;

  -- Memberships (Org 1: owner + receptionist, Org 2: owner)
  insert into public.organization_members (org_id, user_id, role)
  values
    (v_org1_id, v_org1_owner_id, 'owner'),
    (v_org1_id, v_org1_rec_id, 'receptionist'),
    (v_org2_id, v_org2_owner_id, 'owner')
  on conflict (org_id, user_id) do nothing;

  -- 1 Open Session in Org 1
  insert into public.queue_sessions (
    id, org_id, name, session_date, status, version, last_token_number, last_seq, public_channel, created_by
  )
  values (
    v_session1_id,
    v_org1_id,
    'Evening Chamber',
    (v_now at time zone 'Asia/Dhaka')::date,
    'open',
    12,
    6,
    6,
    '11112222333344445555666677778888',
    v_org1_owner_id
  )
  on conflict (id) do nothing;

  -- Sample Tokens (3 completed, 1 skipped, 1 serving, 1 waiting)
  insert into public.queue_tokens (
    id, org_id, session_id, token_number, sort_seq, public_code, label,
    status, interrupted, serving_started_at, finished_at, skipped_reason, created_by
  )
  values
    (
      v_tok1_id, v_org1_id, v_session1_id, 1, 1, 'aaaa0000000000000000000000000001', 'Patient 1',
      'completed', false, v_now - interval '35 minutes', v_now - interval '29 minutes', null, v_org1_rec_id
    ),
    (
      v_tok2_id, v_org1_id, v_session1_id, 2, 2, 'aaaa0000000000000000000000000002', 'Patient 2',
      'completed', false, v_now - interval '28 minutes', v_now - interval '21 minutes', null, v_org1_rec_id
    ),
    (
      v_tok3_id, v_org1_id, v_session1_id, 3, 3, 'aaaa0000000000000000000000000003', 'Patient 3',
      'completed', false, v_now - interval '20 minutes', v_now - interval '12 minutes', null, v_org1_rec_id
    ),
    (
      v_tok4_id, v_org1_id, v_session1_id, 4, 4, 'aaaa0000000000000000000000000004', 'Patient 4',
      'skipped', false, v_now - interval '11 minutes', v_now - interval '10 minutes', 'No response', v_org1_rec_id
    ),
    (
      v_tok5_id, v_org1_id, v_session1_id, 5, 5, 'aaaa0000000000000000000000000005', 'Patient 5',
      'serving', false, v_now - interval '3 minutes', null, null, v_org1_rec_id
    ),
    (
      v_tok6_id, v_org1_id, v_session1_id, 6, 6, 'aaaa0000000000000000000000000006', 'Patient 6',
      'waiting', false, null, null, null, v_org1_rec_id
    )
  on conflict (id) do nothing;

  -- Sample Valid Service Events (N = 3 -> activates history estimate path)
  insert into public.service_events (
    org_id, session_id, token_id, started_at, ended_at, duration_seconds, is_valid, invalid_reason
  )
  values
    (v_org1_id, v_session1_id, v_tok1_id, v_now - interval '35 minutes', v_now - interval '29 minutes', 360, true, null),
    (v_org1_id, v_session1_id, v_tok2_id, v_now - interval '28 minutes', v_now - interval '21 minutes', 420, true, null),
    (v_org1_id, v_session1_id, v_tok3_id, v_now - interval '20 minutes', v_now - interval '12 minutes', 480, true, null)
  on conflict (token_id) do nothing;
end;
$$;
