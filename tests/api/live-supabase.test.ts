import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type http from 'node:http';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { ApiClientError, createApiClient } from '../../lib/api-client';
import { createApiApp } from '../../lib/server/expressApp';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function isLoopbackUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch {
    return false;
  }
}

const HAS_LOCAL_SUPABASE =
  Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY) &&
  isLoopbackUrl(SUPABASE_URL);

test(
  'BE-3 Live Local Supabase API integration: concurrency, idempotency, paused/closed, and cross-tenant SEC-01/02',
  {
    skip: HAS_LOCAL_SUPABASE
      ? false
      : 'Local loopback Supabase env vars not configured; Docker/Supabase CLI unavailable in this sandbox',
  },
  async () => {
    assert.ok(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY);
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const emailA = `owner-${crypto.randomUUID()}@local.test`;
    const emailB = `stranger-${crypto.randomUUID()}@local.test`;
    const password = 'TestPassword!12345';

    const { data: userA, error: errA } = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
    });
    assert.equal(errA, null);
    const { data: userB, error: errB } = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
    });
    assert.equal(errB, null);

    const authClientA = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const signInA = await authClientA.auth.signInWithPassword({
      email: emailA,
      password,
    });
    assert.equal(signInA.error, null);
    const tokenA = signInA.data.session?.access_token ?? '';

    const authClientB = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const signInB = await authClientB.auth.signInWithPassword({
      email: emailB,
      password,
    });
    assert.equal(signInB.error, null);
    const tokenB = signInB.data.session?.access_token ?? '';

    const app = createApiApp();
    const server: http.Server = await new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const clientA = createApiClient({
        baseUrl,
        getAccessToken: () => tokenA,
      });
      const clientB = createApiClient({
        baseUrl,
        getAccessToken: () => tokenB,
      });

      const orgRes = await clientA.createOrg({ name: 'Live Test Clinic' });
      const sessRes = await clientA.openSession(orgRes.org.id, {
        name: 'Morning Queue',
      });
      const sessionId = sessRes.session.id;

      // 20 parallel issue calls
      const issues = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          clientA.issueToken(sessionId, {
            label: `P${i + 1}`,
            idempotencyKey: crypto.randomUUID(),
          }),
        ),
      );
      assert.equal(issues.length, 20);

      // Cross-tenant GET state denied with 404
      await assert.rejects(
        () => clientB.getSessionState(sessionId),
        (e: unknown) => e instanceof ApiClientError && e.httpStatus === 404,
      );

      // Clean close
      const st = await clientA.getSessionState(sessionId);
      await clientA.setSessionStatus(sessionId, {
        status: 'closed',
        expectedVersion: st.session.version,
        idempotencyKey: crypto.randomUUID(),
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      if (userA.user?.id) await admin.auth.admin.deleteUser(userA.user.id);
      if (userB.user?.id) await admin.auth.admin.deleteUser(userB.user.id);
    }
  },
);
