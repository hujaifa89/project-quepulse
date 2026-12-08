import type { User } from '@supabase/supabase-js';
import type { QueuePulseApiClient } from '../../lib/api-client';
import { ApiClientError } from '../../lib/api-client';
import type {
  OrgRole,
  SessionSnapshot,
  TokenSnapshot,
} from '../../lib/contracts/common';
import type { CreateOrgInput } from '../../lib/contracts/orgs';
import type {
  AuditLogRowSchema,
  OrgReportsResponse,
  UndoLastActionResponse,
} from '../../lib/contracts/p1';
import type { OpenSessionInput } from '../../lib/contracts/sessions';
import type { SessionStateResponse } from '../../lib/contracts/state';
import type { z } from 'zod';

type AuditLogEntry = z.infer<typeof AuditLogRowSchema>;

interface UndoableActionRecord {
  action: 'queue.complete' | 'queue.skip';
  createdAtMs: number;
  finishedTokenId: string | null;
  finishedPrevServingStartedAt: string | null;
  finishedPrevInterrupted: boolean;
  promotedTokenId: string | null;
}

export function isApiMockEnabled(): boolean {
  if (import.meta.env.PROD) {
    return false;
  }
  const metaEnv = import.meta.env as Record<string, string | undefined>;
  const viteMock = metaEnv.VITE_API_MOCK === 'true';
  const nextMock = metaEnv.NEXT_PUBLIC_API_MOCK === 'true';
  const windowMock =
    typeof window !== 'undefined' &&
    (window as unknown as { __QP_API_MOCK__?: boolean }).__QP_API_MOCK__ ===
      true;
  return viteMock || nextMock || windowMock;
}

