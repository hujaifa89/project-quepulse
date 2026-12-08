import assert from 'node:assert/strict';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { PUBLIC_PROJECTION_KEYS } from '../../lib/contracts/public';
import { createApiApp } from '../../lib/server/expressApp';
import {
  assertPublicProjectionWhitelist,
  getPublicStatus,
} from '../../lib/server/publicStatus';
import { SlidingWindowRateLimiter } from '../../lib/server/rateLimit';
import { runSecretScan } from '../../lib/server/scan-secrets.mjs';

const VALID_CODE = '0123456789abcdef0123456789abcdef';
const UNKNOWN_CODE = 'ffffffffffffffffffffffffffffffff';
const EXPIRED_CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const EXTRA_FIELD_CODE = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function makeValidProjection(overrides: Record<string, unknown> = {}) {
  return {
    found: true,
    org_name: "Dr. Karim's Chamber",
    channel: '11112222333344445555666677778888',
    session_status: 'open',
    session_version: 5,
    token_number: 8,
    token_status: 'waiting',
    serving_number: 5,
    serving_elapsed_seconds: 120,
    people_ahead: 2,
    sample_size: 4,
    avg_service_seconds: 420,
    service_stddev_seconds: 45,
    default_service_seconds: 420,
    near_turn_threshold: 3,
    server_time: '2026-11-27T08:45:00.000Z',
    ...overrides,
  };
}

function createAnonStub(onRpcCall?: (code: string) => void) {
  return {
    async rpc(fnName: string, args: { p_code: string }) {
      assert.equal(fnName, 'get_public_token_status');
      onRpcCall?.(args.p_code);

      if (args.p_code === VALID_CODE) {
        return { data: makeValidProjection(), error: null };
      }
      if (args.p_code === EXTRA_FIELD_CODE) {
        return {
          data: makeValidProjection({ label: 'Secret Patient Name' }),
          error: null,
        };
      }
      return { data: { found: false }, error: null };
    },
  } as unknown as SupabaseClient<Database>;
}

