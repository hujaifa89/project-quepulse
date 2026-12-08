import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../database/types/database';
import type { EnvSource } from '../env';
import { getServiceRoleEnv } from './env';

/**
 * Strictly server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * May ONLY be imported inside `lib/server/admin/**` or server-only `/admin` entrypoints.
 * Never use for tenant queue mutations or expose to browser/client bundles.
 */
export function createAdminServiceClient(
  envSource?: EnvSource,
): SupabaseClient<Database> {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Security violation: admin service client cannot be created in a browser.',
    );
  }

  const { supabaseUrl, supabaseServiceRoleKey } = getServiceRoleEnv(envSource);
  return createClient<Database>(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
