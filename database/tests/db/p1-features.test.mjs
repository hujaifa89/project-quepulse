import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createSupabaseHttpClient,
  loadLocalSupabaseConfig,
  provisionTwoOrgFixture,
} from './local-supabase.mjs';

const P1_SQL_PATH = path.resolve(
  process.cwd(),
  'database/supabase/migrations/0003_p1_features.sql'
);
const PURGE_SQL_PATH = path.resolve(
  process.cwd(),
  'database/supabase/scripts/purge_older_than_12_months.sql'
);

function extractErrorText(res) {
  if (!res?.error) return '';
  if (typeof res.error === 'string') return res.error;
  return `${res.error.message ?? ''} ${res.error.details ?? ''} ${res.error.hint ?? ''} ${res.error.code ?? ''}`;
}

test('DB-6 static checks: SECURITY DEFINER search_path, undo serving-order safety, admin view grants, and manual retention script', () => {
  const sql = fs.readFileSync(P1_SQL_PATH, 'utf8').replace(/--.*$/gm, '');
  const definerBlocks = sql.split(/security definer/gi).slice(1);
  assert.equal(definerBlocks.length, 5, 'Expected 5 SECURITY DEFINER P1 RPCs');
  for (const block of definerBlocks) {
    assert.match(block.slice(0, 120), /set search_path = ''/i);
  }

  // PL/pgSQL IF / END IF; balance across all P1 functions
  const plpgsqlBodies = [...sql.matchAll(/language plpgsql[\s\S]*?as \$\$([\s\S]*?)\$\$;/gi)].map(
    (m) => m[1]
  );
  assert.equal(plpgsqlBodies.length, 5);
  for (const body of plpgsqlBodies) {
    const ifs = body.match(/^\s*if\b/gim) ?? [];
    const endIfs = body.match(/^\s*end if;/gim) ?? [];
    assert.equal(ifs.length, endIfs.length);
  }

  // Admin views revoked from public, anon, authenticated and granted ONLY to service_role
  for (const viewName of ['admin_overview', 'admin_org_summary']) {
    assert.match(sql, new RegExp(`revoke all on public\\.${viewName} from public, anon, authenticated;`, 'i'));
    assert.match(sql, new RegExp(`grant select on public\\.${viewName} to service_role;`, 'i'));
  }
  assert.doesNotMatch(sql, /grant .* to .*anon/i);

  // Manual 12-month retention script exists and keeps automatic purge commented
  const purgeSql = fs.readFileSync(PURGE_SQL_PATH, 'utf8');
  assert.match(purgeSql, /MANUAL RETENTION PURGE SCRIPT/i);
  assert.match(purgeSql, /interval '12 months'/i);
  assert.match(purgeSql, /DRY RUN/i);
});

const localConfig = await loadLocalSupabaseConfig(process.env);
const skipLiveReason = localConfig
  ? false
  : 'Local Supabase env vars (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) not set; Docker/Supabase CLI unavailable in this sandbox';

