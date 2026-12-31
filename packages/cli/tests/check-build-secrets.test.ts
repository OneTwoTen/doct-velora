import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli } from '../src/index';
import { collectArtifacts } from '../src/commands/check';
import { runBuild } from '../src/commands/build';
import { scanBoundary } from '@doct-velora/core';
import { loadConfig } from '../../core/src/config';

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

  test('collectArtifacts scans nested bundles and check/build detect nested secrets without following escaping symlinks', async () => {
    const base = mkdtempSync(resolve(tmpdir(), 'velora-nested-artifacts-'));
    const dir = join(base, 'app');
    const outside = join(base, 'outside');
    try {
      mkdirSync(join(dir, 'dist/client/assets/chunks/deep'), { recursive: true });
      mkdirSync(join(outside, 'secret-dir'), { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/nested-artifact-fixture',
        private: true,
        boundary: {
          forbidden: ['app/ -> server/'],
          allowed: ['server/ -> app/'],
          secretValues: ['nested-bundle-server-only-sentinel', 'outside-symlink-server-only-sentinel'],
        },
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      writeFileSync(join(dir, 'dist/client/index.html'), '<html><body>clean</body></html>\n');
      const nested = join(dir, 'dist/client/assets/chunks/deep/nested-secret.js');
      writeFileSync(nested, 'const s = "nested-bundle-server-only-sentinel";\n');
      writeFileSync(join(outside, 'secret-dir/outside.js'), 'const s = "outside-symlink-server-only-sentinel";\n');
      symlinkSync(outside, join(dir, 'dist/client/escape-link'), 'dir');

      const artifacts = collectArtifacts(dir);
      expect(artifacts).toContain(nested);
      expect(artifacts).toContain(join(dir, 'dist/client/index.html'));
      expect(artifacts.some((file) => file.includes('escape-link') || file.includes('outside.js'))).toBe(false);

      const check = await runCli({ command: 'check', json: true, configPath: join(dir, 'package.json') });
      expect(check.exitCode).toBe(1);
      expect(check.report.diagnostics).toEqual([
        expect.objectContaining({ code: 'VELORA_SECRET_LEAK', file: 'dist/client/assets/chunks/deep/nested-secret.js' }),
      ]);

      // Stub Vite executable so runBuild reaches its post-build artifact scan through scanBoundary.
      mkdirSync(join(dir, 'node_modules/vite/bin'), { recursive: true });
      writeFileSync(join(dir, 'node_modules/vite/bin/vite.js'), 'export {};\n');
      const config = loadConfig({
        name: '@doct-velora/nested-artifact-fixture',
        rootDir: dir,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        boundary: {
          forbidden: ['app/ -> server/'],
          allowed: ['server/ -> app/'],
          secretValues: ['nested-bundle-server-only-sentinel', 'outside-symlink-server-only-sentinel'],
        },
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const directScan = await scanBoundary({ config, artifacts });
      expect(directScan.secretLeakDiagnostics.some((d) => d.file === 'dist/client/assets/chunks/deep/nested-secret.js')).toBe(true);

      const build = await runBuild({ configPath: join(dir, 'package.json') });
      expect(build.artifacts).toContain(nested);
      expect(build.diagnostics).toEqual([
        expect.objectContaining({ code: 'VELORA_SECRET_LEAK', file: 'dist/client/assets/chunks/deep/nested-secret.js' }),
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
