import {
  createServerClient,
  parseCookieHeader,
  serializeCookieHeader,
  type CookieMethodsServer,
} from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { getServerEnv, type EnvSource } from '../server/env';

export interface ServerClientOptions {
  accessToken?: string | null;
  envSource?: EnvSource;
}

export const SUPABASE_AUTH_HEADER = 'x-supabase-auth';

/**
 * Extracts a Bearer token from an Authorization (or X-Supabase-Auth) header value, if present.
 */
export function extractBearerToken(
  authHeader: string | null | undefined,
): string | null {
  if (!authHeader) {
    return null;
  }
  const match = /^\s*Bearer\s+(.+?)\s*$/i.exec(authHeader);
  return match && match[1].length > 0 ? match[1] : null;
}

/**
 * Extracts the caller's Supabase Bearer JWT from an incoming Web Request.
 * Prefers `X-Supabase-Auth` (unaffected by reverse proxies such as Cloud Run that may
 * strip or replace the standard `Authorization` header), falling back to `Authorization`.
 */
export function extractRequestBearerToken(request: Request): string | null {
  const proxySafe = extractBearerToken(request.headers.get(SUPABASE_AUTH_HEADER));
  if (proxySafe) {
    return proxySafe;
  }
  return extractBearerToken(request.headers.get('authorization'));
}

/**
 * Server-side Supabase client bound to user cookies (and optional Bearer JWT).
 * Always enforces RLS with the caller's session — never uses the service-role key.
 */
export function createSupabaseServerClient(
  cookies: CookieMethodsServer,
  options: ServerClientOptions = {},
): SupabaseClient<Database> {
  const { supabaseUrl, supabaseAnonKey } = getServerEnv(options.envSource);

  if (options.accessToken) {
    return createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
        },
      },
    });
  }

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies,
  });
}

/**
 * Builds a request-scoped server client from a standard Web Request + outgoing Headers.
 * Cookie refreshes and auth cache headers are written to `responseHeaders`.
 */
export function createSupabaseServerClientFromRequest(
  request: Request,
  responseHeaders: Headers = new Headers(),
  envSource?: EnvSource,
): SupabaseClient<Database> {
  const cookieHeader = request.headers.get('cookie') ?? '';
  const accessToken = extractRequestBearerToken(request);

  return createSupabaseServerClient(
    {
      getAll() {
        return parseCookieHeader(cookieHeader);
      },
      setAll(cookiesToSet, headersToSet) {
        for (const { name, value, options } of cookiesToSet) {
          responseHeaders.append(
            'Set-Cookie',
            serializeCookieHeader(name, value, options),
          );
        }
        for (const [key, value] of Object.entries(headersToSet)) {
          responseHeaders.set(key, value);
        }
      },
    },
    { accessToken, envSource },
  );
}

/**
 * Stateless anon Supabase client for unauthenticated public endpoints
 * (e.g., calling get_public_token_status). Uses ONLY the anon key.
 */
export function createSupabaseAnonClient(
  envSource?: EnvSource,
): SupabaseClient<Database> {
  const { supabaseUrl, supabaseAnonKey } = getServerEnv(envSource);
  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
