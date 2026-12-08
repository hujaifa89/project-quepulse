import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../database/types/database';
import type { EnvSource } from '../env';
import { AppError } from '../errors';
import { createAdminServiceClient } from './supabase';

export interface ResolveOrInviteByEmailOptions {
  email: string;
  redirectTo?: string;
  adminSupabase?: SupabaseClient<Database>;
  envSource?: EnvSource;
}

export interface ResolvedMemberIdentity {
  userId: string;
  email: string;
  invited: boolean;
}

const USERS_PER_PAGE = 200;
const MAX_SCAN_PAGES = 25;

async function findAuthUserByEmail(
  adminClient: SupabaseClient<Database>,
  normalizedEmail: string,
): Promise<string | null> {
  for (let page = 1; page <= MAX_SCAN_PAGES; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage: USERS_PER_PAGE,
    });
    if (error) {
      throw new AppError('INTERNAL', 'Unable to look up staff account by email.');
    }
    const users = data?.users ?? [];
    const match = users.find(
      (u) => typeof u.email === 'string' && u.email.trim().toLowerCase() === normalizedEmail,
    );
    if (match?.id) {
      return match.id;
    }
    if (users.length < USERS_PER_PAGE) {
      break;
    }
  }
  return null;
}

function sanitizeRedirectTo(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Strictly server-only helper that resolves an existing Supabase Auth user by email
 * or sends an official Supabase invite email to create one.
 * Callers MUST verify the requester is an authenticated owner of the target org first.
 */
export async function resolveOrInviteUserByEmail(
  options: ResolveOrInviteByEmailOptions,
): Promise<ResolvedMemberIdentity> {
  const normalizedEmail = options.email.trim().toLowerCase();
  const adminClient =
    options.adminSupabase ?? createAdminServiceClient(options.envSource);

  const existingUserId = await findAuthUserByEmail(adminClient, normalizedEmail);
  if (existingUserId) {
    return {
      userId: existingUserId,
      email: normalizedEmail,
      invited: false,
    };
  }

  const safeRedirectTo = sanitizeRedirectTo(options.redirectTo);
  const { data, error } = await adminClient.auth.admin.inviteUserByEmail(
    normalizedEmail,
    safeRedirectTo ? { redirectTo: safeRedirectTo } : undefined,
  );

  if (error) {
    const msg = (error.message ?? '').toLowerCase();
    if (msg.includes('already') && (msg.includes('registered') || msg.includes('exists'))) {
      const racedUserId = await findAuthUserByEmail(adminClient, normalizedEmail);
      if (racedUserId) {
        return {
          userId: racedUserId,
          email: normalizedEmail,
          invited: false,
        };
      }
    }
    if (msg.includes('rate limit') || error.status === 429) {
      throw new AppError(
        'RATE_LIMITED',
        'Too many invitation emails sent. Please wait a moment and try again.',
      );
    }
    if (msg.includes('invalid') && msg.includes('email')) {
      throw new AppError('VALIDATION', 'Enter a valid email address.');
    }
    throw new AppError('INTERNAL', 'Unable to send staff invitation email.');
  }

  const invitedUserId = data?.user?.id;
  if (!invitedUserId) {
    throw new AppError('INTERNAL', 'Missing invited user record.');
  }

  return {
    userId: invitedUserId,
    email: normalizedEmail,
    invited: true,
  };
}
