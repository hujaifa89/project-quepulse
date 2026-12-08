import {
  CreateOrgInputSchema,
  CreateOrgResponseSchema,
  type CreateOrgParsedInput,
} from '../../../lib/contracts/orgs';
import { mapDbError } from '../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../lib/server/withApi';

export function createOrgsPostHandler(
  overrides: Partial<WithApiOptions<CreateOrgParsedInput>> = {},
) {
  return withApi(
    {
      action: 'orgs.create',
      auth: 'required',
      bodySchema: CreateOrgInputSchema,
      ...overrides,
    },
    async ({ supabase, body, setOrgId }) => {
      const { data, error } = await supabase.rpc('create_organization', {
        p_name: body.name,
        p_timezone: body.timezone,
        p_default_service_minutes: body.defaultServiceMinutes,
        p_near_turn_threshold: body.nearTurnThreshold,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing create_organization payload'));
      }

      const payload = CreateOrgResponseSchema.parse({ org: data });
      setOrgId(payload.org.id);
      return { status: 201, data: payload };
    },
  );
}

export const POST = createOrgsPostHandler();
