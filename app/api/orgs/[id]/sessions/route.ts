import {
  OpenSessionInputSchema,
  OpenSessionResponseSchema,
  OrgIdParamSchema,
  type OpenSessionParsedInput,
  type OrgIdParam,
} from '../../../../../lib/contracts/sessions';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createOpenSessionPostHandler(
  overrides: Partial<
    WithApiOptions<OpenSessionParsedInput, Record<string, string>, OrgIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'sessions.open',
      auth: 'required',
      paramsSchema: OrgIdParamSchema,
      bodySchema: OpenSessionInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      setOrgId(params.id);

      const { data, error } = await supabase.rpc('open_session', {
        p_org_id: params.id,
        p_name: body.name,
        p_idempotency_key: body.idempotencyKey ?? null,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing open_session payload'));
      }

      const payload = OpenSessionResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'sessions.open.broadcast',
        });
      }

      return {
        status: payload.replayed ? 200 : 201,
        data: payload,
      };
    },
  );
}

export const POST = createOpenSessionPostHandler();
