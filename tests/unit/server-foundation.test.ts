import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../../database/types/database';
import {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ApiErrorResponseSchema,
} from '../../lib/contracts/errors';
import { createApiClient } from '../../lib/api-client/client';
import { requireUser, type MinimalAuthClient } from '../../lib/server/auth';
import { getServiceRoleEnv } from '../../lib/server/admin/env';
import {
  getPublicEnv,
  getServerEnv,
  normalizeSupabaseUrl,
} from '../../lib/server/env';
import { AppError, mapDbError } from '../../lib/server/errors';
import { createLogger } from '../../lib/server/logger';
import { withApi } from '../../lib/server/withApi';
import { extractRequestBearerToken } from '../../lib/supabase/server';
import { refreshAuthSession } from '../../middleware';

const VALID_PUBLIC_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example-project.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-placeholder-for-tests',
  APP_URL: 'https://queuepulse.example.com',
};

test('UNIT-02: mapDbError maps all 12 contract ErrorCodes accurately', () => {
  for (const code of ERROR_CODES) {
    const mapped = mapDbError({ message: code });
    assert.equal(mapped.code, code);
    assert.equal(mapped.httpStatus, ERROR_HTTP_STATUS[code]);
    const parsed = ApiErrorResponseSchema.safeParse(mapped.toResponseBody());
    assert.equal(parsed.success, true, `Response body invalid for ${code}`);
  }
});

test('UNIT-02: mapDbError maps wrapped Postgres messages, SQLSTATEs, ZodError, and hides 500 internals', () => {
  const wrappedStale = mapDbError(new Error('ERROR:  STALE_VERSION (expected 3, got 4)'));
  assert.equal(wrappedStale.code, 'STALE_VERSION');
  assert.equal(wrappedStale.httpStatus, 409);

  const activeSessionDup = mapDbError({
    code: '23505',
    message: 'duplicate key value violates unique constraint "uq_queue_sessions_active_org"',
  });
  assert.equal(activeSessionDup.code, 'SESSION_ALREADY_ACTIVE');
  assert.equal(activeSessionDup.httpStatus, 409);

  const genericUnique = mapDbError({
    code: '23505',
    message: 'duplicate key value violates unique constraint "other_idx"',
  });
  assert.equal(genericUnique.code, 'VALIDATION');
  assert.equal(genericUnique.httpStatus, 400);

  for (const pgCode of ['23514', '23502', '22P02', '22001', '22023']) {
    const res = mapDbError({ code: pgCode, message: 'constraint failed' });
    assert.equal(res.code, 'VALIDATION');
    assert.equal(res.httpStatus, 400);
  }

  for (const notFoundCode of ['PGRST116', '23503', '42501']) {
    const res = mapDbError({ code: notFoundCode, message: 'denied or missing' });
    assert.equal(res.code, 'NOT_FOUND');
    assert.equal(res.httpStatus, 404);
  }

  const jwtExpired = mapDbError({ code: 'PGRST301', message: 'JWT expired' });
  assert.equal(jwtExpired.code, 'UNAUTHENTICATED');
  assert.equal(jwtExpired.httpStatus, 401);

  const zodCheck = z.strictObject({ name: z.string().min(3) }).safeParse({ name: 'a' });
  assert.equal(zodCheck.success, false);
  const zodMapped = mapDbError(zodCheck.error);
  assert.equal(zodMapped.code, 'VALIDATION');
  assert.equal(zodMapped.httpStatus, 400);

  const unknownCrash = mapDbError(
    new Error('FATAL: password authentication failed for user "postgres" on host 10.0.0.4'),
  );
  assert.equal(unknownCrash.code, 'INTERNAL');
  assert.equal(unknownCrash.httpStatus, 500);
  const body = unknownCrash.toResponseBody();
  assert.equal(body.error.code, 'INTERNAL');
  assert.equal(body.error.message.includes('postgres'), false);
  assert.equal(body.error.message.includes('10.0.0.4'), false);
});

