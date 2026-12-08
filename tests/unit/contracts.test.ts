import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdvanceQueueInputSchema,
  ApiErrorResponseSchema,
  CreateOrgInputSchema,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  IssueTokenInputSchema,
  OpenSessionInputSchema,
  PUBLIC_PROJECTION_KEYS,
  PublicCodeParamSchema,
  PublicTokenProjectionSchema,
  PublicTokenStatusFoundSchema,
  SessionStateResponseSchema,
  SetSessionStatusInputSchema,
  makeErrorBody,
} from '../../lib/contracts/index';

const SAMPLE_UUID = '550e8400-e29b-41d4-a716-446655440000';
const SAMPLE_HEX32 = '11112222333344445555666677778888';

test('ErrorCode enum and HTTP mapping match shared contract', () => {
  assert.equal(ERROR_CODES.length, 12);
  assert.equal(ERROR_HTTP_STATUS.VALIDATION, 400);
  assert.equal(ERROR_HTTP_STATUS.UNAUTHENTICATED, 401);
  assert.equal(ERROR_HTTP_STATUS.NOT_FOUND, 404);
  assert.equal(ERROR_HTTP_STATUS.STALE_VERSION, 409);
  assert.equal(ERROR_HTTP_STATUS.SESSION_ALREADY_ACTIVE, 409);
  assert.equal(ERROR_HTTP_STATUS.RATE_LIMITED, 429);
  assert.equal(ERROR_HTTP_STATUS.INTERNAL, 500);

  const errBody = makeErrorBody('STALE_VERSION', 'Queue changed');
  assert.deepEqual(ApiErrorResponseSchema.parse(errBody), errBody);
  assert.equal(
    ApiErrorResponseSchema.safeParse({ error: { code: 'FORBIDDEN', message: 'nope' } }).success,
    false
  );
  assert.equal(
    ApiErrorResponseSchema.safeParse({ error: { code: 'NOT_FOUND', message: 'ok', extra: 1 } }).success,
    false
  );
});

test('CreateOrgInputSchema enforces defaults, trims strings, and rejects out-of-bounds or invalid timezone', () => {
  const parsed = CreateOrgInputSchema.parse({ name: '  Mirpur Chamber  ' });
  assert.equal(parsed.name, 'Mirpur Chamber');
  assert.equal(parsed.timezone, 'Asia/Dhaka');
  assert.equal(parsed.defaultServiceMinutes, 7);
  assert.equal(parsed.nearTurnThreshold, 3);

  assert.equal(CreateOrgInputSchema.safeParse({ name: 'A' }).success, false);
  assert.equal(CreateOrgInputSchema.safeParse({ name: 'x'.repeat(121) }).success, false);
  assert.equal(
    CreateOrgInputSchema.safeParse({ name: 'Clinic', timezone: 'Mars/Olympus' }).success,
    false
  );
  assert.equal(
    CreateOrgInputSchema.safeParse({ name: 'Clinic', defaultServiceMinutes: 0 }).success,
    false
  );
  assert.equal(
    CreateOrgInputSchema.safeParse({ name: 'Clinic', defaultServiceMinutes: 121 }).success,
    false
  );
  assert.equal(
    CreateOrgInputSchema.safeParse({ name: 'Clinic', nearTurnThreshold: 21 }).success,
    false
  );
  assert.equal(
    CreateOrgInputSchema.safeParse({ name: 'Clinic', unexpected: true }).success,
    false
  );
});

