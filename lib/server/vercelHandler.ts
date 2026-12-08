import 'server-only';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type Express } from 'express';
import type { RenderPublicSsrOptions } from '../../app/(public)/q/[code]/ssr';
import { sessionRefreshMiddleware } from '../../middleware';
import { createApiApp } from './expressApp';
import { getPublicStatus } from './publicStatus';

type RenderPublicTokenSsrFn = (
  options: RenderPublicSsrOptions,
) => Promise<string>;

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function resolveExistingPath(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function safeDecodeParam(value: unknown): string {
  try {
    return decodeURIComponent(String(value ?? ''));
  } catch {
    return '';
  }
}

let cachedSsrRenderer: Promise<RenderPublicTokenSsrFn | null> | null = null;

function loadPrebundledSsrRenderer(): Promise<RenderPublicTokenSsrFn | null> {
  if (!cachedSsrRenderer) {
    cachedSsrRenderer = (async () => {
      const ssrPath = resolveExistingPath([
        path.resolve(moduleDir, 'public-ssr.mjs'),
        path.resolve(process.cwd(), 'dist-server/public-ssr.mjs'),
      ]);
      if (!ssrPath) return null;
      const mod = (await import(pathToFileURL(ssrPath).href)) as {
        renderPublicTokenSsrHtml?: RenderPublicTokenSsrFn;
      };
      return typeof mod.renderPublicTokenSsrHtml === 'function'
        ? mod.renderPublicTokenSsrHtml
        : null;
    })().catch(() => {
      cachedSsrRenderer = null;
      return null;
    });
  }
  return cachedSsrRenderer;
}

function readClientIndexHtml(): string | null {
  const indexPath = resolveExistingPath([
    path.resolve(moduleDir, '../dist/index.html'),
    path.resolve(process.cwd(), 'dist/index.html'),
  ]);
  if (!indexPath) return null;
  return fs.readFileSync(indexPath, 'utf8');
}

function createVercelExpressApp(): Express {
  const app = createApiApp({ isDev: false });

  app.use(sessionRefreshMiddleware());

  app.get('/q/:code', async (req, res) => {
    const templateHtml = readClientIndexHtml();
    if (!templateHtml) {
      res.status(404).setHeader('Cache-Control', 'no-store').send('Not found');
      return;
    }

    const rawCode = safeDecodeParam(req.params.code);
    try {
      const renderFn = await loadPrebundledSsrRenderer();
      if (renderFn) {
        const ssrHtml = await renderFn({
          code: rawCode,
          templateHtml,
          getStatus: (code) => getPublicStatus(code),
        });
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(ssrHtml);
        return;
      }
    } catch {
      // Fall back to client-hydrated SPA shell so patient status page never white-screens.
    }

    const withNoIndex = templateHtml.includes('name="robots"')
      ? templateHtml
      : templateHtml.replace(
          '</head>',
          () => '    <meta name="robots" content="noindex, nofollow" />\n  </head>',
        );
    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(withNoIndex);
  });

  app.use((_req, res) => {
    const templateHtml = readClientIndexHtml();
    if (templateHtml) {
      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(templateHtml);
      return;
    }
    res.status(404).setHeader('Cache-Control', 'no-store').send('Not found');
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

  return app;
}

const app = createVercelExpressApp();

export default function vercelHandler(
  req: IncomingMessage,
  res: ServerResponse,
): void {
  app(req as unknown as express.Request, res as unknown as express.Response);
}
