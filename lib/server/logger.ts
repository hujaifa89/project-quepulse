import type { ErrorCode } from '../contracts/errors';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogInput {
  requestId: string;
  userId?: string | null;
  orgId?: string | null;
  action: string;
  code: ErrorCode | 'OK';
  httpStatus?: number;
  durationMs?: number;
  detail?: unknown;
}

export interface StructuredLogRecord {
  timestamp: string;
  level: LogLevel;
  requestId: string;
  userId: string | null;
  orgId: string | null;
  action: string;
  code: ErrorCode | 'OK';
  httpStatus?: number;
  durationMs?: number;
  detail?: unknown;
}

export type LogSink = (line: string, level: LogLevel) => void;

const SENSITIVE_KEY_PATTERN =
  /^(email|phone|mobile|label|patient_?name|full_?name|password|passcode|secret|token|access_?token|refresh_?token|authorization|x-supabase-auth|cookie|set-cookie|public_?code|service_?role_?key|supabase_service_role_key|api_?key)$/i;

const EMAIL_VALUE_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER_VALUE_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

function sanitizeString(input: string): string {
  return input
    .replace(EMAIL_VALUE_PATTERN, '[REDACTED_EMAIL]')
    .replace(BEARER_VALUE_PATTERN, 'Bearer [REDACTED]');
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (typeof value === 'string') {
    return sanitizeString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, rawVal] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeLogValue(rawVal, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

const defaultSink: LogSink = (line, level) => {
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
};

export function buildLogRecord(
  level: LogLevel,
  input: StructuredLogInput,
): StructuredLogRecord {
  const record: StructuredLogRecord = {
    timestamp: new Date().toISOString(),
    level,
    requestId: input.requestId,
    userId: input.userId ?? null,
    orgId: input.orgId ?? null,
    action: input.action,
    code: input.code,
  };

  if (typeof input.httpStatus === 'number') {
    record.httpStatus = input.httpStatus;
  }
  if (typeof input.durationMs === 'number') {
    record.durationMs = Math.max(0, Math.round(input.durationMs));
  }
  if (input.detail !== undefined) {
    record.detail = sanitizeLogValue(input.detail);
  }

  return record;
}

export function createLogger(sink: LogSink = defaultSink) {
  const emit = (level: LogLevel, input: StructuredLogInput): StructuredLogRecord => {
    const record = buildLogRecord(level, input);
    sink(JSON.stringify(record), level);
    return record;
  };

  return {
    info: (input: StructuredLogInput) => emit('info', input),
    warn: (input: StructuredLogInput) => emit('warn', input),
    error: (input: StructuredLogInput) => emit('error', input),
  };
}

export const logger = createLogger();
