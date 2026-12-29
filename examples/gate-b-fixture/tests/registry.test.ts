import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';

const fixtureRoot = resolve(import.meta.dir, '..');

describe('T1 fixture registry validation', () => {
  test('resolves the exact sorted route map over app/routes/', async () => {
    const config = loadConfig({
      name: '@doct-velora/gate-b-fixture',
      rootDir: fixtureRoot,
      routeGlob: 'app/routes/**/*.{ts,tsx}',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
    expect(registry.diagnostics).toEqual([]);
    expect(registry.resolvedAt).toBe('startup');
    expect(registry.routes.map((r) => r.key)).toEqual([
      'GET:/home',
      'GET:/interactive',
      'GET:/placeholder',
    ]);
    for (const route of registry.routes) {
      expect(route.config.seo.title.length).toBeGreaterThan(0);
      expect(route.config.seo.description.length).toBeGreaterThan(0);
      expect(route.config.seo.canonical.length).toBeGreaterThan(0);
      expect(typeof route.loader).toBe('function');
      expect(typeof route.Page).toBe('function');
    }
  });

  test('rejects invalid-export fixture modules with VELORA_ROUTE_INVALID and missingExport', async () => {
    const config = loadConfig({
      name: '@doct-velora/gate-b-fixture',
      rootDir: fixtureRoot,
      routeGlob: 'tests/fixtures/routes/invalid-*.ts',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const registry = await createRouteRegistryAsync(config);
    const diagnostics = registry.diagnostics.filter((d) => d.code === 'VELORA_ROUTE_INVALID');
    expect(diagnostics.length).toBeGreaterThanOrEqual(3);
    expect(diagnostics.some((d) => d.message.includes('config'))).toBe(true);
    expect(diagnostics.some((d) => d.message.includes('metadata'))).toBe(true);
    expect(diagnostics.every((d) => typeof d.file === 'string' && d.file.includes('invalid-'))).toBe(true);
  });
});
