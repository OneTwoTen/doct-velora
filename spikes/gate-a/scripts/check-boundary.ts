#!/usr/bin/env bun
/**
 * Build-time server/client boundary assertion (Constitution Principle VI).
 * Scans dist/client/ bundles and any captured SSR HTML for:
 *   - VELORA_SERVER_SECRET sentinel value
 *   - server-only module imports (server/services/, server/realtime/)
 *   - server-only process.env.VELORA_SERVER_SECRET expressions
 *   - stack trace markers (e.g. " at createApp (")
 * Exits non-zero on any leak; exits 0 when no artifacts exist yet with an
 * explicit NO-ARTIFACTS message (foundation phase, before builds).
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const CLIENT_DIST = join(ROOT, 'dist', 'client');
const SECRET_KEY = 'VELORA_SERVER_SECRET';
const SECRET_VALUE = process.env.VELORA_SERVER_SECRET || 'gate-a-sentinel-do-not-expose';

const FORBIDDEN: readonly { label: string; pattern: RegExp }[] = [
  { label: 'server secret value', pattern: new RegExp(SECRET_VALUE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) },
  { label: 'server secret env name', pattern: /VELORA_SERVER_SECRET/ },
  { label: 'server-only module: server/services/', pattern: /server\/services\// },
  { label: 'server-only module: server/realtime/', pattern: /server\/realtime\// },
  { label: 'server-only env access', pattern: /process\.env\.VELORA_SERVER_SECRET/ },
  { label: 'stack trace leak', pattern: /\n\s+at\s+\S+\s+\([^)]*:\d+:\d+\)/ },
];

async function collectFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await collectFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

async function main(): Promise<void> {
  const files = (await collectFiles(CLIENT_DIST)).concat(await collectFiles(join(ROOT, 'dist', 'ssr-html')));

  // Optional explicit HTML targets passed as CLI args (live/captured SSR HTML).
  for (const arg of process.argv.slice(2)) {
    const target = resolve(ROOT, arg);
    try {
      if ((await stat(target)).isFile()) files.push(target);
      else files.push(...await collectFiles(target));
    } catch {
      console.error(`check-boundary: target not found: ${target}`);
      process.exit(2);
    }
  }

  if (files.length === 0) {
    console.log(`check-boundary: PASS (no artifacts yet; scanned ${SECRET_KEY} policy, 0 files)`);
    process.exit(0);
  }

  const leaks: string[] = [];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(content)) leaks.push(`${file}: ${label}`);
    }
  }

  if (leaks.length > 0) {
    console.error(`check-boundary: FAIL (${leaks.length} leak(s) across ${files.length} file(s))`);
    for (const leak of leaks) console.error(`  - ${leak}`);
    process.exit(1);
  }

  console.log(`check-boundary: PASS (${files.length} file(s) scanned, 0 leaks, ${SECRET_KEY}=<redacted>)`);
}

await main();
