import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SEED_PATH = path.resolve(process.cwd(), 'database/supabase/seed.sql');
const CONTRACT_PATH = path.resolve(process.cwd(), 'database/docs/DB-CONTRACT.md');
const TYPES_PATH = path.resolve(process.cwd(), 'database/types/database.ts');
const ERD_PATH = path.resolve(process.cwd(), 'docs/ERD.md');

test('DEV ONLY seed.sql enforces non-local DB guard and populates 2 orgs, users, 1 open session, tokens, and service_events', () => {
  const seed = fs.readFileSync(SEED_PATH, 'utf8');
  assert.match(seed, /DEV ONLY SEED SCRIPT/i);
  assert.match(seed, /current_database\(\) not in \('postgres', 'queuepulse_local'\)/i);

  // 2 orgs, 3 users, 1 open session, 6 tokens, 3 valid service events
  assert.match(seed, /v_org1_id/);
  assert.match(seed, /v_org2_id/);
  assert.match(seed, /v_org1_owner_id/);
  assert.match(seed, /v_org1_rec_id/);
  assert.match(seed, /v_org2_owner_id/);
  assert.match(seed, /insert into public\.queue_sessions/i);
  assert.match(seed, /insert into public\.queue_tokens/i);
  assert.match(seed, /insert into public\.service_events/i);
});

test('DB-CONTRACT.md documents db-v1, all shared error codes, all RPCs, and the 16-key public whitelist', () => {
  const contract = fs.readFileSync(CONTRACT_PATH, 'utf8');
  assert.match(contract, /\bdb-v1\b/);

  const errorCodes = [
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
  ];
  for (const code of errorCodes) {
    assert.match(contract, new RegExp(`\`${code}\``), `Missing error code ${code} in DB-CONTRACT.md`);
  }

  for (const rpc of [
    'create_organization',
    'open_session',
    'issue_token',
    'advance_queue',
    'set_session_status',
    'get_public_token_status',
  ]) {
    assert.match(contract, new RegExp(`public\\.${rpc}`), `Missing RPC ${rpc} in DB-CONTRACT.md`);
  }

  for (const key of [
    'found',
    'org_name',
    'channel',
    'session_status',
    'session_version',
    'token_number',
    'token_status',
    'serving_number',
    'serving_elapsed_seconds',
    'people_ahead',
    'sample_size',
    'avg_service_seconds',
    'service_stddev_seconds',
    'default_service_seconds',
    'near_turn_threshold',
    'server_time',
  ]) {
    assert.match(contract, new RegExp(`\`${key}\``), `Missing whitelist key ${key} in DB-CONTRACT.md`);
  }
});

test('database.ts exports GenericSchema keys and ERD.md matches db-v1 constraints', () => {
  const types = fs.readFileSync(TYPES_PATH, 'utf8');
  for (const section of ['Tables:', 'Views:', 'Functions:', 'Enums:', 'CompositeTypes:']) {
    assert.ok(types.includes(section), `database.ts missing ${section}`);
  }
  const erd = fs.readFileSync(ERD_PATH, 'utf8');
  assert.match(erd, /uq_queue_sessions_active_org/);
  assert.match(erd, /uq_queue_tokens_serving_session/);
  assert.match(erd, /uq_audit_logs_session_idempotency/);
});
