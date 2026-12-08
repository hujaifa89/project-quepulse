import {
  SessionIdParamSchema,
  type SessionIdParam,
} from '../../../../../lib/contracts/sessions';
import {
  IssueTokenInputSchema,
  IssueTokenResponseSchema,
  type IssueTokenParsedInput,
} from '../../../../../lib/contracts/tokens';
import { broadcastQueueChanged } from '../../../../../lib/server/broadcast';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createIssueTokenPostHandler(
  overrides: Partial<
    WithApiOptions<IssueTokenParsedInput, Record<string, string>, SessionIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'tokens.issue',
      auth: 'required',
      paramsSchema: SessionIdParamSchema,
      bodySchema: IssueTokenInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, user, requestId, setOrgId }) => {
      const { data, error } = await supabase.rpc('issue_token', {
        p_session_id: params.id,
        p_label: body.label ?? null,
        p_idempotency_key: body.idempotencyKey ?? null,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing issue_token payload'));
      }

      const payload = IssueTokenResponseSchema.parse(data);
      setOrgId(payload.session.org_id);

      if (!payload.replayed) {
        await broadcastQueueChanged(supabase, {
          publicChannel: payload.session.public_channel,
          version: payload.session.version,
          requestId,
          userId: user?.id ?? null,
          orgId: payload.session.org_id,
          action: 'tokens.issue.broadcast',
        });
      }

      return {
        status: payload.replayed ? 200 : 201,
        data: payload,
      };
    },
  );
}

export const POST = createIssueTokenPostHandler();
