import crypto from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express';
import type { ZodType } from 'zod';
import type { Database } from '../../database/types/database';
import {
  makeErrorBody,
  type ApiHttpStatus,
} from '../contracts/errors';
import {
  createSupabaseAnonClient,
  createSupabaseServerClientFromRequest,
  extractBearerToken,
  extractRequestBearerToken,
  SUPABASE_AUTH_HEADER,
} from '../supabase/server';
import { getOptionalUser, requireUser } from './auth';
import type { EnvSource } from './env';
import { AppError, defaultErrorMessage, mapDbError } from './errors';
import { createLogger, type LogSink } from './logger';

export type ApiAuthMode = 'required' | 'optional' | 'none';

export interface ApiContext<TBody, TQuery, TParams> {
  request: Request;
  requestId: string;
  user: User | null;
  supabase: SupabaseClient<Database>;
  body: TBody;
  query: TQuery;
  params: TParams;
  responseHeaders: Headers;
  orgId: string | null;
  setOrgId: (orgId: string | null) => void;
}

export type AuthenticatedApiContext<TBody, TQuery, TParams> = ApiContext<
  TBody,
  TQuery,
  TParams
> & {
  user: User;
};

export interface WithApiOptions<
  TBody = unknown,
  TQuery = Record<string, string>,
  TParams = Record<string, string>,
> {
  action: string;
  auth?: ApiAuthMode;
  bodySchema?: ZodType<TBody>;
  querySchema?: ZodType<TQuery>;
  paramsSchema?: ZodType<TParams>;
  envSource?: EnvSource;
  logSink?: LogSink;
  createUserClient?: (
    request: Request,
    responseHeaders: Headers,
    envSource?: EnvSource,
  ) => SupabaseClient<Database>;
  createAnonClient?: (envSource?: EnvSource) => SupabaseClient<Database>;
}

export type ApiHandlerResult<TData = unknown> =
  | Response
  | {
      status?: ApiHttpStatus | 200 | 201 | 204;
      data?: TData;
      headers?: Record<string, string>;
    };

export type ApiHandler<
  TBody = unknown,
  TQuery = Record<string, string>,
  TParams = Record<string, string>,
  TAuth extends ApiAuthMode = 'required',
> = (
  ctx: TAuth extends 'required'
    ? AuthenticatedApiContext<TBody, TQuery, TParams>
    : ApiContext<TBody, TQuery, TParams>,
) => Promise<ApiHandlerResult>;

export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get('x-request-id')?.trim();
  if (incoming && /^[A-Za-z0-9._-]{8,64}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

async function parseJsonBody(request: Request): Promise<unknown> {
  const contentLength = request.headers.get('content-length');
  if (contentLength === '0') {
    return {};
  }
  const text = await request.text();
  if (text.trim().length === 0) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError('VALIDATION', 'Malformed JSON request body.');
  }
}

