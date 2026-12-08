import type { SupabaseClient } from '@supabase/supabase-js';
import express, {
  type Express,
  type NextFunction,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from 'express';
import type { Database } from '../../database/types/database';
import { createAdminOverviewGetHandler } from '../../app/api/admin/overview/route';
import { createHealthGetHandler } from '../../app/api/health/route';
import { createOrgAuditLogsGetHandler } from '../../app/api/orgs/[id]/audit/route';
import { createAddMemberPostHandler } from '../../app/api/orgs/[id]/members/route';
import { createOrgReportsGetHandler } from '../../app/api/orgs/[id]/reports/route';
import { createOpenSessionPostHandler } from '../../app/api/orgs/[id]/sessions/route';
import { createOrgsPostHandler } from '../../app/api/orgs/route';
import {
  createPublicTokenGetHandler,
  type PublicTokenHandlerOptions,
} from '../../app/api/public/token/[code]/route';
import { createAdvanceQueuePostHandler } from '../../app/api/sessions/[id]/advance/route';
import { createSessionStateGetHandler } from '../../app/api/sessions/[id]/state/route';
import { createSetSessionStatusPostHandler } from '../../app/api/sessions/[id]/status/route';
import { createIssueTokenPostHandler } from '../../app/api/sessions/[id]/tokens/route';
import { createUndoLastActionPostHandler } from '../../app/api/sessions/[id]/undo/route';
import { createCancelTokenPostHandler } from '../../app/api/tokens/[id]/cancel/route';
import { createRecallTokenPostHandler } from '../../app/api/tokens/[id]/recall/route';
import { getPublicSecurityHeaders } from './securityHeaders';
import { toExpressHandler, type WithApiOptions } from './withApi';

export interface CreateApiAppOptions {
  apiOverrides?: Partial<WithApiOptions<any, any, any>>;
  publicRateLimiter?: PublicTokenHandlerOptions['rateLimiter'];
  adminSupabase?: SupabaseClient<Database>;
  isDev?: boolean;
}

/**
 * Builds the Express API application mounting all QueuePulse REST routes under `/api/*`
 * plus public security headers on `/q/*` and `/api/public/*`.
 */
export function createApiApp(options: CreateApiAppOptions = {}): Express {
  const app = express();
  const overrides = options.apiOverrides ?? {};
  const isDev = options.isDev ?? process.env.NODE_ENV !== 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use('/api', express.raw({ type: '*/*', limit: '64kb' }));

  app.use('/q', (_req, res, next) => {
    const pageHeaders = getPublicSecurityHeaders({ kind: 'page', isDev });
    for (const [key, value] of Object.entries(pageHeaders)) {
      res.setHeader(key, value);
    }
    next();
  });

  app.use('/api/public', (_req, res, next) => {
    const apiHeaders = getPublicSecurityHeaders({ kind: 'api', isDev });
    for (const [key, value] of Object.entries(apiHeaders)) {
      res.setHeader(key, value);
    }
    next();
  });

  app.use('/admin', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.get('/api/health', toExpressHandler(createHealthGetHandler(overrides)));
  app.get(
    '/api/public/token/:code',
    toExpressHandler(
      createPublicTokenGetHandler({
        ...overrides,
        ...(options.publicRateLimiter
          ? { rateLimiter: options.publicRateLimiter }
          : {}),
      }),
    ),
  );
  app.post('/api/orgs', toExpressHandler(createOrgsPostHandler(overrides)));
  app.post(
    '/api/orgs/:id/sessions',
    toExpressHandler(createOpenSessionPostHandler(overrides)),
  );
  app.post(
    '/api/orgs/:id/members',
    toExpressHandler(createAddMemberPostHandler(overrides)),
  );
  app.get(
    '/api/orgs/:id/reports',
    toExpressHandler(createOrgReportsGetHandler(overrides)),
  );
  app.get(
    '/api/orgs/:id/audit',
    toExpressHandler(createOrgAuditLogsGetHandler(overrides)),
  );
  app.post(
    '/api/sessions/:id/tokens',
    toExpressHandler(createIssueTokenPostHandler(overrides)),
  );
  app.post(
    '/api/sessions/:id/advance',
    toExpressHandler(createAdvanceQueuePostHandler(overrides)),
  );
  app.post(
    '/api/sessions/:id/status',
    toExpressHandler(createSetSessionStatusPostHandler(overrides)),
  );
  app.post(
    '/api/sessions/:id/undo',
    toExpressHandler(createUndoLastActionPostHandler(overrides)),
  );
  app.get(
    '/api/sessions/:id/state',
    toExpressHandler(createSessionStateGetHandler(overrides)),
  );
  app.post(
    '/api/tokens/:id/recall',
    toExpressHandler(createRecallTokenPostHandler(overrides)),
  );
  app.post(
    '/api/tokens/:id/cancel',
    toExpressHandler(createCancelTokenPostHandler(overrides)),
  );
  app.get(
    '/api/admin/overview',
    toExpressHandler(
      createAdminOverviewGetHandler({
        ...overrides,
        ...(options.adminSupabase ? { adminSupabase: options.adminSupabase } : {}),
      }),
    ),
  );

  // Unknown /api routes return strict JSON 404 NOT_FOUND instead of HTML
  app.use('/api', (_req, res) => {
    res
      .status(404)
      .set('Cache-Control', 'no-store')
      .json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  });

  // Translate Express parser errors (e.g., >64kb payload) into uniform contract JSON
  app.use(
    '/api',
    (
      err: { type?: string; status?: number },
      _req: ExpressRequest,
      res: ExpressResponse,
      _next: NextFunction,
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res
          .status(400)
          .set('Cache-Control', 'no-store')
          .json({
            error: {
              code: 'VALIDATION',
              message: 'Request payload exceeds 64 KB limit.',
            },
          });
        return;
      }
      if (err instanceof URIError || err?.status === 400) {
        res
          .status(400)
          .set('Cache-Control', 'no-store')
          .json({
            error: {
              code: 'VALIDATION',
              message: 'Invalid request URL encoding.',
            },
          });
        return;
      }
      res
        .status(500)
        .set('Cache-Control', 'no-store')
        .json({
          error: {
            code: 'INTERNAL',
            message: 'An unexpected server error occurred.',
          },
        });
    },
  );

  return app;
}
