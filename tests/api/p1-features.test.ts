import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type http from 'node:http';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  OrgRole,
  SessionSnapshot,
  TokenSnapshot,
} from '../../database/types/database';
import { ApiClientError, createApiClient } from '../../lib/api-client';
import { createApiApp } from '../../lib/server/expressApp';

interface AuditRow {
  id: number;
  org_id: string;
  session_id: string | null;
  actor_id: string | null;
  action: string;
  token_id: string | null;
  idempotency_key: string | null;
  details: Record<string, unknown>;
  created_at: string;
  result: unknown;
}

class InMemoryP1Db {
  profiles = new Map<
    string,
    { id: string; full_name: string; is_platform_admin: boolean; created_at: string }
  >();
  authUsers = new Set<string>();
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
  members = new Map<string, { org_id: string; user_id: string; role: OrgRole; created_at: string }>();
  sessions = new Map<string, SessionSnapshot>();
  tokens = new Map<string, TokenSnapshot>();
  serviceEvents: Array<{
    id: string;
    org_id: string;
    session_id: string;
    token_id: string;
    duration_seconds: number;
    is_valid: boolean;
    invalid_reason: string | null;
    ended_at: string;
  }> = [];
  audits: AuditRow[] = [];
  nextAuditId = 1;
  broadcasts: Array<{ topic: string; event: string; payload: { v: number } }> = [];
  adminViewsQueriedByUserClient = false;

  registerUser(userId: string, opts: { fullName?: string; isPlatformAdmin?: boolean } = {}) {
    this.authUsers.add(userId);
    this.profiles.set(userId, {
      id: userId,
      full_name: opts.fullName ?? 'Staff Member',
      is_platform_admin: opts.isPlatformAdmin ?? false,
      created_at: new Date().toISOString(),
    });
  }

  private getRole(orgId: string, userId: string): OrgRole | null {
    return this.members.get(`${orgId}:${userId}`)?.role ?? null;
  }

  private isMember(orgId: string, userId: string): boolean {
    return this.getRole(orgId, userId) !== null;
  }

  private isOwner(orgId: string, userId: string): boolean {
    return this.getRole(orgId, userId) === 'owner';
  }

  private findReplay(sessionId: string, idempotencyKey: string | null | undefined) {
    if (!idempotencyKey) return null;
    return (
      this.audits.find(
        (a) => a.session_id === sessionId && a.idempotency_key === idempotencyKey,
      ) ?? null
    );
  }

  private pushAudit(entry: Omit<AuditRow, 'id' | 'created_at'> & { created_at?: string }) {
    const row: AuditRow = {
      id: this.nextAuditId++,
      created_at: entry.created_at ?? new Date().toISOString(),
      ...entry,
    };
    this.audits.push(row);
    return row;
  }

