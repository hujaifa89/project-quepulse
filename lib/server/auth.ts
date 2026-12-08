import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { AppError } from './errors';

export type MinimalAuthClient = Pick<SupabaseClient<Database>, 'auth'>;

/**
 * Verifies the caller's session via Supabase Auth (`auth.getUser()`).
 * Never trusts unverified cookies or `getSession()` alone.
 */
export async function requireUser(
  supabase: MinimalAuthClient,
  accessToken?: string | null,
): Promise<User> {
  const result = accessToken
    ? await supabase.auth.getUser(accessToken)
    : await supabase.auth.getUser();

  if (result.error || !result.data?.user) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required.', result.error);
  }

  return result.data.user;
}

/**
 * Best-effort user lookup for optional-auth or public routes; never throws.
 */
export async function getOptionalUser(
  supabase: MinimalAuthClient,
  accessToken?: string | null,
): Promise<User | null> {
  try {
    return await requireUser(supabase, accessToken);
  } catch {
    return null;
  }
}