test('Env validation fails fast on missing/malformed vars and isolates service-role key', () => {
  assert.throws(() => getPublicEnv({}), /Invalid public environment/);
  assert.throws(
    () =>
      getPublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: 'not-a-url',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'abc',
      }),
    /SUPABASE_URL/,
  );

  const pub = getPublicEnv({
    ...VALID_PUBLIC_ENV,
    SUPABASE_SERVICE_ROLE_KEY: 'must-never-leak',
  });
  assert.equal(pub.supabaseUrl, VALID_PUBLIC_ENV.NEXT_PUBLIC_SUPABASE_URL);
  assert.equal(pub.supabaseAnonKey, VALID_PUBLIC_ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  assert.equal('supabaseServiceRoleKey' in pub, false);

  const srv = getServerEnv({
    ...VALID_PUBLIC_ENV,
    NODE_ENV: 'production',
    SUPABASE_SERVICE_ROLE_KEY: 'must-stay-isolated',
  });
  assert.equal(srv.nodeEnv, 'production');
  assert.equal('supabaseServiceRoleKey' in srv, false);

  assert.throws(() => getServiceRoleEnv(VALID_PUBLIC_ENV), /SUPABASE_SERVICE_ROLE_KEY/);
  const adminEnv = getServiceRoleEnv({
    ...VALID_PUBLIC_ENV,
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret-value',
  });
  assert.equal(adminEnv.supabaseServiceRoleKey, 'service-role-secret-value');

  // Verify browser guard
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {};
  try {
    assert.throws(() => getServerEnv(VALID_PUBLIC_ENV), /browser environment/);
    assert.throws(
      () =>
        getServiceRoleEnv({
          ...VALID_PUBLIC_ENV,
          SUPABASE_SERVICE_ROLE_KEY: 'secret',
        }),
      /browser/,
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }

  // Static isolation guarantee: service-role env var is never read outside lib/server/admin/
  const filesToInspect = [
    'lib/server/env.ts',
    'lib/server/auth.ts',
    'lib/server/withApi.ts',
    'lib/supabase/browser.ts',
    'lib/supabase/server.ts',
    'middleware.ts',
  ];
  for (const rel of filesToInspect) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(
      content.includes('SUPABASE_SERVICE_ROLE_KEY'),
      false,
      `${rel} must never reference SUPABASE_SERVICE_ROLE_KEY`,
    );
  }
});

test('requireUser verifies user via supabase.auth.getUser() and rejects unauthenticated', async () => {
  let getUserCalled = 0;
  let getSessionCalled = 0;

  const validClient: MinimalAuthClient = {
    auth: {
      async getUser() {
        getUserCalled += 1;
        return {
          data: {
            user: {
              id: '11111111-1111-4111-8111-111111111111',
              app_metadata: {},
              user_metadata: {},
              aud: 'authenticated',
              created_at: new Date().toISOString(),
            },
          },
          error: null,
        } as Awaited<ReturnType<MinimalAuthClient['auth']['getUser']>>;
      },
      async getSession() {
        getSessionCalled += 1;
        throw new Error('getSession must not be used for auth verification');
      },
    } as unknown as MinimalAuthClient['auth'],
  };

  const user = await requireUser(validClient);
  assert.equal(user.id, '11111111-1111-4111-8111-111111111111');
  assert.equal(getUserCalled, 1);
  assert.equal(getSessionCalled, 0);

  const unauthClient: MinimalAuthClient = {
    auth: {
      async getUser() {
        return { data: { user: null }, error: { message: 'Invalid JWT' } };
      },
    } as unknown as MinimalAuthClient['auth'],
  };

  await assert.rejects(
    () => requireUser(unauthClient),
    (err: unknown) => err instanceof AppError && err.code === 'UNAUTHENTICATED',
  );
});

