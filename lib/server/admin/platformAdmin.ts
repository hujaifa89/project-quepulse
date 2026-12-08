import 'server-only';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '../../../database/types/database';
import { requireUser } from '../auth';
import { AppError, mapDbError } from '../errors';

/**
 * Verifies the caller has an active authenticated session (`auth.getUser()`) AND
 * checks `profiles.is_platform_admin === true` using the user's RLS-scoped JWT client.
 * Unauthenticated callers receive `401 UNAUTHENTICATED`; authenticated non-admins
 * receive `404 NOT_FOUND` (zero admin existence oracle).
 */
export async function requirePlatformAdmin(
  userSupabase: SupabaseClient<Database>,
  accessToken?: string | null,
): Promise<User> {
  const user = await requireUser(userSupabase, accessToken);

  const { data: profile, error } = await userSupabase
    .from('profiles')
    .select('id, is_platform_admin')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    throw mapDbError(error);
  }

  if (!profile || profile.is_platform_admin !== true) {
    throw new AppError('NOT_FOUND', 'Requested resource was not found.');
  }

  return user;
}
