import {
  AuditLogsQuerySchema,
  AuditLogsResponseSchema,
  type AuditLogsParsedQuery,
} from '../../../../../lib/contracts/p1';
import {
  OrgIdParamSchema,
  type OrgIdParam,
} from '../../../../../lib/contracts/sessions';
import { AppError, mapDbError } from '../../../../../lib/server/errors';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

const AUDIT_LOG_COLUMNS =
  'id, org_id, session_id, actor_id, action, token_id, idempotency_key, details, created_at';

export function createOrgAuditLogsGetHandler(
  overrides: Partial<
    WithApiOptions<unknown, AuditLogsParsedQuery, OrgIdParam>
  > = {},
) {
  return withApi(
    {
      action: 'orgs.getAuditLogs',
      auth: 'required',
      paramsSchema: OrgIdParamSchema,
      querySchema: AuditLogsQuerySchema,
      ...overrides,
    },
    async ({ supabase, params, query, user, setOrgId }) => {
      setOrgId(params.id);
      if (!user) {
        throw new AppError('UNAUTHENTICATED', 'Authentication required.');
      }

      // Explicit owner role check + audit_logs RLS guarantees non-owners and non-members get 404
      const { data: membership, error: memberErr } = await supabase
        .from('organization_members')
        .select('role')
        .eq('org_id', params.id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (memberErr) {
        throw mapDbError(memberErr);
      }
      if (!membership || membership.role !== 'owner') {
        throw new AppError('NOT_FOUND', 'Requested resource was not found.');
      }

      const { data: rows, error: auditErr } = await supabase
        .from('audit_logs')
        .select(AUDIT_LOG_COLUMNS)
        .eq('org_id', params.id)
        .order('id', { ascending: false })
        .limit(query.limit);

      if (auditErr) {
        throw mapDbError(auditErr);
      }

      const payload = AuditLogsResponseSchema.parse({
        org_id: params.id,
        logs: rows ?? [],
      });

      return { status: 200, data: payload };
    },
  );
}

export const GET = createOrgAuditLogsGetHandler();
