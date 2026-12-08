import type { SupabaseClient } from '@supabase/supabase-js';
import type { NextFunction, Request as ExpressRequest, Response as ExpressResponse } from 'express';
import type { Database } from './database/types/database';
import type { EnvSource } from './lib/server/env';
import { createSupabaseServerClientFromRequest } from './lib/supabase/server';

export interface SessionRefreshResult {
  headers: Headers;
  userId: string | null;
}

export type ServerClientFactory = (
  request: Request,
  responseHeaders: Headers,
  envSource?: EnvSource,
) => Pick<SupabaseClient<Database>, 'auth'>;

/**
 * Framework-agnostic auth session refresh helper.
 * Calls `supabase.auth.getUser()` so @supabase/ssr refreshes expired cookies safely
 * without ever trusting raw session cookies unverified.
 */
export async function refreshAuthSession(
  request: Request,
  options: {
    envSource?: EnvSource;
    clientFactory?: ServerClientFactory;
  } = {},
): Promise<SessionRefreshResult> {
  const responseHeaders = new Headers();
  const factory = options.clientFactory ?? createSupabaseServerClientFromRequest;
  const supabase = factory(request, responseHeaders, options.envSource);

  const { data, error } = await supabase.auth.getUser();
  return {
    headers: responseHeaders,
    userId: !error && data?.user ? data.user.id : null,
  };
}

/**
 * Express middleware that refreshes Supabase auth session cookies on incoming requests
 * and forwards refreshed `Set-Cookie` and cache-control headers onto the Express response.
 */
export function sessionRefreshMiddleware(options: {
  envSource?: EnvSource;
  clientFactory?: ServerClientFactory;
} = {}) {
  return async (
    req: ExpressRequest,
    res: ExpressResponse,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || 'localhost';
      const url = new URL(req.originalUrl || req.url || '/', `${protocol}://${host}`);
      const headers = new Headers();
      if (typeof req.headers.cookie === 'string') {
        headers.set('cookie', req.headers.cookie);
      }
      if (typeof req.headers.authorization === 'string') {
        headers.set('authorization', req.headers.authorization);
      }
      if (typeof req.headers['x-supabase-auth'] === 'string') {
        headers.set('x-supabase-auth', req.headers['x-supabase-auth']);
      }

      const webReq = new Request(url.toString(), {
        method: req.method,
        headers,
      });

      const refreshed = await refreshAuthSession(webReq, options);
      const setCookies =
        typeof refreshed.headers.getSetCookie === 'function'
          ? refreshed.headers.getSetCookie()
          : [];
      for (const cookie of setCookies) {
        res.append('Set-Cookie', cookie);
      }
      refreshed.headers.forEach((value, key) => {
        if (key.toLowerCase() !== 'set-cookie') {
          res.setHeader(key, value);
        }
      });
    } catch {
      // Never crash request pipeline if cookies/env are missing during static asset requests
    }
    next();
  };
}