  createAdminServiceClient(): SupabaseClient<Database> {
    const db = this;
    return {
      from(table: string) {
        let limitCount = 100;
        const execute = async () => {
          if (table === 'admin_overview') {
            const activeSessions = [...db.sessions.values()].filter(
              (s) => s.status === 'open' || s.status === 'paused',
            ).length;
            return {
              data: [
                {
                  total_organizations: db.orgs.size,
                  active_sessions: activeSessions,
                  sessions_today_utc: db.sessions.size,
                  tokens_today_utc: db.tokens.size,
                  valid_services_today_utc: db.serviceEvents.filter((e) => e.is_valid).length,
                  interrupted_services_today_utc: db.serviceEvents.filter(
                    (e) => !e.is_valid && e.invalid_reason === 'interrupted',
                  ).length,
                  generated_at: new Date().toISOString(),
                },
              ],
              error: null,
            };
          }
          if (table === 'admin_org_summary') {
            const rows = [...db.orgs.values()]
              .map((o) => {
                const memberCount = [...db.members.values()].filter(
                  (m) => m.org_id === o.id,
                ).length;
                const activeSession = [...db.sessions.values()].find(
                  (s) => s.org_id === o.id && (s.status === 'open' || s.status === 'paused'),
                );
                const tokensToday = [...db.tokens.values()].filter(
                  (t) => t.org_id === o.id,
                ).length;
                return {
                  org_id: o.id,
                  org_name: o.name,
                  timezone: o.timezone,
                  created_at: o.created_at,
                  member_count: memberCount,
                  active_session_status: activeSession?.status ?? null,
                  tokens_today_utc: tokensToday,
                };
              })
              .slice(0, limitCount);
            return { data: rows, error: null };
          }
          return { data: null, error: { code: '42501', message: 'Forbidden' } };
        };

        const qb: Record<string, any> = {
          select() {
            return qb;
          },
          order() {
            return qb;
          },
          limit(n: number) {
            limitCount = n;
            return qb;
          },
          async maybeSingle() {
            const res = await execute();
            if (res.error) return res;
            return { data: res.data?.[0] ?? null, error: null };
          },
          then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
            return execute().then(resolve, reject);
          },
        };
        return qb;
      },
    } as unknown as SupabaseClient<Database>;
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
            db.broadcasts.push({ topic, event, payload });
            return { success: true as const };
          },
        };
      },
      async removeChannel() {
        return 'ok' as const;
      },
      async rpc(fnName: string, args: Record<string, any>) {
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
          db.members.set(`${id}:${userId}`, {
            org_id: id,
            user_id: userId,
            role: 'owner',
            created_at: now,
          });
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
          db.pushAudit({
            org_id: orgId,
            session_id: session.id,
            actor_id: userId,
            action: 'session.open',
            token_id: null,
            idempotency_key: args.p_idempotency_key ?? null,
            details: {},
            result: { session },
          });
          return { data: { replayed: false, session: { ...session } }, error: null };
        }

        if (fnName === 'issue_token') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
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
          const result = { session: { ...session }, token: { ...token } };
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: 'token.issue',
            token_id: token.id,
            idempotency_key: args.p_idempotency_key ?? null,
            details: { token_number: token.token_number },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'advance_queue') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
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
                  id: crypto.randomUUID(),
                  org_id: session.org_id,
                  session_id: session.id,
                  token_id: currentServing.id,
                  duration_seconds: 240,
                  is_valid: true,
                  invalid_reason: null,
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
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: `queue.${args.p_action}`,
            token_id: newServing?.id ?? currentServing?.id ?? null,
            idempotency_key: args.p_idempotency_key,
            details: {
              finished_token_id: currentServing?.id ?? null,
              next_serving_token_id: newServing?.id ?? null,
            },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'set_session_status') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          if (session.version !== Number(args.p_expected_version)) {
            return { data: null, error: { message: 'STALE_VERSION' } };
          }
          const target = args.p_status as SessionSnapshot['status'];
          if (session.status === 'closed' || session.status === target) {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }
          const now = new Date().toISOString();
          session.status = target;
          if (target === 'paused') {
            session.paused_at = now;
          } else if (target === 'open') {
            session.paused_at = null;
          } else if (target === 'closed') {
            session.closed_at = now;
          }
          session.version += 1;
          const result = { session: { ...session } };
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: 'session.status',
            token_id: null,
            idempotency_key: args.p_idempotency_key,
            details: { status: target },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'recall_token') {
          const token = db.tokens.get(String(args.p_token_id));
          if (!token) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const session = db.sessions.get(token.session_id);
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const replay = db.findReplay(session.id, args.p_idempotency_key);
          if (replay) {
            if (replay.action !== 'token.recall') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: { replayed: true, ...(replay.result as Record<string, unknown>) },
              error: null,
            };
          }
          if (session.version !== Number(args.p_expected_version)) {
            return { data: null, error: { message: 'STALE_VERSION' } };
          }
          if (session.status === 'closed') {
            return { data: null, error: { message: 'SESSION_CLOSED' } };
          }
          if (token.status !== 'skipped') {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }
          session.last_seq += 1;
          session.version += 1;
          token.status = 'waiting';
          token.sort_seq = session.last_seq;
          token.interrupted = false;
          token.serving_started_at = null;
          token.finished_at = null;
          token.skipped_reason = null;

          const result = { session: { ...session }, token: { ...token } };
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: 'token.recall',
            token_id: token.id,
            idempotency_key: args.p_idempotency_key,
            details: { token_number: token.token_number, new_sort_seq: token.sort_seq },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'cancel_token') {
          const token = db.tokens.get(String(args.p_token_id));
          if (!token) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const session = db.sessions.get(token.session_id);
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const replay = db.findReplay(session.id, args.p_idempotency_key);
          if (replay) {
            if (replay.action !== 'token.cancel') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: { replayed: true, ...(replay.result as Record<string, unknown>) },
              error: null,
            };
          }
          if (session.version !== Number(args.p_expected_version)) {
            return { data: null, error: { message: 'STALE_VERSION' } };
          }
          if (session.status === 'closed') {
            return { data: null, error: { message: 'SESSION_CLOSED' } };
          }
          if (token.status !== 'waiting') {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }
          token.status = 'cancelled';
          token.finished_at = new Date().toISOString();
          session.version += 1;

          const result = { session: { ...session }, token: { ...token } };
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: 'token.cancel',
            token_id: token.id,
            idempotency_key: args.p_idempotency_key,
            details: { token_number: token.token_number },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'undo_last_action') {
          const session = db.sessions.get(String(args.p_session_id));
          if (!session || !db.isMember(session.org_id, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const replay = db.findReplay(session.id, args.p_idempotency_key);
          if (replay) {
            if (replay.action !== 'queue.undo') {
              return { data: null, error: { message: 'VALIDATION' } };
            }
            return {
              data: { replayed: true, ...(replay.result as Record<string, unknown>) },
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

          const lastAudit = [...db.audits]
            .filter((a) => a.session_id === session.id)
            .sort((a, b) => b.id - a.id)[0];

          if (
            !lastAudit ||
            (lastAudit.action !== 'queue.complete' && lastAudit.action !== 'queue.skip')
          ) {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }
          if (Date.now() - Date.parse(lastAudit.created_at) > 30_000) {
            return { data: null, error: { message: 'INVALID_TRANSITION' } };
          }

          const finishedId = lastAudit.details.finished_token_id as string | null;
          const nextId = lastAudit.details.next_serving_token_id as string | null;

          if (nextId) {
            const nextTok = db.tokens.get(nextId);
            if (!nextTok || nextTok.status !== 'serving') {
              return { data: null, error: { message: 'INVALID_TRANSITION' } };
            }
            nextTok.status = 'waiting';
            nextTok.serving_started_at = null;
            nextTok.finished_at = null;
          }

          let restoredServing: TokenSnapshot | null = null;
          if (finishedId) {
            db.serviceEvents = db.serviceEvents.filter(
              (se) => !(se.token_id === finishedId && se.session_id === session.id),
            );
            const finTok = db.tokens.get(finishedId);
            if (!finTok || (finTok.status !== 'completed' && finTok.status !== 'skipped')) {
              return { data: null, error: { message: 'INVALID_TRANSITION' } };
            }
            finTok.status = 'serving';
            finTok.finished_at = null;
            finTok.skipped_reason = null;
            restoredServing = { ...finTok };
          }

          session.version += 1;
          const result = {
            session: { ...session },
            undone_action: lastAudit.action,
            serving_token: restoredServing,
          };
          db.pushAudit({
            org_id: session.org_id,
            session_id: session.id,
            actor_id: userId,
            action: 'queue.undo',
            token_id: finishedId ?? nextId,
            idempotency_key: args.p_idempotency_key,
            details: {
              undone_audit_id: lastAudit.id,
              undone_action: lastAudit.action,
            },
            result,
          });
          return { data: { replayed: false, ...result }, error: null };
        }

        if (fnName === 'add_member') {
          const orgId = String(args.p_org_id);
          const targetUserId = String(args.p_user_id);
          const role = (args.p_role ?? 'receptionist') as OrgRole;

          if (!db.isOwner(orgId, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          if (!db.orgs.has(orgId) || !db.authUsers.has(targetUserId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const key = `${orgId}:${targetUserId}`;
          const existing = db.members.get(key);
          if (existing) {
            return {
              data: {
                added: false,
                org_id: existing.org_id,
                user_id: existing.user_id,
                role: existing.role,
                created_at: existing.created_at,
              },
              error: null,
            };
          }
          const member = {
            org_id: orgId,
            user_id: targetUserId,
            role,
            created_at: new Date().toISOString(),
          };
          db.members.set(key, member);
          db.pushAudit({
            org_id: orgId,
            session_id: null,
            actor_id: userId,
            action: 'member.add',
            token_id: null,
            idempotency_key: null,
            details: { target_user_id: targetUserId, role },
            result: member,
          });
          return { data: { added: true, ...member }, error: null };
        }

        if (fnName === 'get_org_reports') {
          const orgId = String(args.p_org_id);
          const days = Number(args.p_days ?? 30);
          if (!db.isOwner(orgId, userId)) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const org = db.orgs.get(orgId);
          if (!org) {
            return { data: null, error: { message: 'NOT_FOUND' } };
          }
          const orgTokens = [...db.tokens.values()].filter((t) => t.org_id === orgId);
          const orgEvents = db.serviceEvents.filter((e) => e.org_id === orgId && e.is_valid);
          const avgService =
            orgEvents.length > 0
              ? Math.round(
                  orgEvents.reduce((acc, e) => acc + e.duration_seconds, 0) / orgEvents.length,
                )
              : null;
          const dayMap = new Map<
            string,
            { total: number; completed: number; skipped: number; cancelled: number }
          >();
          const hourMap = new Map<number, number>();
          for (const tok of orgTokens) {
            const day = tok.created_at.slice(0, 10);
            const bucket = dayMap.get(day) ?? {
              total: 0,
              completed: 0,
              skipped: 0,
              cancelled: 0,
            };
            bucket.total += 1;
            if (tok.status === 'completed') bucket.completed += 1;
            if (tok.status === 'skipped') bucket.skipped += 1;
            if (tok.status === 'cancelled') bucket.cancelled += 1;
            dayMap.set(day, bucket);
            const hr = new Date(tok.created_at).getUTCHours();
            hourMap.set(hr, (hourMap.get(hr) ?? 0) + 1);
          }

          return {
            data: {
              org_id: org.id,
              timezone: org.timezone,
              window_days: days,
              total_tokens: orgTokens.length,
              avg_service_seconds: avgService,
              avg_wait_seconds: 60,
              tokens_per_day: [...dayMap.entries()].map(([day, counts]) => ({
                day,
                total_tokens: counts.total,
                completed_tokens: counts.completed,
                skipped_tokens: counts.skipped,
                cancelled_tokens: counts.cancelled,
              })),
              peak_hours: [...hourMap.entries()].map(([hour, token_count]) => ({
                hour,
                token_count,
              })),
            },
            error: null,
          };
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
          if (table === 'admin_overview' || table === 'admin_org_summary') {
            db.adminViewsQueriedByUserClient = true;
            return { data: null, error: { code: '42501', message: 'permission denied' } };
          }
          if (table === 'profiles') {
            const row = db.profiles.get(userId);
            if (!row || (filters.id && filters.id !== userId)) {
              return { data: [], error: null };
            }
            return { data: [row], error: null };
          }
          if (table === 'organization_members') {
            const rows = [...db.members.values()].filter(
              (m) =>
                db.isMember(m.org_id, userId) &&
                (!filters.org_id || m.org_id === filters.org_id) &&
                (!filters.user_id || m.user_id === filters.user_id),
            );
            return { data: rows, error: null };
          }
          if (table === 'audit_logs') {
            let rows = db.audits
              .filter(
                (a) =>
                  db.isOwner(a.org_id, userId) &&
                  (!filters.org_id || a.org_id === filters.org_id),
              )
              .map(({ result: _res, ...rest }) => rest);
            rows.sort((a, b) => (orderAsc ? a.id - b.id : b.id - a.id));
            if (limitCount !== null) {
              rows = rows.slice(0, limitCount);
            }
            return { data: rows, error: null };
          }
          if (table === 'queue_sessions') {
            return {
              data: [...db.sessions.values()].filter(
                (s) => db.isMember(s.org_id, userId) && (!filters.id || s.id === filters.id),
              ),
              error: null,
            };
          }
          if (table === 'organizations') {
            return {
              data: [...db.orgs.values()].filter(
                (o) => db.isMember(o.id, userId) && (!filters.id || o.id === filters.id),
              ),
              error: null,
            };
          }
          if (table === 'queue_tokens') {
            const rows = [...db.tokens.values()]
              .filter(
                (t) =>
                  db.isMember(t.org_id, userId) &&
                  (!filters.session_id || t.session_id === filters.session_id) &&
                  (!filters.status || t.status === filters.status),
              )
              .sort((a, b) => (orderAsc ? a.sort_seq - b.sort_seq : b.sort_seq - a.sort_seq));
            return { data: limitCount !== null ? rows.slice(0, limitCount) : rows, error: null };
          }
          if (table === 'service_events') {
            return {
              data: db.serviceEvents.filter(
                (e) => db.isMember(e.org_id, userId) && (!filters.org_id || e.org_id === filters.org_id),
              ),
              error: null,
            };
          }
          return { data: [], error: null };
        };

        const qb: Record<string, any> = {
          select() {
            return qb;
          },
          eq(col: string, val: unknown) {
            filters[col] = val;
            return qb;
          },
          gte() {
            return qb;
          },
          order(_col: string, opts?: { ascending?: boolean }) {
            orderAsc = opts?.ascending !== false;
            return qb;
          },
          limit(n: number) {
            limitCount = n;
            return qb;
          },
          async maybeSingle() {
            const res = await execute();
            if (res.error) return res;
            return { data: res.data?.[0] ?? null, error: null };
          },
          then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
            return execute().then(resolve, reject);
          },
        };
        return qb;
      },
    } as unknown as SupabaseClient<Database>;
  }
}

async function startP1TestServer(db: InMemoryP1Db) {
  const logs: string[] = [];
  const app = createApiApp({
    adminSupabase: db.createAdminServiceClient(),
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
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    logs,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

test('P1 Queue Actions: pause/resume/close, recall skipped, cancel waiting, undo <= 30s & > 30s expiry', async () => {
  const db = new InMemoryP1Db();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const receptionistId = '22222222-2222-4222-8222-222222222222';
  const strangerId = '33333333-3333-4333-8333-333333333333';
  db.registerUser(ownerId, { fullName: 'Dr. Karim' });
  db.registerUser(receptionistId, { fullName: 'Nadia Reception' });
  db.registerUser(strangerId, { fullName: 'Stranger' });

  const srv = await startP1TestServer(db);
  try {
    const owner = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${ownerId}`,
    });
    const receptionist = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${receptionistId}`,
    });
    const stranger = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${strangerId}`,
    });

    const { org } = await owner.createOrg({ name: 'Dhaka Health Chamber' });
    const added = await owner.addMember(org.id, {
      userId: receptionistId,
      role: 'receptionist',
    });
    assert.equal(added.added, true);
    assert.equal(added.role, 'receptionist');

    // Repeat addMember returns added: false cleanly
    const reAdded = await owner.addMember(org.id, {
      userId: receptionistId,
      role: 'receptionist',
    });
    assert.equal(reAdded.added, false);

    // Receptionist opens session & issues 3 tokens
    const opened = await receptionist.openSession(org.id, { name: 'Evening' });
    const sessionId = opened.session.id;

    const t1 = await receptionist.issueToken(sessionId, { label: 'First' });
    const t2 = await receptionist.issueToken(sessionId, { label: 'Second' });
    const t3 = await receptionist.issueToken(sessionId, { label: 'Third' });
    let v = t3.session.version;

    // Advance -> token #1 serving
    const adv1 = await receptionist.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: v,
    });
    assert.equal(adv1.serving_token?.id, t1.token.id);
    v = adv1.session.version;

    // Complete token #1 -> token #2 serving (records service_event)
    const adv2 = await receptionist.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: v,
    });
    assert.equal(adv2.finished_token_id, t1.token.id);
    assert.equal(adv2.serving_token?.id, t2.token.id);
    assert.equal(db.serviceEvents.length, 1);
    v = adv2.session.version;

    // Undo within 30s restores #1 as serving, reverts #2 to waiting, removes service_event
    const undoKey = crypto.randomUUID();
    const undone = await receptionist.undoLastAction(sessionId, {
      expectedVersion: v,
      idempotencyKey: undoKey,
    });
    assert.equal(undone.replayed, false);
    assert.equal(undone.undone_action, 'queue.complete');
    assert.equal(undone.serving_token?.id, t1.token.id);
    assert.equal(db.serviceEvents.length, 0);
    v = undone.session.version;

    // Idempotent replay on undo returns replayed: true
    const undoneReplay = await receptionist.undoLastAction(sessionId, {
      expectedVersion: v - 1,
      idempotencyKey: undoKey,
    });
    assert.equal(undoneReplay.replayed, true);
    assert.equal(undoneReplay.serving_token?.id, t1.token.id);

    // Second consecutive undo blocked (latest action is queue.undo, not complete/skip)
    await assert.rejects(
      () =>
        receptionist.undoLastAction(sessionId, {
          expectedVersion: v,
        }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'INVALID_TRANSITION' &&
        e.httpStatus === 409,
    );

    // Skip #1 -> #2 becomes serving
    const skipped = await receptionist.advanceQueue(sessionId, {
      action: 'skip',
      expectedVersion: v,
      reason: 'Stepped out',
    });
    assert.equal(skipped.serving_token?.id, t2.token.id);
    v = skipped.session.version;

    // Undo skip -> #1 restored to serving with skipped_reason cleared
    const undoSkip = await receptionist.undoLastAction(sessionId, {
      expectedVersion: v,
    });
    assert.equal(undoSkip.undone_action, 'queue.skip');
    assert.equal(undoSkip.serving_token?.id, t1.token.id);
    v = undoSkip.session.version;

    // Skip #1 again, then recall #1 (puts #1 at tail with higher sort_seq, preserving token_number = 1)
    const skippedAgain = await receptionist.advanceQueue(sessionId, {
      action: 'skip',
      expectedVersion: v,
      reason: 'Washroom',
    });
    v = skippedAgain.session.version;

    const recallKey = crypto.randomUUID();
    const recalled = await receptionist.recallToken(t1.token.id, {
      expectedVersion: v,
      idempotencyKey: recallKey,
    });
    assert.equal(recalled.replayed, false);
    assert.equal(recalled.token.token_number, 1);
    assert.equal(recalled.token.status, 'waiting');
    assert.ok(recalled.token.sort_seq > t3.token.sort_seq);
    v = recalled.session.version;

    const recalledReplay = await receptionist.recallToken(t1.token.id, {
      expectedVersion: v - 1,
      idempotencyKey: recallKey,
    });
    assert.equal(recalledReplay.replayed, true);

    // Cannot recall a waiting token
    await assert.rejects(
      () => receptionist.recallToken(t3.token.id, { expectedVersion: v }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'INVALID_TRANSITION' &&
        e.httpStatus === 409,
    );

    // Cancel waiting token #3 -> cancelled (replaces waiting room properly)
    const cancelKey = crypto.randomUUID();
    const cancelled = await receptionist.cancelToken(t3.token.id, {
      expectedVersion: v,
      idempotencyKey: cancelKey,
    });
    assert.equal(cancelled.token.status, 'cancelled');
    assert.equal(cancelled.replayed, false);
    v = cancelled.session.version;

    const cancelReplay = await receptionist.cancelToken(t3.token.id, {
      expectedVersion: v - 1,
      idempotencyKey: cancelKey,
    });
    assert.equal(cancelReplay.replayed, true);

    // Cannot cancel serving token #2
    await assert.rejects(
      () => receptionist.cancelToken(t2.token.id, { expectedVersion: v }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'INVALID_TRANSITION' &&
        e.httpStatus === 409,
    );

    // Undo expiry > 30s returns 409 INVALID_TRANSITION
    const adv3 = await receptionist.advanceQueue(sessionId, {
      action: 'complete',
      expectedVersion: v,
    });
    v = adv3.session.version;
    const latestAudit = db.audits[db.audits.length - 1];
    latestAudit.created_at = new Date(Date.now() - 35_000).toISOString();

    await assert.rejects(
      () => receptionist.undoLastAction(sessionId, { expectedVersion: v }),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'INVALID_TRANSITION' &&
        e.httpStatus === 409,
    );

    // Cross-tenant non-member denied with 404 on recall/cancel/undo
    for (const fn of [
      () => stranger.recallToken(t1.token.id, { expectedVersion: v }),
      () => stranger.cancelToken(t1.token.id, { expectedVersion: v }),
      () => stranger.undoLastAction(sessionId, { expectedVersion: v }),
    ]) {
      await assert.rejects(
        fn,
        (e: unknown) =>
          e instanceof ApiClientError &&
          e.code === 'NOT_FOUND' &&
          e.httpStatus === 404,
      );
    }

    // Pause -> resume -> close verification
    const paused = await receptionist.setSessionStatus(sessionId, {
      status: 'paused',
      expectedVersion: v,
    });
    assert.equal(paused.session.status, 'paused');
    const resumed = await receptionist.setSessionStatus(sessionId, {
      status: 'open',
      expectedVersion: paused.session.version,
    });
    assert.equal(resumed.session.status, 'open');
    const closed = await receptionist.setSessionStatus(sessionId, {
      status: 'closed',
      expectedVersion: resumed.session.version,
    });
    assert.equal(closed.session.status, 'closed');

    // Broadcast messages emitted with { v }
    assert.ok(db.broadcasts.some((b) => b.payload.v === recalled.session.version));
    assert.ok(db.broadcasts.some((b) => b.payload.v === cancelled.session.version));
    assert.ok(db.broadcasts.some((b) => b.payload.v === undone.session.version));
  } finally {
    await srv.close();
  }
});

test('Role Authorization & Platform Admin Isolation: receptionist gets 404 on invite/reports/audit; /admin returns 401/404/200', async () => {
  const db = new InMemoryP1Db();
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const receptionistId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const extraUserId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const platformAdminId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const strangerId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  db.registerUser(ownerId, { fullName: 'Clinic Owner', isPlatformAdmin: false });
  db.registerUser(receptionistId, { fullName: 'Front Desk', isPlatformAdmin: false });
  db.registerUser(extraUserId, { fullName: 'Second Desk', isPlatformAdmin: false });
  db.registerUser(platformAdminId, { fullName: 'Root Ops', isPlatformAdmin: true });
  db.registerUser(strangerId, { fullName: 'Outside User', isPlatformAdmin: false });

  const srv = await startP1TestServer(db);
  try {
    const anon = createApiClient({ baseUrl: srv.baseUrl });
    const owner = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${ownerId}`,
    });
    const receptionist = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${receptionistId}`,
    });
    const stranger = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${strangerId}`,
    });
    const platformAdmin = createApiClient({
      baseUrl: srv.baseUrl,
      getAccessToken: () => `user:${platformAdminId}`,
    });

    const { org } = await owner.createOrg({ name: 'Banani Clinic' });
    await owner.addMember(org.id, { userId: receptionistId, role: 'receptionist' });
    const { session } = await owner.openSession(org.id, { name: 'Morning' });
    await receptionist.issueToken(session.id, { label: 'Patient 1' });
    await receptionist.advanceQueue(session.id, { action: 'complete', expectedVersion: 2 });

    // Owner CAN read reports & audit logs
    const reports = await owner.getOrgReports(org.id, { days: 7 });
    assert.equal(reports.org_id, org.id);
    assert.equal(reports.window_days, 7);
    assert.equal(reports.total_tokens, 1);

    const audit = await owner.getOrgAuditLogs(org.id, { limit: 10 });
    assert.equal(audit.org_id, org.id);
    assert.ok(audit.logs.length >= 3);

    // Receptionist CANNOT invite, read reports, or read audit logs (strict 404 NOT_FOUND)
    for (const fn of [
      () => receptionist.addMember(org.id, { userId: extraUserId, role: 'receptionist' }),
      () => receptionist.getOrgReports(org.id),
      () => receptionist.getOrgAuditLogs(org.id),
    ]) {
      await assert.rejects(
        fn,
        (e: unknown) =>
          e instanceof ApiClientError &&
          e.code === 'NOT_FOUND' &&
          e.httpStatus === 404,
      );
    }

    // Stranger CANNOT invite, read reports, or read audit logs (strict 404 NOT_FOUND)
    for (const fn of [
      () => stranger.addMember(org.id, { userId: extraUserId, role: 'receptionist' }),
      () => stranger.getOrgReports(org.id),
      () => stranger.getOrgAuditLogs(org.id),
    ]) {
      await assert.rejects(
        fn,
        (e: unknown) =>
          e instanceof ApiClientError &&
          e.code === 'NOT_FOUND' &&
          e.httpStatus === 404,
      );
    }

    // Platform Admin area isolation:
    // 1. Unauthenticated -> 401 UNAUTHENTICATED
    await assert.rejects(
      () => anon.getAdminOverview(),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'UNAUTHENTICATED' &&
        e.httpStatus === 401,
    );

    // 2. Non-admin authenticated user (even clinic owner) -> 404 NOT_FOUND (zero existence oracle)
    await assert.rejects(
      () => owner.getAdminOverview(),
      (e: unknown) =>
        e instanceof ApiClientError &&
        e.code === 'NOT_FOUND' &&
        e.httpStatus === 404,
    );

    // 3. Platform admin -> 200 with aggregate overview & noindex/no-store headers
    const adminHttpRes = await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer user:${platformAdminId}` },
    });
    assert.equal(adminHttpRes.status, 200);
    assert.equal(adminHttpRes.headers.get('cache-control'), 'no-store');
    assert.match(adminHttpRes.headers.get('x-robots-tag') ?? '', /noindex/);

    const overview = await platformAdmin.getAdminOverview();
    assert.equal(overview.overview.total_organizations, 1);
    assert.equal(overview.overview.active_sessions, 1);
    assert.equal(overview.organizations[0].org_id, org.id);
    assert.equal(overview.organizations[0].member_count, 2);
    assert.equal(db.adminViewsQueriedByUserClient, false);
  } finally {
    await srv.close();
  }
});
