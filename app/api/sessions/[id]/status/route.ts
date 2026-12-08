import {
  SessionIdParamSchema,
  SetSessionStatusInputSchema,
  SetSessionStatusResponseSchema,
  type SessionIdParam,
  type SetSessionStatusInput,
} from '../../../../../lib/contracts/sessions';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createSetSessionStatusPostHandler(
  overrides: Partial<
    WithApiOptions<SetSessionStatusInput, Record<string, string>, SessionIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'sessions.setStatus',
      auth: 'required',
      paramsSchema: SessionIdParamSchema,
      bodySchema: SetSessionStatusInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      const { data, error } = await supabase.rpc('set_session_status', {
        p_session_id: params.id,
        p_status: body.status,
        p_expected_version: body.expectedVersion,
        p_idempotency_key: body.idempotencyKey,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing set_session_status payload'));
      }

      const payload = SetSessionStatusResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'sessions.setStatus.broadcast',
        });
      }

      return { status: 200, data: payload };
    },
  );
}

export const POST = createSetSessionStatusPostHandler();
