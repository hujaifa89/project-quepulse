import {
  AddMemberInputSchema,
  AddMemberResponseSchema,
  type AddMemberParsedInput,
} from '../../../../../lib/contracts/p1';
import {
  OrgIdParamSchema,
  type OrgIdParam,
} from '../../../../../lib/contracts/sessions';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createAddMemberPostHandler(
  overrides: Partial<
    WithApiOptions<AddMemberParsedInput, Record<string, string>, OrgIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'orgs.addMember',
      auth: 'required',
      paramsSchema: OrgIdParamSchema,
      bodySchema: AddMemberInputSchema,
      ...overrides,
    },
    async ({ supabase, params, body, setOrgId }) => {
      setOrgId(params.id);

      const { data, error } = await supabase.rpc('add_member', {
        p_org_id: params.id,
        p_user_id: body.userId,
        p_role: body.role,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing add_member payload'));
      }

      const payload = AddMemberResponseSchema.parse(data);
      return {
        status: payload.added ? 201 : 200,
        data: payload,
      };
    },
  );
}

export const POST = createAddMemberPostHandler();
