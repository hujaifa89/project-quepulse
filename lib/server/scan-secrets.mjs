#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SECRET_PATTERNS = [
  { name: 'SUPABASE_SERVICE_ROLE_KEY identifier', regex: /SUPABASE_SERVICE_ROLE_KEY/g },
  { name: 'JWT service_role claim', regex: /"role"\s*:\s*"service_role"/gi },
  { name: 'Postgres URI with credentials', regex: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/gi },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: 'Stripe secret key', regex: /\bsk_(?:live|test)_[0-9A-Za-z]{16,}\b/g },
  { name: 'Private key PEM block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
  '.json',
  '.map',
  '.txt',
]);

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

export function scanDirectoryForSecrets(targetDir) {
  const findings = [];
  const files = walkFiles(targetDir);
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of SECRET_PATTERNS) {
      pat.regex.lastIndex = 0;
      if (pat.regex.test(content)) {
        findings.push({
          scope: 'bundle',
          file: path.relative(process.cwd(), file),
          pattern: pat.name,
        });
      }
    }
  }
  return { scannedFiles: files.length, findings };
}

export function scanGitHistoryForSecrets(cwd = process.cwd()) {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd,
      stdio: 'pipe',
    });
  } catch {
    return { gitAvailable: false, findings: [] };
  }

  const findings = [];
  // Scan git commits for actual leaked secret values (avoid false positives on
  // legitimate server-side process.env.SUPABASE_SERVICE_ROLE_KEY identifiers).
  const historyRegex =
    'SUPABASE_SERVICE_ROLE_KEY[[:space:]]*=[[:space:]]*["\x27]?eyJ[0-9A-Za-z_-]{20,}|postgres(ql)?://[^[:space:]:"\x27]+:[^[:space:]@"\x27]{6,}@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}|AIza[0-9A-Za-z_-]{30,}|sk_(live|test)_[0-9A-Za-z]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----';

  try {
    const stdout = execFileSync(
      'git',
      ['log', '-n', '200', '-p', '-E', `--grep=${historyRegex}`, '--all'],
      { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
    );
    if (stdout.trim().length > 0) {
      findings.push({
        scope: 'git-commit-message',
        file: 'git-history',
        pattern: 'Matched secret pattern in commit metadata',
      });
    }

    const diffHits = execFileSync(
      'git',
      [
        'log',
        '-n',
        '200',
        '--format=%H',
        '-G',
        historyRegex,
        '--all',
        '--',
        '.',
        ':!lib/server/scan-secrets.mjs',
      ],
      { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
    ).trim();

    if (diffHits.length > 0) {
      for (const sha of diffHits.split('\n').filter(Boolean)) {
        findings.push({
          scope: 'git-diff',
          file: sha.slice(0, 12),
          pattern: 'Secret pattern found in git history diff',
        });
      }
    }
  } catch (err) {
    findings.push({
      scope: 'git-error',
      file: 'git-history',
      pattern: err instanceof Error ? err.message : 'Git history scan error',
    });
  }

  return { gitAvailable: true, findings };
}

export function runSecretScan(options = {}) {
  const distDir = path.resolve(options.distDir ?? 'dist');
  const cwd = path.resolve(options.cwd ?? process.cwd());

  const bundleResult = scanDirectoryForSecrets(distDir);
  const gitResult = scanGitHistoryForSecrets(cwd);
  const findings = [...bundleResult.findings, ...gitResult.findings];

  return {
    ok: findings.length === 0,
    distDir,
    scannedFiles: bundleResult.scannedFiles,
    gitAvailable: gitResult.gitAvailable,
    findings,
  };
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  path.resolve(process.argv[1] ?? '') ===
    path.resolve(new URL(import.meta.url).pathname);

if (isCli) {
  const distDirArg = process.argv[2];
  const result = runSecretScan({
    ...(distDirArg ? { distDir: distDirArg } : {}),
  });
  console.info(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exit(1);
  }
}