async function startPublicTestServer(
  anonClient: SupabaseClient<Database>,
  limiter = new SlidingWindowRateLimiter(120, 60_000),
) {
  const logs: string[] = [];
  const app = createApiApp({
    publicRateLimiter: limiter,
    apiOverrides: {
      logSink: (line) => logs.push(line),
      createAnonClient: () => anonClient,
    },
  });

  // Simulated /q/:code SSR route to inspect response headers applied by Express middleware
  app.get('/q/:code', (_req, res) => {
    res.status(200).type('html').send('<html><body>QueuePulse Public</body></html>');
  });

  const server: http.Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    logs,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

test('SEC-04: Public projection keys are strictly a subset of the 16-key whitelist; extra fields fail closed', async () => {
  const valid = makeValidProjection();
  const allowedSet = new Set<string>(PUBLIC_PROJECTION_KEYS);
  for (const key of Object.keys(valid)) {
    assert.equal(allowedSet.has(key), true);
  }
  assert.deepEqual(
    Object.keys(assertPublicProjectionWhitelist(valid)).sort(),
    [...PUBLIC_PROJECTION_KEYS].sort(),
  );

  for (const forbidden of ['label', 'phone', 'org_id', 'session_id', 'public_code', 'email']) {
    assert.throws(
      () => assertPublicProjectionWhitelist(makeValidProjection({ [forbidden]: 'leak' })),
      /Disallowed key/,
      `Whitelist check must fail when extra field "${forbidden}" appears`,
    );
  }

  const rpcCalls: string[] = [];
  const srv = await startPublicTestServer(createAnonStub((c) => rpcCalls.push(c)));
  try {
    // Uppercase input is normalized to 32 lowercase hex and returns exact 16-key JSON
    const res200 = await fetch(`${srv.baseUrl}/api/public/token/${VALID_CODE.toUpperCase()}`);
    assert.equal(res200.status, 200);
    const json200 = (await res200.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(json200).sort(), [...PUBLIC_PROJECTION_KEYS].sort());

    // If an extra field somehow appears in upstream RPC payload, route fails closed (never leaks it)
    const resLeaked = await fetch(`${srv.baseUrl}/api/public/token/${EXTRA_FIELD_CODE}`);
    assert.equal(resLeaked.status, 500);
    const jsonLeaked = (await resLeaked.json()) as Record<string, any>;
    assert.equal(jsonLeaked.error.code, 'INTERNAL');
    assert.equal(JSON.stringify(jsonLeaked).includes('Secret Patient Name'), false);
    assert.equal(rpcCalls.includes(EXTRA_FIELD_CODE), true);
  } finally {
    await srv.close();
  }
});

test('SEC-06: Identical generic 404 (no oracle), required security headers, rate limiting, CSP config, and /api/health smoke', async () => {
  const rpcCalls: string[] = [];
  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  const srv = await startPublicTestServer(
    createAnonStub((code) => rpcCalls.push(code)),
    limiter,
  );

  try {
    // 1. Health smoke check: 200, no sensitive data
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; timestamp: string };
    assert.equal(healthJson.ok, true);
    assert.equal(typeof healthJson.timestamp, 'string');
    assert.deepEqual(Object.keys(healthJson).sort(), ['ok', 'timestamp']);

    // 2. Malformed format does NOT hit DB RPC, and matches unknown & expired responses identically
    const invalidRes = await fetch(`${srv.baseUrl}/api/public/token/not-valid-hex`);
    assert.equal(rpcCalls.length, 0);

    const unknownRes = await fetch(`${srv.baseUrl}/api/public/token/${UNKNOWN_CODE}`);
    const expiredRes = await fetch(`${srv.baseUrl}/api/public/token/${EXPIRED_CODE}`);

    assert.equal(invalidRes.status, 404);
    assert.equal(unknownRes.status, 404);
    assert.equal(expiredRes.status, 404);

    const invalidBody = await invalidRes.json();
    const unknownBody = await unknownRes.json();
    const expiredBody = await expiredRes.json();

    assert.deepEqual(invalidBody, unknownBody);
    assert.deepEqual(unknownBody, expiredBody);
    assert.equal(invalidBody.error.code, 'NOT_FOUND');

    // Verify required security headers on 404 and 200 responses
    for (const res of [invalidRes, unknownRes, expiredRes]) {
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.match(res.headers.get('x-robots-tag') ?? '', /noindex/i);
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(res.headers.get('content-security-policy'));
    }

    // 3. Rate limit allows 3 requests for a distinct IP, then 4th returns 429 RATE_LIMITED with security headers
    for (let i = 0; i < 3; i += 1) {
      const okRes = await fetch(`${srv.baseUrl}/api/public/token/${VALID_CODE}`, {
        headers: { 'x-forwarded-for': '203.0.113.5' },
      });
      assert.equal(okRes.status, 200);
    }
    const rLimit = await fetch(`${srv.baseUrl}/api/public/token/${VALID_CODE}`, {
      headers: { 'x-forwarded-for': '203.0.113.5' },
    });
    assert.equal(rLimit.status, 429);
    const limitJson = (await rLimit.json()) as { error: { code: string } };
    assert.equal(limitJson.error.code, 'RATE_LIMITED');
    assert.equal(rLimit.headers.get('cache-control'), 'no-store');
    assert.equal(rLimit.headers.get('referrer-policy'), 'no-referrer');
    assert.ok(rLimit.headers.get('retry-after'));

    // 4. getPublicStatus() server helper returns null cleanly without DB call on invalid format
    const callsBefore = rpcCalls.length;
    assert.equal(
      await getPublicStatus('bad_code', { supabase: createAnonStub((c) => rpcCalls.push(c)) }),
      null,
    );
    assert.equal(rpcCalls.length, callsBefore);
    const helperFound = await getPublicStatus(VALID_CODE, {
      supabase: createAnonStub(),
    });
    assert.equal(helperFound?.token_number, 8);

    // 5. /q/:code route carries CSP + security headers
    const pageRes = await fetch(`${srv.baseUrl}/q/${VALID_CODE}`);
    assert.equal(pageRes.status, 200);
    assert.equal(pageRes.headers.get('cache-control'), 'no-store');
    assert.match(pageRes.headers.get('x-robots-tag') ?? '', /noindex/i);
    assert.equal(pageRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(pageRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(pageRes.headers.get('content-security-policy') ?? '', /default-src 'self'/);

    // 6. next.config.mjs defines CSP headers for /q/:path* and /api/public/:path*
    const nextConfigMod = await import('../../next.config.mjs');
    const configured = await nextConfigMod.default.headers();
    assert.equal(configured.length, 2);
    assert.equal(configured[0].source, '/q/:path*');
    assert.equal(
      configured[0].headers.some((h: { key: string }) => h.key === 'Content-Security-Policy'),
      true,
    );
  } finally {
    await srv.close();
  }
});

test('SEC-05: Secret scan passes on production bundle (dist/) and fails closed if a secret is injected', () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  assert.equal(fs.existsSync(distDir), true, 'dist/ must exist after vite build');

  const cleanResult = runSecretScan({ distDir });
  assert.equal(cleanResult.ok, true, `Unexpected secrets found: ${JSON.stringify(cleanResult.findings)}`);
  assert.equal(cleanResult.scannedFiles > 0, true);

  // Verify scanner catches leaked service role key in bundle artifacts
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qp-secret-scan-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'leaked.js'),
      'const leaked = "SUPABASE_SERVICE_ROLE_KEY";',
      'utf8',
    );
    const badResult = runSecretScan({ distDir: tmpDir });
    assert.equal(badResult.ok, false);
    assert.equal(badResult.findings.length >= 1, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
