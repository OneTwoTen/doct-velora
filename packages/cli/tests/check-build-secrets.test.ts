import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { runCli } from '../src/index';

describe('T2 check/build secret-scan integration', () => {
  test('clean artifacts produce 0 secret leaks on check --json', async () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'velora-clean-'));
    try {
      writeFileSync(resolve(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/clean-fixture',
        private: true,
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      const result = await runCli({ command: 'check', json: true, configPath: resolve(dir, 'package.json') });
      expect(result.exitCode).toBe(0);
      expect(result.report.diagnostics).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('injected secret in artifact produces VELORA_SECRET_LEAK without echoing secret value', async () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'velora-leak-'));
    try {
      writeFileSync(resolve(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/leak-fixture',
        private: true,
        boundary: {
          forbidden: ['app/ -> server/'],
          allowed: ['server/ -> app/'],
          secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
        },
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      mkdirSync(resolve(dir, 'dist/client/assets'), { recursive: true });
      writeFileSync(resolve(dir, 'dist/client/assets/leak.js'), 'const s = "gate-b-server-only-sentinel-do-not-expose";');
      const result = await runCli({ command: 'check', json: true, configPath: resolve(dir, 'package.json') });
      expect(result.exitCode).toBe(1);
      expect(result.report.diagnostics.some((d) => d.code === 'VELORA_SECRET_LEAK')).toBe(true);
      expect(result.report.diagnostics.every((d) => !JSON.stringify(d).includes('gate-b-server-only-sentinel-do-not-expose'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
