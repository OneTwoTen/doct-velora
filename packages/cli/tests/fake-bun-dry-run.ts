/**
 * Test-only local fake `bun` executable for offline publish dry-run assertions.
 *
 * Real `bun publish --offline --dry-run` consults npm registry state and prints
 * `skipped <pkg>@<version>: already on the registry` once a version exists,
 * making `+ ... (dry-run)` expectations depend on external registry state.
 * This fixture replaces `process.execPath` (in-process or via `bun --preload`
 * in a child process), validates the exact command/args/placeholder token the
 * production runner passes, and emits canonical Bun dry-run output derived from
 * the checked-out workspace manifests. Bun-only shebang; no Node, no publish.
 */
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXPECTED_ORDER, EXPECTED_TAG } from '../../../scripts/verify-publish-config.ts';

export const DRY_RUN_PLACEHOLDER_TOKEN = 'dry-run-validation-placeholder';
export const EXPECTED_DRY_RUN_ARGS = [
  'publish',
  '--no-env-file',
  '--offline',
  '--dry-run',
  '--filter',
  '@doct-velora/*',
  '--tag',
  EXPECTED_TAG,
  '--access',
  'public',
] as const;

export interface FakeBunInvocation {
  args: string[];
  cwd: string;
  token: string;
}

export interface FakeBunDryRun {
  /** Path to inject as `process.execPath` in the process running the dry-run. */
  executable: string;
  /** Path for `bun --preload <path>` to inject `executable` in a child process. */
  preload: string;
  invocation: () => FakeBunInvocation;
  cleanup: () => void;
}

export function createFakeBunDryRun(): FakeBunDryRun {
  const dir = mkdtempSync(join(tmpdir(), 'velora-fake-bun-'));
  const executable = process.platform === 'win32' ? join(dir, 'fake-bun.cmd') : join(dir, 'fake-bun');
  const preload = join(dir, 'preload.ts');
  const record = join(dir, 'invocation.json');

  const fakeBunSource = [
    `#!${process.execPath}`,
    "import { readFileSync, writeFileSync } from 'node:fs';",
    "import { join } from 'node:path';",
    '',
    `const expectedArgs = ${JSON.stringify([...EXPECTED_DRY_RUN_ARGS])};`,
    `const expectedOrder = ${JSON.stringify([...EXPECTED_ORDER])};`,
    `const expectedTag = ${JSON.stringify(EXPECTED_TAG)};`,
    `const recordPath = ${JSON.stringify(record)};`,
    `const placeholderToken = ${JSON.stringify(DRY_RUN_PLACEHOLDER_TOKEN)};`,
    '',
    'const args = process.argv.slice(2);',
    "const token = process.env['NPM_CONFIG_TOKEN'] ?? '';",
    'writeFileSync(recordPath, JSON.stringify({ args, cwd: process.cwd(), token }));',
    '',
    'if (JSON.stringify(args) !== JSON.stringify(expectedArgs)) {',
    '  console.error(`unexpected bun dry-run args: ${JSON.stringify(args)}`);',
    '  process.exit(2);',
    '}',
    'if (token !== placeholderToken) {',
    "  console.error('dry-run must use the placeholder NPM_CONFIG_TOKEN');",
    '  process.exit(3);',
    '}',
    '',
    "const manifest = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };",
    "const lines = ['bun publish v1.5.0 (offline-dry-run-fixture)', ''];",
    'for (const name of expectedOrder) {',
    "  lines.push(name, `Tag: ${expectedTag}`, 'Access: public', '', ` + ${name}@${manifest.version} (dry-run)`);",
    '}',
    "console.log(lines.join('\\n'));",
    '',
  ].join('\n');

  // Windows `uv_spawn` rejects shebang scripts with EFTYPE; launch Bun with the script path.
  // On POSIX the executable itself is the Bun-shebang script.
  const script = join(dir, 'fake-bun.ts');
  writeFileSync(script, fakeBunSource);
  if (process.platform === 'win32') {
    writeFileSync(executable, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  } else {
    writeFileSync(executable, fakeBunSource);
  }
  chmodSync(executable, 0o755);
  writeFileSync(
    preload,
    [
      "Object.defineProperty(process, 'execPath', {",
      `  value: ${JSON.stringify(executable)},`,
      '  configurable: true,',
      '  writable: true,',
      '});',
      '',
    ].join('\n'),
  );

  return {
    executable,
    preload,
    invocation: () => JSON.parse(readFileSync(record, 'utf8')) as FakeBunInvocation,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** Temporarily inject the fake Bun executable into the current process. */
export function withFakeBunExecPath<T>(executable: string, fn: () => Promise<T>): Promise<T> {
  const realExecPath = process.execPath;
  Object.defineProperty(process, 'execPath', { value: executable, configurable: true, writable: true });
  return fn().finally(() => {
    Object.defineProperty(process, 'execPath', { value: realExecPath, configurable: true, writable: true });
  });
}