function parseQueryRecord(request: Request): Record<string, string> {
  const url = new URL(request.url, 'http://localhost');
  const out: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function finalizeHeaders(
  base: Headers,
  requestId: string,
  extra?: Record<string, string>,
): Headers {
  const headers = new Headers(base);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Request-Id', requestId);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

/**
 * Wraps an API route handler with:
 * - requestId tracing
 * - Supabase client creation + verified auth (`requireUser` via `getUser()`)
 * - Zod validation for params, query, and JSON body
 * - Contract error mapping (`mapDbError`) & safe 500 generic JSON responses
 * - Structured JSON logging (PII redacted; internal error details kept server-side)
 */
export function withApi<
  TBody = unknown,
  TQuery = Record<string, string>,
  TParams = Record<string, string>,
  TAuth extends ApiAuthMode = 'required',
>(
  options: WithApiOptions<TBody, TQuery, TParams> & { auth?: TAuth },
  handler: ApiHandler<TBody, TQuery, TParams, TAuth>,
) {
  const authMode = (options.auth ?? 'required') as TAuth;
  const log = createLogger(options.logSink);
  const makeUserClient =
    options.createUserClient ?? createSupabaseServerClientFromRequest;
  const makeAnonClient = options.createAnonClient ?? createSupabaseAnonClient;

  return async (
    request: Request,
    rawParams: Record<string, string> = {},
  ): Promise<Response> => {
    const startedAt = Date.now();
    const requestId = resolveRequestId(request);
    const responseHeaders = new Headers();
    let userId: string | null = null;
    let orgId: string | null = null;

    try {
      let cachedAnonClient: SupabaseClient<Database> | null = null;
      const userSupabase =
        authMode === 'none'
          ? null
          : makeUserClient(request, responseHeaders, options.envSource);

      const bearerToken = extractRequestBearerToken(request);
      let user: User | null = null;

      if (authMode === 'required' && userSupabase) {
        user = await requireUser(userSupabase, bearerToken);
        userId = user.id;
      } else if (authMode === 'optional' && userSupabase) {
        user = await getOptionalUser(userSupabase, bearerToken);
        userId = user?.id ?? null;
      }

      const rawQuery = parseQueryRecord(request);
      const parsedParams = options.paramsSchema
        ? options.paramsSchema.parse(rawParams)
        : (rawParams as TParams);
      const parsedQuery = options.querySchema
        ? options.querySchema.parse(rawQuery)
        : (rawQuery as TQuery);

      let parsedBody: TBody;
      if (options.bodySchema) {
        const rawBody = await parseJsonBody(request);
        parsedBody = options.bodySchema.parse(rawBody);
      } else {
        parsedBody = undefined as TBody;
      }

      const maybeOrgParam = (parsedParams as Record<string, unknown>)?.orgId;
      if (typeof maybeOrgParam === 'string' && maybeOrgParam.length > 0) {
        orgId = maybeOrgParam;
      }

      const ctx: ApiContext<TBody, TQuery, TParams> = {
        request,
        requestId,
        user,
        get supabase() {
          if (userSupabase) return userSupabase;
          if (!cachedAnonClient) {
            cachedAnonClient = makeAnonClient(options.envSource);
          }
          return cachedAnonClient;
        },
        body: parsedBody,
        query: parsedQuery,
        params: parsedParams,
        responseHeaders,
        orgId,
        setOrgId: (id) => {
          orgId = id;
        },
      };

      const result = await handler(
        ctx as TAuth extends 'required'
          ? AuthenticatedApiContext<TBody, TQuery, TParams>
          : ApiContext<TBody, TQuery, TParams>,
      );

      if (result instanceof Response) {
        result.headers.set('X-Request-Id', requestId);
        if (!result.headers.has('Cache-Control')) {
          result.headers.set('Cache-Control', 'no-store');
        }
        log.info({
          requestId,
          userId,
          orgId,
          action: options.action,
          code: 'OK',
          httpStatus: result.status,
          durationMs: Date.now() - startedAt,
        });
        return result;
      }

      const status = result.status ?? 200;
      const headers = finalizeHeaders(responseHeaders, requestId, result.headers);
      log.info({
        requestId,
        userId,
        orgId,
        action: options.action,
        code: 'OK',
        httpStatus: status,
        durationMs: Date.now() - startedAt,
      });

      if (status === 204) {
        headers.delete('Content-Type');
        return new Response(null, { status, headers });
      }

      return new Response(JSON.stringify(result.data ?? {}), {
        status,
        headers,
      });
    } catch (err) {
      const appErr = mapDbError(err);
      const isInternal = appErr.code === 'INTERNAL';

      const authDetail =
        appErr.code === 'UNAUTHENTICATED'
          ? {
              message: appErr.message,
              authHeaderSource: extractBearerToken(
                request.headers.get(SUPABASE_AUTH_HEADER),
              )
                ? 'x-supabase-auth'
                : extractBearerToken(request.headers.get('authorization'))
                  ? 'authorization'
                  : 'none',
              hasCookie: Boolean(request.headers.get('cookie')),
              causeStatus:
                typeof (appErr.cause as { status?: unknown } | undefined)?.status ===
                'number'
                  ? (appErr.cause as { status: number }).status
                  : undefined,
              causeCode:
                typeof (appErr.cause as { code?: unknown } | undefined)?.code ===
                'string'
                  ? (appErr.cause as { code: string }).code
                  : undefined,
            }
          : appErr.message;

      const logPayload = {
        requestId,
        userId,
        orgId,
        action: options.action,
        code: appErr.code,
        httpStatus: appErr.httpStatus,
        durationMs: Date.now() - startedAt,
        detail: isInternal ? (appErr.cause ?? err) : authDetail,
      };

      if (isInternal) {
        log.error(logPayload);
      } else {
        log.warn(logPayload);
      }

      const body = isInternal
        ? makeErrorBody('INTERNAL', defaultErrorMessage('INTERNAL'))
        : appErr.toResponseBody();

      const headers = finalizeHeaders(responseHeaders, requestId);
      return new Response(JSON.stringify(body), {
        status: appErr.httpStatus,
        headers,
      });
    }
  };
}

/**
 * Converts an Express request into a Web Request, runs a Web Response handler
 * produced by `withApi`, and writes status, headers, cookies, and body to Express.
 */
export function toExpressHandler(
  webHandler: (
    request: Request,
    params?: Record<string, string>,
  ) => Promise<Response>,
) {
  return async (req: ExpressRequest, res: ExpressResponse): Promise<void> => {
    const protocol = req.protocol || 'http';
    const host = req.get('host') || 'localhost';
    const url = new URL(req.originalUrl || req.url || '/', `${protocol}://${host}`);

    const headers = new Headers();
    for (const [key, val] of Object.entries(req.headers)) {
      if (typeof val === 'string') {
        headers.set(key, val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          headers.append(key, item);
        }
      }
    }

    let bodyInit: BodyInit | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (typeof req.body === 'string') {
        bodyInit = req.body;
      } else if (Buffer.isBuffer(req.body)) {
        bodyInit = req.body.toString('utf8');
      } else if (req.body !== undefined) {
        bodyInit = JSON.stringify(req.body);
      }
    }

    const webRequest = new Request(url.toString(), {
      method: req.method,
      headers,
      ...(bodyInit !== undefined ? { body: bodyInit } : {}),
    });

    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.params ?? {})) {
      if (typeof v === 'string') {
        params[k] = v;
      }
    }

    const webResponse = await webHandler(webRequest, params);
    res.status(webResponse.status);

    const setCookies =
      typeof webResponse.headers.getSetCookie === 'function'
        ? webResponse.headers.getSetCookie()
        : [];
    for (const cookie of setCookies) {
      res.append('Set-Cookie', cookie);
    }

    webResponse.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') {
        res.setHeader(key, value);
      }
    });

    const buffer = Buffer.from(await webResponse.arrayBuffer());
    res.send(buffer);
  };
}
