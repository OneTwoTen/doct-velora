import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'bun';
import { lintRepository } from '../../../scripts/lint.ts';

const BUN = process.execPath;
const REPO_ROOT = resolve(import.meta.dir, '../../..');
const tempDirs: string[] = [];

function fixture(files: Record<string, string>, initGit = true): string {
  const root = mkdtempSync(join(tmpdir(), 'velora-lint-'));
  tempDirs.push(root);
  if (initGit) {
    const proc = spawnSync(['git', 'init', '-q'], { cwd: root });
    if (proc.exitCode !== 0) throw new Error('git init failed in fixture');
  }
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  if (initGit) {
    const proc = spawnSync(['git', 'add', '-A'], { cwd: root });
    if (proc.exitCode !== 0) throw new Error('git add failed in fixture');
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('lintRepository', () => {
  test('passes on the current repository', async () => {
    const result = await lintRepository(REPO_ROOT);
    expect(result.pass).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.filesScanned).toBeGreaterThan(100);
    expect(result.checks.hygiene).toBe('pass');
    expect(result.checks.json).toBe('pass');
    expect(result.checks.workflows).toBe('pass');
    expect(result.checks.secrets).toBe('pass');
  });

  test('passes on a clean fixture', async () => {
    const root = fixture({
      'package.json': '{"name":"clean-fixture","private":true}\n',
      'src/index.ts': 'export const ok = true;\n',
      '.github/workflows/ci.yml': 'name: CI\non: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: bun test\n',
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(true);
    expect(result.failures).toEqual([]);
  });

  test('detects trailing whitespace, tab indentation and missing final newline', async () => {
    const root = fixture({
      'package.json': '{"name":"dirty-fixture","private":true}\n',
      'src/dirty.ts': 'export const a = 1;   \n\texport const b = 2;',
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(false);
    expect(result.checks.hygiene).toBe('fail');
    expect(result.failures).toEqual([
      'hygiene: missing final newline in src/dirty.ts',
      'hygiene: tab indentation at src/dirty.ts:2',
      'hygiene: trailing whitespace at src/dirty.ts:1',
    ]);
  });

  test('detects invalid package.json and tsconfig JSON', async () => {
    const root = fixture({
      'package.json': '{"name": "broken",}\n',
      'tsconfig.json': '{ "compilerOptions": { } \n',
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(false);
    expect(result.checks.json).toBe('fail');
    expect(result.failures.some((f) => f.startsWith('json: invalid JSON in package.json'))).toBe(true);
    expect(result.failures.some((f) => f.startsWith('json: invalid JSON in tsconfig.json'))).toBe(true);
  });

  test('detects forbidden Bun-toolchain workflow guardrails', async () => {
    const setupNode = 'actions/' + 'setup-node@v4';
    const npmPublish = 'npm ' + 'publish --tag beta';
    const nodeCommand = 'node ' + './script.mjs';
    const root = fixture({
      'package.json': '{"name":"workflow-fixture","private":true}\n',
      '.github/workflows/ci.yml': [
        'name: CI',
        'jobs:',
        '  check:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        `      - uses: ${setupNode}`,
        '      - run: |',
        `          ${npmPublish}`,
        `          ${nodeCommand}`,
        '',
      ].join('\n'),
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(false);
    expect(result.checks.workflows).toBe('fail');
    expect(result.failures.filter((f) => f.includes('actions/setup-node'))).toHaveLength(1);
    expect(result.failures.filter((f) => f.includes('forbidden command invocation'))).toHaveLength(2);
  });

  test('flags latest publish tag in workflows', async () => {
    const root = fixture({
      '.github/workflows/publish.yml': 'name: Publish\njobs:\n  p:\n    steps:\n      - run: bun publish --tag latest\n',
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(false);
    expect(result.failures.some((f) => f.includes('latest tag is forbidden'))).toBe(true);
  });

  test('detects secret-shaped strings without printing the value', async () => {
    const token = 'npm_' + 'A'.repeat(24);
    const root = fixture({
      'package.json': '{"name":"secret-fixture","private":true}\n',
      '.github/workflows/publish.yml': `name: Publish\nenv:\n  TOKEN: ${token}\n`,
    });
    const result = await lintRepository(root);
    expect(result.pass).toBe(false);
    expect(result.checks.secrets).toBe('fail');
    expect(result.failures).toContain('secrets: secret-shaped string in .github/workflows/publish.yml:3 (value redacted)');
    expect(result.failures.join('\n')).not.toContain(token);
  });

  test('CLI prints JSON and exits 1 on failure', () => {
    const root = fixture({
      'src/bad.ts': 'const x = 1;  \n',
    });
    const proc = spawnSync([BUN, resolve(REPO_ROOT, 'scripts/lint.ts'), '--root', root], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(proc.exitCode).toBe(1);
    const parsed = JSON.parse(new TextDecoder().decode(proc.stdout));
    expect(parsed.pass).toBe(false);
    expect(parsed.checks.hygiene).toBe('fail');
  });

  test('CLI exits 0 on clean repository root', () => {
    const proc = spawnSync([BUN, resolve(REPO_ROOT, 'scripts/lint.ts')], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(proc.exitCode).toBe(0);
    const parsed = JSON.parse(new TextDecoder().decode(proc.stdout));
    expect(parsed.pass).toBe(true);
  });
});
