import {
  UndoLastActionInputSchema,
  UndoLastActionResponseSchema,
  type UndoLastActionInput,
} from '../../../../../lib/contracts/p1';
import {
  SessionIdParamSchema,
  type SessionIdParam,
} from '../../../../../lib/contracts/sessions';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createUndoLastActionPostHandler(
  overrides: Partial<
    WithApiOptions<UndoLastActionInput, Record<string, string>, SessionIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'queue.undo',
      auth: 'required',
      paramsSchema: SessionIdParamSchema,
      bodySchema: UndoLastActionInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      const { data, error } = await supabase.rpc('undo_last_action', {
        p_session_id: params.id,
        p_expected_version: body.expectedVersion,
        p_idempotency_key: body.idempotencyKey,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing undo_last_action payload'));
      }

      const payload = UndoLastActionResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'queue.undo.broadcast',
        });
      }

      return { status: 200, data: payload };
    },
  );
}

export const POST = createUndoLastActionPostHandler();
