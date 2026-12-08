#!/usr/bin/env node
import crypto from 'node:crypto';
import { createApiApp } from '../../lib/server/expressApp';
import { SlidingWindowRateLimiter } from '../../lib/server/rateLimit';

const VIEWERS = Number(process.env.LOAD_VIEWERS ?? 100);
const ROUNDS = Number(process.env.LOAD_ROUNDS ?? 5);
const PUBLIC_CODE =
  process.env.LOAD_PUBLIC_CODE ?? '0123456789abcdef0123456789abcdef';
const TARGET_BASE_URL = process.env.LOAD_BASE_URL ?? '';

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1),
  );
  return Number(sorted[idx].toFixed(2));
}

function makeStubAnonClient() {
  return {
    async rpc() {
      return {
        data: {
          found: true,
          org_name: 'Load Test Clinic',
          channel: '11112222333344445555666677778888',
          session_status: 'open',
          session_version: 12,
          token_number: 24,
          token_status: 'waiting',
          serving_number: 18,
          serving_elapsed_seconds: 150,
          people_ahead: 5,
          sample_size: 4,
          avg_service_seconds: 400,
          service_stddev_seconds: 50,
          default_service_seconds: 420,
          near_turn_threshold: 3,
          server_time: new Date().toISOString(),
        },
        error: null,
      };
    },
  } as any;
}

async function main() {
  let server: import('node:http').Server | null = null;
  let baseUrl = TARGET_BASE_URL.replace(/\/+$/, '');
  const mode = baseUrl ? 'remote-or-staging' : 'local-ephemeral-express';

  if (!baseUrl) {
    const app = createApiApp({
      // Allow burst testing of 100 viewers * ROUNDS in benchmark mode
      publicRateLimiter: new SlidingWindowRateLimiter(100_000, 60_000),
      apiOverrides: {
        logSink: () => {},
        createAnonClient: () => makeStubAnonClient(),
      },
    });
    const startedSrv: import('node:http').Server = await new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    server = startedSrv;
    const addr = startedSrv.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral benchmark port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }

  const latenciesMs: number[] = [];
  let ok200 = 0;
  let errors = 0;
  const startedAll = performance.now();

  try {
    for (let round = 0; round < ROUNDS; round += 1) {
      await Promise.all(
        Array.from({ length: VIEWERS }, async (_, viewerIdx) => {
          const fakeIp = `198.51.100.${(viewerIdx % 250) + 1}`;
          const t0 = performance.now();
          try {
            const res = await fetch(
              `${baseUrl}/api/public/token/${PUBLIC_CODE}`,
              {
                headers: {
                  'x-forwarded-for': fakeIp,
                  'x-request-id': `load-${round}-${viewerIdx}-${crypto.randomUUID().slice(0, 8)}`,
                },
              },
            );
            await res.arrayBuffer();
            const dt = performance.now() - t0;
            latenciesMs.push(dt);
            if (res.status === 200) {
              ok200 += 1;
            } else {
              errors += 1;
            }
          } catch {
            latenciesMs.push(performance.now() - t0);
            errors += 1;
          }
        }),
      );
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  }

  const totalMs = performance.now() - startedAll;
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const meanMs =
    sorted.reduce((sum, v) => sum + v, 0) / Math.max(1, sorted.length);
  const totalRequests = VIEWERS * ROUNDS;

  const summary = {
    mode,
    concurrentViewers: VIEWERS,
    rounds: ROUNDS,
    totalRequests,
    ok200,
    non200OrErrors: errors,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
    meanMs: Number(meanMs.toFixed(2)),
    totalDurationMs: Number(totalMs.toFixed(2)),
    throughputRps: Number(((totalRequests / totalMs) * 1000).toFixed(1)),
    caveat:
      mode === 'local-ephemeral-express'
        ? 'Measured locally against Express + in-memory anon RPC stub; does NOT reflect real Supabase/Vercel network latency.'
        : 'Measured against configured LOAD_BASE_URL.',
  };

  console.info(JSON.stringify(summary, null, 2));
  if (errors > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
