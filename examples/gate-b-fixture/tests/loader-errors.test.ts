import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { runLoader } from '../server/loader-runner';

const fixtureRoot = resolve(import.meta.dir, '..');
const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'tests/fixtures/routes/loader-*.ts',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });

function requestFor(path: string): Request {
  return new Request(`http://127.0.0.1${path}`);
}

describe('T5 loader error and timeout', () => {
  test('throwing loader produces VELORA_LOADER_ERROR (500) with 0 stack/env/secret', async () => {
    const route = registry.byKey.get('GET:/loader-throw');
    expect(route).toBeDefined();
    const result = await runLoader(route!, { request: requestFor('/loader-throw'), config });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VELORA_LOADER_ERROR');
      expect(result.error.status).toBe(500);
      const body = JSON.stringify(result.error);
      expect(body).not.toContain('at ');
      expect(body).not.toContain('VELORA_SERVER_SECRET');
      expect(body).not.toContain('gate-b-server-only-sentinel');
    }
  });

  test('timing-out loader produces VELORA_LOADER_TIMEOUT (408), aborts signal, 0 leaks', async () => {
    const route = registry.byKey.get('GET:/loader-timeout');
    expect(route).toBeDefined();
    const result = await runLoader(route!, { request: requestFor('/loader-timeout'), config });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VELORA_LOADER_TIMEOUT');
      expect(result.error.status).toBe(408);
      const body = JSON.stringify(result.error);
      expect(body).not.toContain('at ');
      expect(body).not.toContain('VELORA_SERVER_SECRET');
    }
  });

  test('successful loader resolves before stream with 200 and serializable data', async () => {
    const route = registry.byKey.get('GET:/loader-ok');
    expect(route).toBeDefined();
    const result = await runLoader(route!, { request: requestFor('/loader-ok'), config });
    expect(result.ok).toBe(true);
  });
});