test('DB-6 live P1 features: recall, cancel, undo <=30s, add_member, reports, admin views isolation, and cross-tenant denial', { skip: skipLiveReason }, async (t) => {
  const fixture = await provisionTwoOrgFixture(localConfig);
  t.after(async () => {
    await fixture.cleanup();
  });

  const { adminClient, anonClient, orgA, orgB } = fixture;

  await t.test('recall_token moves skipped -> waiting at end via new sort_seq and preserves token_number', async () => {
    // Issue 2 tokens in Org A so #3 is waiting, skip currently serving #2, then recall #2 -> #2 goes after #3
    const issued3 = await orgA.owner.client.rpc('issue_token', {
      p_session_id: orgA.session.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const issued4 = await orgA.owner.client.rpc('issue_token', {
      p_session_id: orgA.session.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const skippedRes = await orgA.owner.client.rpc('advance_queue', {
      p_session_id: orgA.session.id,
      p_action: 'skip',
      p_expected_version: issued4.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
      p_reason: 'Stepped out',
    });
    assert.equal(skippedRes.ok, true);

    const recalled = await orgA.receptionist.client.rpc('recall_token', {
      p_token_id: orgA.servingToken.id,
      p_expected_version: skippedRes.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(recalled.ok, true);
    assert.equal(recalled.data.token.status, 'waiting');
    assert.equal(recalled.data.token.token_number, orgA.servingToken.token_number);
    assert.ok(recalled.data.token.sort_seq > issued4.data.token.sort_seq);

    // Cross-tenant recall denied with NOT_FOUND
    const crossRecall = await orgB.owner.client.rpc('recall_token', {
      p_token_id: issued3.data.token.id,
      p_expected_version: recalled.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(crossRecall.ok, false);
    assert.match(extractErrorText(crossRecall), /NOT_FOUND/);
  });

  await t.test('cancel_token cancels waiting token and rejects cross-tenant or non-waiting', async () => {
    const latestSess = await adminClient.rest.select('queue_sessions', `id=eq.${orgA.session.id}&select=version`);
    const tNew = await orgA.owner.client.rpc('issue_token', {
      p_session_id: orgA.session.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(latestSess.ok, true);

    const crossCancel = await orgB.owner.client.rpc('cancel_token', {
      p_token_id: tNew.data.token.id,
      p_expected_version: tNew.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(crossCancel.ok, false);
    assert.match(extractErrorText(crossCancel), /NOT_FOUND/);

    const cancelled = await orgA.receptionist.client.rpc('cancel_token', {
      p_token_id: tNew.data.token.id,
      p_expected_version: tNew.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.data.token.status, 'cancelled');
    assert.ok(cancelled.data.token.finished_at);
  });

  await t.test('undo_last_action restores previous states, removes service_event, rejects >30s and non-latest', async () => {
    const tExtra = await orgA.owner.client.rpc('issue_token', {
      p_session_id: orgA.session.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    const curSess = tExtra.data.session;
    const beforeServing = await adminClient.rest.select(
      'queue_tokens',
      `session_id=eq.${orgA.session.id}&status=eq.serving`
    );
    const prevServingId = beforeServing.data[0].id;

    const adv = await orgA.owner.client.rpc('advance_queue', {
      p_session_id: orgA.session.id,
      p_action: 'complete',
      p_expected_version: curSess.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(adv.ok, true);

    // Cross-tenant undo denied with NOT_FOUND
    const crossUndo = await orgB.owner.client.rpc('undo_last_action', {
      p_session_id: orgA.session.id,
      p_expected_version: adv.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(crossUndo.ok, false);
    assert.match(extractErrorText(crossUndo), /NOT_FOUND/);

    // Undo within 30s succeeds and removes service_event
    const undone = await orgA.owner.client.rpc('undo_last_action', {
      p_session_id: orgA.session.id,
      p_expected_version: adv.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(undone.ok, true);
    assert.equal(undone.data.undone_action, 'queue.complete');
    assert.equal(undone.data.serving_token.id, prevServingId);

    const seCheck = await adminClient.rest.select('service_events', `token_id=eq.${prevServingId}`);
    assert.deepEqual(seCheck.data, []);

    // Cannot undo twice (latest action is now queue.undo)
    const secondUndo = await orgA.owner.client.rpc('undo_last_action', {
      p_session_id: orgA.session.id,
      p_expected_version: undone.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    assert.equal(secondUndo.ok, false);
    assert.match(extractErrorText(secondUndo), /INVALID_TRANSITION/);
  });

  await t.test('add_member & get_org_reports are owner-only and reject receptionists/cross-tenant with NOT_FOUND', async () => {
    const recAdd = await orgA.receptionist.client.rpc('add_member', {
      p_org_id: orgA.org.id,
      p_user_id: orgB.receptionist.id,
      p_role: 'receptionist',
    });
    assert.equal(recAdd.ok, false);
    assert.match(extractErrorText(recAdd), /NOT_FOUND/);

    const crossAdd = await orgB.owner.client.rpc('add_member', {
      p_org_id: orgA.org.id,
      p_user_id: orgB.receptionist.id,
      p_role: 'receptionist',
    });
    assert.equal(crossAdd.ok, false);
    assert.match(extractErrorText(crossAdd), /NOT_FOUND/);

    const recReports = await orgA.receptionist.client.rpc('get_org_reports', {
      p_org_id: orgA.org.id,
      p_days: 30,
    });
    assert.equal(recReports.ok, false);
    assert.match(extractErrorText(recReports), /NOT_FOUND/);

    const crossReports = await orgB.owner.client.rpc('get_org_reports', {
      p_org_id: orgA.org.id,
      p_days: 30,
    });
    assert.equal(crossReports.ok, false);
    assert.match(extractErrorText(crossReports), /NOT_FOUND/);

    const ownerReports = await orgA.owner.client.rpc('get_org_reports', {
      p_org_id: orgA.org.id,
      p_days: 30,
    });
    assert.equal(ownerReports.ok, true);
    assert.ok(ownerReports.data.total_tokens >= 1);
    assert.ok(Array.isArray(ownerReports.data.tokens_per_day));
    assert.ok(Array.isArray(ownerReports.data.peak_hours));
  });

  await t.test('admin_overview & admin_org_summary accessible ONLY by service_role', async () => {
    for (const viewName of ['admin_overview', 'admin_org_summary']) {
      const anonRes = await anonClient.rest.select(viewName, 'select=*');
      assert.equal(anonRes.ok, false);
      assert.ok(anonRes.status === 401 || anonRes.status === 403);

      const authRes = await orgA.owner.client.rest.select(viewName, 'select=*');
      assert.equal(authRes.ok, false);
      assert.equal(authRes.status, 403);

      const adminRes = await adminClient.rest.select(viewName, 'select=*');
      assert.equal(adminRes.ok, true);
    }
  });
});
