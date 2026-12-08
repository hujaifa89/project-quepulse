import {
  RecallTokenInputSchema,
  RecallTokenResponseSchema,
  TokenIdParamSchema,
  type RecallTokenInput,
  type TokenIdParam,
} from '../../../../../lib/contracts/p1';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createRecallTokenPostHandler(
  overrides: Partial<
    WithApiOptions<RecallTokenInput, Record<string, string>, TokenIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'tokens.recall',
      auth: 'required',
      paramsSchema: TokenIdParamSchema,
      bodySchema: RecallTokenInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      const { data, error } = await supabase.rpc('recall_token', {
        p_token_id: params.id,
        p_expected_version: body.expectedVersion,
        p_idempotency_key: body.idempotencyKey,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing recall_token payload'));
      }

      const payload = RecallTokenResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'tokens.recall.broadcast',
        });
      }

      return { status: 200, data: payload };
    },
  );
}

export const POST = createRecallTokenPostHandler();