test('OpenSessionInputSchema, IssueTokenInputSchema, AdvanceQueueInputSchema, and SetSessionStatusInputSchema validate bounds & strict keys', () => {
  assert.equal(OpenSessionInputSchema.safeParse({ name: '   ' }).success, false);
  assert.equal(OpenSessionInputSchema.safeParse({ name: 'x'.repeat(121) }).success, false);
  assert.equal(
    OpenSessionInputSchema.safeParse({ name: 'Evening', idempotencyKey: 'not-uuid' }).success,
    false
  );
  assert.equal(
    OpenSessionInputSchema.parse({ name: ' Evening ', idempotencyKey: SAMPLE_UUID }).name,
    'Evening'
  );

  // Blank label normalizes to null; oversized (>60) fails
  assert.equal(IssueTokenInputSchema.parse({ label: '   ' }).label, null);
  assert.equal(IssueTokenInputSchema.safeParse({ label: 'a'.repeat(61) }).success, false);

  // AdvanceQueue
  const adv = AdvanceQueueInputSchema.parse({
    action: 'skip',
    expectedVersion: 2,
    idempotencyKey: SAMPLE_UUID,
    reason: '  ',
  });
  assert.equal(adv.reason, null);
  assert.equal(
    AdvanceQueueInputSchema.safeParse({
      action: 'complete',
      expectedVersion: 0,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    false
  );
  assert.equal(
    AdvanceQueueInputSchema.safeParse({
      action: 'recall',
      expectedVersion: 1,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    false
  );
  assert.equal(
    AdvanceQueueInputSchema.safeParse({
      action: 'skip',
      expectedVersion: 1,
      idempotencyKey: SAMPLE_UUID,
      reason: 'r'.repeat(121),
    }).success,
    false
  );

  // SetSessionStatus
  assert.equal(
    SetSessionStatusInputSchema.safeParse({
      status: 'paused',
      expectedVersion: 1,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    true
  );
  assert.equal(
    SetSessionStatusInputSchema.safeParse({
      status: 'draft',
      expectedVersion: 1,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    false
  );
});

test('PublicCodeParamSchema & PublicTokenProjectionSchema strictly enforce 16-key projection whitelist', () => {
  assert.equal(
    PublicCodeParamSchema.parse({ code: `  ${SAMPLE_HEX32.toUpperCase()} ` }).code,
    SAMPLE_HEX32
  );
  assert.equal(PublicCodeParamSchema.safeParse({ code: 'abc123' }).success, false);
  assert.equal(PublicCodeParamSchema.safeParse({ code: 'g'.repeat(32) }).success, false);

  const validProjection = {
    found: true as const,
    org_name: "Dr. Karim's Chamber",
    channel: SAMPLE_HEX32,
    session_status: 'open' as const,
    session_version: 5,
    token_number: 6,
    token_status: 'waiting' as const,
    serving_number: 4,
    serving_elapsed_seconds: 120,
    people_ahead: 1,
    sample_size: 3,
    avg_service_seconds: 420,
    service_stddev_seconds: 60,
    default_service_seconds: 420,
    near_turn_threshold: 3,
    server_time: '2026-11-27T08:30:00.000Z',
  };

  assert.equal(PUBLIC_PROJECTION_KEYS.length, 16);
  assert.equal(PublicTokenStatusFoundSchema.safeParse(validProjection).success, true);
  assert.equal(PublicTokenProjectionSchema.safeParse({ found: false }).success, true);

  // Any extra/PII field MUST be rejected
  assert.equal(
    PublicTokenStatusFoundSchema.safeParse({ ...validProjection, label: 'Patient Name' }).success,
    false
  );
  assert.equal(
    PublicTokenStatusFoundSchema.safeParse({ ...validProjection, org_id: SAMPLE_UUID }).success,
    false
  );
});

test('SessionStateResponseSchema validates staff state payload and rejects unknown properties', () => {
  const state = {
    org: {
      id: SAMPLE_UUID,
      name: 'Mirpur Chamber',
      timezone: 'Asia/Dhaka',
      default_service_minutes: 7,
      near_turn_threshold: 3,
    },
    session: {
      id: SAMPLE_UUID,
      org_id: SAMPLE_UUID,
      name: 'Morning',
      session_date: '2026-11-27',
      status: 'open' as const,
      version: 2,
      last_token_number: 1,
      last_seq: 1,
      public_channel: SAMPLE_HEX32,
      paused_at: null,
      closed_at: null,
      created_at: '2026-11-27T08:00:00.000Z',
    },
    serving_token: null,
    waiting_tokens: [],
    waiting_count: 0,
    recent_service_durations_sec: [360, 420, 480],
  };

  assert.equal(SessionStateResponseSchema.safeParse(state).success, true);
  assert.equal(
    SessionStateResponseSchema.safeParse({
      ...state,
      recent_service_durations_sec: [1, 2, 3, 4, 5, 6],
    }).success,
    false
  );
});
