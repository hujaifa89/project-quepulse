import {
  SessionIdParamSchema,
  type SessionIdParam,
} from '../../../../../lib/contracts/sessions';
import { SessionStateResponseSchema } from '../../../../../lib/contracts/state';
import { AppError, mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

const SESSION_SNAPSHOT_COLUMNS =
  'id, org_id, name, session_date, status, version, last_token_number, last_seq, public_channel, paused_at, closed_at, created_at';

const TOKEN_SNAPSHOT_COLUMNS =
  'id, org_id, session_id, token_number, sort_seq, public_code, label, status, interrupted, serving_started_at, finished_at, skipped_reason, created_at';

const ORG_SUMMARY_COLUMNS =
  'id, name, timezone, default_service_minutes, near_turn_threshold';

export function createSessionStateGetHandler(
  overrides: Partial<
    WithApiOptions<unknown, Record<string, string>, SessionIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'sessions.getState',
      auth: 'required',
      paramsSchema: SessionIdParamSchema,
      ...overrides,
    },
    async ({ supabase, params, setOrgId }) => {
      const { data: sessionRow, error: sessionErr } = await supabase
        .from('queue_sessions')
        .select(SESSION_SNAPSHOT_COLUMNS)
        .eq('id', params.id)
        .maybeSingle();

      if (sessionErr) {
        throw mapDbError(sessionErr);
      }
      if (!sessionRow) {
        throw new AppError('NOT_FOUND', 'Requested resource was not found.');
      }

      setOrgId(sessionRow.org_id);
      const thirtyDaysAgoIso = new Date(
        Date.now() - 30 * 24 * 60 * 60 * 1000,
      ).toISOString();

      const [orgRes, servingRes, waitingRes, eventsRes] = await Promise.all([
        supabase
          .from('organizations')
          .select(ORG_SUMMARY_COLUMNS)
          .eq('id', sessionRow.org_id)
          .maybeSingle(),
        supabase
          .from('queue_tokens')
          .select(TOKEN_SNAPSHOT_COLUMNS)
          .eq('session_id', sessionRow.id)
          .eq('status', 'serving')
          .order('sort_seq', { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('queue_tokens')
          .select(TOKEN_SNAPSHOT_COLUMNS)
          .eq('session_id', sessionRow.id)
          .eq('status', 'waiting')
          .order('sort_seq', { ascending: true }),
        supabase
          .from('service_events')
          .select('duration_seconds')
          .eq('org_id', sessionRow.org_id)
          .eq('is_valid', true)
          .gte('ended_at', thirtyDaysAgoIso)
          .order('ended_at', { ascending: false })
          .limit(5),
      ]);

      if (orgRes.error) {
        throw mapDbError(orgRes.error);
      }
      if (!orgRes.data) {
        throw new AppError('NOT_FOUND', 'Requested resource was not found.');
      }
      if (servingRes.error) {
        throw mapDbError(servingRes.error);
      }
      if (waitingRes.error) {
        throw mapDbError(waitingRes.error);
      }
      if (eventsRes.error) {
        throw mapDbError(eventsRes.error);
      }

      const waitingTokens = waitingRes.data ?? [];
      const recentDurations = (eventsRes.data ?? []).map((row) =>
        Math.max(0, Math.round(row.duration_seconds)),
      );

      const payload = SessionStateResponseSchema.parse({
        org: orgRes.data,
        session: sessionRow,
        serving_token: servingRes.data ?? null,
        waiting_tokens: waitingTokens,
        waiting_count: waitingTokens.length,
        recent_service_durations_sec: recentDurations,
      });

      return { status: 200, data: payload };
    },
  );
}

export const GET = createSessionStateGetHandler();
