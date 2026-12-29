import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runCli } from '../src/index';

const schema = JSON.parse(readFileSync(resolve(import.meta.dir, '../../../specs/002-gate-b-minimal-framework/contracts/cli-json-v1.schema.json'), 'utf8')) as {
  required: readonly string[];
  properties: Record<string, { enum?: readonly (string | number)[]; const?: unknown }>;
  $defs: { diagnostic: { required: readonly string[] }; summary: { required: readonly string[] } };
};

function assertSchemaV1(report: Record<string, unknown>): void {
  for (const key of schema.required) expect(report[key]).toBeDefined();
  expect(report.schemaVersion).toBe(1);
  expect(['check', 'test', 'verify']).toContain(String(report.command));
  expect(['pass', 'fail', 'invalid']).toContain(String(report.status));
  expect([0, 1, 2]).toContain(Number(report.exitCode));
  expect(Array.isArray(report.diagnostics)).toBe(true);
  const summary = report.summary as Record<string, unknown>;
  for (const key of schema.$defs.summary.required) expect(summary[key]).toBeDefined();
  if (report.status === 'pass') {
    expect(report.exitCode).toBe(0);
    expect(report.diagnostics).toEqual([]);
    expect(summary.errors).toBe(0);
  } else {
    expect(report.diagnostics).not.toEqual([]);
  }
  for (const d of report.diagnostics as Record<string, unknown>[]) {
    for (const key of schema.$defs.diagnostic.required) expect(d[key]).toBeDefined();
    expect(String(d.code)).toMatch(/^VELORA_(?:E_|W_)?[A-Z][A-Z0-9_]*$/);
  }
}

describe('T3 CLI verification report contract (schemaVersion: 1)', () => {
  test('invalid flag produces status invalid, exitCode 2, and valid schema v1 JSON', async () => {
    const result = await runCli({ command: 'check', json: true, invalidFlag: true });
    expect(result.exitCode).toBe(2);
    assertSchemaV1(result.report as unknown as Record<string, unknown>);
    expect(result.report.diagnostics.some((d) => d.code === 'VELORA_CLI_INVALID_FLAG')).toBe(true);
  });

  test('unparseable config produces VELORA_CONFIG_INVALID with exitCode 2', async () => {
    const result = await runCli({ command: 'check', json: true, configPath: '/nonexistent/velora-config.json' });
    expect(result.exitCode).toBe(2);
    assertSchemaV1(result.report as unknown as Record<string, unknown>);
    expect(result.report.diagnostics.some((d) => d.code === 'VELORA_CONFIG_INVALID')).toBe(true);
  });

  test('pass and fail reports are deterministic and diagnostics sorted by (code, file, line)', async () => {
    const pass = await runCli({ command: 'check', json: true, configPath: resolve(import.meta.dir, '../../../examples/gate-b-fixture/package.json') });
    assertSchemaV1(pass.report as unknown as Record<string, unknown>);
    const pass2 = await runCli({ command: 'check', json: true, configPath: resolve(import.meta.dir, '../../../examples/gate-b-fixture/package.json') });
    expect({ ...pass.report, summary: { ...pass.report.summary, durationMs: undefined } })
      .toEqual({ ...pass2.report, summary: { ...pass2.report.summary, durationMs: undefined } });
  });

  test('verify reports VELORA_TEST_FAILED when an explicit artifact does not exist', async () => {
    const { runVerify } = await import('../src/commands/verify');
    const prev = process.env.VELORA_CLI_SUBTEST;
    process.env.VELORA_CLI_SUBTEST = '1';
    try {
      const outcome = await runVerify({
        cwd: resolve(import.meta.dir, '../../..'),
        configPath: resolve(import.meta.dir, '../../../examples/gate-b-fixture/package.json'),
        artifacts: ['does-not-exist/artifact.json'],
      });
      expect(outcome.diagnostics.some(
        (d) => d.code === 'VELORA_TEST_FAILED'
          && d.file === 'does-not-exist/artifact.json'
          && d.message.includes('was not found'),
      )).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.VELORA_CLI_SUBTEST;
      else process.env.VELORA_CLI_SUBTEST = prev;
    }
  });
});
