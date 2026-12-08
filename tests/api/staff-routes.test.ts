import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  SessionSnapshot,
  TokenSnapshot,
} from '../../database/types/database';
import { ApiClientError, createApiClient } from '../../lib/api-client';
import { createApiApp } from '../../lib/server/expressApp';

interface AuditEntry {
  action: string;
  sessionId: string | null;
  idempotencyKey: string | null;
  result: unknown;
}

/**
 * Deterministic in-memory Postgres RPC + RLS simulator used when Docker/local Supabase CLI
 * is absent in the sandbox. Enforces membership RLS, idempotency_key replay,
 * expected_version CAS, state transitions, and Broadcast capture.
 */
class InMemoryQueueDb {
  orgs = new Map<
    string,
    {
      id: string;
      name: string;
      timezone: string;
      default_service_minutes: number;
      near_turn_threshold: number;
      created_by: string;
      created_at: string;
    }
  >();

  members = new Map<string, 'owner' | 'receptionist'>(); // key: `${orgId}:${userId}`
  sessions = new Map<string, SessionSnapshot>();
  tokens = new Map<string, TokenSnapshot>();
  serviceEvents: Array<{
    org_id: string;
    duration_seconds: number;
    is_valid: boolean;
    ended_at: string;
  }> = [];
  audits: AuditEntry[] = [];
  broadcasts: Array<{ topic: string; event: string; payload: { v: number } }> = [];
  failBroadcast = false;

  private isMember(orgId: string, userId: string): boolean {
    return this.members.has(`${orgId}:${userId}`);
  }

  private findReplay(sessionId: string | null, key: string | null | undefined) {
    if (!key) return null;
    return (
      this.audits.find(
        (a) => a.sessionId === sessionId && a.idempotencyKey === key,
      ) ?? null
    );
  }

