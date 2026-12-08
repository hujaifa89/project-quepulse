import { ZodError } from 'zod';
import {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  makeErrorBody,
  type ApiErrorResponse,
  type ApiHttpStatus,
  type ErrorCode,
} from '../contracts/errors';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: ApiHttpStatus;
  public readonly cause?: unknown;

  constructor(code: ErrorCode, message?: string, cause?: unknown) {
    super(message ?? defaultErrorMessage(code));
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = ERROR_HTTP_STATUS[code];
    this.cause = cause;
  }

  public toResponseBody(): ApiErrorResponse {
    if (this.code === 'INTERNAL') {
      return makeErrorBody('INTERNAL', defaultErrorMessage('INTERNAL'));
    }
    return makeErrorBody(this.code, this.message);
  }
}

export function defaultErrorMessage(code: ErrorCode): string {
  switch (code) {
    case 'UNAUTHENTICATED':
      return 'Authentication required.';
    case 'NOT_FOUND':
      return 'Requested resource was not found.';
    case 'VALIDATION':
      return 'Request parameters failed validation.';
    case 'SESSION_ALREADY_ACTIVE':
      return 'An active queue session already exists for this organization.';
    case 'SESSION_CLOSED':
      return 'Queue session is already closed.';
    case 'SESSION_PAUSED':
      return 'Queue session is currently paused.';
    case 'STALE_VERSION':
      return 'Queue state changed; refresh and retry with the latest version.';
    case 'NO_WAITING_TOKEN':
      return 'No waiting or serving token is available to advance.';
    case 'NOTHING_TO_SKIP':
      return 'There is no active serving token to skip.';
    case 'INVALID_TRANSITION':
      return 'Requested state transition is not allowed.';
    case 'RATE_LIMITED':
      return 'Too many requests. Please wait and try again.';
    case 'INTERNAL':
      return 'An unexpected server error occurred.';
  }
}

interface PostgresLikeError {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
  status?: unknown;
}

const KNOWN_ERROR_CODE_SET = new Set<string>(ERROR_CODES);

function extractKnownErrorCode(rawMessage: string): ErrorCode | null {
  const trimmed = rawMessage.trim();
  if (KNOWN_ERROR_CODE_SET.has(trimmed)) {
    return trimmed as ErrorCode;
  }

  for (const code of ERROR_CODES) {
    const pattern = new RegExp(`\\b${code}\\b`);
    if (pattern.test(trimmed)) {
      return code;
    }
  }
  return null;
}

/**
 * Converts Postgres/PostgREST/Auth/Zod/unknown errors into a safe AppError
 * aligned with the QueuePulse API error contract (never leaks SQL or internals).
 */
export function mapDbError(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    const path = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
    const detail = firstIssue?.message ?? 'Invalid input.';
    const safeMessage = `${path}${detail}`.slice(0, 280);
    return new AppError('VALIDATION', safeMessage, err);
  }

  const obj =
    typeof err === 'object' && err !== null ? (err as PostgresLikeError) : null;
  const rawMessage =
    typeof obj?.message === 'string'
      ? obj.message
      : err instanceof Error
        ? err.message
        : typeof err === 'string'
          ? err
          : '';
  const pgCode = typeof obj?.code === 'string' ? obj.code.trim() : '';
  const detailsText = typeof obj?.details === 'string' ? obj.details : '';
  const httpStatus = typeof obj?.status === 'number' ? obj.status : undefined;

  // 1. Direct Postgres RAISE EXCEPTION or explicit contract ErrorCode token
  const matchedCode = extractKnownErrorCode(rawMessage);
  if (matchedCode) {
    return new AppError(matchedCode, defaultErrorMessage(matchedCode), err);
  }

  // 2. PostgREST / Supabase Auth HTTP status / JWT errors
  if (
    httpStatus === 401 ||
    pgCode === 'PGRST301' ||
    pgCode === 'PGRST302' ||
    pgCode === 'PGRST303' ||
    /jwt expired|invalid jwt|invalid claim|bad_jwt|session_not_found|auth session missing/i.test(
      rawMessage,
    )
  ) {
    return new AppError('UNAUTHENTICATED', defaultErrorMessage('UNAUTHENTICATED'), err);
  }

  if (httpStatus === 429 || pgCode === '429') {
    return new AppError('RATE_LIMITED', defaultErrorMessage('RATE_LIMITED'), err);
  }

  // 3. Postgres SQLSTATE mappings
  if (pgCode === '23505') {
    // Unique constraint violation
    if (
      /uq_queue_sessions_active_org|queue_sessions.*active/i.test(
        `${rawMessage} ${detailsText}`,
      )
    ) {
      return new AppError(
        'SESSION_ALREADY_ACTIVE',
        defaultErrorMessage('SESSION_ALREADY_ACTIVE'),
        err,
      );
    }
    return new AppError('VALIDATION', defaultErrorMessage('VALIDATION'), err);
  }

  if (
    pgCode === '23514' || // check_violation
    pgCode === '23502' || // not_null_violation
    pgCode === '22P02' || // invalid_text_representation (e.g. bad UUID)
    pgCode === '22001' || // string_data_right_truncation
    pgCode === '22023' || // invalid_parameter_value
    pgCode === 'PGRST102' || // malformed PostgREST body
    pgCode === 'PGRST204'
  ) {
    return new AppError('VALIDATION', defaultErrorMessage('VALIDATION'), err);
  }

  if (
    pgCode === 'PGRST116' || // JSON object requested, multiple (or no) rows returned
    pgCode === '23503' || // foreign_key_violation (mapped to 404 to prevent existence oracle)
    pgCode === '42501' // insufficient_privilege / RLS violation (no existence oracle)
  ) {
    return new AppError('NOT_FOUND', defaultErrorMessage('NOT_FOUND'), err);
  }

  // 4. Fallback: generic 500 INTERNAL without exposing raw Postgres/driver text
  return new AppError('INTERNAL', defaultErrorMessage('INTERNAL'), err);
}
