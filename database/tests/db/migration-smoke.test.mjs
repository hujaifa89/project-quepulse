import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'database/supabase/migrations/0001_core.sql'
);

const PUBLIC_PROJECTION_WHITELIST = [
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
];

function assertLoopbackSupabaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Refusing non-URL SUPABASE_URL');
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]') {
    throw new Error(`Refusing non-loopback SUPABASE_URL host: ${host}`);
  }
  return parsed;
}

test('0001_core.sql exists and defines all required ERD tables with RLS enabled', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
  const tables = [
    'profiles',
    'organizations',
    'organization_members',
    'queue_sessions',
    'queue_tokens',
    'service_events',
    'audit_logs',
  ];

  for (const table of tables) {
    assert.match(
      sql,
      new RegExp(`create table public\\.${table}\\b`, 'i'),
      `Missing table public.${table}`
    );
    assert.match(
      sql,
      new RegExp(`alter table public\\.${table} enable row level security;`, 'i'),
      `RLS not enabled on public.${table}`
    );
  }
});

test('0001_core.sql enforces SECURITY DEFINER with empty search_path on every definer function', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8').replace(/--.*$/gm, '');
  const definerBlocks = sql.split(/security definer/gi).slice(1);
  assert.ok(definerBlocks.length >= 10, 'Expected at least 10 SECURITY DEFINER functions');

  for (const block of definerBlocks) {
    const header = block.slice(0, 120);
    assert.match(
      header,
      /set search_path = ''/i,
      `SECURITY DEFINER missing "set search_path = ''": ${header}`
    );
  }
});

test('0001_core.sql revokes default privileges and restricts anon to get_public_token_status only', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /revoke all on all tables in schema public from public, anon, authenticated;/i);
  assert.match(sql, /revoke all on all routines in schema public from public, anon, authenticated;/i);
  assert.match(
    sql,
    /grant execute on function public\.get_public_token_status\(text\) to anon, authenticated;/i
  );

  // Ensure no table grant is given to anon
  assert.doesNotMatch(sql, /grant\s+.*\s+on\s+public\.\w+\s+to\s+.*\banon\b/i);
  // Ensure no other function grants execute to anon
  const anonRoutineGrants = sql.match(/grant execute on function .* to .*anon/gi) ?? [];
  assert.equal(anonRoutineGrants.length, 1);
  assert.match(anonRoutineGrants[0], /get_public_token_status/i);
});

test('0001_core.sql guards realtime.send availability safely and balances PL/pgSQL IF/END IF blocks', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /to_regprocedure\('realtime\.send\(jsonb,text,text,boolean\)'\)/i);
  assert.match(sql, /'queue_changed'/);
  assert.match(sql, /'q:' \|\| new\.public_channel/i);

  const plpgsqlBodies = [...sql.matchAll(/language plpgsql[\s\S]*?as \$\$([\s\S]*?)\$\$;/gi)].map(
    (m) => m[1]
  );
  assert.ok(plpgsqlBodies.length >= 6, 'Expected at least 6 PL/pgSQL functions');

  for (const body of plpgsqlBodies) {
    const ifs = body.match(/^\s*if\b/gim) ?? [];
    const endIfs = body.match(/^\s*end if;/gim) ?? [];
    assert.equal(
      ifs.length,
      endIfs.length,
      `Mismatched IF (${ifs.length}) vs END IF; (${endIfs.length}) in PL/pgSQL body`
    );
  }
});

test('0001_core.sql public projection returns only whitelisted keys', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
  const fnMatch = sql.match(
    /create or replace function public\.get_public_token_status[\s\S]*?return pg_catalog\.jsonb_build_object\(([\s\S]*?)\);\s*end;/i
  );
  assert.ok(fnMatch, 'Could not locate get_public_token_status return block');

  const keyMatches = [...fnMatch[1].matchAll(/'([a-z_]+)'\s*,/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(keyMatches)].sort(),
    [...PUBLIC_PROJECTION_WHITELIST].sort()
  );
});

test('Loopback-only guard accepts localhost/127.0.0.1 and rejects remote SUPABASE_URL hosts', () => {
  assert.equal(assertLoopbackSupabaseUrl('http://127.0.0.1:54321').hostname, '127.0.0.1');
  assert.equal(assertLoopbackSupabaseUrl('http://localhost:54321').hostname, 'localhost');
  assert.throws(() => assertLoopbackSupabaseUrl('https://xyz.supabase.co'), /non-loopback/);
  assert.throws(() => assertLoopbackSupabaseUrl('not-a-url'), /non-URL/);
});