test('Structured JSON logger emits required fields and redacts PII & secrets', () => {
  const lines: string[] = [];
  const log = createLogger((line) => lines.push(line));

  log.error({
    requestId: 'req-12345678',
    userId: 'user-1',
    orgId: 'org-1',
    action: 'tokens.issue',
    code: 'INTERNAL',
    httpStatus: 500,
    durationMs: 14,
    detail: {
      email: 'patient@clinic.bd',
      label: 'Rahim Mia',
      phone: '+8801700000000',
      authorization: 'Bearer secret-jwt-token',
      public_code: '0123456789abcdef0123456789abcdef',
      nested: {
        message: 'Failed for doctor@example.org using Bearer abc.def.ghi',
      },
    },
  });

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.requestId, 'req-12345678');
  assert.equal(parsed.userId, 'user-1');
  assert.equal(parsed.orgId, 'org-1');
  assert.equal(parsed.action, 'tokens.issue');
  assert.equal(parsed.code, 'INTERNAL');
  assert.equal(parsed.detail.email, '[REDACTED]');
  assert.equal(parsed.detail.label, '[REDACTED]');
  assert.equal(parsed.detail.phone, '[REDACTED]');
  assert.equal(parsed.detail.authorization, '[REDACTED]');
  assert.equal(parsed.detail.public_code, '[REDACTED]');
  assert.equal(parsed.detail.nested.message.includes('doctor@example.org'), false);
  assert.equal(parsed.detail.nested.message.includes('abc.def.ghi'), false);
});

test('refreshAuthSession middleware calls getUser and forwards refreshed cookies/headers', async () => {
  const res = await refreshAuthSession(new Request('http://localhost:3000/dashboard'), {
    clientFactory: (_req, responseHeaders) => {
      responseHeaders.append('Set-Cookie', 'sb-access-token=refreshed; Path=/; HttpOnly');
      responseHeaders.set('Cache-Control', 'private, no-store');
      return {
        auth: {
          async getUser() {
            return {
              data: { user: { id: 'user-refreshed' } },
              error: null,
            };
          },
        } as unknown as SupabaseClient<Database>['auth'],
      };
    },
  });

  assert.equal(res.userId, 'user-refreshed');
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(
    res.headers.get('Set-Cookie')?.includes('sb-access-token=refreshed'),
    true,
  );
});

test('withApi enforces auth, Zod validation, DB error mapping, safe 500 handling, and structured logging', async () => {
  const logs: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logSink = (line: string, level: string) => {
    logs.push({ level, record: JSON.parse(line) });
  };

  let mockUserId: string | null = null;
  const createUserClient = () =>
    ({
      auth: {
        async getUser() {
          if (!mockUserId) {
            return { data: { user: null }, error: { message: 'missing session' } };
          }
          return { data: { user: { id: mockUserId } }, error: null };
        },
      },
    }) as unknown as SupabaseClient<Database>;

  const handler = withApi(
    {
      action: 'queue.advance',
      auth: 'required',
      bodySchema: z.strictObject({
        mode: z.enum(['ok', 'stale', 'crash']),
      }),
      logSink,
      createUserClient,
    },
    async ({ body, setOrgId }) => {
      setOrgId('22222222-2222-4222-8222-222222222222');
      if (body.mode === 'stale') {
        throw { message: 'STALE_VERSION' };
      }
      if (body.mode === 'crash') {
        throw new Error('SELECT * FROM secret_table failed: password mismatch');
      }
      return { status: 200, data: { advanced: true } };
    },
  );

  // 1. Unauthenticated -> 401
  const r401 = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      body: JSON.stringify({ mode: 'ok' }),
    }),
  );
  assert.equal(r401.status, 401);
  assert.equal((await r401.json()).error.code, 'UNAUTHENTICATED');

  // 2. Malformed JSON -> 400 VALIDATION
  mockUserId = '11111111-1111-4111-8111-111111111111';
  const rBadJson = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      body: '{not-valid-json',
    }),
  );
  assert.equal(rBadJson.status, 400);
  assert.equal((await rBadJson.json()).error.code, 'VALIDATION');

  // 3. Zod validation failure -> 400 VALIDATION
  const rZod = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      body: JSON.stringify({ mode: 'invalid', extra: 1 }),
    }),
  );
  assert.equal(rZod.status, 400);
  assert.equal((await rZod.json()).error.code, 'VALIDATION');

  // 4. DB STALE_VERSION -> 409
  const rStale = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      body: JSON.stringify({ mode: 'stale' }),
    }),
  );
  assert.equal(rStale.status, 409);
  assert.equal((await rStale.json()).error.code, 'STALE_VERSION');

  // 5. Internal error -> 500 generic JSON, real details only in server log
  const r500 = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      body: JSON.stringify({ mode: 'crash' }),
    }),
  );
  assert.equal(r500.status, 500);
  const body500 = await r500.json();
  assert.equal(body500.error.code, 'INTERNAL');
  assert.equal(body500.error.message.includes('secret_table'), false);
  const errorLog = logs[logs.length - 1];
  assert.equal(errorLog.level, 'error');
  assert.equal(errorLog.record.code, 'INTERNAL');
  assert.equal(
    JSON.stringify(errorLog.record.detail).includes('secret_table'),
    true,
  );

  // 6. Success -> 200 with no-store and X-Request-Id
  const r200 = await handler(
    new Request('http://localhost:3000/api/sessions/1/advance', {
      method: 'POST',
      headers: { 'x-request-id': 'req-custom-999' },
      body: JSON.stringify({ mode: 'ok' }),
    }),
  );
  assert.equal(r200.status, 200);
  assert.equal(r200.headers.get('X-Request-Id'), 'req-custom-999');
  assert.equal(r200.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await r200.json(), { advanced: true });
});

