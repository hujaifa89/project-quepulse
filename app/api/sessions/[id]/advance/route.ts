import {
  AdvanceQueueInputSchema,
  AdvanceQueueResponseSchema,
  type AdvanceQueueParsedInput,
} from '../../../../../lib/contracts/queue';
import {
  SessionIdParamSchema,
  type SessionIdParam,
} from '../../../../../lib/contracts/sessions';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createAdvanceQueuePostHandler(
  overrides: Partial<
    WithApiOptions<AdvanceQueueParsedInput, Record<string, string>, SessionIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'queue.advance',
      auth: 'required',
      paramsSchema: SessionIdParamSchema,
      bodySchema: AdvanceQueueInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      const { data, error } = await supabase.rpc('advance_queue', {
        p_session_id: params.id,
        p_action: body.action,
        p_expected_version: body.expectedVersion,
        p_idempotency_key: body.idempotencyKey,
        p_reason: body.reason ?? null,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing advance_queue payload'));
      }

      const payload = AdvanceQueueResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'queue.advance.broadcast',
        });
      }

      return { status: 200, data: payload };
    },
  );
}

export const POST = createAdvanceQueuePostHandler();