function makeUuid(n: number): string {
  return `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
}

function makeHex32(n: number): string {
  return String(n).padStart(32, '0');
}

/**
 * Dev-only mock adapter active ONLY when NEXT_PUBLIC_API_MOCK=true or VITE_API_MOCK=true
 * outside production builds. Blocked at compile time in production builds by vite.config.ts.
 */
export function createDevMockSessionController() {
  let seq = 10;
  let auditSeq = 1;
  let currentUser: User | null = null;

  const orgs = new Map<
    string,
    {
      id: string;
      name: string;
      timezone: string;
      default_service_minutes: number;
      near_turn_threshold: number;
      created_at: string;
    }
  >();
  const membersByOrg = new Map<
    string,
    Array<{ user_id: string; role: OrgRole; created_at: string }>
  >();
  const sessions = new Map<string, SessionSnapshot>();
  const tokensBySession = new Map<string, TokenSnapshot[]>();
  const auditLogsByOrg = new Map<string, AuditLogEntry[]>();
  const lastUndoableBySession = new Map<string, UndoableActionRecord | null>();

  const openIdempotency = new Map<string, SessionSnapshot>();
  const issueIdempotency = new Map<
    string,
    { session: SessionSnapshot; token: TokenSnapshot }
  >();
  const advanceIdempotency = new Map<
    string,
    {
      session: SessionSnapshot;
      finished_token_id: string | null;
      serving_token: TokenSnapshot | null;
    }
  >();
  const statusIdempotency = new Map<string, SessionSnapshot>();
  const recallIdempotency = new Map<
    string,
    { session: SessionSnapshot; token: TokenSnapshot }
  >();
  const cancelIdempotency = new Map<
    string,
    { session: SessionSnapshot; token: TokenSnapshot }
  >();
  const undoIdempotency = new Map<string, UndoLastActionResponse>();

  const recordAudit = (
    orgId: string,
    action: string,
    opts: {
      sessionId?: string | null;
      tokenId?: string | null;
      idempotencyKey?: string | null;
      details?: Record<string, unknown>;
    } = {},
  ) => {
    const entry: AuditLogEntry = {
      id: auditSeq++,
      org_id: orgId,
      session_id: opts.sessionId ?? null,
      actor_id: currentUser?.id ?? null,
      action,
      token_id: opts.tokenId ?? null,
      idempotency_key: opts.idempotencyKey ?? null,
      details: opts.details ?? {},
      created_at: new Date().toISOString(),
    };
    const existing = auditLogsByOrg.get(orgId) ?? [];
    existing.unshift(entry);
    auditLogsByOrg.set(orgId, existing);
  };

  const makeMockUser = (email: string): User =>
    ({
      id: '99999999-9999-4999-8999-999999999999',
      aud: 'authenticated',
      role: 'authenticated',
      email,
      app_metadata: {},
      user_metadata: {},
      created_at: new Date().toISOString(),
    }) as User;

  const mockApiClient: QueuePulseApiClient = {
    async healthCheck() {
      return { ok: true, timestamp: new Date().toISOString() };
    },

    async createOrg(input: CreateOrgInput) {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      seq += 1;
      const nowIso = new Date().toISOString();
      const org = {
        id: makeUuid(seq),
        name: input.name.trim(),
        timezone: input.timezone ?? 'Asia/Dhaka',
        default_service_minutes: input.defaultServiceMinutes ?? 7,
        near_turn_threshold: input.nearTurnThreshold ?? 3,
        role: 'owner' as const,
        created_at: nowIso,
      };
      orgs.set(org.id, org);
      membersByOrg.set(org.id, [
        { user_id: currentUser.id, role: 'owner', created_at: nowIso },
      ]);
      recordAudit(org.id, 'org.create', { details: { name: org.name } });
      return { org };
    },

    async openSession(orgId: string, input: OpenSessionInput) {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      const org = orgs.get(orgId);
      if (!org) {
        throw new ApiClientError('NOT_FOUND', 404, 'Organization not found.');
      }
      const key = input.idempotencyKey
        ? `${orgId}:${input.idempotencyKey}`
        : null;
      if (key && openIdempotency.has(key)) {
        return { replayed: true, session: openIdempotency.get(key)! };
      }
      for (const existing of sessions.values()) {
        if (existing.org_id === orgId && existing.status !== 'closed') {
          throw new ApiClientError(
            'SESSION_ALREADY_ACTIVE',
            409,
            'This organization already has an active queue session.',
          );
        }
      }
      seq += 1;
      const session: SessionSnapshot = {
        id: makeUuid(seq),
        org_id: orgId,
        name: input.name.trim(),
        session_date: new Date().toISOString().slice(0, 10),
        status: 'open',
        version: 1,
        last_token_number: 0,
        last_seq: 0,
        public_channel: makeHex32(seq),
        paused_at: null,
        closed_at: null,
        created_at: new Date().toISOString(),
      };
      sessions.set(session.id, session);
      tokensBySession.set(session.id, []);
      lastUndoableBySession.set(session.id, null);
      recordAudit(orgId, 'session.open', {
        sessionId: session.id,
        idempotencyKey: input.idempotencyKey ?? null,
        details: { name: session.name },
      });
      if (key) {
        openIdempotency.set(key, session);
      }
      return { replayed: false, session };
    },

    async getSessionState(sessionId: string): Promise<SessionStateResponse> {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      const session = sessions.get(sessionId);
      if (!session) {
        throw new ApiClientError('NOT_FOUND', 404, 'Session not found.');
      }
      const org = orgs.get(session.org_id);
      if (!org) {
        throw new ApiClientError('NOT_FOUND', 404, 'Organization not found.');
      }
      const tokens = tokensBySession.get(session.id) ?? [];
      const serving = tokens.find((t) => t.status === 'serving') ?? null;
      const waiting = tokens
        .filter((t) => t.status === 'waiting')
        .sort((a, b) => a.sort_seq - b.sort_seq);
      return {
        org,
        session: { ...session },
        serving_token: serving ? { ...serving } : null,
        waiting_tokens: waiting.map((t) => ({ ...t })),
        waiting_count: waiting.length,
        recent_service_durations_sec: [300, 360, 420],
      };
    },

    async issueToken(sessionId, input = {}) {
      const session = sessions.get(sessionId);
      if (!session) {
        throw new ApiClientError('NOT_FOUND', 404, 'Session not found.');
      }
      const key = input.idempotencyKey
        ? `${sessionId}:${input.idempotencyKey}`
        : null;
      if (key && issueIdempotency.has(key)) {
        const cached = issueIdempotency.get(key)!;
        return { replayed: true, session: cached.session, token: cached.token };
      }
      if (session.status === 'closed') {
        throw new ApiClientError('SESSION_CLOSED', 409, 'Session is closed.');
      }
      seq += 1;
      session.last_token_number += 1;
      session.last_seq += 1;
      session.version += 1;
      const token: TokenSnapshot = {
        id: makeUuid(seq),
        org_id: session.org_id,
        session_id: session.id,
        token_number: session.last_token_number,
        sort_seq: session.last_seq,
        public_code: makeHex32(seq),
        label: input.label?.trim() || null,
        status: 'waiting',
        interrupted: false,
        serving_started_at: null,
        finished_at: null,
        skipped_reason: null,
        created_at: new Date().toISOString(),
      };
      const list = tokensBySession.get(session.id) ?? [];
      list.push(token);
      tokensBySession.set(session.id, list);
      lastUndoableBySession.set(session.id, null);
      recordAudit(session.org_id, 'token.issue', {
        sessionId: session.id,
        tokenId: token.id,
        idempotencyKey: input.idempotencyKey ?? null,
        details: { token_number: token.token_number },
      });
      const snapshot = { session: { ...session }, token: { ...token } };
      if (key) issueIdempotency.set(key, snapshot);
      return { replayed: false, ...snapshot };
    },

    async advanceQueue(sessionId, input) {
      const session = sessions.get(sessionId);
      if (!session) {
        throw new ApiClientError('NOT_FOUND', 404, 'Session not found.');
      }
      const key = input.idempotencyKey
        ? `${sessionId}:${input.idempotencyKey}`
        : null;
      if (key && advanceIdempotency.has(key)) {
        return { replayed: true, ...advanceIdempotency.get(key)! };
      }
      if (session.version !== input.expectedVersion) {
        throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch.');
      }
      if (session.status === 'paused') {
        throw new ApiClientError('SESSION_PAUSED', 409, 'Session is paused.');
      }
      if (session.status === 'closed') {
        throw new ApiClientError('SESSION_CLOSED', 409, 'Session is closed.');
      }
      const list = tokensBySession.get(session.id) ?? [];
      const currentServing = list.find((t) => t.status === 'serving') ?? null;
      const nextWaiting = list
        .filter((t) => t.status === 'waiting')
        .sort((a, b) => a.sort_seq - b.sort_seq)[0];

      const prevServingStartedAt = currentServing?.serving_started_at ?? null;
      const prevInterrupted = currentServing?.interrupted ?? false;

      if (input.action === 'skip') {
        if (!currentServing) {
          throw new ApiClientError(
            'NOTHING_TO_SKIP',
            409,
            'No serving token.',
          );
        }
        currentServing.status = 'skipped';
        currentServing.finished_at = new Date().toISOString();
        currentServing.skipped_reason = input.reason ?? null;
      } else {
        if (!currentServing && !nextWaiting) {
          throw new ApiClientError(
            'NO_WAITING_TOKEN',
            409,
            'No waiting token.',
          );
        }
        if (currentServing) {
          currentServing.status = 'completed';
          currentServing.finished_at = new Date().toISOString();
        }
      }
      if (nextWaiting) {
        nextWaiting.status = 'serving';
        nextWaiting.serving_started_at = new Date().toISOString();
      }
      session.version += 1;

      const auditAction =
        input.action === 'skip' ? 'queue.skip' : 'queue.complete';
      lastUndoableBySession.set(session.id, {
        action: auditAction,
        createdAtMs: Date.now(),
        finishedTokenId: currentServing?.id ?? null,
        finishedPrevServingStartedAt: prevServingStartedAt,
        finishedPrevInterrupted: prevInterrupted,
        promotedTokenId: nextWaiting?.id ?? null,
      });

      recordAudit(session.org_id, auditAction, {
        sessionId: session.id,
        tokenId: currentServing?.id ?? nextWaiting?.id ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      });

      const payload = {
        session: { ...session },
        finished_token_id: currentServing?.id ?? null,
        serving_token: nextWaiting ? { ...nextWaiting } : null,
      };
      if (key) advanceIdempotency.set(key, payload);
      return { replayed: false, ...payload };
    },

    async setSessionStatus(sessionId, input) {
      const session = sessions.get(sessionId);
      if (!session) {
        throw new ApiClientError('NOT_FOUND', 404, 'Session not found.');
      }
      const key = input.idempotencyKey
        ? `${sessionId}:${input.idempotencyKey}`
        : null;
      if (key && statusIdempotency.has(key)) {
        return { replayed: true, session: statusIdempotency.get(key)! };
      }
      if (session.version !== input.expectedVersion) {
        throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch.');
      }
      if (session.status === 'closed' || session.status === input.status) {
        throw new ApiClientError(
          'INVALID_TRANSITION',
          409,
          'Invalid session status transition.',
        );
      }
      session.status = input.status;
      session.version += 1;
      const list = tokensBySession.get(session.id) ?? [];
      if (input.status === 'paused') {
        session.paused_at = new Date().toISOString();
        const serving = list.find((t) => t.status === 'serving');
        if (serving) serving.interrupted = true;
      }
      if (input.status === 'open') session.paused_at = null;
      if (input.status === 'closed') {
        session.closed_at = new Date().toISOString();
        for (const tok of list) {
          if (tok.status === 'serving') {
            tok.status = 'completed';
            tok.interrupted = true;
            tok.finished_at = session.closed_at;
          } else if (tok.status === 'waiting') {
            tok.status = 'cancelled';
            tok.finished_at = session.closed_at;
          }
        }
      }
      lastUndoableBySession.set(session.id, null);
      recordAudit(session.org_id, `session.${input.status}`, {
        sessionId: session.id,
        idempotencyKey: input.idempotencyKey ?? null,
      });
      const snap = { ...session };
      if (key) statusIdempotency.set(key, snap);
      return { replayed: false, session: snap };
    },

    async getPublicTokenStatus(publicCode: string) {
      for (const [sessionId, list] of tokensBySession.entries()) {
        const token = list.find((t) => t.public_code === publicCode);
        if (!token) continue;
        const session = sessions.get(sessionId)!;
        const org = orgs.get(session.org_id)!;
        const serving =
          session.status === 'open'
            ? (list.find((t) => t.status === 'serving') ?? null)
            : null;
        const ahead =
          token.status === 'waiting'
            ? list.filter(
                (t) => t.status === 'waiting' && t.sort_seq < token.sort_seq,
              ).length
            : 0;
        const elapsedSec = serving?.serving_started_at
          ? Math.max(
              0,
              Math.floor(
                (Date.now() - Date.parse(serving.serving_started_at)) / 1000,
              ),
            )
          : null;
        return {
          found: true as const,
          org_name: org.name,
          channel: session.public_channel,
          session_status: session.status,
          session_version: session.version,
          token_number: token.token_number,
          token_status: token.status,
          serving_number: serving?.token_number ?? null,
          serving_elapsed_seconds: elapsedSec,
          people_ahead: ahead,
          sample_size: 3,
          avg_service_seconds: 360,
          service_stddev_seconds: 60,
          default_service_seconds: org.default_service_minutes * 60,
          near_turn_threshold: org.near_turn_threshold,
          server_time: new Date().toISOString(),
        };
      }
      throw new ApiClientError('NOT_FOUND', 404, 'Token not found.');
    },

    async recallToken(tokenId, input) {
      for (const [sessionId, list] of tokensBySession.entries()) {
        const tok = list.find((t) => t.id === tokenId);
        if (!tok) continue;
        const session = sessions.get(sessionId)!;
        const key = input.idempotencyKey
          ? `${sessionId}:recall:${input.idempotencyKey}`
          : null;
        if (key && recallIdempotency.has(key)) {
          return { replayed: true, ...recallIdempotency.get(key)! };
        }
        if (session.version !== input.expectedVersion) {
          throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch.');
        }
        if (session.status === 'closed') {
          throw new ApiClientError('SESSION_CLOSED', 409, 'Session is closed.');
        }
        if (tok.status !== 'skipped') {
          throw new ApiClientError(
            'INVALID_TRANSITION',
            409,
            'Only skipped tokens can be recalled.',
          );
        }
        session.last_seq += 1;
        session.version += 1;
        tok.status = 'waiting';
        tok.sort_seq = session.last_seq;
        tok.finished_at = null;
        tok.skipped_reason = null;
        lastUndoableBySession.set(session.id, null);
        recordAudit(session.org_id, 'token.recall', {
          sessionId: session.id,
          tokenId: tok.id,
          idempotencyKey: input.idempotencyKey ?? null,
        });
        const snap = { session: { ...session }, token: { ...tok } };
        if (key) recallIdempotency.set(key, snap);
        return { replayed: false, ...snap };
      }
      throw new ApiClientError('NOT_FOUND', 404, 'Token not found.');
    },

    async cancelToken(tokenId, input) {
      for (const [sessionId, list] of tokensBySession.entries()) {
        const tok = list.find((t) => t.id === tokenId);
        if (!tok) continue;
        const session = sessions.get(sessionId)!;
        const key = input.idempotencyKey
          ? `${sessionId}:cancel:${input.idempotencyKey}`
          : null;
        if (key && cancelIdempotency.has(key)) {
          return { replayed: true, ...cancelIdempotency.get(key)! };
        }
        if (session.version !== input.expectedVersion) {
          throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch.');
        }
        if (session.status === 'closed') {
          throw new ApiClientError('SESSION_CLOSED', 409, 'Session is closed.');
        }
        if (tok.status !== 'waiting') {
          throw new ApiClientError(
            'INVALID_TRANSITION',
            409,
            'Only waiting tokens can be cancelled.',
          );
        }
        session.version += 1;
        tok.status = 'cancelled';
        tok.finished_at = new Date().toISOString();
        lastUndoableBySession.set(session.id, null);
        recordAudit(session.org_id, 'token.cancel', {
          sessionId: session.id,
          tokenId: tok.id,
          idempotencyKey: input.idempotencyKey ?? null,
        });
        const snap = { session: { ...session }, token: { ...tok } };
        if (key) cancelIdempotency.set(key, snap);
        return { replayed: false, ...snap };
      }
      throw new ApiClientError('NOT_FOUND', 404, 'Token not found.');
    },

    async undoLastAction(sessionId, input) {
      const session = sessions.get(sessionId);
      if (!session) {
        throw new ApiClientError('NOT_FOUND', 404, 'Session not found.');
      }
      const key = input.idempotencyKey
        ? `${sessionId}:undo:${input.idempotencyKey}`
        : null;
      if (key && undoIdempotency.has(key)) {
        return { ...undoIdempotency.get(key)!, replayed: true };
      }
      if (session.version !== input.expectedVersion) {
        throw new ApiClientError('STALE_VERSION', 409, 'Version mismatch.');
      }
      if (session.status === 'paused') {
        throw new ApiClientError('SESSION_PAUSED', 409, 'Session is paused.');
      }
      if (session.status === 'closed') {
        throw new ApiClientError('SESSION_CLOSED', 409, 'Session is closed.');
      }
      const record = lastUndoableBySession.get(session.id) ?? null;
      if (!record || Date.now() - record.createdAtMs > 30_000) {
        throw new ApiClientError(
          'INVALID_TRANSITION',
          409,
          'Nothing within the last 30 seconds can be undone.',
        );
      }

      const list = tokensBySession.get(session.id) ?? [];
      if (record.promotedTokenId) {
        const promoted = list.find((t) => t.id === record.promotedTokenId);
        if (promoted) {
          promoted.status = 'waiting';
          promoted.serving_started_at = null;
        }
      }

      let restored: TokenSnapshot | null = null;
      if (record.finishedTokenId) {
        const finished = list.find((t) => t.id === record.finishedTokenId);
        if (finished) {
          finished.status = 'serving';
          finished.finished_at = null;
          finished.skipped_reason = null;
          finished.serving_started_at = record.finishedPrevServingStartedAt;
          finished.interrupted = record.finishedPrevInterrupted;
          restored = { ...finished };
        }
      }

      session.version += 1;
      lastUndoableBySession.set(session.id, null);
      recordAudit(session.org_id, 'queue.undo', {
        sessionId: session.id,
        tokenId: restored?.id ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        details: { undone_action: record.action },
      });

      const response: UndoLastActionResponse = {
        replayed: false,
        session: { ...session },
        undone_action: record.action,
        serving_token: restored,
      };
      if (key) undoIdempotency.set(key, response);
      return response;
    },

    async addMember(orgId, input) {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      const org = orgs.get(orgId);
      if (!org) {
        throw new ApiClientError('NOT_FOUND', 404, 'Organization not found.');
      }
      const normalizedEmail =
        'email' in input ? input.email.trim().toLowerCase() : undefined;
      const targetUserId =
        'userId' in input
          ? input.userId
          : (() => {
              let h1 = 0x811c9dc5;
              let h2 = 0x9e3779b1;
              const src = normalizedEmail ?? '';
              for (let i = 0; i < src.length; i += 1) {
                h1 = Math.imul(h1 ^ src.charCodeAt(i), 0x01000193) >>> 0;
                h2 = Math.imul(h2 ^ (src.charCodeAt(i) + i), 0x85ebca6b) >>> 0;
              }
              const p1 = h1.toString(16).padStart(8, '0');
              const p2 = h2.toString(16).padStart(8, '0');
              const p3 = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
              const p4 = (Math.imul(h1, 31) ^ h2) >>> 0;
              const p4Hex = p4.toString(16).padStart(8, '0');
              return `${p1}-${p2.slice(0, 4)}-4${p2.slice(5, 8)}-8${p3.slice(1, 4)}-${p3.slice(4, 8)}${p4Hex}`;
            })();

      const members = membersByOrg.get(orgId) ?? [];
      const existing = members.find((m) => m.user_id === targetUserId);
      if (existing) {
        return {
          added: false,
          org_id: orgId,
          user_id: existing.user_id,
          role: existing.role,
          created_at: existing.created_at,
          ...(normalizedEmail ? { email: normalizedEmail, invited: false } : {}),
        };
      }
      const createdAt = new Date().toISOString();
      const role: OrgRole = input.role ?? 'receptionist';
      members.push({ user_id: targetUserId, role, created_at: createdAt });
      membersByOrg.set(orgId, members);
      recordAudit(orgId, 'member.add', {
        details: { user_id: targetUserId, role, ...(normalizedEmail ? { email: normalizedEmail } : {}) },
      });
      return {
        added: true,
        org_id: orgId,
        user_id: targetUserId,
        role,
        created_at: createdAt,
        ...(normalizedEmail ? { email: normalizedEmail, invited: true } : {}),
      };
    },

    async getOrgReports(orgId, query = {}): Promise<OrgReportsResponse> {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      const org = orgs.get(orgId);
      if (!org) {
        throw new ApiClientError('NOT_FOUND', 404, 'Organization not found.');
      }
      const parsedDays = Number(query.days ?? 30);
      const windowDays =
        Number.isFinite(parsedDays) && parsedDays >= 1
          ? Math.min(365, Math.floor(parsedDays))
          : 30;
      const orgSessions = Array.from(sessions.values()).filter(
        (s) => s.org_id === orgId,
      );
      const allTokens: TokenSnapshot[] = [];
      for (const s of orgSessions) {
        allTokens.push(...(tokensBySession.get(s.id) ?? []));
      }

      const dayMap = new Map<
        string,
        {
          day: string;
          total_tokens: number;
          completed_tokens: number;
          skipped_tokens: number;
          cancelled_tokens: number;
        }
      >();
      const hourMap = new Map<number, number>();
      let serviceSum = 0;
      let serviceCount = 0;
      let waitSum = 0;
      let waitCount = 0;

      for (const tok of allTokens) {
        const day = tok.created_at.slice(0, 10);
        const bucket = dayMap.get(day) ?? {
          day,
          total_tokens: 0,
          completed_tokens: 0,
          skipped_tokens: 0,
          cancelled_tokens: 0,
        };
        bucket.total_tokens += 1;
        if (tok.status === 'completed') bucket.completed_tokens += 1;
        if (tok.status === 'skipped') bucket.skipped_tokens += 1;
        if (tok.status === 'cancelled') bucket.cancelled_tokens += 1;
        dayMap.set(day, bucket);

        const hour = new Date(tok.created_at).getUTCHours();
        hourMap.set(hour, (hourMap.get(hour) ?? 0) + 1);

        if (tok.serving_started_at) {
          const waitSec = Math.max(
            0,
            Math.floor(
              (Date.parse(tok.serving_started_at) -
                Date.parse(tok.created_at)) /
                1000,
            ),
          );
          waitSum += waitSec;
          waitCount += 1;
        }
        if (
          tok.status === 'completed' &&
          !tok.interrupted &&
          tok.serving_started_at &&
          tok.finished_at
        ) {
          const durSec = Math.max(
            0,
            Math.floor(
              (Date.parse(tok.finished_at) -
                Date.parse(tok.serving_started_at)) /
                1000,
            ),
          );
          serviceSum += durSec;
          serviceCount += 1;
        }
      }

      const tokensPerDay = Array.from(dayMap.values()).sort((a, b) =>
        b.day.localeCompare(a.day),
      );
      const peakHours = Array.from(hourMap.entries())
        .map(([hour, token_count]) => ({ hour, token_count }))
        .sort((a, b) => b.token_count - a.token_count || a.hour - b.hour);

      return {
        org_id: orgId,
        timezone: org.timezone,
        window_days: windowDays,
        total_tokens: allTokens.length,
        avg_service_seconds:
          serviceCount > 0 ? Math.round(serviceSum / serviceCount) : null,
        avg_wait_seconds:
          waitCount > 0 ? Math.round(waitSum / waitCount) : null,
        tokens_per_day: tokensPerDay,
        peak_hours: peakHours,
      };
    },

    async getOrgAuditLogs(orgId, query = {}) {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      if (!orgs.has(orgId)) {
        throw new ApiClientError('NOT_FOUND', 404, 'Organization not found.');
      }
      const parsedLimit = Number(query.limit ?? 50);
      const limit =
        Number.isFinite(parsedLimit) && parsedLimit >= 1
          ? Math.min(100, Math.floor(parsedLimit))
          : 50;
      const logs = (auditLogsByOrg.get(orgId) ?? []).slice(0, limit);
      return { org_id: orgId, logs };
    },

    async getAdminOverview() {
      if (!currentUser) {
        throw new ApiClientError('UNAUTHENTICATED', 401, 'Sign in required.');
      }
      const email = currentUser.email?.toLowerCase() ?? '';
      if (!email.includes('admin')) {
        throw new ApiClientError('NOT_FOUND', 404, 'Not found.');
      }
      const todayUtc = new Date().toISOString().slice(0, 10);
      let activeSessions = 0;
      let sessionsToday = 0;
      let tokensToday = 0;
      let validServicesToday = 0;
      let interruptedServicesToday = 0;

      const orgRows = Array.from(orgs.values()).map((org) => {
        const orgSessions = Array.from(sessions.values()).filter(
          (s) => s.org_id === org.id,
        );
        const activeSession =
          orgSessions.find((s) => s.status !== 'closed') ?? null;
        if (activeSession) activeSessions += 1;

        let orgTokensToday = 0;
        for (const s of orgSessions) {
          if (s.created_at.slice(0, 10) === todayUtc) {
            sessionsToday += 1;
          }
          for (const t of tokensBySession.get(s.id) ?? []) {
            if (t.created_at.slice(0, 10) === todayUtc) {
              orgTokensToday += 1;
              tokensToday += 1;
              if (t.status === 'completed') {
                if (t.interrupted) interruptedServicesToday += 1;
                else validServicesToday += 1;
              }
            }
          }
        }

        return {
          org_id: org.id,
          org_name: org.name,
          timezone: org.timezone,
          created_at: org.created_at,
          member_count: (membersByOrg.get(org.id) ?? []).length,
          active_session_status: activeSession?.status ?? null,
          tokens_today_utc: orgTokensToday,
        };
      });

      return {
        overview: {
          total_organizations: orgs.size,
          active_sessions: activeSessions,
          sessions_today_utc: sessionsToday,
          tokens_today_utc: tokensToday,
          valid_services_today_utc: validServicesToday,
          interrupted_services_today_utc: interruptedServicesToday,
          generated_at: new Date().toISOString(),
        },
        organizations: orgRows,
      };
    },
  };

  return {
    getUser: () => currentUser,
    signIn: (email: string) => {
      currentUser = makeMockUser(email);
      return currentUser;
    },
    signUp: (email: string) => {
      currentUser = makeMockUser(email);
      return currentUser;
    },
    signOut: () => {
      currentUser = null;
    },
    apiClient: mockApiClient,
  };
}
