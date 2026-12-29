import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { loadConfig, scanBoundary } from '@doct-velora/core';

const fixtureRoot = resolve(import.meta.dir, '..');
const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    aliases: { '@fixture': '.' },
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

describe('T2 fixture boundary violations and secret sentinel detection', () => {
  test('direct app/ -> server/ violation exits 1 with originating file/line/hint', async () => {
    const result = await scanBoundary({
      config,
      files: [resolve(fixtureRoot, 'tests/fixtures/boundary/app/routes/direct-app.ts'), resolve(fixtureRoot, 'server/services/secret.ts')],
    });
    expect(result.ok).toBe(false);
    const d = result.boundaryDiagnostics[0];
    expect(d?.code).toBe('VELORA_BOUNDARY_VIOLATION');
    expect(d?.file).toContain('app/');
    expect(d?.line).toBeGreaterThanOrEqual(1);
    expect(d?.hint.length).toBeGreaterThan(0);
  });

  test('transitive app/ -> shared/ -> server/ violation attributed to originating app/ import', async () => {
    const result = await scanBoundary({
      config,
      files: [
        resolve(fixtureRoot, 'tests/fixtures/boundary/app/routes/transitive-app.ts'),
        resolve(fixtureRoot, 'tests/fixtures/boundary/shared/helpers/transitive-shared.ts'),
        resolve(fixtureRoot, 'server/services/secret.ts'),
      ],
    });
    expect(result.ok).toBe(false);
    const d = result.boundaryDiagnostics.find((item) => item.file.includes('transitive-app.ts'));
    expect(d).toBeDefined();
    expect(d?.importChain?.length).toBeGreaterThanOrEqual(3);
  });

  test('clean server/ -> app/ contract import and clean app tree produce 0 leaks', async () => {
    const result = await scanBoundary({
      config,
      files: [
        resolve(fixtureRoot, 'tests/fixtures/boundary/clean-server.ts'),
        resolve(fixtureRoot, 'app/routes/home.tsx'),
        resolve(fixtureRoot, 'shared/contracts.ts'),
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.boundaryDiagnostics).toEqual([]);
    expect(result.secretLeakDiagnostics).toEqual([]);
  });

  test('secret sentinel detected across app sources, client bundles, and SSR HTML without echo', async () => {
    const result = await scanBoundary({
      config,
      files: [resolve(fixtureRoot, 'tests/fixtures/boundary/app/routes/secret-app.ts')],
      artifacts: [
        resolve(fixtureRoot, 'tests/fixtures/boundary/leaked-bundle.js'),
        resolve(fixtureRoot, 'tests/fixtures/boundary/leaked-ssr.html'),
      ],
    });
    expect(result.ok).toBe(false);
    const sources = new Set(result.secretLeakDiagnostics.map((d) => d.source));
    expect(sources.has('ast')).toBe(true);
    expect(sources.has('bundle')).toBe(true);
    expect(sources.has('ssr-html')).toBe(true);
    expect(JSON.stringify(result.secretLeakDiagnostics)).not.toContain('gate-b-server-only-sentinel-do-not-expose');
  });
});
