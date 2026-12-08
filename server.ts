import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import type { RenderPublicSsrOptions } from './app/(public)/q/[code]/ssr';
import type { PublicTokenStatusFound } from './lib/contracts/public';
import { createApiApp, type CreateApiAppOptions } from './lib/server/expressApp';
import {
  getPublicStatus,
  type GetPublicStatusOptions,
} from './lib/server/publicStatus';
import { sessionRefreshMiddleware } from './middleware';

type RenderPublicTokenSsrFn = (options: RenderPublicSsrOptions) => Promise<string>;

let cachedSsrRendererPromise: Promise<RenderPublicTokenSsrFn> | null = null;

function safeDecodeParam(value: unknown): string {
  try {
    return decodeURIComponent(String(value ?? ''));
  } catch {
    return '';
  }
}

async function loadPublicSsrRenderer(): Promise<RenderPublicTokenSsrFn> {
  if (!cachedSsrRendererPromise) {
    cachedSsrRendererPromise = (async () => {
      const prebundledSsr = path.resolve(
        process.cwd(),
        'dist-server/public-ssr.mjs',
      );
      if (process.env.NODE_ENV === 'production' && fs.existsSync(prebundledSsr)) {
        const mod = (await import(pathToFileURL(prebundledSsr).href)) as {
          renderPublicTokenSsrHtml: RenderPublicTokenSsrFn;
        };
        return mod.renderPublicTokenSsrHtml;
      }

      try {
        const devSsrPath = './app/(public)/q/[code]/ssr';
        const mod = (await import(/* @vite-ignore */ devSsrPath)) as {
          renderPublicTokenSsrHtml: RenderPublicTokenSsrFn;
        };
        return mod.renderPublicTokenSsrHtml;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          !msg.includes('React Server Components') &&
          !msg.includes('does not provide an export named') &&
          !msg.includes('Cannot find module')
        ) {
          throw err;
        }
        // When server.ts runs in dev with --conditions=react-server (required by server-only
        // routes), bundle the SSR renderer with standard Node conditions into tmpdir.
        const { build } = await import('esbuild');
        const outFile = path.join(
          os.tmpdir(),
          `queuepulse-public-ssr-${process.pid}.mjs`,
        );
        await build({
          entryPoints: [
            path.resolve(process.cwd(), 'app/(public)/q/[code]/ssr.ts'),
          ],
          outfile: outFile,
          bundle: true,
          platform: 'node',
          format: 'esm',
          conditions: ['node', 'import', 'default'],
          mainFields: ['module', 'main'],
          banner: {
            js: 'import { createRequire as __qpCreateRequire } from "node:module"; const require = __qpCreateRequire(import.meta.url);',
          },
          logLevel: 'silent',
        });
        const mod = (await import(pathToFileURL(outFile).href)) as {
          renderPublicTokenSsrHtml: RenderPublicTokenSsrFn;
        };
        return mod.renderPublicTokenSsrHtml;
      }
    })().catch((err) => {
      cachedSsrRendererPromise = null;
      throw err;
    });
  }
  return cachedSsrRendererPromise;
}

export async function renderPublicTokenSsrHtml(
  options: RenderPublicSsrOptions,
): Promise<string> {
  const renderFn = await loadPublicSsrRenderer();
  return renderFn(options);
}

export async function createFullExpressApp(
  options: CreateApiAppOptions & {
    getPublicStatusImpl?: (
      rawCode: string,
      opts?: GetPublicStatusOptions,
    ) => Promise<PublicTokenStatusFound | null>;
  } = {},
) {
  const app = createApiApp(options);
  const isProd = process.env.NODE_ENV === 'production';
  const statusLoader = options.getPublicStatusImpl ?? getPublicStatus;
  // Warm SSR renderer at server startup so first /q/:code request is instant
  void loadPublicSsrRenderer().catch(() => {});

  app.use(sessionRefreshMiddleware());

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('/q/:code', async (req, res, next) => {
      try {
        const rawCode = safeDecodeParam(req.params.code);
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformedHtml = await vite.transformIndexHtml(
          req.originalUrl,
          rawHtml,
        );
        const ssrHtml = await renderPublicTokenSsrHtml({
          code: rawCode,
          templateHtml: transformedHtml,
          getStatus: (code) => statusLoader(code),
        });
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(ssrHtml);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'ignore' }));

    app.get('/q/:code', async (req, res, next) => {
      try {
        const indexFile = path.join(distDir, 'index.html');
        if (!fs.existsSync(indexFile)) {
          res.status(404).send('Not found');
          return;
        }
        const rawCode = safeDecodeParam(req.params.code);
        const templateHtml = fs.readFileSync(indexFile, 'utf8');
        const ssrHtml = await renderPublicTokenSsrHtml({
          code: rawCode,
          templateHtml,
          getStatus: (code) => statusLoader(code),
        });
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(ssrHtml);
      } catch (err) {
        next(err);
      }
    });

    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });

    app.use(
      (
        err: { status?: number } | undefined,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        if (res.headersSent) return;
        const isBadRequest = err instanceof URIError || err?.status === 400;
        res
          .status(isBadRequest ? 400 : 500)
          .setHeader('Cache-Control', 'no-store')
          .setHeader('Content-Type', 'text/plain; charset=utf-8')
          .send(isBadRequest ? 'Bad Request' : 'Internal Server Error');
      },
    );
  }

  return app;
}

export async function startServer() {
  const app = await createFullExpressApp();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  return app.listen(port, '0.0.0.0', () => {
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'info',
        requestId: 'startup',
        userId: null,
        orgId: null,
        action: 'server.listen',
        code: 'OK',
        detail: { port, isProd },
      }),
    );
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  /(?:^|[/\\])server\.(?:ts|mjs|js)$/.test(process.argv[1] ?? '');

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start QueuePulse server:', err);
    process.exit(1);
  });
}
