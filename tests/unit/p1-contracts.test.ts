import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  AddMemberInputSchema,
  AddMemberResponseSchema,
  AdminOverviewResponseSchema,
  AuditLogsQuerySchema,
  AuditLogsResponseSchema,
  CancelTokenInputSchema,
  OrgReportsQuerySchema,
  OrgReportsResponseSchema,
  RecallTokenInputSchema,
  TokenIdParamSchema,
  UndoLastActionInputSchema,
  UndoLastActionResponseSchema,
} from '../../lib/contracts/index';

const SAMPLE_UUID = '550e8400-e29b-41d4-a716-446655440000';
const SAMPLE_UUID_2 = '660e8400-e29b-41d4-a716-446655440001';

test('P1 input & param schemas validate UUIDs, versions, defaults, and strict keys', () => {
  assert.equal(TokenIdParamSchema.parse({ id: SAMPLE_UUID }).id, SAMPLE_UUID);
  assert.equal(TokenIdParamSchema.safeParse({ id: 'bad-id' }).success, false);

  assert.equal(
    RecallTokenInputSchema.safeParse({
      expectedVersion: 1,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    true,
  );
  assert.equal(
    RecallTokenInputSchema.safeParse({
      expectedVersion: 0,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    false,
  );
  assert.equal(
    CancelTokenInputSchema.safeParse({
      expectedVersion: 2,
      idempotencyKey: SAMPLE_UUID,
      extra: true,
    }).success,
    false,
  );
  assert.equal(
    UndoLastActionInputSchema.safeParse({
      expectedVersion: 3,
      idempotencyKey: SAMPLE_UUID,
    }).success,
    true,
  );

  const member = AddMemberInputSchema.parse({ userId: SAMPLE_UUID });
  assert.equal(member.role, 'receptionist');
  assert.equal(
    AddMemberInputSchema.safeParse({ userId: SAMPLE_UUID, role: 'superadmin' })
      .success,
    false,
  );

  assert.equal(OrgReportsQuerySchema.parse({}).days, 30);
  assert.equal(OrgReportsQuerySchema.parse({ days: '7' }).days, 7);
  assert.equal(OrgReportsQuerySchema.safeParse({ days: 0 }).success, false);
  assert.equal(OrgReportsQuerySchema.safeParse({ days: 366 }).success, false);

  assert.equal(AuditLogsQuerySchema.parse({}).limit, 50);
  assert.equal(AuditLogsQuerySchema.parse({ limit: '100' }).limit, 100);
  assert.equal(AuditLogsQuerySchema.safeParse({ limit: 101 }).success, false);
});

test('P1 response schemas validate member, reports, undo, audit, and admin payloads', () => {
  assert.equal(
    AddMemberResponseSchema.safeParse({
      added: true,
      org_id: SAMPLE_UUID,
      user_id: SAMPLE_UUID_2,
      role: 'receptionist',
      created_at: '2026-11-27T08:00:00.000Z',
    }).success,
    true,
  );

  assert.equal(
    OrgReportsResponseSchema.safeParse({
      org_id: SAMPLE_UUID,
      timezone: 'Asia/Dhaka',
      window_days: 30,
      total_tokens: 12,
      avg_service_seconds: 380,
      avg_wait_seconds: 640,
      tokens_per_day: [
        {
          day: '2026-11-27',
          total_tokens: 12,
          completed_tokens: 10,
          skipped_tokens: 1,
          cancelled_tokens: 1,
        },
      ],
      peak_hours: [{ hour: 18, token_count: 7 }],
    }).success,
    true,
  );

  assert.equal(
    AuditLogsResponseSchema.safeParse({
      org_id: SAMPLE_UUID,
      logs: [
        {
          id: 1,
          org_id: SAMPLE_UUID,
          session_id: SAMPLE_UUID_2,
          actor_id: SAMPLE_UUID,
          action: 'queue.complete',
          token_id: null,
          idempotency_key: SAMPLE_UUID,
          details: { finished_token_id: SAMPLE_UUID_2 },
          created_at: '2026-11-27T08:15:00.000Z',
        },
      ],
    }).success,
    true,
  );

  assert.equal(
    UndoLastActionResponseSchema.safeParse({
      replayed: false,
      session: {
        id: SAMPLE_UUID,
        org_id: SAMPLE_UUID_2,
        name: 'Evening',
        session_date: '2026-11-27',
        status: 'open',
        version: 4,
        last_token_number: 2,
        last_seq: 2,
        public_channel: '11112222333344445555666677778888',
        paused_at: null,
        closed_at: null,
        created_at: '2026-11-27T08:00:00.000Z',
      },
      undone_action: 'queue.complete',
      serving_token: null,
    }).success,
    true,
  );

  assert.equal(
    AdminOverviewResponseSchema.safeParse({
      overview: {
        total_organizations: 2,
        active_sessions: 1,
        sessions_today_utc: 2,
        tokens_today_utc: 24,
        valid_services_today_utc: 18,
        interrupted_services_today_utc: 1,
        generated_at: '2026-11-27T08:30:00.000Z',
      },
      organizations: [
        {
          org_id: SAMPLE_UUID,
          org_name: "Dr. Karim's Chamber",
          timezone: 'Asia/Dhaka',
          created_at: '2026-11-27T08:00:00.000Z',
          member_count: 2,
          active_session_status: 'open',
          tokens_today_utc: 15,
        },
      ],
    }).success,
    true,
  );
});

test('server-only admin modules and SUPABASE_SERVICE_ROLE_KEY remain isolated from client/api-client code', () => {
  const root = process.cwd();
  const adminDir = path.join(root, 'lib', 'server', 'admin');
  const adminFiles = fs
    .readdirSync(adminDir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  assert.ok(adminFiles.length >= 4);
  for (const file of adminFiles) {
    const content = fs.readFileSync(path.join(adminDir, file), 'utf8');
    assert.match(
      content,
      /^import ['"]server-only['"];/,
      `Expected ${file} to start with import 'server-only'`,
    );
  }

  const checkNoAdminImports = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        checkNoAdminImports(full);
      } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        assert.equal(
          text.includes('SUPABASE_SERVICE_ROLE_KEY'),
          false,
          `Disallowed SUPABASE_SERVICE_ROLE_KEY reference in ${full}`,
        );
        assert.equal(
          /server\/admin\//.test(text),
          false,
          `Disallowed server/admin import in client folder file ${full}`,
        );
      }
    }
  };

  checkNoAdminImports(path.join(root, 'lib', 'api-client'));
  checkNoAdminImports(path.join(root, 'lib', 'contracts'));
  checkNoAdminImports(path.join(root, 'lib', 'domain'));
  checkNoAdminImports(path.join(root, 'src'));
});
