import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { PublicCodeSchema } from '../contracts/common';
import {
  PUBLIC_PROJECTION_KEYS,
  PublicTokenProjectionSchema,
  type PublicTokenApiResponse,
} from '../contracts/public';
import { createSupabaseAnonClient } from '../supabase/server';
import type { EnvSource } from './env';
import { mapDbError } from './errors';

export interface GetPublicStatusOptions {
  supabase?: SupabaseClient<Database>;
  envSource?: EnvSource;
}

const WHITELIST_KEY_SET = new Set<string>(PUBLIC_PROJECTION_KEYS);

/**
 * Ensures the returned public object contains ONLY whitelisted keys (subset check).
 * Rejects/fails closed if any unapproved key is present (SEC-04 defense in depth).
 */
export function assertPublicProjectionWhitelist(
  payload: Record<string, unknown>,
): PublicTokenApiResponse {
  for (const key of Object.keys(payload)) {
    if (!WHITELIST_KEY_SET.has(key)) {
      throw new Error(`Disallowed key "${key}" detected in public token projection`);
    }
  }
  const parsed = PublicTokenProjectionSchema.parse(payload);
  if (!parsed.found) {
    throw new Error('Expected found=true public projection');
  }
  return parsed;
}

/**
 * Server helper for `/q/[code]` and `GET /api/public/token/:code`.
 * Validates the 32-hex code format BEFORE calling `get_public_token_status`
 * with the anon client. Returns `null` identically for malformed, unknown,
 * or expired (>12h post-close) codes — zero existence oracle.
 */
export async function getPublicStatus(
  rawCode: string,
  options: GetPublicStatusOptions = {},
): Promise<PublicTokenApiResponse | null> {
  const codeCheck = PublicCodeSchema.safeParse(rawCode);
  if (!codeCheck.success) {
    return null;
  }

  const supabase = options.supabase ?? createSupabaseAnonClient(options.envSource);
  const { data, error } = await supabase.rpc('get_public_token_status', {
    p_code: codeCheck.data,
  });

  if (error) {
    throw mapDbError(error);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const record = data as unknown as Record<string, unknown>;
  if (record.found !== true) {
    return null;
  }

  return assertPublicProjectionWhitelist(record);
}
