import { z } from 'zod';
import { AppError } from '../../../../../lib/server/errors';
import { getPublicStatus } from '../../../../../lib/server/publicStatus';
import {
  SlidingWindowRateLimiter,
  extractClientKey,
} from '../../../../../lib/server/rateLimit';
import { getPublicSecurityHeaders } from '../../../../../lib/server/securityHeaders';
import { withApi, type WithApiOptions } from '../../../../../lib/server/withApi';

const RawCodeParamSchema = z.strictObject({
  code: z.string(),
});

const PUBLIC_NOT_FOUND_MESSAGE = 'Queue token was not found or has expired.';

export interface PublicTokenHandlerOptions
  extends Partial<
    WithApiOptions<unknown, Record<string, string>, { code: string }>
  > {
  rateLimiter?: SlidingWindowRateLimiter;
}

export function createPublicTokenGetHandler(
  options: PublicTokenHandlerOptions = {},
) {
  const { rateLimiter = new SlidingWindowRateLimiter(120, 60_000), ...overrides } =
    options;
  const securityHeaders = getPublicSecurityHeaders({ kind: 'api' });

  const wrapped = withApi(
    {
      action: 'public.tokenStatus',
      auth: 'none',
      paramsSchema: RawCodeParamSchema,
      ...overrides,
    },
    async ({ request, supabase, params }) => {
      const clientKey = extractClientKey(request);
      const decision = rateLimiter.check(clientKey);
      if (!decision.allowed) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many requests. Please wait and try again.',
            },
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Retry-After': String(decision.retryAfterSeconds),
              ...securityHeaders,
            },
          },
        );
      }

      const projection = await getPublicStatus(params.code, { supabase });
      if (!projection) {
        // Identical generic 404 for malformed, unknown, or >12h expired links (no oracle)
        throw new AppError('NOT_FOUND', PUBLIC_NOT_FOUND_MESSAGE);
      }

      return {
        status: 200,
        data: projection,
        headers: securityHeaders,
      };
    },
  );

  return async (
    request: Request,
    rawParams: Record<string, string> = {},
  ): Promise<Response> => {
    const response = await wrapped(request, rawParams);
    for (const [k, v] of Object.entries(securityHeaders)) {
      response.headers.set(k, v);
    }
    return response;
  };
}

export const GET = createPublicTokenGetHandler();
