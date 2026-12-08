import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'database/supabase/migrations');
const ROLLOUT_DOC_PATH = path.resolve(process.cwd(), 'database/docs/RELEASE-ROLLOUT.md');
const CONFIG_TOML_PATH = path.resolve(process.cwd(), 'database/supabase/config.toml');

test('DB-7 migration checklist: all migrations ordered 0001..0004, transactional, and free of DROP TABLE / TRUNCATE', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  assert.deepEqual(files, [
    '0001_core.sql',
    '0002_advisor_fixes.sql',
    '0003_p1_features.sql',
    '0004_fix_greatest_expr.sql',
  ]);

  for (const file of files) {
    const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const sql = raw.replace(/--.*$/gm, '');
    assert.match(sql, /^\s*begin;/i, `${file} must start with BEGIN;`);
    assert.match(sql, /\bcommit;\s*$/i, `${file} must end with COMMIT;`);
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i, `${file} must not contain DROP TABLE`);
    assert.doesNotMatch(sql, /\btruncate\b/i, `${file} must not contain TRUNCATE`);
  }
});

test('DB-7 RELEASE-ROLLOUT.md documents every migration rollback, backup pg_dump, Auth URLs, and manual CLI steps', () => {
  const doc = fs.readFileSync(ROLLOUT_DOC_PATH, 'utf8');
  for (const m of [
    '0001_core.sql',
    '0002_advisor_fixes.sql',
    '0003_p1_features.sql',
    '0004_fix_greatest_expr.sql',
  ]) {
    assert.match(doc, new RegExp(m.replace('.', '\\.')), `Missing ${m} in RELEASE-ROLLOUT.md`);
  }
  assert.match(doc, /pg_dump/i);
  assert.match(doc, /supabase db push --dry-run/i);
  assert.match(doc, /cd database/i);
  assert.match(doc, /api\/auth\/callback/i);
  assert.match(doc, /explicit approval/i);

  const toml = fs.readFileSync(CONFIG_TOML_PATH, 'utf8');
  assert.match(toml, /http:\/\/localhost:3000\/api\/auth\/callback/);
});
