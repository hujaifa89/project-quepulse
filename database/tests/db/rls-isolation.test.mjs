import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLoopbackSupabaseUrl,
  assertLoopbackSupabaseUrlResolved,
  createSupabaseHttpClient,
  loadLocalSupabaseConfig,
  provisionTwoOrgFixture,
} from './local-supabase.mjs';

const PUBLIC_TABLES = [
  'profiles',
  'organizations',
  'organization_members',
  'queue_sessions',
  'queue_tokens',
  'service_events',
  'audit_logs',
];

const QUEUE_MUTATION_TABLES = [
  'organization_members',
  'queue_sessions',
  'queue_tokens',
  'service_events',
  'audit_logs',
];

function extractErrorText(res) {
  if (!res?.error) return '';
  if (typeof res.error === 'string') return res.error;
  return `${res.error.message ?? ''} ${res.error.details ?? ''} ${res.error.hint ?? ''} ${res.error.code ?? ''}`;
}

test('Loopback guard refuses remote URLs, private LAN IPs, and non-loopback DNS resolutions before any request', async () => {
  const rejectedUrls = [
    '',
    'not-a-url',
    'ftp://127.0.0.1:54321',
    'https://xyz.supabase.co',
    'https://api.queuepulse.app',
    'http://10.0.0.5:54321',
    'http://192.168.1.25:54321',
    'http://172.16.0.10:54321',
  ];

  for (const bad of rejectedUrls) {
    assert.throws(() => assertLoopbackSupabaseUrl(bad));
    await assert.rejects(() => assertLoopbackSupabaseUrlResolved(bad));
  }

  // Reject hostname if DNS resolves to a non-loopback IP
  await assert.rejects(
    () =>
      assertLoopbackSupabaseUrlResolved('http://localhost:54321', async () => [
        { address: '93.184.216.34', family: 4 },
      ]),
    /non-loopback/
  );

  // Prove zero fetch calls occur when SUPABASE_URL is remote
  let fetchCalled = false;
  await assert.rejects(
    () =>
      createSupabaseHttpClient(
        { url: 'https://remote-prod.supabase.co', apiKey: 'anon-key' },
        {
          fetchImpl: async () => {
            fetchCalled = true;
            throw new Error('fetch should never be called');
          },
        }
      ),
    /non-loopback/
  );
  assert.equal(fetchCalled, false);

  // Accept genuine loopback targets
  assert.equal(assertLoopbackSupabaseUrl('http://127.0.0.1:54321').hostname, '127.0.0.1');
  assert.equal(assertLoopbackSupabaseUrl('http://localhost:54321').hostname, 'localhost');
  assert.equal(assertLoopbackSupabaseUrl('http://[::1]:54321').hostname, '[::1]');

  const resolvedLocal = await assertLoopbackSupabaseUrlResolved(
    'http://localhost:54321',
    async () => [{ address: '127.0.0.1', family: 4 }]
  );
  assert.equal(resolvedLocal.hostname, 'localhost');
});

const localConfig = await loadLocalSupabaseConfig(process.env);
const skipLiveReason = localConfig
  ? false
  : 'Local Supabase env vars (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) not set; Docker/Supabase CLI unavailable in this sandbox';