test('Proxy-safe X-Supabase-Auth header, URL normalization, 401 refresh retry, and log redaction', async () => {
  // 1. normalizeSupabaseUrl strips accidental /rest/v1, /auth/v1, and trailing slashes
  assert.equal(
    normalizeSupabaseUrl('https://demo.supabase.co/rest/v1/'),
    'https://demo.supabase.co',
  );
  assert.equal(
    normalizeSupabaseUrl('https://demo.supabase.co/auth/v1'),
    'https://demo.supabase.co',
  );
  const envFromRestUrl = getServerEnv({
    SUPABASE_URL: 'https://demo.supabase.co/rest/v1',
    SUPABASE_ANON_KEY: 'anon-key',
  });
  assert.equal(envFromRestUrl.supabaseUrl, 'https://demo.supabase.co');

  // 2. extractRequestBearerToken prefers X-Supabase-Auth over overwritten Authorization
  const reqWithProxyOverride = new Request('http://localhost:3000/api/orgs', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer proxy-oidc-token',
      'X-Supabase-Auth': 'Bearer supabase-user-jwt',
    },
  });
  assert.equal(
    extractRequestBearerToken(reqWithProxyOverride),
    'supabase-user-jwt',
  );

  const reqAuthOnly = new Request('http://localhost:3000/api/orgs', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer standard-jwt',
    },
  });
  assert.equal(extractRequestBearerToken(reqAuthOnly), 'standard-jwt');

  // 3. withApi verifies X-Supabase-Auth token even when Authorization is missing or replaced
  let verifiedToken: string | undefined;
  const authHandler = withApi(
    {
      action: 'orgs.create',
      auth: 'required',
      createUserClient: () =>
        ({
          auth: {
            async getUser(jwt?: string) {
              verifiedToken = jwt;
              if (jwt === 'supabase-user-jwt') {
                return { data: { user: { id: 'user-proxy-safe' } }, error: null };
              }
              return { data: { user: null }, error: { message: 'Invalid JWT' } };
            },
          },
        }) as unknown as SupabaseClient<Database>,
    },
    async ({ user }) => ({ status: 201, data: { userId: user.id } }),
  );
  const proxyRes = await authHandler(reqWithProxyOverride);
  assert.equal(proxyRes.status, 201);
  assert.equal(verifiedToken, 'supabase-user-jwt');
  assert.deepEqual(await proxyRes.json(), { userId: 'user-proxy-safe' });

  // 4. createApiClient sends both Authorization and X-Supabase-Auth and retries once on 401
  const seenHeaders: Array<Record<string, string>> = [];
  const client = createApiClient({
    getAccessToken: async () => 'expired-jwt',
    refreshAccessToken: async () => 'fresh-jwt',
    fetchImpl: async (_input, init) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      seenHeaders.push(h);
      if (seenHeaders.length === 1) {
        return new Response(
          JSON.stringify({
            error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, timestamp: '2026-01-01T00:00:00Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const health = await client.healthCheck();
  assert.equal(health.ok, true);
  assert.equal(seenHeaders.length, 2);
  assert.equal(seenHeaders[0].Authorization, 'Bearer expired-jwt');
  assert.equal(seenHeaders[0]['X-Supabase-Auth'], 'Bearer expired-jwt');
  assert.equal(seenHeaders[1].Authorization, 'Bearer fresh-jwt');
  assert.equal(seenHeaders[1]['X-Supabase-Auth'], 'Bearer fresh-jwt');

  // 5. Logger redacts x-supabase-auth
  const logLines: string[] = [];
  const log = createLogger((line) => logLines.push(line));
  log.warn({
    requestId: 'req-redact-1',
    action: 'orgs.create',
    code: 'UNAUTHENTICATED',
    detail: { 'x-supabase-auth': 'Bearer top-secret-jwt' },
  });
  const parsedLog = JSON.parse(logLines[0]);
  assert.equal(parsedLog.detail['x-supabase-auth'], '[REDACTED]');
});

test('SQL migrations never qualify PostgreSQL SQL keywords (greatest/least/coalesce/nullif) with pg_catalog', () => {
  const migrationsDir = path.resolve(process.cwd(), 'database/supabase/migrations');
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'));
  assert.ok(sqlFiles.length >= 4);

  const forbidden = /\bpg_catalog\.(greatest|least|coalesce|nullif)\s*\(/i;
  for (const file of sqlFiles) {
    const content = fs
      .readFileSync(path.join(migrationsDir, file), 'utf8')
      .replace(/--.*$/gm, '');
    assert.equal(
      forbidden.test(content),
      false,
      `${file} must not qualify SQL expression keywords with pg_catalog.`,
    );
  }
});

test('createApiClient retries transient Failed to fetch errors on GET and idempotent POST and maps persistent network failures cleanly', async () => {
  let getAttempts = 0;
  const retryClient = createApiClient({
    networkRetryDelaysMs: [0, 0],
    fetchImpl: async () => {
      getAttempts += 1;
      if (getAttempts === 1) {
        throw new TypeError('Failed to fetch');
      }
      return new Response(
        JSON.stringify({ ok: true, timestamp: '2026-01-01T00:00:00Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const ok = await retryClient.healthCheck();
  assert.equal(ok.ok, true);
  assert.equal(getAttempts, 2);

  let postAttempts = 0;
  const idempotentClient = createApiClient({
    networkRetryDelaysMs: [0, 0],
    fetchImpl: async () => {
      postAttempts += 1;
      if (postAttempts <= 2) {
        throw new TypeError('Failed to fetch');
      }
      return new Response(
        JSON.stringify({ replayed: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  await idempotentClient.advanceQueue('11111111-1111-4111-8111-111111111111', {
    action: 'skip',
    expectedVersion: 8,
    idempotencyKey: '22222222-2222-4222-8222-222222222222',
  });
  assert.equal(postAttempts, 3);

  const offlineClient = createApiClient({
    networkRetryDelaysMs: [0],
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  await assert.rejects(
    () => offlineClient.healthCheck(),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('Connection briefly interrupted') &&
      !err.message.includes('Failed to fetch'),
  );
});

