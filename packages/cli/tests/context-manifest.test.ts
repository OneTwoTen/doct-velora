import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildContextManifest } from '@doct-velora/core';
import type { ContextManifest } from '@doct-velora/core';
import { runCli } from '../src/index';

const FIXTURE_ROOT = resolve(import.meta.dir, '../../../examples/gate-c-fixture');

describe('Gate C US1 — Scoped Context Manifest', () => {
  it('reduces scope for a single route and includes direct dependencies', () => {
    const manifest = buildContextManifest({
      rootDir: FIXTURE_ROOT,
      scope: 'app/routes/home.tsx',
    });

    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.command).toBe('context');
    expect(manifest.status).toBe('pass');
    expect(manifest.exitCode).toBe(0);
    expect(manifest.scope).toBe('app/routes/home.tsx');

    const files = manifest.entries.map((e) => e.file);
    expect(files).toContain('app/routes/home.tsx');
    expect(files).toContain('shared/contracts.ts');
    expect(files).not.toContain('app/routes/about.tsx');
    expect(files).not.toContain('server/data.ts');
    expect(manifest.summary.reductionRatio).toBeGreaterThan(0);
    expect(manifest.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produces byte-identical semantic output across repeated runs', () => {
    const a = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: 'app/routes/home.tsx' });
    const b = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: 'app/routes/home.tsx' });

    expect(a.digest).toBe(b.digest);
    expect(a.entries).toEqual(b.entries);
    expect(a.boundaryRules).toEqual(b.boundaryRules);
    expect(a.relevantDiagnosticCodes).toEqual(b.relevantDiagnosticCodes);
  });

  it('handles circular imports without infinite recursion or duplicates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-cycle-'));
    try {
      mkdirSync(join(dir, 'shared'), { recursive: true });
      writeFileSync(join(dir, 'shared/a.ts'), 'import { b } from "./b"; export const a = () => b;\n');
      writeFileSync(join(dir, 'shared/b.ts'), 'import { a } from "./a"; export const b = () => a;\n');

      const manifest = buildContextManifest({ rootDir: dir, scope: 'shared/a.ts' });
      expect(manifest.status).toBe('pass');
      expect(manifest.entries.map((e) => e.file)).toEqual(['shared/a.ts', 'shared/b.ts']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects path traversal and .env files with exitCode 2', () => {
    const traversal = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: '../../etc/passwd' });
    expect(traversal.status).toBe('invalid');
    expect(traversal.exitCode).toBe(2);
    expect(traversal.diagnostics[0]?.code).toBe('VELORA_CONTEXT_SCOPE_INVALID');

    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-env-'));
    try {
      writeFileSync(join(dir, '.env'), 'VELORA_SECRET=do-not-expose\n');
      const envManifest = buildContextManifest({ rootDir: dir, scope: '.env' });
      expect(envManifest.status).toBe('invalid');
      expect(envManifest.exitCode).toBe(2);
      expect(envManifest.diagnostics[0]?.code).toBe('VELORA_CONTEXT_SCOPE_INVALID');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flags boundary crossings inside a scoped manifest without leaking secrets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-boundary-'));
    try {
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      mkdirSync(join(dir, 'server'), { recursive: true });
      writeFileSync(join(dir, 'server/secret.ts'), 'export const SECRET = "top-secret-value";\n');
      writeFileSync(
        join(dir, 'app/routes/bad.tsx'),
        'import { SECRET } from "../../server/secret";\nexport const Page = () => SECRET;\n',
      );
      const res = await runCli({ command: 'context', json: true, scope: 'app/routes/bad.tsx' }, dir);
      expect(res.exitCode).toBe(0);
      const raw = JSON.stringify(res.report);
      expect(raw).toContain('VELORA_BOUNDARY_VIOLATION');
      expect(raw).not.toContain('top-secret-value');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('classifies roles and boundary flags using the configured project structure', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-configured-'));
    try {
      mkdirSync(join(dir, 'src/client/pages'), { recursive: true });
      mkdirSync(join(dir, 'src/backend'), { recursive: true });
      mkdirSync(join(dir, 'src/contracts'), { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/ctx-configured-fixture',
        private: true,
        appDir: 'src/client',
        serverDir: 'src/backend',
        sharedDir: 'src/contracts',
        routeGlob: 'src/client/pages/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      writeFileSync(join(dir, 'src/contracts/types.ts'), 'export interface Item { id: string }\n');
      writeFileSync(join(dir, 'src/backend/data.ts'), 'export const data = { id: "1" };\n');
      writeFileSync(
        join(dir, 'src/client/pages/home.tsx'),
        'import type { Item } from "../../contracts/types";\nexport const item: Item | null = null;\n',
      );
      writeFileSync(
        join(dir, 'src/client/pages/bad.tsx'),
        'import { data } from "../../backend/data";\nexport const Page = () => data;\n',
      );

      const res = await runCli({ command: 'context', json: true }, dir);
      expect(res.exitCode).toBe(0);
      const manifest = res.report as unknown as ContextManifest;
      const roles = Object.fromEntries(manifest.entries.map((e) => [e.file, e.role]));
      expect(roles['src/client/pages/home.tsx']).toBe('route');
      expect(roles['src/client/pages/bad.tsx']).toBe('route');
      expect(roles['src/backend/data.ts']).toBe('server');
      expect(roles['src/contracts/types.ts']).toBe('shared');
      expect(manifest.boundaryFlags).toEqual([
        { from: 'src/client/pages/bad.tsx', to: 'src/backend/data.ts', line: 1, code: 'VELORA_BOUNDARY_VIOLATION' },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honors --config for context classification when passed explicitly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-explicit-config-'));
    try {
      mkdirSync(join(dir, 'ui/views'), { recursive: true });
      mkdirSync(join(dir, 'api'), { recursive: true });
      writeFileSync(join(dir, 'custom.velora.json'), JSON.stringify({
        name: '@doct-velora/ctx-explicit-config-fixture',
        rootDir: dir,
        appDir: 'ui',
        serverDir: 'api',
        routeGlob: 'ui/views/**/*.tsx',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
      }));
      writeFileSync(join(dir, 'ui/views/index.tsx'), 'export const Page = () => null;\n');
      writeFileSync(join(dir, 'api/service.ts'), 'export const service = 1;\n');

      const res = await runCli({ command: 'context', json: true, configPath: join(dir, 'custom.velora.json') }, dir);
      expect(res.exitCode).toBe(0);
      const manifest = res.report as unknown as ContextManifest;
      const roles = Object.fromEntries(manifest.entries.map((e) => [e.file, e.role]));
      expect(roles['ui/views/index.tsx']).toBe('route');
      expect(roles['api/service.ts']).toBe('server');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses the --config declared rootDir when project lives outside cwd', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'velora-ctx-other-cwd-'));
    const project = mkdtempSync(join(tmpdir(), 'velora-ctx-other-project-'));
    try {
      mkdirSync(join(project, 'app/routes'), { recursive: true });
      mkdirSync(join(project, 'server'), { recursive: true });
      mkdirSync(join(project, 'shared'), { recursive: true });
      const configPath = join(cwd, 'external.velora.json');
      writeFileSync(configPath, JSON.stringify({
        name: '@doct-velora/ctx-external-root-fixture',
        rootDir: project,
        appDir: 'app',
        serverDir: 'server',
        sharedDir: 'shared',
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      writeFileSync(join(project, 'app/routes/home.tsx'), 'import { shared } from "../../shared/contracts";\nexport const Page = () => shared;\n');
      writeFileSync(join(project, 'shared/contracts.ts'), 'export const shared = 1;\n');
      writeFileSync(join(project, 'server/data.ts'), 'export const secret = 2;\n');

      const res = await runCli({ command: 'context', json: true, configPath }, cwd);
      expect(res.exitCode).toBe(0);
      const manifest = res.report as unknown as ContextManifest;
      expect(manifest.status).toBe('pass');
      expect(manifest.entries.map((e) => e.file)).toEqual([
        'app/routes/home.tsx',
        'server/data.ts',
        'shared/contracts.ts',
      ]);

      const scoped = await runCli(
        { command: 'context', json: true, configPath, scope: 'app/routes/home.tsx' },
        cwd,
      );
      expect(scoped.exitCode).toBe(0);
      expect((scoped.report as unknown as ContextManifest).scope).toBe('app/routes/home.tsx');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it('returns a structured invalid manifest when --config is missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-missing-config-'));
    try {
      const missing = join(dir, 'missing.velora.json');
      const res = await runCli({ command: 'context', json: true, configPath: missing }, dir);
      expect(res.exitCode).toBe(2);
      const manifest = res.report as unknown as ContextManifest;
      expect(manifest.status).toBe('invalid');
      expect(manifest.exitCode).toBe(2);
      expect(manifest.command).toBe('context');
      expect(manifest.entries).toEqual([]);
      expect(manifest.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(manifest.diagnostics[0]?.code).toBe('VELORA_CONFIG_INVALID');
      expect(manifest.diagnostics[0]?.file).toBe(missing);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns a structured invalid manifest for malformed --config and malformed discovered config', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-malformed-config-'));
    try {
      const explicit = join(dir, 'broken.velora.json');
      writeFileSync(explicit, '{ "name": "@doct-velora/broken", ');
      const explicitRes = await runCli({ command: 'context', json: true, configPath: explicit }, dir);
      expect(explicitRes.exitCode).toBe(2);
      const explicitManifest = explicitRes.report as unknown as ContextManifest;
      expect(explicitManifest.status).toBe('invalid');
      expect(explicitManifest.diagnostics[0]?.code).toBe('VELORA_CONFIG_INVALID');

      const discovered = mkdtempSync(join(tmpdir(), 'velora-ctx-discovered-broken-'));
      try {
        writeFileSync(join(discovered, 'package.json'), '{ "name": "@doct-velora/broken", ');
        const discoveredRes = await runCli({ command: 'context', json: true }, discovered);
        expect(discoveredRes.exitCode).toBe(2);
        const discoveredManifest = discoveredRes.report as unknown as ContextManifest;
        expect(discoveredManifest.status).toBe('invalid');
        expect(discoveredManifest.diagnostics[0]?.code).toBe('VELORA_CONFIG_INVALID');
      } finally {
        rmSync(discovered, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
