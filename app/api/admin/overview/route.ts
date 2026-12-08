import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../../database/types/database';
import { getPlatformAdminOverview } from '../../../../lib/server/admin/overview';
import { withApi, type WithApiOptions } from '../../../../lib/server/withApi';
import { extractBearerToken } from '../../../../lib/supabase/server';

export interface AdminOverviewHandlerOptions
  extends Partial<WithApiOptions<unknown, Record<string, string>, Record<string, string>>> {
  adminSupabase?: SupabaseClient<Database>;
}

export function createAdminOverviewGetHandler(
  options: AdminOverviewHandlerOptions = {},
) {
  const { adminSupabase, ...apiOverrides } = options;

  return withApi(
    {
      action: 'admin.getOverview',
      auth: 'required',
      ...apiOverrides,
    },
    async ({ request, supabase }) => {
      const accessToken = extractBearerToken(request.headers.get('authorization'));
      const payload = await getPlatformAdminOverview({
        userSupabase: supabase,
        adminSupabase,
        accessToken,
        envSource: apiOverrides.envSource,
      });

      return {
        status: 200,
        data: payload,
        headers: {
          'X-Robots-Tag': 'noindex, nofollow',
        },
      };
    },
  );
}

export const GET = createAdminOverviewGetHandler();