test('DB-2 live tenant isolation, role boundaries, and no privilege escalation', { skip: skipLiveReason }, async (t) => {
  const fixture = await provisionTwoOrgFixture(localConfig);
  t.after(async () => {
    await fixture.cleanup();
  });

  const { adminClient, anonClient, orgA, orgB } = fixture;

  await t.test('User of Org A (owner & receptionist) cannot SELECT any row of Org B on every table', async () => {
    for (const actor of [orgA.owner, orgA.receptionist]) {
      const profileB = await actor.client.rest.select('profiles', `id=eq.${orgB.owner.id}`);
      assert.equal(profileB.ok, true);
      assert.deepEqual(profileB.data, []);

      const orgRow = await actor.client.rest.select('organizations', `id=eq.${orgB.org.id}`);
      assert.equal(orgRow.ok, true);
      assert.deepEqual(orgRow.data, []);

      for (const table of ['organization_members', 'queue_sessions', 'queue_tokens', 'service_events', 'audit_logs']) {
        const res = await actor.client.rest.select(table, `org_id=eq.${orgB.org.id}`);
        assert.equal(res.ok, true, `${table} select failed unexpectedly`);
        assert.deepEqual(res.data, [], `Cross-tenant leak on ${table}`);
      }
    }
  });

  await t.test('User of Org A cannot call any RPC against Org B (expects NOT_FOUND)', async () => {
    for (const actor of [orgA.owner, orgA.receptionist]) {
      const r1 = await actor.client.rpc('open_session', {
        p_org_id: orgB.org.id,
        p_name: 'Hijack Session',
        p_idempotency_key: crypto.randomUUID(),
      });
      assert.equal(r1.ok, false);
      assert.match(extractErrorText(r1), /NOT_FOUND/);

      const r2 = await actor.client.rpc('issue_token', {
        p_session_id: orgB.session.id,
        p_label: 'Hijack',
        p_idempotency_key: crypto.randomUUID(),
      });
      assert.equal(r2.ok, false);
      assert.match(extractErrorText(r2), /NOT_FOUND/);

      const r3 = await actor.client.rpc('advance_queue', {
        p_session_id: orgB.session.id,
        p_action: 'complete',
        p_expected_version: orgB.session.version,
        p_idempotency_key: crypto.randomUUID(),
      });
      assert.equal(r3.ok, false);
      assert.match(extractErrorText(r3), /NOT_FOUND/);

      const r4 = await actor.client.rpc('set_session_status', {
        p_session_id: orgB.session.id,
        p_status: 'paused',
        p_expected_version: orgB.session.version,
        p_idempotency_key: crypto.randomUUID(),
      });
      assert.equal(r4.ok, false);
      assert.match(extractErrorText(r4), /NOT_FOUND/);
    }
  });

  await t.test('Authenticated users cannot INSERT/UPDATE/DELETE queue tables directly', async () => {
    for (const actor of [orgA.owner, orgA.receptionist]) {
      for (const table of QUEUE_MUTATION_TABLES) {
        const ins = await actor.client.rest.insert(table, { org_id: orgA.org.id });
        assert.equal(ins.ok, false, `Expected direct INSERT denial on ${table}`);
        assert.equal(ins.status, 403);

        const upd = await actor.client.rest.update(table, `org_id=eq.${orgA.org.id}`, {});
        assert.equal(upd.ok, false, `Expected direct UPDATE denial on ${table}`);
        assert.equal(upd.status, 403);

        const del = await actor.client.rest.delete(table, `org_id=eq.${orgA.org.id}`);
        assert.equal(del.ok, false, `Expected direct DELETE denial on ${table}`);
        assert.equal(del.status, 403);
      }

      const insOrg = await actor.client.rest.insert('organizations', {
        name: 'Bypass Org',
        created_by: actor.id,
      });
      assert.equal(insOrg.ok, false);
      assert.equal(insOrg.status, 403);

      const delOrg = await actor.client.rest.delete('organizations', `id=eq.${orgA.org.id}`);
      assert.equal(delOrg.ok, false);
      assert.equal(delOrg.status, 403);

      const updCreatedBy = await actor.client.rest.update('organizations', `id=eq.${orgA.org.id}`, {
        created_by: orgB.owner.id,
      });
      assert.equal(updCreatedBy.ok, false);
      assert.equal(updCreatedBy.status, 403);

      const insProfile = await actor.client.rest.insert('profiles', {
        id: crypto.randomUUID(),
        full_name: 'Fake Profile',
      });
      assert.equal(insProfile.ok, false);
      assert.equal(insProfile.status, 403);

      const delProfile = await actor.client.rest.delete('profiles', `id=eq.${actor.id}`);
      assert.equal(delProfile.ok, false);
      assert.equal(delProfile.status, 403);
    }
  });

  await t.test('No user can set profiles.is_platform_admin via direct UPDATE', async () => {
    for (const actor of [orgA.owner, orgA.receptionist]) {
      const esc = await actor.client.rest.update('profiles', `id=eq.${actor.id}`, {
        is_platform_admin: true,
      });
      assert.equal(esc.ok, false);
      assert.equal(esc.status, 403);

      const check = await adminClient.rest.select('profiles', `id=eq.${actor.id}&select=is_platform_admin`);
      assert.equal(check.ok, true);
      assert.equal(check.data[0].is_platform_admin, false);
    }

    // Legitimate self full_name update remains permitted
    const okUpd = await orgA.owner.client.rest.update('profiles', `id=eq.${orgA.owner.id}`, {
      full_name: 'Updated Owner Name',
    });
    assert.equal(okUpd.ok, true);
    assert.equal(okUpd.data[0].full_name, 'Updated Owner Name');
  });

  await t.test('Receptionist cannot read audit_logs or update organizations', async () => {
    const recAudit = await orgA.receptionist.client.rest.select('audit_logs', `org_id=eq.${orgA.org.id}`);
    assert.equal(recAudit.ok, true);
    assert.deepEqual(recAudit.data, []);

    const ownerAudit = await orgA.owner.client.rest.select('audit_logs', `org_id=eq.${orgA.org.id}`);
    assert.equal(ownerAudit.ok, true);
    assert.ok(ownerAudit.data.length >= 1, 'Owner should see own org audit_logs');

    const originalName = orgA.org.name;
    const recOrgUpd = await orgA.receptionist.client.rest.update(
      'organizations',
      `id=eq.${orgA.org.id}`,
      { name: 'Tampered By Receptionist' }
    );
    // RLS USING(is_org_owner) filters out row -> 0 rows updated
    assert.deepEqual(recOrgUpd.data ?? [], []);

    const verifyOrg = await adminClient.rest.select('organizations', `id=eq.${orgA.org.id}&select=name`);
    assert.equal(verifyOrg.data[0].name, originalName);

    // Owner can update allowed settings column
    const ownerOrgUpd = await orgA.owner.client.rest.update(
      'organizations',
      `id=eq.${orgA.org.id}`,
      { near_turn_threshold: 4 }
    );
    assert.equal(ownerOrgUpd.ok, true);
    assert.equal(ownerOrgUpd.data[0].near_turn_threshold, 4);
  });

  await t.test('Anon cannot select any table and can execute ONLY get_public_token_status', async () => {
    for (const table of PUBLIC_TABLES) {
      const res = await anonClient.rest.select(table, 'select=*');
      assert.equal(res.ok, false, `anon SELECT on ${table} must be denied`);
      assert.ok(res.status === 401 || res.status === 403);
    }

    const blockedRpcs = [
      ['create_organization', { p_name: 'Anon Org' }],
      ['open_session', { p_org_id: orgA.org.id, p_name: 'Anon Session' }],
      ['issue_token', { p_session_id: orgA.session.id }],
      ['advance_queue', { p_session_id: orgA.session.id, p_action: 'complete', p_expected_version: orgA.session.version, p_idempotency_key: crypto.randomUUID() }],
      ['set_session_status', { p_session_id: orgA.session.id, p_status: 'paused', p_expected_version: orgA.session.version, p_idempotency_key: crypto.randomUUID() }],
    ];

    for (const [fnName, params] of blockedRpcs) {
      const res = await anonClient.rpc(fnName, params);
      assert.equal(res.ok, false, `anon must not be able to execute ${fnName}`);
      assert.ok(res.status === 401 || res.status === 403);
    }

    const pub = await anonClient.rpc('get_public_token_status', {
      p_code: orgA.servingToken.public_code,
    });
    assert.equal(pub.ok, true);
    assert.equal(pub.data.found, true);
    assert.equal(pub.data.token_number, orgA.servingToken.token_number);
  });
});
