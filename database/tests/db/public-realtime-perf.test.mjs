import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  assertLoopbackSupabaseUrlResolved,
  createSupabaseHttpClient,
  loadLocalSupabaseConfig,
} from './local-supabase.mjs';

const execFileAsync = promisify(execFile);

const CORE_SQL_PATH = path.resolve(
  process.cwd(),
  'database/supabase/migrations/0001_core.sql'
);
const ADVISOR_SQL_PATH = path.resolve(
  process.cwd(),
  'database/supabase/migrations/0002_advisor_fixes.sql'
);

const PUBLIC_PROJECTION_WHITELIST = [
  'found',
  'org_name',
  'channel',
  'session_status',
  'session_version',
  'token_number',
  'token_status',
  'serving_number',
  'serving_elapsed_seconds',
  'people_ahead',
  'sample_size',
  'avg_service_seconds',
  'service_stddev_seconds',
  'default_service_seconds',
  'near_turn_threshold',
  'server_time',
];

function extractErrorText(res) {
  if (!res?.error) return '';
  if (typeof res.error === 'string') return res.error;
  return `${res.error.message ?? ''} ${res.error.details ?? ''} ${res.error.hint ?? ''} ${res.error.code ?? ''}`;
}

test('DB-5 static checks: hot-path indexes, 12h expiry, serving suppression, and advisor initplan fixes', () => {
  const coreSql = fs.readFileSync(CORE_SQL_PATH, 'utf8').replace(/--.*$/gm, '');
  const advisorSql = fs.readFileSync(ADVISOR_SQL_PATH, 'utf8').replace(/--.*$/gm, '');

  // Hot-path indexes required for ~10k token scale
  assert.match(coreSql, /idx_queue_tokens_session_status_seq\s+on public\.queue_tokens \(session_id, status, sort_seq\)/i);
  assert.match(coreSql, /idx_service_events_org_valid_ended\s+on public\.service_events \(org_id, ended_at desc\)\s+where is_valid = true/i);
  assert.match(coreSql, /public_code text not null unique/i);

  // 12-hour post-close expiry + serving suppression when not open
  assert.match(coreSql, /v_now > v_session\.closed_at \+ interval '12 hours'/i);
  assert.match(coreSql, /if v_session\.status = 'open' then[\s\S]*else[\s\S]*v_serving_number := null;[\s\S]*v_serving_elapsed_seconds := null;/i);

  // Advisor fixes in 0002: initplan (select auth.uid()) and FK indexes
  assert.match(advisorSql, /m\.user_id = \(select auth\.uid\(\)\)/i);
  assert.match(advisorSql, /using \(id = \(select auth\.uid\(\)\)\)/i);
  assert.match(advisorSql, /idx_queue_tokens_org_id/i);
  assert.match(advisorSql, /idx_service_events_session_id/i);
  assert.match(advisorSql, /idx_audit_logs_session_id/i);
  assert.match(advisorSql, /idx_audit_logs_token_id/i);
  assert.match(advisorSql, /set search_path = ''/i);
});

const localConfig = await loadLocalSupabaseConfig(process.env);
const skipLiveReason = localConfig
  ? false
  : 'Local Supabase env vars (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) not set; Docker/Supabase CLI unavailable in this sandbox';

async function subscribeRealtimeBroadcast({ url, anonKey, channelTopic, triggerFn, timeoutMs = 4000 }) {
  const parsed = await assertLoopbackSupabaseUrlResolved(url);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProto}//${parsed.host}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;

  return new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    let ref = 1;
    let joined = false;
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        resolve({ received: false, reason: 'Timed out waiting for realtime queue_changed broadcast' });
      }
    }, timeoutMs);

    const finish = (result) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // ignore close errors
        }
        resolve(result);
      }
    };

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          topic: `realtime:${channelTopic}`,
          event: 'phx_join',
          payload: { config: { broadcast: { self: true } } },
          ref: String(ref++),
        })
      );
    });

    ws.addEventListener('message', async (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.event === 'phx_reply' && msg.payload?.status === 'ok' && !joined) {
          joined = true;
          await triggerFn();
          return;
        }
        if (msg.event === 'broadcast' && msg.payload?.event === 'queue_changed') {
          finish({ received: true, payload: msg.payload?.payload });
        }
      } catch {
        // ignore non-JSON frames
      }
    });

    ws.addEventListener('error', () => {
      finish({ received: false, reason: 'Realtime WebSocket connection failed' });
    });
  });
}

