import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../database/types/database';
import {
  AdminOverviewResponseSchema,
  type AdminOverviewResponse,
} from '../../contracts/p1';
import type { EnvSource } from '../env';
import { AppError, mapDbError } from '../errors';
import { requirePlatformAdmin } from './platformAdmin';
import { createAdminServiceClient } from './supabase';

export interface GetPlatformAdminOverviewOptions {
  userSupabase: SupabaseClient<Database>;
  adminSupabase?: SupabaseClient<Database>;
  accessToken?: string | null;
  envSource?: EnvSource;
}

/**
 * Server-only helper for `/admin` UI and `GET /api/admin/overview`.
 * 1. Authenticates user via JWT + verifies `profiles.is_platform_admin === true` (non-admins -> 404).
 * 2. Reads aggregate `admin_overview` and `admin_org_summary` views via service-role client.
 */
export async function getPlatformAdminOverview(
  options: GetPlatformAdminOverviewOptions,
): Promise<AdminOverviewResponse> {
  await requirePlatformAdmin(options.userSupabase, options.accessToken);

  const adminClient =
    options.adminSupabase ?? createAdminServiceClient(options.envSource);

  const [overviewRes, orgsRes] = await Promise.all([
    adminClient.from('admin_overview').select('*').limit(1).maybeSingle(),
    adminClient
      .from('admin_org_summary')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (overviewRes.error) {
    throw mapDbError(overviewRes.error);
  }
  if (!overviewRes.data) {
    throw new AppError('INTERNAL', 'Admin overview unavailable.');
  }
  if (orgsRes.error) {
    throw mapDbError(orgsRes.error);
  }

  return AdminOverviewResponseSchema.parse({
    overview: overviewRes.data,
    organizations: orgsRes.data ?? [],
  });
}
