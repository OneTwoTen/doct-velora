import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const fixtureRoot = resolve(import.meta.dir, '..');
const cliEntry = resolve(fixtureRoot, '../../packages/cli/src/index.ts');

function invoke(args: readonly string[]) {
  const proc = spawnSync('bun', [cliEntry, ...args], { cwd: fixtureRoot, encoding: 'utf8' });
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
}

describe('T3 fixture CLI JSON contract (stdout/stderr separation)', () => {
  test('check --json emits exactly one schema v1 JSON document on stdout', () => {
    const { status, stdout } = invoke(['check', '--json']);
    expect(status).toBe(0);
    const docs = stdout.trim().split('\n');
    expect(docs.length).toBe(1);
    const report = JSON.parse(docs[0]!) as { schemaVersion: number; command: string; status: string; exitCode: number };
    expect(report.schemaVersion).toBe(1);
    expect(report.command).toBe('check');
    expect(report.exitCode).toBe(0);
  }, 30_000);

  test('test --json emits valid schema v1 JSON on stdout and human logs on stderr only', () => {
    const { status, stdout, stderr } = invoke(['test', '--json']);
    expect(status).toBe(0);
    const report = JSON.parse(stdout.trim()) as { schemaVersion: number; command: string; exitCode: number };
    expect(report.schemaVersion).toBe(1);
    expect(report.command).toBe('test');
    expect(report.exitCode).toBe(0);
    expect(stderr.length).toBeGreaterThan(0);
  }, 30_000);

  test('verify --json emits valid schema v1 JSON on stdout', () => {
    const { status, stdout } = invoke(['verify', '--json']);
    expect(status).toBe(0);
    const report = JSON.parse(stdout.trim()) as { schemaVersion: number; command: string; exitCode: number };
    expect(report.schemaVersion).toBe(1);
    expect(report.command).toBe('verify');
    expect(report.exitCode).toBe(0);
  }, 30_000);

  test('unknown flag emits VELORA_CLI_INVALID_FLAG with exitCode 2 and schema v1 JSON', () => {
    const { status, stdout } = invoke(['check', '--unknown-flag']);
    expect(status).toBe(2);
    const report = JSON.parse(stdout.trim()) as {
      schemaVersion: number;
      status: string;
      exitCode: number;
      diagnostics: readonly { code: string }[];
    };
    expect(report.schemaVersion).toBe(1);
    expect(report.status).toBe('invalid');
    expect(report.exitCode).toBe(2);
    expect(report.diagnostics.some((d) => d.code === 'VELORA_CLI_INVALID_FLAG')).toBe(true);
  }, 30_000);

  test('cross-cutting: invalid flag plus incidental runner stdout produces 0 stdout pollution', () => {
    const proc = spawnSync('bun', [cliEntry, 'test', '--bogus-flag', '--json'], {
      cwd: fixtureRoot,
      encoding: 'utf8',
      env: { ...process.env, VELORA_RUNNER_INCIDENTAL_STDOUT: 'incidental-stdout-noise' },
    });
    expect(proc.status).toBe(2);
    const lines = proc.stdout.trim().split('\n');
    expect(lines.length).toBe(1);
    const report = JSON.parse(lines[0]!) as { schemaVersion: number; status: string; diagnostics: readonly { code: string }[] };
    expect(report.schemaVersion).toBe(1);
    expect(report.status).toBe('invalid');
    expect(report.diagnostics.some((d) => d.code === 'VELORA_CLI_INVALID_FLAG')).toBe(true);
    expect(proc.stdout).not.toContain('incidental-stdout-noise');
  }, 30_000);
});
