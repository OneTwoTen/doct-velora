import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { createRouteRegistry, createRouteRegistryAsync } from '../src/index';
import type { RouteModule } from '../src/types';

function moduleAt(path: string, extra: Partial<RouteModule> = {}): RouteModule {
  return {
    config: {
      path,
      method: 'GET',
      hydration: false,
      seo: { title: `Title ${path}`, description: `Desc ${path}`, canonical: path },
    },
    metadata: { policy: 'public', scope: 'scoped' },
    loader: () => ({ path }),
    Page: (data: unknown) => data,
    ...extra,
  };
}

describe('T1 deterministic route registry', () => {
  test('determinism across permuted module orderings and sorted (path, method)', () => {
    const a = moduleAt('/alpha');
    const b = moduleAt('/beta');
    const c = moduleAt('/alpha', { config: { ...moduleAt('/alpha').config, method: 'POST' } });
    const configA = loadConfig({
      name: '@doct-velora/core',
      rootDir: import.meta.dir,
      routes: [c, b, a],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });
    const configB = loadConfig({
      name: '@doct-velora/core',
      rootDir: import.meta.dir,
      routes: [a, c, b],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });

    const regA = createRouteRegistry(configA, { resolvedAt: 'build' });
    const regB = createRouteRegistry(configB, { resolvedAt: 'build' });

    expect(regA.version).toBe(1);
    expect(regA.resolvedAt).toBe('build');
    expect(regA.resolvedAt).not.toBe('request');
    expect(regA.diagnostics).toEqual([]);
    expect(regA.routes.map((r) => r.key)).toEqual(['GET:/alpha', 'POST:/alpha', 'GET:/beta']);
    expect(regA.routes.map((r) => r.key)).toEqual(regB.routes.map((r) => r.key));
    expect(regA.byKey.get('POST:/alpha')?.file).toBe(regB.byKey.get('POST:/alpha')?.file);
  });

  test('rejects duplicate (path, method) with VELORA_ROUTE_INVALID', () => {
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: import.meta.dir,
      routes: [moduleAt('/dup'), moduleAt('/dup')],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });
    const registry = createRouteRegistry(config);
    expect(registry.diagnostics.some((d) => d.code === 'VELORA_ROUTE_INVALID')).toBe(true);
  });

  test('rejects missing config/metadata/loader/Page naming file and missingExport', () => {
    const missing = [
      ['config', 'missing-config', { ...moduleAt('/missing-config'), config: undefined }],
      ['metadata', 'missing-metadata', { ...moduleAt('/missing-metadata'), metadata: undefined }],
      ['loader', 'missing-loader', { ...moduleAt('/missing-loader'), loader: undefined }],
      ['Page', 'missing-page', { ...moduleAt('/missing-page'), Page: undefined }],
    ] as const;

    for (const [expectedExport, label, partial] of missing) {
      const config = loadConfig({
        name: '@doct-velora/core',
        rootDir: import.meta.dir,
        routes: [{ ...(partial as unknown as RouteModule), file: label }],
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
      });
      const registry = createRouteRegistry(config);
      const diagnostic = registry.diagnostics.find((d) => d.code === 'VELORA_ROUTE_INVALID');
      expect(diagnostic).toBeDefined();
      expect(diagnostic?.file).toContain(label);
      expect(diagnostic?.message).toContain(expectedExport);
    }
  });

  test('hydration:false yields [] or null assetManifest', () => {
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: import.meta.dir,
      routes: [moduleAt('/zero-js')],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });
    const registry = createRouteRegistry(config);
    expect(registry.routes[0]?.assetManifest === null || registry.routes[0]?.assetManifest.length === 0).toBe(true);
  });

  test('V05: sync registry diagnoses skipped route factories and guides to async', async () => {
    const factory = async () => moduleAt('/factory');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: import.meta.dir,
      routes: [factory],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });

    const sync = createRouteRegistry(config);
    expect(sync.routes).toEqual([]);
    expect(sync.diagnostics).toHaveLength(1);
    expect(sync.diagnostics[0]?.code).toBe('VELORA_ROUTE_INVALID');
    expect(sync.diagnostics[0]?.message).toContain('skipped');
    expect(sync.diagnostics[0]?.hint).toContain('createRouteRegistryAsync');

    const asyncRegistry = await createRouteRegistryAsync(config);
    expect(asyncRegistry.diagnostics).toEqual([]);
    expect(asyncRegistry.routes.map((r) => r.key)).toEqual(['GET:/factory']);
  });
});

describe('Route module load failures', () => {
  test('createRouteRegistryAsync converts broken/uninstalled imports into VELORA_ROUTE_INVALID without leaking raw resolver text', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-route-load-failure-'));
    try {
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      writeFileSync(join(dir, 'app/routes/a-broken-syntax.tsx'), 'export const = ;\n');
      writeFileSync(
        join(dir, 'app/routes/b-missing-dep.tsx'),
        "import { secret } from './does-not-exist-runtime-dep';\nexport const Page = () => secret;\n",
      );
      writeFileSync(join(dir, 'app/routes/c-valid.tsx'), [
        'export const config = { path: "/valid", hydration: false, seo: { title: "Valid", description: "Valid page", canonical: "/valid" } };',
        'export const metadata = { policy: "public" };',
        'export const loader = () => ({ ok: true });',
        'export const Page = (data: unknown) => data;',
        '',
      ].join('\n'));

      const config = loadConfig({
        name: '@doct-velora/route-load-fixture',
        rootDir: dir,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const registry = await createRouteRegistryAsync(config, { resolvedAt: 'build' });
      expect(registry.routes.map((r) => r.key)).toEqual(['GET:/valid']);
      expect(registry.diagnostics.map((d) => [d.file, d.code])).toEqual([
        ['app/routes/a-broken-syntax.tsx', 'VELORA_ROUTE_INVALID'],
        ['app/routes/b-missing-dep.tsx', 'VELORA_ROUTE_INVALID'],
      ]);
      const serialized = JSON.stringify(registry.diagnostics);
      expect(serialized).not.toMatch(/Cannot find module|registry\.npmjs\.org|GET https?:\/\/|export const =|at\s+\//);
      expect(serialized).not.toContain('VELORA_SERVER_SECRET');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('createRouteRegistryAsync diagnoses throwing route factories with sanitized text', async () => {
    const config = loadConfig({
      name: '@doct-velora/route-factory-fixture',
      rootDir: import.meta.dir,
      routes: [async () => { throw new Error('VELORA_SERVER_SECRET=leaked-value\n  at secretFn (/tmp/leak.ts:1:1)'); }],
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const registry = await createRouteRegistryAsync(config);
    expect(registry.routes).toEqual([]);
    expect(registry.diagnostics).toHaveLength(1);
    expect(registry.diagnostics[0]?.code).toBe('VELORA_ROUTE_INVALID');
    expect(registry.diagnostics[0]?.file).toBe('<route-factory:0>');
    expect(JSON.stringify(registry.diagnostics)).not.toContain('leaked-value');
    expect(JSON.stringify(registry.diagnostics)).not.toContain('at secretFn');
  });
});
