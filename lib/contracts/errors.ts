import { z } from 'zod';

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'VALIDATION',
  'SESSION_ALREADY_ACTIVE',
  'SESSION_CLOSED',
  'SESSION_PAUSED',
  'STALE_VERSION',
  'NO_WAITING_TOKEN',
  'NOTHING_TO_SKIP',
  'INVALID_TRANSITION',
  'RATE_LIMITED',
  'INTERNAL',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/**
 * HTTP status codes allowed by the QueuePulse error contract (TRD §4 & BE-1).
 * Note: P0 cross-tenant and non-member accesses map to 404 NOT_FOUND (no FORBIDDEN code in P0).
 * 403 is included in the transport status union for future P1 team-approved policy use.
 */
export type ApiHttpStatus = 400 | 401 | 403 | 404 | 409 | 429 | 500;

export const ERROR_HTTP_STATUS: Record<ErrorCode, ApiHttpStatus> = {
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  VALIDATION: 400,
  SESSION_ALREADY_ACTIVE: 409,
  SESSION_CLOSED: 409,
  SESSION_PAUSED: 409,
  STALE_VERSION: 409,
  NO_WAITING_TOKEN: 409,
  NOTHING_TO_SKIP: 409,
  INVALID_TRANSITION: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export const ApiErrorDetailSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: z.string().min(1).max(300),
});

export const ApiErrorResponseSchema = z.strictObject({
  error: ApiErrorDetailSchema,
});

export type ApiErrorDetail = z.infer<typeof ApiErrorDetailSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export function makeErrorBody(code: ErrorCode, message: string): ApiErrorResponse {
  return { error: { code, message } };
}
