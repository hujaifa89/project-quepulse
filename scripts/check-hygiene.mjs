#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const clientRoots = [
  path.join(root, 'src'),
  path.join(root, 'app', '(public)'),
  path.join(root, 'app', '(staff)'),
  path.join(root, 'app', '(dev)'),
  path.join(root, 'components'),
  path.join(root, 'features'),
  path.join(root, 'design'),
];

const violations = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8');
      const rel = path.relative(root, full);

      if (content.includes('SUPABASE_SERVICE_ROLE_KEY')) {
        violations.push(`${rel}: disallowed SUPABASE_SERVICE_ROLE_KEY reference`);
      }
      if (/from\s+['"][^'"]*server\/admin/.test(content)) {
        violations.push(`${rel}: disallowed server/admin import in client module`);
      }
      if (/from\s+['"][^'"]*supabase\/server/.test(content)) {
        violations.push(`${rel}: disallowed lib/supabase/server import in client module`);
      }
      const stripped = content.replace(/\b(?:Array|Object|Buffer|Set|Map)\.from\s*\(/g, '');
      if (/\.(from|rpc)\s*\(/.test(stripped) && !stripped.includes('channel(')) {
        violations.push(`${rel}: direct Supabase table/RPC call forbidden in UI (use lib/api-client)`);
      }
    }
  }
}

for (const dir of clientRoots) {
  walk(dir);
}

const rootPage = path.join(root, 'app', 'page.tsx');
if (fs.existsSync(rootPage)) {
  const content = fs.readFileSync(rootPage, 'utf8');
  if (content.includes('SUPABASE_SERVICE_ROLE_KEY')) {
    violations.push('app/page.tsx: disallowed SUPABASE_SERVICE_ROLE_KEY reference');
  }
}

if (violations.length > 0) {
  console.error('QueuePulse hygiene check failed:\n' + violations.join('\n'));
  process.exit(1);
}

console.info('QueuePulse hygiene check passed (0 boundary violations).');
