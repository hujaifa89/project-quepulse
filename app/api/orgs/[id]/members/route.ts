import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../../../database/types/database';
import {
  AddMemberInputSchema,
  AddMemberResponseSchema,
  type AddMemberParsedInput,
} from '../../../../../lib/contracts/p1';
import {
  OrgIdParamSchema,
  type OrgIdParam,
} from '../../../../../lib/contracts/sessions';
import {
  resolveOrInviteUserByEmail,
  type ResolvedMemberIdentity,
  type ResolveOrInviteByEmailOptions,
} from '../../../../../lib/server/admin/inviteMember';
import { AppError, mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export interface AddMemberHandlerOptions
  extends Partial<
    WithApiOptions<AddMemberParsedInput, Record<string, string>, OrgIdParam>
  > {
  adminSupabase?: SupabaseClient<Database>;
  resolveMemberByEmail?: (
    options: ResolveOrInviteByEmailOptions,
  ) => Promise<ResolvedMemberIdentity>;
}

function buildInviteRedirectUrl(request: Request, envSource?: Record<string, string | undefined>): string | undefined {
  const rawAppUrl =
    envSource?.APP_URL ??
    envSource?.NEXT_PUBLIC_APP_URL ??
    envSource?.VITE_APP_URL ??
    process.env.APP_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.VITE_APP_URL;

  const baseCandidate = rawAppUrl?.trim() || request.url;
  try {
    const parsed = new URL(baseCandidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return new URL('/sign-in', parsed.origin).toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function createAddMemberPostHandler(
  options: AddMemberHandlerOptions = {},
) {
  const { adminSupabase, resolveMemberByEmail, ...overrides } = options;

  return withApi(
    {
      action: 'orgs.addMember',
      auth: 'required',
      paramsSchema: OrgIdParamSchema,
      bodySchema: AddMemberInputSchema,
      ...overrides,
    },
    async ({ request, supabase, user, params, body, setOrgId }) => {
      setOrgId(params.id);

      let targetUserId: string;
      let resolvedEmail: string | undefined;
      let invited: boolean | undefined;

      if ('email' in body) {
        if (!user) {
          throw new AppError('UNAUTHENTICATED', 'Authentication required.');
        }
        // Verify caller is an owner of this org under RLS BEFORE any email lookup or invite (zero oracle).
        const { data: membership, error: membershipError } = await supabase
          .from('organization_members')
          .select('role')
          .eq('org_id', params.id)
          .eq('user_id', user.id)
          .maybeSingle();

        if (membershipError) {
          throw mapDbError(membershipError);
        }
        if (!membership || membership.role !== 'owner') {
          throw new AppError('NOT_FOUND', 'Resource not found.');
        }

        const resolver = resolveMemberByEmail ?? resolveOrInviteUserByEmail;
        const resolved = await resolver({
          email: body.email,
          redirectTo: buildInviteRedirectUrl(request, overrides.envSource),
          adminSupabase,
          envSource: overrides.envSource,
        });
        targetUserId = resolved.userId;
        resolvedEmail = resolved.email;
        invited = resolved.invited;
      } else {
        targetUserId = body.userId;
      }

      const { data, error } = await supabase.rpc('add_member', {
        p_org_id: params.id,
        p_user_id: targetUserId,
        p_role: body.role,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing add_member payload'));
      }

      const payload = AddMemberResponseSchema.parse({
        ...data,
        ...(resolvedEmail ? { email: resolvedEmail } : {}),
        ...(typeof invited === 'boolean' ? { invited } : {}),
      });
      return {
        status: payload.added ? 201 : 200,
        data: payload,
      };
    },
  );
}

export const POST = createAddMemberPostHandler();
