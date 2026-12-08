import {
  OrgReportsQuerySchema,
  OrgReportsResponseSchema,
  type OrgReportsParsedQuery,
} from '../../../../../lib/contracts/p1';
import {
  OrgIdParamSchema,
  type OrgIdParam,
} from '../../../../../lib/contracts/sessions';
import { mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

export function createOrgReportsGetHandler(
  overrides: Partial<
    WithApiOptions<unknown, OrgReportsParsedQuery, OrgIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'orgs.getReports',
      auth: 'required',
      paramsSchema: OrgIdParamSchema,
      querySchema: OrgReportsQuerySchema,
      ...overrides,
    },
    async ({ supabase, params, query, setOrgId }) => {
      setOrgId(params.id);

      const { data, error } = await supabase.rpc('get_org_reports', {
        p_org_id: params.id,
        p_days: query.days,
      });

      if (error || !data) {
        throw mapDbError(error ?? new Error('Missing get_org_reports payload'));
      }

      const payload = OrgReportsResponseSchema.parse(data);
      return { status: 200, data: payload };
    },
  );
}

export const GET = createOrgReportsGetHandler();
