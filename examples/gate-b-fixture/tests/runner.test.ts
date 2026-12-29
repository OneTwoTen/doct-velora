import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const fixtureRoot = resolve(import.meta.dir, '..');
const cliEntry = resolve(fixtureRoot, '../../packages/cli/src/index.ts');

describe('T6 CLI runner stdout pollution guard', () => {
  test('runner writing incidental stdout logs yields 0 stdout pollution and one schema v1 JSON document', () => {
    const proc = spawnSync('bun', [cliEntry, 'test', '--json'], {
      cwd: fixtureRoot,
      encoding: 'utf8',
      env: { ...process.env, VELORA_RUNNER_INCIDENTAL_STDOUT: 'runner-log-should-go-to-stderr' },
    });
    expect(proc.status).toBe(0);
    const lines = proc.stdout.trim().split('\n');
    expect(lines.length).toBe(1);
    const report = JSON.parse(lines[0]!) as { schemaVersion: number; status: string; exitCode: number };
    expect(report.schemaVersion).toBe(1);
    expect(report.status).toBe('pass');
    expect(proc.stderr).toContain('runner-log-should-go-to-stderr');
  }, 30_000);
});