  createUserClient(userId: string | null): SupabaseClient<Database> {
    const db = this;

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
            if (db.failBroadcast) {
              return { success: false as const, status: 503, error: 'Simulated failure' };
            }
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
        if (fnName === 'get_public_token_status') {
          const code = String(args.p_code ?? '').trim().toLowerCase();
          const token = [...db.tokens.values()].find((t) => t.public_code === code);
          if (!token) {
            return { data: { found: false }, error: null };
          }
          const session = db.sessions.get(token.session_id);
          const org = session ? db.orgs.get(session.org_id) : undefined;
          if (!session || !org) {
            return { data: { found: false }, error: null };
          }
          const sessionTokens = [...db.tokens.values()].filter(
            (t) => t.session_id === session.id,
          );
          const serving = sessionTokens.find((t) => t.status === 'serving') ?? null;
          const ahead =
            token.status === 'waiting'
              ? sessionTokens.filter(
                  (t) => t.status === 'waiting' && t.sort_seq < token.sort_seq,
                ).length
              : 0;
          return {
            data: {
              found: true,
              org_name: org.name,
              channel: session.public_channel,
              session_status: session.status,
              session_version: session.version,
              token_number: token.token_number,
              token_status: token.status,
              serving_number:
                session.status === 'open' && serving ? serving.token_number : null,
              serving_elapsed_seconds:
                session.status === 'open' && serving ? 30 : null,
              people_ahead: ahead,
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
          const now = new Date().toISOString();
          const org = {
            id,
            name: String(args.p_name),
            timezone: String(args.p_timezone ?? 'Asia/Dhaka'),
            default_service_minutes: Number(args.p_default_service_minutes ?? 7),
            near_turn_threshold: Number(args.p_near_turn_threshold ?? 3),
            created_by: userId,
            created_at: now,
          };
          db.orgs.set(id, org);
          db.members.set(`${id}:${userId}`, 'owner');
          return {
            data: {
              id: org.id,
              name: org.name,
              timezone: org.timezone,
              default_service_minutes: org.default_service_minutes,
              near_turn_threshold: org.near_turn_threshold,
              role: 'owner' as const,
              created_at: org.created_at,
            },
            error: null,
          };
        }

        if (fnName === 'open_session') {
          const orgId = String(args.p_org_id);
          if (!db.orgs.has(orgId) || !db.isMember(orgId, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const idemp = args.p_idempotency_key ?? null;
          const prior = db.audits.find(
            (a) =>
              a.action === 'session.open' &&
              a.idempotencyKey === idemp &&
              idemp !== null &&
              (a.result as { session: SessionSnapshot }).session.org_id === orgId,
          );
          if (prior) {
            return {
              data: {
                replayed: true,
                session: { ...(prior.result as { session: SessionSnapshot }).session },
              },
              error: null,
            };
          }

          const hasActive = [...db.sessions.values()].some(
            (s) => s.org_id === orgId && (s.status === 'open' || s.status === 'paused'),
          );
          if (hasActive) {
            return { data: null, error: { message: 'SESSION_ALREADY_ACTIVE' } };
          }

          const now = new Date().toISOString();
          const session: SessionSnapshot = {
            id: crypto.randomUUID(),
            org_id: orgId,
            name: String(args.p_name),
            session_date: now.slice(0, 10),
            status: 'open',
            version: 1,
            last_token_number: 0,
            last_seq: 0,
            public_channel: crypto.randomBytes(16).toString('hex'),
            paused_at: null,
            closed_at: null,
            created_at: now,
          };
          db.sessions.set(session.id, session);
          db.audits.push({
            action: 'session.open',
            sessionId: session.id,
            idempotencyKey: idemp,
            result: { session },
          });
          return { data: { replayed: false, session: { ...session } }, error: null };
        }

        if (fnName === 'issue_token') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const idemp = args.p_idempotency_key ?? null;
          const replay = db.findReplay(session.id, idemp);
          if (replay) {
            if (replay.action !== 'token.issue') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: {
                replayed: true,
                ...(replay.result as { session: SessionSnapshot; token: TokenSnapshot }),
              },
              error: null,
            };
          }
          if (session.status === 'closed') {
            return { data: null, error: { message: 'SESSION_CLOSED' } };
          }

          session.last_token_number += 1;
          session.last_seq += 1;
          session.version += 1;

          const token: TokenSnapshot = {
            id: crypto.randomUUID(),
            org_id: session.org_id,
            session_id: session.id,
            token_number: session.last_token_number,
            sort_seq: session.last_seq,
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
          const result = {
            session: { ...session },
            token: { ...token },
          };
          db.audits.push({
            action: 'token.issue',
            sessionId: session.id,
            idempotencyKey: idemp,
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'advance_queue') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const idemp = String(args.p_idempotency_key);
          const expectedAction = `queue.${args.p_action}`;
          const replay = db.findReplay(session.id, idemp);
          if (replay) {
            if (replay.action !== expectedAction) {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: {
                replayed: true,
                ...(replay.result as Record<string, unknown>),
              },
              error: null,
            };
          }
          if (session.version !== Number(args.p_expected_version)) {
            return { data: null, error: { message: 'STALE_VERSION' } };
          }
          if (session.status === 'closed') {
            return { data: null, error: { message: 'SESSION_CLOSED' } };
          }
          if (session.status === 'paused') {
            return { data: null, error: { message: 'SESSION_PAUSED' } };
          }

          const sessionTokens = [...db.tokens.values()].filter(
            (t) => t.session_id === session.id,
          );
          const currentServing =
            sessionTokens.find((t) => t.status === 'serving') ?? null;
          const nextWaiting =
            sessionTokens
              .filter((t) => t.status === 'waiting')
              .sort((a, b) => a.sort_seq - b.sort_seq)[0] ?? null;

          if (args.p_action === 'skip') {
            if (!currentServing) {
              return { data: null, error: { message: 'NOTHING_TO_SKIP' } };
            }
            currentServing.status = 'skipped';
            currentServing.finished_at = new Date().toISOString();
            currentServing.skipped_reason = args.p_reason ?? null;
          } else {
            if (!currentServing && !nextWaiting) {
              return { data: null, error: { message: 'NO_WAITING_TOKEN' } };
            }
            if (currentServing) {
              currentServing.status = 'completed';
              currentServing.finished_at = new Date().toISOString();
              if (!currentServing.interrupted) {
                db.serviceEvents.push({
                  org_id: session.org_id,
                  duration_seconds: 300,
                  is_valid: true,
                  ended_at: new Date().toISOString(),
                });
              }
            }
          }

          let newServing: TokenSnapshot | null = null;
          if (nextWaiting) {
            nextWaiting.status = 'serving';
            nextWaiting.serving_started_at = new Date().toISOString();
            newServing = { ...nextWaiting };
          }

          session.version += 1;
          const result = {
            session: { ...session },
            finished_token_id: currentServing ? currentServing.id : null,
            serving_token: newServing,
          };
          db.audits.push({
            action: expectedAction,
            sessionId: session.id,
            idempotencyKey: idemp,
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'set_session_status') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const idemp = String(args.p_idempotency_key);
          const replay = db.findReplay(session.id, idemp);
          if (replay) {
            if (replay.action !== 'session.status') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: {
                replayed: true,
                ...(replay.result as Record<string, unknown>),
              },
              error: null,
            };
          }
          if (session.version !== Number(args.p_expected_version)) {
            return { data: null, error: { message: 'STALE_VERSION' } };
          }
          const target = args.p_status as SessionSnapshot['status'];
          if (session.status === 'closed' || session.status === target) {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }

          const now = new Date().toISOString();
          if (target === 'paused') {
            session.status = 'paused';
            session.paused_at = now;
            for (const tok of db.tokens.values()) {
              if (tok.session_id === session.id && tok.status === 'serving') {
                tok.interrupted = true;
              }
            }
          } else if (target === 'open') {
            session.status = 'open';
            session.paused_at = null;
          } else if (target === 'closed') {
            session.status = 'closed';
            session.closed_at = now;
            for (const tok of db.tokens.values()) {
              if (tok.session_id === session.id) {
                if (tok.status === 'serving') {
                  tok.status = 'completed';
                  tok.interrupted = true;
                  tok.finished_at = now;
                } else if (tok.status === 'waiting') {
                  tok.status = 'cancelled';
                  tok.finished_at = now;
                }
              }
            }
          }
          session.version += 1;
          const result = { session: { ...session } };
          db.audits.push({
            action: 'session.status',
            sessionId: session.id,
            idempotencyKey: idemp,
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        return { data: null, error: { message: `Unknown RPC: ${fnName}` } };
      },
      from(table: string) {
        const filters: Record<string, unknown> = {};
        let orderAsc = true;
        let limitCount: number | null = null;

        const execute = async () => {
          if (!userId) {
            return { data: null, error: { code: 'PGRST301', message: 'JWT missing' } };
          }

          if (table === 'queue_sessions') {
            const rows = [...db.sessions.values()].filter(
              (s) =>
                db.isMember(s.org_id, userId) &&
                (!filters.id || s.id === filters.id),
            );
            return { data: rows, error: null };
          }
          if (table === 'organizations') {
            const rows = [...db.orgs.values()]
              .filter(
                (o) =>
                  db.isMember(o.id, userId) &&
                  (!filters.id || o.id === filters.id),
              )
              .map(({ created_by: _cb, created_at: _ca, ...rest }) => rest);
            return { data: rows, error: null };
          }
          if (table === 'queue_tokens') {
            let rows = [...db.tokens.values()].filter(
              (t) =>
                db.isMember(t.org_id, userId) &&
                (!filters.session_id || t.session_id === filters.session_id) &&
                (!filters.status || t.status === filters.status),
            );
            rows.sort((a, b) =>
              orderAsc ? a.sort_seq - b.sort_seq : b.sort_seq - a.sort_seq,
            );
            if (limitCount !== null) {
              rows = rows.slice(0, limitCount);
            }
            return { data: rows, error: null };
          }
          if (table === 'service_events') {
            let rows = db.serviceEvents.filter(
              (e) =>
                db.isMember(e.org_id, userId) &&
                (!filters.org_id || e.org_id === filters.org_id) &&
                (filters.is_valid === undefined || e.is_valid === filters.is_valid),
            );
            if (limitCount !== null) {
              rows = rows.slice(0, limitCount);
            }
            return { data: rows, error: null };
          }
          return { data: [], error: null };
        };

        const queryBuilder: Record<string, any> = {
          select() {
            return queryBuilder;
          },
          eq(col: string, val: unknown) {
            filters[col] = val;
            return queryBuilder;
          },
          gte() {
            return queryBuilder;
          },
          order(_col: string, opts?: { ascending?: boolean }) {
            orderAsc = opts?.ascending !== false;
            return queryBuilder;
          },
          limit(n: number) {
            limitCount = n;
            return queryBuilder;
          },
          async maybeSingle() {
            const res = await execute();
            if (res.error) return res;
            return {
              data: Array.isArray(res.data) ? (res.data[0] ?? null) : null,
              error: null,
            };
          },
          then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
            return execute().then(resolve, reject);
          },
        };
        return queryBuilder;
      },
    } as unknown as SupabaseClient<Database>;
  }
}

async function startTestServer(db: InMemoryQueueDb) {
  const logs: string[] = [];
  const app = createApiApp({
    apiOverrides: {
      logSink: (line) => logs.push(line),
      createUserClient: (req) => {
        const auth = req.headers.get('authorization');
        const match = auth ? /^Bearer\s+user:(.+)$/.exec(auth) : null;
        return db.createUserClient(match ? match[1] : null);
      },
      createAnonClient: () => db.createUserClient(null),
    },
  });

  const server: http.Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    logs,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

test('P0 Staff Routes: auth, org, session, idempotency, 20 parallel calls, stale version, paused/closed, broadcast & cross-tenant SEC-01/02', async () => {
  const db = new InMemoryQueueDb();
  const srv = await startTestServer(db);
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const strangerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  try {
    const anonClient = createApiClient({ baseUrl: srv.baseUrl });
    const ownerClient = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${ownerId}`,
    });
    const strangerClient = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${strangerId}`,
    });

    // 1. Health & 401 guard
    const health = await anonClient.healthCheck();
    assert.equal(health.ok, true);

    await assert.rejects(
      () => anonClient.createOrg({ name: 'Unauth Clinic' }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'UNAUTHENTICATED' &&
        e.httpStatus === 401,
    );

    // 2. Create organization
    const createdOrg = await ownerClient.createOrg({
      name: "Dr. Karim's Chamber",
      timezone: 'Asia/Dhaka',
      defaultServiceMinutes: 7,
      nearTurnThreshold: 3,
    });
    assert.equal(createdOrg.org.role, 'owner');
    const orgId = createdOrg.org.id;

    // 3. Cross-tenant openSession denied with 404 NOT_FOUND (SEC-02)
    await assert.rejects(
      () => strangerClient.openSession(orgId, { name: 'Hijack' }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'NOT_FOUND' &&
        e.httpStatus === 404,
    );

    // 4. Open session + idempotent replay + duplicate rejection
    const openKey = crypto.randomUUID();
    const opened1 = await ownerClient.openSession(orgId, {
      name: 'Evening Chamber',
      idempotencyKey: openKey,
    });
    assert.equal(opened1.replayed, false);
    assert.equal(opened1.session.version, 1);
    const sessionId = opened1.session.id;

    const openedReplay = await ownerClient.openSession(orgId, {
      name: 'Evening Chamber',
      idempotencyKey: openKey,
    });
    assert.equal(openedReplay.replayed, true);
    assert.equal(openedReplay.session.id, sessionId);

    await assert.rejects(
      () =>
        ownerClient.openSession(orgId, {
          name: 'Second Chamber',
          idempotencyKey: crypto.randomUUID(),
        }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'SESSION_ALREADY_ACTIVE' &&
        e.httpStatus === 409,
    );

    // 5. Issue token double-submit replay -> one effect
    const tokenKey = crypto.randomUUID();
    const tok1 = await ownerClient.issueToken(sessionId, {
      label: 'Patient A',
      idempotencyKey: tokenKey,
    });
    const tok1Replay = await ownerClient.issueToken(sessionId, {
      label: 'Patient A',
      idempotencyKey: tokenKey,
    });
    assert.equal(tok1.replayed, false);
    assert.equal(tok1Replay.replayed, true);
    assert.equal(tok1.token.token_number, 1);
    assert.equal(tok1Replay.token.id, tok1.token.id);

    // 6. 20 parallel issueToken calls -> monotonic 2..21, zero duplicates
    const parallelIssues = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        ownerClient.issueToken(sessionId, {
          label: `Walk-in ${i + 2}`,
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    );
    const issuedNumbers = parallelIssues
      .map((r) => r.token.token_number)
      .sort((a, b) => a - b);
    assert.deepEqual(
      issuedNumbers,
      Array.from({ length: 20 }, (_, i) => i + 2),
    );

    // 7. Read authoritative state via GET /api/sessions/:id/state & verify SEC-01/02 cross-tenant denial
    const state = await ownerClient.getSessionState(sessionId);
    assert.equal(state.session.version, 22);
    assert.equal(state.waiting_count, 21);
    assert.equal(state.serving_token, null);

    await assert.rejects(
      () => strangerClient.getSessionState(sessionId),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'NOT_FOUND' &&
        e.httpStatus === 404,
    );

    // 8. 20 parallel advanceQueue calls racing on same expectedVersion -> exactly 1 succeeds, 19 get 409 STALE_VERSION
    const raceResults = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        ownerClient.advanceQueue(sessionId, {
          action: 'complete',
          expectedVersion: state.session.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    );
    const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
    const rejected = raceResults.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 19);
    for (const rej of rejected) {
      assert.ok(rej.reason instanceof ApiClientError);
      assert.equal(rej.reason.code, 'STALE_VERSION');
      assert.equal(rej.reason.httpStatus, 409);
    }

    const afterRaceVersion = fulfilled[0].value.session.version;
    assert.equal(fulfilled[0].value.serving_token?.token_number, 1);

    // 9. Advance double-submit replay -> same serving token, zero extra advance
    const advKey = crypto.randomUUID();
    const adv1 = await ownerClient.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: afterRaceVersion,
      idempotencyKey: advKey,
    });
    const advReplay = await ownerClient.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: afterRaceVersion,
      idempotencyKey: advKey,
    });
    assert.equal(adv1.replayed, false);
    assert.equal(advReplay.replayed, true);
    assert.equal(advReplay.serving_token?.token_number, 2);

    // 10. Broadcast fallback sent { v } on queue_changed AND broadcast failure never breaks request
    assert.equal(
      db.broadcasts.some(
        (b) =>
          b.topic === `q:${opened1.session.public_channel}` &&
          b.event === 'queue_changed' &&
          b.payload.v === adv1.session.version,
      ),
      true,
    );

    db.failBroadcast = true;
    const skipWhileBroadcastDown = await ownerClient.advanceQueue(sessionId, {
      action: 'skip',
      expectedVersion: adv1.session.version,
      idempotencyKey: crypto.randomUUID(),
      reason: 'No show',
    });
    assert.equal(skipWhileBroadcastDown.serving_token?.token_number, 3);
    db.failBroadcast = false;

    // 11. Pause -> advanceQueue returns SESSION_PAUSED (409), Resume -> works, Close -> terminal SESSION_CLOSED (409)
    const paused = await ownerClient.setSessionStatus(sessionId, {
      status: 'paused',
      expectedVersion: skipWhileBroadcastDown.session.version,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(paused.session.status, 'paused');

    await assert.rejects(
      () =>
        ownerClient.advanceQueue(sessionId, {
          action: 'complete',
          expectedVersion: paused.session.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'SESSION_PAUSED' &&
        e.httpStatus === 409,
    );

    const resumed = await ownerClient.setSessionStatus(sessionId, {
      status: 'open',
      expectedVersion: paused.session.version,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(resumed.session.status, 'open');

    const closed = await ownerClient.setSessionStatus(sessionId, {
      status: 'closed',
      expectedVersion: resumed.session.version,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(closed.session.status, 'closed');

    await assert.rejects(
      () =>
        ownerClient.issueToken(sessionId, {
          label: 'Late',
          idempotencyKey: crypto.randomUUID(),
        }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'SESSION_CLOSED' &&
        e.httpStatus === 409,
    );

    await assert.rejects(
      () =>
        ownerClient.setSessionStatus(sessionId, {
          status: 'open',
          expectedVersion: closed.session.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'INVALID_TRANSITION' &&
        e.httpStatus === 409,
    );

    // 12. Malformed JSON over HTTP Express returns 400 VALIDATION (never Express HTML 400)
    const badJsonRes = await fetch(`${srv.baseUrl}/api/orgs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer user:${ownerId}`,
        'Content-Type': 'application/json',
      },
      body: '{"name": ',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonBody.error.code, 'VALIDATION');
  } finally {
    await srv.close();
  }
});

test('Postman Collection P0 Staff items execute end-to-end against HTTP server', async () => {
  const db = new InMemoryQueueDb();
  const srv = await startTestServer(db);
  const collectionPath = path.resolve(
    process.cwd(),
    'postman/QueuePulse.postman_collection.json',
  );
  const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8')) as {
    item: Array<{
      name: string;
      request: {
        method: string;
        header?: Array<{ key: string; value: string }>;
        body?: { raw?: string };
        url: string;
      };
    }>;
  };

  const vars: Record<string, string> = {
    baseUrl: srv.baseUrl,
    accessToken: 'user:cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    orgId: '',
    sessionId: '',
    expectedVersion: '1',
    publicCode: '',
  };

  const substitute = (input: string) =>
    input
      .replace(/\{\{\$guid\}\}/g, () => crypto.randomUUID())
      .replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (_, k: string) => vars[k] ?? '');

  try {
    for (const item of collection.item) {
      const url = substitute(item.request.url);
      const headers: Record<string, string> = {};
      for (const h of item.request.header ?? []) {
        headers[h.key] = substitute(h.value);
      }
      const body = item.request.body?.raw
        ? substitute(item.request.body.raw)
        : undefined;

      const res = await fetch(url, {
        method: item.request.method,
        headers,
        ...(body !== undefined ? { body } : {}),
      });
      const json = (await res.json()) as Record<string, any>;
      assert.equal(
        res.ok,
        true,
        `Postman item "${item.name}" failed (${res.status}): ${JSON.stringify(json)}`,
      );

      if (item.name === 'Create Organization') {
        vars.orgId = json.org.id;
      } else if (item.name === 'Open Queue Session') {
        vars.sessionId = json.session.id;
        vars.expectedVersion = String(json.session.version);
      } else if (item.name === 'Issue Token') {
        vars.expectedVersion = String(json.session.version);
        vars.publicCode = json.token.public_code;
      } else if (json.session?.version !== undefined) {
        vars.expectedVersion = String(json.session.version);
      }
    }

    assert.ok(vars.orgId);
    assert.ok(vars.sessionId);
    assert.ok(vars.publicCode);
    assert.equal(Number(vars.expectedVersion) >= 5, true);
  } finally {
    await srv.close();
  }
});
