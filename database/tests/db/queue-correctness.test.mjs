import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createSupabaseHttpClient,
  loadLocalSupabaseConfig,
} from './local-supabase.mjs';

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'database/supabase/migrations/0001_core.sql'
);

function extractErrorText(res) {
  if (!res?.error) return '';
  if (typeof res.error === 'string') return res.error;
  return `${res.error.message ?? ''} ${res.error.details ?? ''} ${res.error.hint ?? ''} ${res.error.code ?? ''}`;
}

test('DB-3 static invariants: row locks, unique active session/serving constraints, replay shape, and service_event thresholds', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8').replace(/--.*$/gm, '');

  // Partial unique indexes for 1 active session per org and 1 serving token per session
  assert.match(sql, /create unique index uq_queue_sessions_active_org[\s\S]*where status in \('open', 'paused'\)/i);
  assert.match(sql, /create unique index uq_queue_tokens_serving_session[\s\S]*where status = 'serving'/i);
  assert.match(sql, /unique \(session_id, token_number\)/i);

  // Explicit FOR UPDATE locks inside every queue/session mutation RPC
  for (const fn of ['open_session', 'issue_token', 'advance_queue', 'set_session_status']) {
    const match = sql.match(
      new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`, 'i')
    );
    assert.ok(match, `Missing function ${fn}`);
    assert.match(match[0], /\bfor update\b/i, `${fn} must acquire row lock FOR UPDATE`);
  }

  // advance_queue replay and fresh branches return identical top-level keys
  const advMatch = sql.match(
    /create or replace function public\.advance_queue[\s\S]*?\$\$;/i
  );
  assert.ok(advMatch);
  const returns = [...advMatch[0].matchAll(/return pg_catalog\.jsonb_build_object\(([\s\S]*?)\);/gi)];
  assert.equal(returns.length, 2, 'Expected replay and fresh return blocks in advance_queue');
  const extractKeys = (block) =>
    [...new Set([...block.matchAll(/^\s*'([a-z_]+)'\s*,/gm)].map((m) => m[1]))].sort();
  const keys0 = extractKeys(returns[0][1]);
  const keys1 = extractKeys(returns[1][1]);
  assert.deepEqual(keys0, ['finished_token_id', 'replayed', 'serving_token', 'session']);
  assert.deepEqual(keys0, keys1);

  // service_events duration validity bounds (30s..5400s) and interrupted handling
  assert.match(advMatch[0], /v_duration < 30[\s\S]*?'too_short'/i);
  assert.match(advMatch[0], /v_duration > 5400[\s\S]*?'too_long'/i);
  assert.match(advMatch[0], /v_serving\.interrupted[\s\S]*?'interrupted'/i);
});

const localConfig = await loadLocalSupabaseConfig(process.env);
const skipLiveReason = localConfig
  ? false
  : 'Local Supabase env vars (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) not set; Docker/Supabase CLI unavailable in this sandbox';

test('DB-3 live queue function correctness, state machine, idempotency, and concurrency', { skip: skipLiveReason }, async (t) => {
  const adminClient = await createSupabaseHttpClient({
    url: localConfig.url,
    apiKey: localConfig.serviceRoleKey,
  });
  const anonClient = await createSupabaseHttpClient({
    url: localConfig.url,
    apiKey: localConfig.anonKey,
  });

  const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const password = `QpDb3!${runId}Aa1`;
  const createdUserIds = [];
  const createdOrgIds = [];

  async function createStaffUser(label) {
    const email = `db3.${label}.${runId}@example.test`;
    const created = await adminClient.auth.adminCreateUser({
      email,
      password,
      fullName: `DB3 ${label}`,
    });
    assert.equal(created.ok, true, `adminCreateUser failed for ${label}`);
    const userId = created.data.id;
    createdUserIds.push(userId);

    const signedIn = await anonClient.auth.signInWithPassword({ email, password });
    assert.equal(signedIn.ok, true, `signInWithPassword failed for ${label}`);

    const client = await createSupabaseHttpClient({
      url: localConfig.url,
      apiKey: localConfig.anonKey,
      accessToken: signedIn.data.access_token,
    });
    return { id: userId, client };
  }

  t.after(async () => {
    for (const orgId of createdOrgIds) {
      await adminClient.rest.delete('organizations', `id=eq.${orgId}`).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await adminClient.auth.adminDeleteUser(userId).catch(() => {});
    }
  });

  const owner = await createStaffUser('owner');
  const receptionist = await createStaffUser('rec');

  const orgRes = await owner.client.rpc('create_organization', {
    p_name: `DB3 Clinic ${runId}`,
    p_timezone: 'Asia/Dhaka',
    p_default_service_minutes: 7,
    p_near_turn_threshold: 3,
  });
  assert.equal(orgRes.ok, true);
  const org = orgRes.data;
  createdOrgIds.push(org.id);

  const memRes = await adminClient.rest.insert('organization_members', {
    org_id: org.id,
    user_id: receptionist.id,
    role: 'receptionist',
  });
  assert.equal(memRes.ok, true);

  async function openFreshSession(name) {
    const res = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: name,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(res.ok, true, `open_session failed: ${extractErrorText(res)}`);
    return res.data.session;
  }

  async function closeSession(session) {
    const cur = await adminClient.rest.select('queue_sessions', `id=eq.${session.id}&select=*`);
    const latest = cur.data[0];
    if (latest.status === 'closed') return latest;
    const closed = await owner.client.rpc('set_session_status', {
      p_session_id: latest.id,
      p_status: 'closed',
      p_expected_version: latest.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(closed.ok, true, `closeSession failed: ${extractErrorText(closed)}`);
    return closed.data.session;
  }

  await t.test('INT-01: Constraints reject duplicate token_number, two serving tokens, and invalid status/timestamp combos', async () => {
    const session = await openFreshSession('Constraint Check');

    const t1 = await owner.client.rpc('issue_token', {
      p_session_id: session.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(t1.ok, true);

    // Duplicate token_number in same session
    const dupNum = await adminClient.rest.insert('queue_tokens', {
      org_id: org.id,
      session_id: session.id,
      token_number: 1,
      sort_seq: 99,
      status: 'waiting',
      created_by: owner.id,
    });
    assert.equal(dupNum.ok, false);

    // Put token #1 into serving, then try inserting a second serving token directly
    const adv = await owner.client.rpc('advance_queue', {
      p_session_id: session.id,
      p_action: 'complete',
      p_expected_version: t1.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(adv.ok, true);

    const twoServing = await adminClient.rest.insert('queue_tokens', {
      org_id: org.id,
      session_id: session.id,
      token_number: 99,
      sort_seq: 99,
      status: 'serving',
      serving_started_at: new Date().toISOString(),
      created_by: owner.id,
    });
    assert.equal(twoServing.ok, false);

    // Bad status / timestamp combinations
    const badCases = [
      { status: 'waiting', serving_started_at: new Date().toISOString() },
      { status: 'serving', serving_started_at: null },
      { status: 'serving', serving_started_at: new Date().toISOString(), finished_at: new Date().toISOString() },
      {
        status: 'completed',
        serving_started_at: '2026-01-01T10:05:00.000Z',
        finished_at: '2026-01-01T10:00:00.000Z',
      },
      { status: 'cancelled', finished_at: null },
      { status: 'bogus_status' },
    ];
    for (let idx = 0; idx < badCases.length; idx += 1) {
      const bad = await adminClient.rest.insert('queue_tokens', {
        org_id: org.id,
        session_id: session.id,
        token_number: 100 + idx,
        sort_seq: 100 + idx,
        created_by: owner.id,
        ...badCases[idx],
      });
      assert.equal(bad.ok, false, `Expected constraint rejection for case ${idx}`);
    }

    await closeSession(session);
  });

  await t.test('INT-02: Only one active (open or paused) session per org', async () => {
    const s1 = await openFreshSession('Session 1');

    const secondWhileOpen = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: 'Session 2',
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(secondWhileOpen.ok, false);
    assert.match(extractErrorText(secondWhileOpen), /SESSION_ALREADY_ACTIVE/);

    const paused = await owner.client.rpc('set_session_status', {
      p_session_id: s1.id,
      p_status: 'paused',
      p_expected_version: s1.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(paused.ok, true);

    const secondWhilePaused = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: 'Session 2b',
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(secondWhilePaused.ok, false);
    assert.match(extractErrorText(secondWhilePaused), /SESSION_ALREADY_ACTIVE/);

    await closeSession(paused.data.session);

    const s2 = await openFreshSession('Session After Close');
    assert.equal(s2.status, 'open');
    await closeSession(s2);
  });

  await t.test('INT-03: 20 parallel issue_token across separate clients (20 iterations) -> 1..20 unique, no gaps', async () => {
    for (let iter = 0; iter < 20; iter += 1) {
      const session = await openFreshSession(`Parallel Issue Iter ${iter}`);
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => {
          const actor = i % 2 === 0 ? owner.client : receptionist.client;
          return actor.rpc('issue_token', {
            p_session_id: session.id,
            p_label: `P${i + 1}`,
            p_idempotency_key: crypto.randomUUID(),
          });
        })
      );

      for (const r of results) {
        assert.equal(r.ok, true, `issue_token failed in iter ${iter}: ${extractErrorText(r)}`);
      }
      const nums = results.map((r) => r.data.token.token_number).sort((a, b) => a - b);
      const seqs = results.map((r) => r.data.token.sort_seq).sort((a, b) => a - b);
      const expected = Array.from({ length: 20 }, (_, i) => i + 1);
      assert.deepEqual(nums, expected, `Gaps or duplicates in token_number on iter ${iter}`);
      assert.deepEqual(seqs, expected, `Gaps or duplicates in sort_seq on iter ${iter}`);

      await closeSession(session);
    }
  });

  await t.test('INT-04 & INT-07: Same idempotency key twice produces one effect and replayed: true', async () => {
    const openKey = crypto.randomUUID();
    const o1 = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: 'Idempotent Session',
      p_idempotency_key: openKey,
    });
    const o2 = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: 'Idempotent Session',
      p_idempotency_key: openKey,
    });
    assert.equal(o1.ok, true);
    assert.equal(o2.ok, true);
    assert.equal(o1.data.replayed, false);
    assert.equal(o2.data.replayed, true);
    assert.equal(o2.data.session.id, o1.data.session.id);

    const issueKey = crypto.randomUUID();
    const i1 = await receptionist.client.rpc('issue_token', {
      p_session_id: o1.data.session.id,
      p_label: 'First',
      p_idempotency_key: issueKey,
    });
    const i2 = await receptionist.client.rpc('issue_token', {
      p_session_id: o1.data.session.id,
      p_label: 'First',
      p_idempotency_key: issueKey,
    });
    assert.equal(i1.data.replayed, false);
    assert.equal(i2.data.replayed, true);
    assert.equal(i2.data.token.id, i1.data.token.id);
    assert.equal(i2.data.token.token_number, 1);
    assert.equal(i2.data.session.last_token_number, 1);

    const advKey = crypto.randomUUID();
    const vBeforeAdv = i1.data.session.version;
    const a1 = await owner.client.rpc('advance_queue', {
      p_session_id: o1.data.session.id,
      p_action: 'complete',
      p_expected_version: vBeforeAdv,
      p_idempotency_key: advKey,
    });
    const a2 = await owner.client.rpc('advance_queue', {
      p_session_id: o1.data.session.id,
      p_action: 'complete',
      p_expected_version: vBeforeAdv,
      p_idempotency_key: advKey,
    });
    assert.equal(a1.ok, true);
    assert.equal(a2.ok, true);
    assert.equal(a1.data.replayed, false);
    assert.equal(a2.data.replayed, true);
    assert.equal(a2.data.session.version, a1.data.session.version);
    assert.equal(a2.data.serving_token.id, a1.data.serving_token.id);
    assert.equal(a2.data.finished_token_id, a1.data.finished_token_id);

    const pauseKey = crypto.randomUUID();
    const p1 = await owner.client.rpc('set_session_status', {
      p_session_id: o1.data.session.id,
      p_status: 'paused',
      p_expected_version: a1.data.session.version,
      p_idempotency_key: pauseKey,
    });
    const p2 = await owner.client.rpc('set_session_status', {
      p_session_id: o1.data.session.id,
      p_status: 'paused',
      p_expected_version: a1.data.session.version,
      p_idempotency_key: pauseKey,
    });
    assert.equal(p1.data.replayed, false);
    assert.equal(p2.data.replayed, true);
    assert.equal(p2.data.session.version, p1.data.session.version);

    await closeSession(p1.data.session);
  });

  await t.test('INT-06 & INT-09: Empty queue, skip without serving, paused and closed rejections', async () => {
    const s = await openFreshSession('Edge Cases');

    const emptyComplete = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: s.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(emptyComplete.ok, false);
    assert.match(extractErrorText(emptyComplete), /NO_WAITING_TOKEN/);

    const emptySkip = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'skip',
      p_expected_version: s.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(emptySkip.ok, false);
    assert.match(extractErrorText(emptySkip), /NOTHING_TO_SKIP/);

    const tok = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(tok.ok, true);

    // Waiting exists, none serving -> skip fails with NOTHING_TO_SKIP
    const skipWhileOnlyWaiting = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'skip',
      p_expected_version: tok.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(skipWhileOnlyWaiting.ok, false);
    assert.match(extractErrorText(skipWhileOnlyWaiting), /NOTHING_TO_SKIP/);

    // Pause session -> advance_queue rejected with SESSION_PAUSED
    const paused = await owner.client.rpc('set_session_status', {
      p_session_id: s.id,
      p_status: 'paused',
      p_expected_version: tok.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(paused.ok, true);

    for (const action of ['complete', 'skip']) {
      const advPaused = await owner.client.rpc('advance_queue', {
        p_session_id: s.id,
        p_action: action,
        p_expected_version: paused.data.session.version,
        p_idempotency_key: crypto.randomUUID(),
      });
      assert.equal(advPaused.ok, false);
      assert.match(extractErrorText(advPaused), /SESSION_PAUSED/);
    }

    // Close session -> issue_token & advance_queue rejected with SESSION_CLOSED; set_session_status -> INVALID_TRANSITION
    const closed = await closeSession(paused.data.session);

    const issueClosed = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(issueClosed.ok, false);
    assert.match(extractErrorText(issueClosed), /SESSION_CLOSED/);

    const advClosed = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: closed.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(advClosed.ok, false);
    assert.match(extractErrorText(advClosed), /SESSION_CLOSED/);

    const reopenClosed = await owner.client.rpc('set_session_status', {
      p_session_id: s.id,
      p_status: 'open',
      p_expected_version: closed.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(reopenClosed.ok, false);
    assert.match(extractErrorText(reopenClosed), /INVALID_TRANSITION/);
  });

  await t.test('INT-08: Concurrent advance_queue with same expected_version (20 iterations) -> 1 winner, 1 STALE_VERSION', async () => {
    const s = await openFreshSession('Concurrent Advance');
    let latestVersion = s.version;

    // Issue 25 tokens so 20 iterations always have a waiting token to advance
    for (let i = 0; i < 25; i += 1) {
      const res = await owner.client.rpc('issue_token', {
        p_session_id: s.id,
        p_idempotency_key: crypto.randomUUID(),
      });
      latestVersion = res.data.session.version;
    }

    for (let iter = 0; iter < 20; iter += 1) {
      const [rOwner, rRec] = await Promise.all([
        owner.client.rpc('advance_queue', {
          p_session_id: s.id,
          p_action: 'complete',
          p_expected_version: latestVersion,
          p_idempotency_key: crypto.randomUUID(),
        }),
        receptionist.client.rpc('advance_queue', {
          p_session_id: s.id,
          p_action: 'complete',
          p_expected_version: latestVersion,
          p_idempotency_key: crypto.randomUUID(),
        }),
      ]);

      const winners = [rOwner, rRec].filter((r) => r.ok);
      const losers = [rOwner, rRec].filter((r) => !r.ok);
      assert.equal(winners.length, 1, `Expected exactly 1 winner on iter ${iter}`);
      assert.equal(losers.length, 1, `Expected exactly 1 loser on iter ${iter}`);
      assert.match(extractErrorText(losers[0]), /STALE_VERSION/);
      latestVersion = winners[0].data.session.version;
    }

    await closeSession({ id: s.id, version: latestVersion });
  });

  await t.test('INT-11: service_events flags (valid, too_short, too_long, interrupted)', async () => {
    const s = await openFreshSession('Service Events Flags');
    const tokens = [];
    let version = s.version;
    for (let i = 0; i < 4; i += 1) {
      const issued = await owner.client.rpc('issue_token', {
        p_session_id: s.id,
        p_idempotency_key: crypto.randomUUID(),
      });
      tokens.push(issued.data.token);
      version = issued.data.session.version;
    }

    // Call token 1 -> serving
    let adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    // Complete token 1 immediately (<30s -> too_short) & start token 2
    adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    // Backdate token 2 serving_started_at by 120s -> valid, then complete & start token 3
    await adminClient.rest.update('queue_tokens', `id=eq.${tokens[1].id}`, {
      serving_started_at: new Date(Date.now() - 120 * 1000).toISOString(),
    });
    adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    // Backdate token 3 serving_started_at by 5500s (>90 min -> too_long), then complete & start token 4
    await adminClient.rest.update('queue_tokens', `id=eq.${tokens[2].id}`, {
      serving_started_at: new Date(Date.now() - 5500 * 1000).toISOString(),
    });
    adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    // Token 4: pause -> resume -> backdate 120s -> complete (must STILL be invalid because interrupted=true)
    const p = await owner.client.rpc('set_session_status', {
      p_session_id: s.id,
      p_status: 'paused',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    const res = await owner.client.rpc('set_session_status', {
      p_session_id: s.id,
      p_status: 'open',
      p_expected_version: p.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    await adminClient.rest.update('queue_tokens', `id=eq.${tokens[3].id}`, {
      serving_started_at: new Date(Date.now() - 120 * 1000).toISOString(),
    });
    adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: res.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    const eventsRes = await adminClient.rest.select(
      'service_events',
      `session_id=eq.${s.id}&select=token_id,is_valid,invalid_reason`
    );
    const byToken = new Map(eventsRes.data.map((e) => [e.token_id, e]));
    assert.deepEqual(
      { is_valid: byToken.get(tokens[0].id).is_valid, invalid_reason: byToken.get(tokens[0].id).invalid_reason },
      { is_valid: false, invalid_reason: 'too_short' }
    );
    assert.deepEqual(
      { is_valid: byToken.get(tokens[1].id).is_valid, invalid_reason: byToken.get(tokens[1].id).invalid_reason },
      { is_valid: true, invalid_reason: null }
    );
    assert.deepEqual(
      { is_valid: byToken.get(tokens[2].id).is_valid, invalid_reason: byToken.get(tokens[2].id).invalid_reason },
      { is_valid: false, invalid_reason: 'too_long' }
    );
    assert.deepEqual(
      { is_valid: byToken.get(tokens[3].id).is_valid, invalid_reason: byToken.get(tokens[3].id).invalid_reason },
      { is_valid: false, invalid_reason: 'interrupted' }
    );

    await closeSession({ id: s.id, version });
  });

  await t.test('INT-12: Close session marks serving completed(interrupted) and waiting cancelled', async () => {
    const s = await openFreshSession('Close Cleanup');
    const t1 = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const t2 = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const t3 = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const adv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: t3.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });

    const closed = await closeSession(adv.data.session);
    assert.equal(closed.status, 'closed');
    assert.ok(closed.closed_at);

    const tokensRes = await adminClient.rest.select(
      'queue_tokens',
      `session_id=eq.${s.id}&order=token_number.asc`
    );
    assert.equal(tokensRes.data[0].id, t1.data.token.id);
    assert.equal(tokensRes.data[0].status, 'completed');
    assert.equal(tokensRes.data[0].interrupted, true);
    assert.ok(tokensRes.data[0].finished_at);

    assert.equal(tokensRes.data[1].id, t2.data.token.id);
    assert.equal(tokensRes.data[1].status, 'cancelled');
    assert.ok(tokensRes.data[1].finished_at);

    assert.equal(tokensRes.data[2].id, t3.data.token.id);
    assert.equal(tokensRes.data[2].status, 'cancelled');
    assert.ok(tokensRes.data[2].finished_at);

    const seRes = await adminClient.rest.select('service_events', `token_id=eq.${t1.data.token.id}`);
    assert.equal(seRes.data.length, 1);
    assert.equal(seRes.data[0].is_valid, false);
    assert.equal(seRes.data[0].invalid_reason, 'interrupted');
  });

  await t.test('INT-13: Forced failure mid-function rolls back completely (no partial state, version unchanged)', async () => {
    const s = await openFreshSession('Rollback Injection');
    await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const t2 = await owner.client.rpc('issue_token', {
      p_session_id: s.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const advStart = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: t2.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    const versionBefore = advStart.data.session.version;
    const servingToken = advStart.data.serving_token;

    // Inject conflicting service_events row so advance_queue fails mid-function AFTER updating queue_tokens
    const inj = await adminClient.rest.insert('service_events', {
      org_id: org.id,
      session_id: s.id,
      token_id: servingToken.id,
      started_at: servingToken.serving_started_at,
      ended_at: new Date().toISOString(),
      duration_seconds: 10,
      is_valid: false,
      invalid_reason: 'too_short',
    });
    assert.equal(inj.ok, true);

    const failKey = crypto.randomUUID();
    const failedAdv = await owner.client.rpc('advance_queue', {
      p_session_id: s.id,
      p_action: 'complete',
      p_expected_version: versionBefore,
      p_idempotency_key: failKey,
    });
    assert.equal(failedAdv.ok, false);

    // Verify full rollback: serving token is still serving, waiting token is still waiting, version unchanged, no audit row
    const sessCheck = await adminClient.rest.select('queue_sessions', `id=eq.${s.id}&select=version,status`);
    assert.equal(sessCheck.data[0].version, versionBefore);

    const tokCheck = await adminClient.rest.select('queue_tokens', `session_id=eq.${s.id}&order=token_number.asc`);
    assert.equal(tokCheck.data[0].status, 'serving');
    assert.equal(tokCheck.data[0].finished_at, null);
    assert.equal(tokCheck.data[1].status, 'waiting');
    assert.equal(tokCheck.data[1].serving_started_at, null);

    const auditCheck = await adminClient.rest.select('audit_logs', `idempotency_key=eq.${failKey}`);
    assert.deepEqual(auditCheck.data, []);

    // Remove injected row so session can close cleanly
    await adminClient.rest.delete('service_events', `token_id=eq.${servingToken.id}`);
    await closeSession({ id: s.id, version: versionBefore });
  });
});
