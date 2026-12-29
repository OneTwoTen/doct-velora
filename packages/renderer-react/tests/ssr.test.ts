import { describe, expect, test } from 'bun:test';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { prepareSsr } from '../src/index';

const fixtureRoot = `${import.meta.dir}/../../../examples/gate-b-fixture`;
const config = loadConfig({
  name: '@doct-velora/renderer-react',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const home = registry.byKey.get('GET:/home')!;
const interactive = registry.byKey.get('GET:/interactive')!;

describe('T5 prepareSsr pre-flight status lock-in', () => {
  test('200 locked before renderToReadableStream with serialized loader data', async () => {
    const result = await prepareSsr(new Request('http://127.0.0.1/home'), home, {
      config,
      principal: null,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.context.data).toBeDefined();
      expect(result.context.route.key).toBe('GET:/home');
    }
  });

  test('401 on unauthenticated protected route (VELORA_POLICY_DENIED) with 0 leaks', async () => {
    const protectedRoute = {
      ...home,
      metadata: { ...home.metadata, policy: 'authenticated' },
    };
    const result = await prepareSsr(new Request('http://127.0.0.1/home'), protectedRoute, {
      config,
      principal: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VELORA_POLICY_DENIED');
      expect(result.error.status).toBe(401);
      expect(result.response.status).toBe(401);
      expect(await result.response.text()).not.toContain('at ');
    }
  });

  test('403 on authenticated principal lacking required policy', async () => {
    const protectedRoute = {
      ...home,
      metadata: { ...home.metadata, policy: 'admin' },
    };
    const result = await prepareSsr(new Request('http://127.0.0.1/home'), protectedRoute, {
      config,
      principal: { id: 'reader', roles: ['reader'] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VELORA_POLICY_DENIED');
      expect(result.error.status).toBe(403);
      expect(result.response.status).toBe(403);
    }
  });

  test('404 for unknown route error, 408 for timeout, 500 for loader throw', async () => {
    const notFound = await prepareSsr(new Request('http://127.0.0.1/nope'), {
      ...home,
      loader: () => {
        const err = Object.assign(new Error('missing'), { status: 404, code: 'VELORA_ROUTE_INVALID' });
        throw err;
      },
    }, { config, principal: null });
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.error.status).toBe(404);

    const timeout = await prepareSsr(new Request('http://127.0.0.1/slow'), {
      ...home,
      config: { ...home.config, loaderTimeoutMs: 10 },
      loader: ({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    }, { config, principal: null });
    expect(timeout.ok).toBe(false);
    if (!timeout.ok) {
      expect(timeout.error.code).toBe('VELORA_LOADER_TIMEOUT');
      expect(timeout.error.status).toBe(408);
    }

    const thrown = await prepareSsr(new Request('http://127.0.0.1/fail'), {
      ...home,
      loader: () => {
        throw new Error('VELORA_SERVER_SECRET=gate-b-server-only-sentinel-do-not-expose\n    at secret.ts:1');
      },
    }, { config, principal: null });
    expect(thrown.ok).toBe(false);
    if (!thrown.ok) {
      expect(thrown.error.code).toBe('VELORA_LOADER_ERROR');
      expect(thrown.error.status).toBe(500);
      const text = await thrown.response.text();
      expect(text).not.toContain('at ');
      expect(text).not.toContain('gate-b-server-only-sentinel');
      expect(text).not.toContain('VELORA_SERVER_SECRET');
    }
  });

  test('hydration:false and hydration:true route contracts recognized', () => {
    expect(home.config.hydration).toBe(false);
    expect(interactive.config.hydration).toBe(true);
  });
});
