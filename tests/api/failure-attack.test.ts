import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type http from 'node:http';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { ApiClientError, createApiClient } from '../../lib/api-client';
import { createApiApp } from '../../lib/server/expressApp';

type OperatorRole = 'owner' | 'receptionist';

interface SimulatedState {
  orgs: Map<
    string,
    {
      id: string;
      name: string;
      timezone: string;
      default_service_minutes: number;
      near_turn_threshold: number;
    }
  >;
  members: Map<string, OperatorRole>;
  sessions: Map<string, Record<string, any>>;
  tokens: Map<string, Record<string, any>>;
  audits: Array<{ action: string; sessionId: string | null; key: string; result: unknown }>;
  broadcasts: Array<{ topic: string; event: string; payload: { v: number } }>;
  injectFailureFor: Set<string>;
  injectRls42501For: Set<string>;
}

function createAttackTestDb(): SimulatedState {
  return {
    orgs: new Map(),
    members: new Map(),
    sessions: new Map(),
    tokens: new Map(),
    audits: [],
    broadcasts: [],
    injectFailureFor: new Set(),
    injectRls42501For: new Set(),
  };
}

function buildSupabaseClient(
  db: SimulatedState,
  userId: string | null,
): SupabaseClient<Database> {
  const isMember = (orgId: string) =>
    userId !== null && db.members.has(`${orgId}:${userId}`);

  return {
    auth: {
      async getUser() {
        if (!userId) {
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        }
        return {
          data: {
            user: {
              id: userId,
              app_metadata: {},
              user_metadata: {},
              aud: 'authenticated',
              created_at: new Date().toISOString(),
            },
          },
          error: null,
        };
      },
    },
    channel(topic: string) {
      return {
        async httpSend(event: string, payload: { v: number }) {
          db.broadcasts.push({ topic, event, payload });
          return { success: true as const };
        },
        async send() {
          return 'ok' as const;
        },
      };
    },
    async removeChannel() {
      return 'ok' as const;
    },
    async rpc(fnName: string, args: Record<string, any>) {
      if (db.injectFailureFor.has(fnName)) {
        return {
          data: null,
          error: {
            code: 'XX000',
            message: 'FATAL: password authentication failed for user "postgres" at 10.20.30.40',
          },
        };
      }
      if (db.injectRls42501For.has(fnName)) {
        return {
          data: null,
          error: {
            code: '42501',
            message: 'new row violates row-level security policy',
          },
        };
      }

      if (fnName === 'get_public_token_status') {
        const code = String(args.p_code ?? '');
        const tok = [...db.tokens.values()].find((t) => t.public_code === code);
        if (!tok) return { data: { found: false }, error: null };
        const sess = db.sessions.get(tok.session_id);
        const org = sess ? db.orgs.get(sess.org_id) : undefined;
        if (!sess || !org) return { data: { found: false }, error: null };
        return {
          data: {
            found: true,
            org_name: org.name,
            channel: sess.public_channel,
            session_status: sess.status,
            session_version: sess.version,
            token_number: tok.token_number,
            token_status: tok.status,
            serving_number: null,
            serving_elapsed_seconds: null,
            people_ahead: 0,
            sample_size: 0,
            avg_service_seconds: null,
            service_stddev_seconds: 0,
            default_service_seconds: org.default_service_minutes * 60,
            near_turn_threshold: org.near_turn_threshold,
            server_time: new Date().toISOString(),
          },
          error: null,
        };
      }

      if (!userId) {
        return { data: null, error: { message: 'UNAUTHENTICATED' } };
      }

      if (fnName === 'create_organization') {
        const id = crypto.randomUUID();
        const org = {
          id,
          name: String(args.p_name),
          timezone: String(args.p_timezone ?? 'Asia/Dhaka'),
          default_service_minutes: Number(args.p_default_service_minutes ?? 7),
          near_turn_threshold: Number(args.p_near_turn_threshold ?? 3),
        };
        db.orgs.set(id, org);
        db.members.set(`${id}:${userId}`, 'owner');
        return {
          data: { ...org, role: 'owner', created_at: new Date().toISOString() },
          error: null,
        };
      }

      if (fnName === 'open_session') {
        const orgId = String(args.p_org_id);
        if (!db.orgs.has(orgId) || !isMember(orgId)) {
          return { data: null, error: { message: 'NOT_FOUND' } };
        }
        const key = args.p_idempotency_key ?? null;
        if (key) {
          const prior = db.audits.find(
            (a) => a.action === 'session.open' && a.key === key,
          );
          if (prior) {
            return {
              data: { replayed: true, ...(prior.result as Record<string, unknown>) },
              error: null,
            };
          }
        }
        const session = {
          id: crypto.randomUUID(),
          org_id: orgId,
          name: String(args.p_name),
          session_date: new Date().toISOString().slice(0, 10),
          status: 'open',
          version: 1,
          last_token_number: 0,
          last_seq: 0,
          public_channel: crypto.randomBytes(16).toString('hex'),
          paused_at: null,
          closed_at: null,
          created_at: new Date().toISOString(),
        };
        db.sessions.set(session.id, session);
        const result = { session: { ...session } };
        if (key) {
          db.audits.push({ action: 'session.open', sessionId: session.id, key, result });
        }
        return { data: { replayed: false, ...result }, error: null };
      }

      if (fnName === 'issue_token') {
        const sess = db.sessions.get(String(args.p_session_id));
        if (!sess || !isMember(sess.org_id)) {
          return { data: null, error: { message: 'NOT_FOUND' } };
        }
        const key = args.p_idempotency_key ?? null;
        if (key) {
          const prior = db.audits.find((a) => a.sessionId === sess.id && a.key === key);
          if (prior) {
            if (prior.action !== 'token.issue') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: { replayed: true, ...(prior.result as Record<string, unknown>) },
              error: null,
            };
          }
        }
        if (sess.status === 'closed') {
          return { data: null, error: { message: 'SESSION_CLOSED' } };
        }
        sess.last_token_number += 1;
        sess.last_seq += 1;
        sess.version += 1;
        const token = {
          id: crypto.randomUUID(),
          org_id: sess.org_id,
          session_id: sess.id,
          token_number: sess.last_token_number,
          sort_seq: sess.last_seq,
          public_code: crypto.randomBytes(16).toString('hex'),
          label: args.p_label ?? null,
          status: 'waiting',
          interrupted: false,
          serving_started_at: null,
          finished_at: null,
          skipped_reason: null,
          created_at: new Date().toISOString(),
        };
        db.tokens.set(token.id, token);
        const result = { session: { ...sess }, token: { ...token } };
        if (key) {
          db.audits.push({ action: 'token.issue', sessionId: sess.id, key, result });
        }
        return { data: { replayed: false, ...result }, error: null };
      }

      if (fnName === 'advance_queue') {
        const sess = db.sessions.get(String(args.p_session_id));
        if (!sess || !isMember(sess.org_id)) {
          return { data: null, error: { message: 'NOT_FOUND' } };
        }
        const key = String(args.p_idempotency_key);
        const actionName = `queue.${args.p_action}`;
        const prior = db.audits.find((a) => a.sessionId === sess.id && a.key === key);
        if (prior) {
          if (prior.action !== actionName) {
            return { data: null, error: { message: 'VALIDATION' } };
          }
          return {
            data: { replayed: true, ...(prior.result as Record<string, unknown>) },
            error: null,
          };
        }
        if (sess.version !== Number(args.p_expected_version)) {
          return { data: null, error: { message: 'STALE_VERSION' } };
        }
        if (sess.status === 'closed') return { data: null, error: { message: 'SESSION_CLOSED' } };
        if (sess.status === 'paused') return { data: null, error: { message: 'SESSION_PAUSED' } };

        const tokens = [...db.tokens.values()].filter((t) => t.session_id === sess.id);
        const current = tokens.find((t) => t.status === 'serving') ?? null;
        const next =
          tokens
            .filter((t) => t.status === 'waiting')
            .sort((a, b) => a.sort_seq - b.sort_seq)[0] ?? null;

        if (args.p_action === 'skip') {
          if (!current) return { data: null, error: { message: 'NOTHING_TO_SKIP' } };
          current.status = 'skipped';
          current.finished_at = new Date().toISOString();
          current.skipped_reason = args.p_reason ?? null;
        } else {
          if (!current && !next) return { data: null, error: { message: 'NO_WAITING_TOKEN' } };
          if (current) {
            current.status = 'completed';
            current.finished_at = new Date().toISOString();
          }
        }
        if (next) {
          next.status = 'serving';
          next.serving_started_at = new Date().toISOString();
        }
        sess.version += 1;
        const result = {
          session: { ...sess },
          finished_token_id: current ? current.id : null,
          serving_token: next ? { ...next } : null,
        };
        db.audits.push({ action: actionName, sessionId: sess.id, key, result });
        return { data: { replayed: false, ...result }, error: null };
      }

      if (fnName === 'set_session_status') {
        const sess = db.sessions.get(String(args.p_session_id));
        if (!sess || !isMember(sess.org_id)) {
          return { data: null, error: { message: 'NOT_FOUND' } };
        }
        const key = String(args.p_idempotency_key);
        const prior = db.audits.find((a) => a.sessionId === sess.id && a.key === key);
        if (prior) {
          if (prior.action !== 'session.status') {
            return { data: null, error: { message: 'VALIDATION' } };
          }
          return {
            data: { replayed: true, ...(prior.result as Record<string, unknown>) },
            error: null,
          };
        }
        if (sess.version !== Number(args.p_expected_version)) {
          return { data: null, error: { message: 'STALE_VERSION' } };
        }
        if (sess.status === 'closed' || sess.status === args.p_status) {
          return { data: null, error: { message: 'INVALID_TRANSITION' } };
        }
        sess.status = args.p_status;
        sess.version += 1;
        const result = { session: { ...sess } };
        db.audits.push({ action: 'session.status', sessionId: sess.id, key, result });
        return { data: { replayed: false, ...result }, error: null };
      }

      return { data: null, error: { message: `Unknown RPC: ${fnName}` } };
    },
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const exec = async () => {
        if (db.injectFailureFor.has(`from:${table}`)) {
          return {
            data: null,
            error: { code: 'XX000', message: 'FATAL: relation query crashed' },
          };
        }
        if (!userId) return { data: null, error: { code: 'PGRST301', message: 'JWT missing' } };
        if (table === 'queue_sessions') {
          return {
            data: [...db.sessions.values()].filter(
              (s) => isMember(s.org_id) && (!filters.id || s.id === filters.id),
            ),
            error: null,
          };
        }
        if (table === 'organizations') {
          return {
            data: [...db.orgs.values()].filter(
              (o) => isMember(o.id) && (!filters.id || o.id === filters.id),
            ),
            error: null,
          };
        }
        if (table === 'queue_tokens') {
          return {
            data: [...db.tokens.values()].filter(
              (t) =>
                isMember(t.org_id) &&
                (!filters.session_id || t.session_id === filters.session_id) &&
                (!filters.status || t.status === filters.status),
            ),
            error: null,
          };
        }
        return { data: [], error: null };
      };
      const qb: Record<string, any> = {
        select: () => qb,
        eq: (c: string, v: unknown) => {
          filters[c] = v;
          return qb;
        },
        gte: () => qb,
        order: () => qb,
        limit: () => qb,
        maybeSingle: async () => {
          const r = await exec();
          return r.error
            ? r
            : { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: null };
        },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          exec().then(res, rej),
      };
      return qb;
    },
  } as unknown as SupabaseClient<Database>;
}