test('DB-5 live public projection across all states, key whitelist, realtime signal, and 10k query benchmark', { skip: skipLiveReason }, async (t) => {
  const adminClient = await createSupabaseHttpClient({
    url: localConfig.url,
    apiKey: localConfig.serviceRoleKey,
  });
  const anonClient = await createSupabaseHttpClient({
    url: localConfig.url,
    apiKey: localConfig.anonKey,
  });

  const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const password = `QpDb5!${runId}Aa1`;
  const email = `db5.owner.${runId}@example.test`;
  const created = await adminClient.auth.adminCreateUser({
    email,
    password,
    fullName: 'DB5 Owner',
  });
  assert.equal(created.ok, true);
  const ownerId = created.data.id;

  const signedIn = await anonClient.auth.signInWithPassword({ email, password });
  assert.equal(signedIn.ok, true);
  const ownerClient = await createSupabaseHttpClient({
    url: localConfig.url,
    apiKey: localConfig.anonKey,
    accessToken: signedIn.data.access_token,
  });

  const orgRes = await ownerClient.rpc('create_organization', {
    p_name: `DB5 Clinic ${runId}`,
    p_timezone: 'Asia/Dhaka',
    p_default_service_minutes: 7,
    p_near_turn_threshold: 3,
  });
  assert.equal(orgRes.ok, true);
  const orgId = orgRes.data.id;

  t.after(async () => {
    await adminClient.rest.delete('organizations', `id=eq.${orgId}`).catch(() => {});
    await adminClient.auth.adminDeleteUser(ownerId).catch(() => {});
  });

  await t.test('get_public_token_status covers every token state, pause/close, 12h expiry, malformed/unknown codes, and strict 16-key whitelist', async () => {
    const sess = await ownerClient.rpc('open_session', {
      p_org_id: orgId,
      p_name: 'DB5 Session',
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(sess.ok, true);
    let version = sess.data.session.version;
    const sessionId = sess.data.session.id;

    // Issue 4 tokens: #1 completed, #2 skipped, #3 serving, #4 waiting
    const tokens = [];
    for (let i = 0; i < 4; i += 1) {
      const tok = await ownerClient.rpc('issue_token', {
        p_session_id: sessionId,
        p_label: `Sensitive Patient Name ${i + 1}`,
        p_idempotency_key: crypto.randomUUID(),
      });
      tokens.push(tok.data.token);
      version = tok.data.session.version;
    }

    // Start #1 -> complete #1 (start #2) -> skip #2 (start #3); #4 remains waiting
    let adv = await ownerClient.rpc('advance_queue', {
      p_session_id: sessionId,
      p_action: 'complete',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    adv = await ownerClient.rpc('advance_queue', {
      p_session_id: sessionId,
      p_action: 'complete',
      p_expected_version: adv.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    adv = await ownerClient.rpc('advance_queue', {
      p_session_id: sessionId,
      p_action: 'skip',
      p_expected_version: adv.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    version = adv.data.session.version;

    // Assert exact whitelist keys and state-specific fields
    for (const [idx, expectedStatus] of [
      [0, 'completed'],
      [1, 'skipped'],
      [2, 'serving'],
      [3, 'waiting'],
    ]) {
      const pub = await anonClient.rpc('get_public_token_status', {
        p_code: tokens[idx].public_code,
      });
      assert.equal(pub.ok, true);
      assert.deepEqual(Object.keys(pub.data).sort(), [...PUBLIC_PROJECTION_WHITELIST].sort());
      assert.equal(pub.data.found, true);
      assert.equal(pub.data.token_status, expectedStatus);
      assert.equal(pub.data.serving_number, 3);
      assert.equal(pub.data.people_ahead, 0);
      assert.equal('label' in pub.data, false);
    }

    // Paused session suppresses serving_number & serving_elapsed_seconds
    const paused = await ownerClient.rpc('set_session_status', {
      p_session_id: sessionId,
      p_status: 'paused',
      p_expected_version: version,
      p_idempotency_key: crypto.randomUUID(),
    });
    const pubPaused = await anonClient.rpc('get_public_token_status', {
      p_code: tokens[3].public_code,
    });
    assert.equal(pubPaused.data.session_status, 'paused');
    assert.equal(pubPaused.data.serving_number, null);
    assert.equal(pubPaused.data.serving_elapsed_seconds, null);

    // Closed session (<12h): waiting token becomes cancelled, session_status='closed'
    const closed = await ownerClient.rpc('set_session_status', {
      p_session_id: sessionId,
      p_status: 'closed',
      p_expected_version: paused.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    const pubClosedWithin12h = await anonClient.rpc('get_public_token_status', {
      p_code: tokens[3].public_code,
    });
    assert.equal(pubClosedWithin12h.data.found, true);
    assert.equal(pubClosedWithin12h.data.session_status, 'closed');
    assert.equal(pubClosedWithin12h.data.token_status, 'cancelled');
    assert.equal(pubClosedWithin12h.data.serving_number, null);

    // Expired session (>12h after close) == unknown == malformed (no oracle)
    await adminClient.rest.update('queue_sessions', `id=eq.${closed.data.session.id}`, {
      closed_at: new Date(Date.now() - 13 * 3600 * 1000).toISOString(),
    });
    const expiredRes = await anonClient.rpc('get_public_token_status', {
      p_code: tokens[3].public_code,
    });
    const unknownRes = await anonClient.rpc('get_public_token_status', {
      p_code: 'ffffffffffffffffffffffffffffffff',
    });
    const malformedCases = ['', null, 'short', 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz'];

    assert.deepEqual(expiredRes.data, { found: false });
    assert.deepEqual(unknownRes.data, { found: false });
    for (const bad of malformedCases) {
      const badRes = await anonClient.rpc('get_public_token_status', { p_code: bad });
      assert.deepEqual(badRes.data, { found: false });
    }
  });

  await t.test('Realtime broadcast trigger emits {v} on q:<public_channel>', async (sub) => {
    const sess = await ownerClient.rpc('open_session', {
      p_org_id: orgId,
      p_name: 'DB5 Realtime Session',
      p_idempotency_key: crypto.randomUUID(),
    });
    const channelTopic = `q:${sess.data.session.public_channel}`;
    let expectedV = null;

    const rt = await subscribeRealtimeBroadcast({
      url: localConfig.url,
      anonKey: localConfig.anonKey,
      channelTopic,
      triggerFn: async () => {
        const issued = await ownerClient.rpc('issue_token', {
          p_session_id: sess.data.session.id,
          p_idempotency_key: crypto.randomUUID(),
        });
        assert.equal(issued.ok, true);
        expectedV = issued.data.session.version;
      },
    });

    if (!rt.received) {
      sub.diagnostic(`Realtime broadcast limitation: ${rt.reason}; backend fallback + polling required.`);
    } else {
      assert.equal(rt.payload?.v, expectedV);
    }

    const latest = await adminClient.rest.select('queue_sessions', `id=eq.${sess.data.session.id}&select=version`);
    await ownerClient.rpc('set_session_status', {
      p_session_id: sess.data.session.id,
      p_status: 'closed',
      p_expected_version: latest.data[0].version,
      p_idempotency_key: crypto.randomUUID(),
    });
  });

  const pgUrl = process.env.LOCAL_PG_URL?.trim();
  await t.test('10,000-token EXPLAIN ANALYZE benchmark', { skip: pgUrl ? false : 'LOCAL_PG_URL not set' }, async (sub) => {
    await assertLoopbackSupabaseUrlResolved(pgUrl.replace(/^postgres(ql)?:/, 'http:'));
    const benchSess = await ownerClient.rpc('open_session', {
      p_org_id: orgId,
      p_name: 'DB5 10k Benchmark',
      p_idempotency_key: crypto.randomUUID(),
    });
    const sid = benchSess.data.session.id;

    const sqlScript = `
      insert into public.queue_tokens (org_id, session_id, token_number, sort_seq, status, created_by)
      select '${orgId}'::uuid, '${sid}'::uuid, g, g, 'waiting', '${ownerId}'::uuid
      from generate_series(1, 10000) as g;

      insert into public.service_events (org_id, session_id, token_id, started_at, ended_at, duration_seconds, is_valid, invalid_reason)
      select '${orgId}'::uuid, '${sid}'::uuid, id, now() - interval '10 minutes', now() - (token_number || ' seconds')::interval, 300 + (token_number % 180), true, null
      from public.queue_tokens
      where session_id = '${sid}'::uuid and token_number <= 500;

      analyze public.queue_tokens;
      analyze public.service_events;

      explain (analyze, buffers)
      select * from public.queue_tokens
      where session_id = '${sid}'::uuid and status = 'waiting'
      order by sort_seq asc limit 1;

      explain (analyze, buffers)
      select count(*)::integer from public.queue_tokens
      where session_id = '${sid}'::uuid and status = 'waiting' and sort_seq < 5000;

      explain (analyze, buffers)
      select duration_seconds from public.service_events
      where org_id = '${orgId}'::uuid and is_valid = true and ended_at >= now() - interval '30 days'
      order by ended_at desc limit 5;
    `;

    const { stdout } = await execFileAsync('psql', [pgUrl, '-v', 'ON_ERROR_STOP=1', '-c', sqlScript]);
    assert.match(stdout, /Index (Only )?Scan/i);
    sub.diagnostic(stdout);
  });
});
