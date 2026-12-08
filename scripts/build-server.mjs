#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const clientDistDir = path.resolve(root, 'dist');
const serverDistDir = path.resolve(root, 'dist-server');

const ESM_REQUIRE_BANNER =
  'import { createRequire as __qpCreateRequire } from "node:module"; const require = __qpCreateRequire(import.meta.url);';

async function main() {
  fs.mkdirSync(serverDistDir, { recursive: true });

  // Remove any legacy server bundles from static client dist/ so they can never be served publicly.
  for (const legacyFile of ['server.mjs', 'public-ssr.mjs']) {
    const legacyPath = path.join(clientDistDir, legacyFile);
    if (fs.existsSync(legacyPath)) {
      fs.rmSync(legacyPath, { force: true });
    }
  }

  // 1. Pre-bundle public /q/:code SSR renderer with standard Node/React client conditions
  //    so production never invokes esbuild at runtime.
  await build({
    entryPoints: [path.resolve(root, 'app/(public)/q/[code]/ssr.ts')],
    outfile: path.join(serverDistDir, 'public-ssr.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    conditions: ['node', 'import', 'default'],
    mainFields: ['module', 'main'],
    banner: { js: ESM_REQUIRE_BANNER },
    logLevel: 'info',
  });

  const serverExternals = [
    'vite',
    'esbuild',
    '@playwright/test',
    'vitest',
    'jsdom',
    'axe-core',
  ];

  // 2. Bundle server.ts into dist-server/server.mjs with react-server conditions so `node`
  //    executes production cleanly without TypeScript extensionless import errors or tsx.
  await build({
    entryPoints: [path.resolve(root, 'server.ts')],
    outfile: path.join(serverDistDir, 'server.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    conditions: ['react-server', 'node', 'import', 'default'],
    mainFields: ['module', 'main'],
    external: serverExternals,
    banner: { js: ESM_REQUIRE_BANNER },
    logLevel: 'info',
  });

  // 3. Bundle lightweight Vercel Node serverless handler into dist-server/vercel-handler.mjs
  //    with react-server conditions so server-only modules run seamlessly on Vercel.
  await build({
    entryPoints: [path.resolve(root, 'lib/server/vercelHandler.ts')],
    outfile: path.join(serverDistDir, 'vercel-handler.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    conditions: ['react-server', 'node', 'import', 'default'],
    mainFields: ['module', 'main'],
    external: serverExternals,
    banner: { js: ESM_REQUIRE_BANNER },
    logLevel: 'info',
  });
}

main().catch((err) => {
  console.error('Server production build failed:', err);
  process.exit(1);
});