async function startAttackServer(db: SimulatedState) {
  const logs: string[] = [];
  const app = createApiApp({
    apiOverrides: {
      logSink: (line) => logs.push(line),
      createUserClient: (req) => {
        const auth = req.headers.get('authorization');
        const m = auth ? /^Bearer\s+user:(.+)$/.exec(auth) : null;
        return buildSupabaseClient(db, m ? m[1] : null);
      },
      createAnonClient: () => buildSupabaseClient(db, null),
    },
  });
  const server: http.Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    logs,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

test('Attack & Failure Matrix: 401/404 across every route, RLS 42501 mapping, invalid & oversized payloads', async () => {
  const db = createAttackTestDb();
  const srv = await startAttackServer(db);
  const opA = '11111111-1111-4111-8111-111111111111';
  const outsider = '99999999-9999-4999-8999-999999999999';

  try {
    const anon = createApiClient({ baseUrl: srv.baseUrl });
    const clientA = createApiClient({ baseUrl: srv.baseUrl, getAccessToken: () => `user:${opA}` });
    const clientOut = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${outsider}`,
    });

    const orgRes = await clientA.createOrg({ name: 'Attack Test Clinic' });
    const sessRes = await clientA.openSession(orgRes.org.id, { name: 'Evening' });
    const orgId = orgRes.org.id;
    const sessionId = sessRes.session.id;

    // 1. 401 UNAUTHENTICATED across ALL 6 staff routes
    const staffCalls: Array<() => Promise<unknown>> = [
      () => anon.createOrg({ name: 'No Auth' }),
      () => anon.openSession(orgId, { name: 'No Auth' }),
      () => anon.issueToken(sessionId, {}),
      () => anon.advanceQueue(sessionId, { action: 'complete', expectedVersion: 1 }),
      () => anon.setSessionStatus(sessionId, { status: 'paused', expectedVersion: 1 }),
      () => anon.getSessionState(sessionId),
    ];
    for (const call of staffCalls) {
      await assert.rejects(
        call,
        (e: unknown) => e instanceof ApiClientError && e.httpStatus === 401 && e.code === 'UNAUTHENTICATED',
      );
    }

    // 2. Cross-tenant / non-member -> 404 NOT_FOUND on every org/session route (no 403 existence oracle)
    const crossTenantCalls: Array<() => Promise<unknown>> = [
      () => clientOut.openSession(orgId, { name: 'Hijack' }),
      () => clientOut.issueToken(sessionId, {}),
      () => clientOut.advanceQueue(sessionId, { action: 'complete', expectedVersion: 1 }),
      () => clientOut.setSessionStatus(sessionId, { status: 'closed', expectedVersion: 1 }),
      () => clientOut.getSessionState(sessionId),
    ];
    for (const call of crossTenantCalls) {
      await assert.rejects(
        call,
        (e: unknown) => e instanceof ApiClientError && e.httpStatus === 404 && e.code === 'NOT_FOUND',
      );
    }

    // 3. Unknown IDs & unknown /api path & Postgres 42501 RLS denial -> 404 NOT_FOUND (never 403 leak)
    const missingUuid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await assert.rejects(
      () => clientA.getSessionState(missingUuid),
      (e: unknown) => e instanceof ApiClientError && e.httpStatus === 404,
    );
    const unknownRoute = await fetch(`${srv.baseUrl}/api/nonexistent/route`);
    assert.equal(unknownRoute.status, 404);
    assert.equal((await unknownRoute.json()).error.code, 'NOT_FOUND');

    db.injectRls42501For.add('open_session');
    await assert.rejects(
      () => clientA.openSession(orgId, { name: 'RLS Test' }),
      (e: unknown) => e instanceof ApiClientError && e.httpStatus === 404 && e.code === 'NOT_FOUND',
    );
    db.injectRls42501For.delete('open_session');

    // 4. Invalid UUIDs, strictObject unknown keys, out-of-bounds strings -> 400 VALIDATION
    await assert.rejects(
      () => clientA.openSession('not-a-uuid', { name: 'Bad Org Param' }),
      (e: unknown) => e instanceof ApiClientError && e.httpStatus === 400 && e.code === 'VALIDATION',
    );
    await assert.rejects(
      () => clientA.createOrg({ name: 'A', timezone: 'Mars/Olympus', defaultServiceMinutes: 500 }),
      (e: unknown) => e instanceof ApiClientError && e.httpStatus === 400 && e.code === 'VALIDATION',
    );
    const extraKeyRes = await fetch(`${srv.baseUrl}/api/sessions/${sessionId}/tokens`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer user:${opA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ label: 'OK', injectedField: 'hack' }),
    });
    assert.equal(extraKeyRes.status, 400);
    assert.equal((await extraKeyRes.json()).error.code, 'VALIDATION');

    // 5. Oversized payload (> 64 KB) returns JSON 400 VALIDATION (never Express HTML)
    const bigPayload = JSON.stringify({ name: 'X'.repeat(80_000) });
    const oversizedRes = await fetch(`${srv.baseUrl}/api/orgs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer user:${opA}`,
        'Content-Type': 'application/json',
      },
      body: bigPayload,
    });
    assert.equal(oversizedRes.status, 400);
    const oversizedJson = await oversizedRes.json();
    assert.equal(oversizedJson.error.code, 'VALIDATION');
  } finally {
    await srv.close();
  }
});

test('Two Concurrent Operators, Replayed Requests & Cross-Action Key Reuse', async () => {
  const db = createAttackTestDb();
  const srv = await startAttackServer(db);
  const opA = '11111111-1111-4111-8111-111111111111';
  const opB = '22222222-2222-4222-8222-222222222222';

  try {
    const clientA = createApiClient({ baseUrl: srv.baseUrl, getAccessToken: () => `user:${opA}` });
    const clientB = createApiClient({ baseUrl: srv.baseUrl, getAccessToken: () => `user:${opB}` });

    const orgRes = await clientA.createOrg({ name: 'Dual Operator Clinic' });
    // Grant opB receptionist access in org
    db.members.set(`${orgRes.org.id}:${opB}`, 'receptionist');

    const opened = await clientA.openSession(orgRes.org.id, { name: 'Morning' });
    const sessionId = opened.session.id;

    // Issue 3 tokens
    const tokKey1 = crypto.randomUUID();
    const t1 = await clientA.issueToken(sessionId, { label: 'One', idempotencyKey: tokKey1 });
    await clientB.issueToken(sessionId, { label: 'Two', idempotencyKey: crypto.randomUUID() });
    await clientA.issueToken(sessionId, { label: 'Three', idempotencyKey: crypto.randomUUID() });

    // Cross-action reuse of tokKey1 on advanceQueue fails with 400 VALIDATION
    await assert.rejects(
      () =>
        clientA.advanceQueue(sessionId, {
          action: 'complete',
          expectedVersion: 4,
          idempotencyKey: tokKey1,
        }),
      (e: unknown) => e instanceof ApiClientError && e.code === 'VALIDATION' && e.httpStatus === 400,
    );

    // Operator A & B both read state at version V
    const stateA = await clientA.getSessionState(sessionId);
    const stateB = await clientB.getSessionState(sessionId);
    assert.equal(stateA.session.version, stateB.session.version);

    // Simultaneous race: exactly 1 succeeds, 1 receives 409 STALE_VERSION
    const [resA, resB] = await Promise.allSettled([
      clientA.advanceQueue(sessionId, {
        action: 'complete',
        expectedVersion: stateA.session.version,
        idempotencyKey: crypto.randomUUID(),
      }),
      clientB.advanceQueue(sessionId, {
        action: 'complete',
        expectedVersion: stateB.session.version,
        idempotencyKey: crypto.randomUUID(),
      }),
    ]);

    const winners = [resA, resB].filter((r) => r.status === 'fulfilled');
    const losers = [resA, resB].filter((r) => r.status === 'rejected');
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.ok(losers[0].reason instanceof ApiClientError);
    assert.equal(losers[0].reason.code, 'STALE_VERSION');
    assert.equal(losers[0].reason.httpStatus, 409);

    // Stale operator refreshes authoritative state, then succeeds cleanly
    const refreshed = await clientB.getSessionState(sessionId);
    assert.equal(refreshed.session.version, stateA.session.version + 1);
    const retryKey = crypto.randomUUID();
    const afterRetry = await clientB.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: refreshed.session.version,
      idempotencyKey: retryKey,
    });
    assert.equal(afterRetry.replayed, false);
    assert.equal(afterRetry.serving_token?.token_number, 2);

    // Replayed request with same key returns replayed=true without double-advancing
    const replayedRetry = await clientB.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: refreshed.session.version,
      idempotencyKey: retryKey,
    });
    assert.equal(replayedRetry.replayed, true);
    assert.equal(replayedRetry.session.version, afterRetry.session.version);
    assert.ok(t1.token.public_code);
  } finally {
    await srv.close();
  }
});

test('Failure Injection: DB errors return generic 500 INTERNAL without leaking details and emit ZERO broadcasts', async () => {
  const db = createAttackTestDb();
  const srv = await startAttackServer(db);
  const opA = '11111111-1111-4111-8111-111111111111';

  try {
    const clientA = createApiClient({ baseUrl: srv.baseUrl, getAccessToken: () => `user:${opA}` });
    const orgRes = await clientA.createOrg({ name: 'Failure Injection Clinic' });
    const sessRes = await clientA.openSession(orgRes.org.id, { name: 'Main' });
    const sessionId = sessRes.session.id;

    // Clear prior broadcasts so we assert strictly ZERO new broadcasts occur on failures
    db.broadcasts.length = 0;

    const faultTargets: Array<{ target: string; call: () => Promise<unknown> }> = [
      { target: 'create_organization', call: () => clientA.createOrg({ name: 'Crash Org' }) },
      { target: 'open_session', call: () => clientA.openSession(orgRes.org.id, { name: 'Crash Sess' }) },
      { target: 'issue_token', call: () => clientA.issueToken(sessionId, {}) },
      {
        target: 'advance_queue',
        call: () => clientA.advanceQueue(sessionId, { action: 'complete', expectedVersion: 1 }),
      },
      {
        target: 'set_session_status',
        call: () => clientA.setSessionStatus(sessionId, { status: 'paused', expectedVersion: 1 }),
      },
      { target: 'from:queue_sessions', call: () => clientA.getSessionState(sessionId) },
      {
        target: 'get_public_token_status',
        call: () => clientA.getPublicTokenStatus('0123456789abcdef0123456789abcdef'),
      },
    ];

    for (const { target, call } of faultTargets) {
      db.injectFailureFor.add(target);
      await assert.rejects(call, (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.httpStatus, 500);
        assert.equal(err.code, 'INTERNAL');
        assert.equal(err.message.includes('postgres'), false);
        assert.equal(err.message.includes('10.20.30.40'), false);
        return true;
      });
      db.injectFailureFor.delete(target);
    }

    assert.equal(
      db.broadcasts.length,
      0,
      'Failed RPCs must never emit Realtime broadcasts',
    );
  } finally {
    await srv.close();
  }
});
