import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Elysia } from 'elysia';
import {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  createRouteRegistry,
  scanBoundary,
  type RouteModule,
} from '@doct-velora/core';
import { veloraPlugin } from '../src/plugin';
import type { Principal } from '../src/auth-policy';

const tempRoot = mkdtempSync(join(tmpdir(), 'velora-soft-nav-'));
mkdirSync(join(tempRoot, 'dist/client/.vite'), { recursive: true });
writeFileSync(
  join(tempRoot, 'dist/client/.vite/manifest.json'),
  JSON.stringify({
    'app/client/entry.tsx': {
      file: 'assets/entry.js',
      isEntry: true,
      css: [],
    },
  }),
);

process.on('exit', () => {
  try {
    rmSync(tempRoot, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});

const config = {
  name: 'soft-nav-test-app',
  rootDir: tempRoot,
  loaderTimeoutMs: 120,
  build: DEFAULT_BUILD_CONFIG,
  cli: DEFAULT_CLI_CONFIG,
};

function makeRoutes(): RouteModule[] {
  return [
    {
      config: {
        path: '/users/:id',
        hydration: true,
        seo: { title: 'User', description: 'User detail', canonical: '/users' },
      },
      metadata: { policy: 'public' },
      loader: ({ params }) => ({ id: params.id }),
      Page: (data) => `user:${(data as { id: string }).id}`,
    },
    {
      config: {
        path: '/secret-page',
        hydration: true,
        seo: { title: 'Protected', description: 'Auth required', canonical: '/secret-page' },
      },
      metadata: { policy: 'authenticated' },
      loader: () => ({ ok: true }),
      Page: () => 'protected',
    },
    {
      config: {
        path: '/admin',
        hydration: true,
        seo: { title: 'Admin', description: 'Admin only', canonical: '/admin' },
      },
      metadata: { policy: 'admin' },
      loader: () => ({ role: 'admin' }),
      Page: () => 'admin',
    },
    {
      config: {
        path: '/boom',
        hydration: true,
        seo: { title: 'Boom', description: 'Error', canonical: '/boom' },
      },
      metadata: { policy: 'public' },
      loader: () => {
        throw new Error('SUPER_SECRET_DB_PASSWORD=xyz');
      },
      Page: () => 'boom',
    },
    {
      config: {
        path: '/hang',
        hydration: true,
        loaderTimeoutMs: 30,
        seo: { title: 'Hang', description: 'Slow', canonical: '/hang' },
      },
      metadata: { policy: 'public' },
      loader: async ({ signal }) => {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 250);
          signal.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
        return { done: true };
      },
      Page: () => 'hang',
    },
  ];
}

function buildApp() {
  const registry = createRouteRegistry({ ...config, routes: makeRoutes() });
  return new Elysia()
    .derive(({ request }) => {
      const role = request.headers.get('x-test-role');
      const principal: Principal | null = role ? { id: 'u1', roles: [role] } : null;
      return { principal };
    })
    .use(veloraPlugin({ routes: registry.routes, config }));
}

describe('Gate G — Soft-Nav Server Endpoint & Security (RTR-I01..I10, RTR-S04..S05)', () => {
  test('RTR-I01 & RTR-I02: returns structured JSON on x-velora-data:1 with Vary header', async () => {
    const app = buildApp();

    const jsonRes = await app.handle(
      new Request('http://localhost/users/42', {
        headers: { 'x-velora-data': '1', accept: 'application/json' },
      }),
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
    expect(jsonRes.headers.get('vary')).toContain('x-velora-data');
    expect(await jsonRes.json()).toEqual({
      schemaVersion: 1,
      routeKey: 'GET:/users/:id',
      status: 200,
      data: { id: '42' },
      seo: { title: 'User', description: 'User detail', canonical: '/users' },
    });

    const htmlRes = await app.handle(new Request('http://localhost/users/42'));
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(htmlRes.headers.get('vary')).toContain('x-velora-data');
  });

  test('RTR-I03 & RTR-I04: enforces PolicyHook returning 401/403 VELORA_POLICY_DENIED', async () => {
    const app = buildApp();

    const unauth = await app.handle(
      new Request('http://localhost/secret-page', { headers: { 'x-velora-data': '1' } }),
    );
    expect(unauth.status).toBe(401);
    const unauthBody = await unauth.json();
    expect(unauthBody.code).toBe('VELORA_POLICY_DENIED');
    expect(JSON.stringify(unauthBody)).not.toMatch(/stack|secret/i);

    const forbid = await app.handle(
      new Request('http://localhost/admin', {
        headers: { 'x-velora-data': '1', 'x-test-role': 'user' },
      }),
    );
    expect(forbid.status).toBe(403);
    expect((await forbid.json()).code).toBe('VELORA_POLICY_DENIED');

    const allowed = await app.handle(
      new Request('http://localhost/admin', {
        headers: { 'x-velora-data': '1', 'x-test-role': 'admin' },
      }),
    );
    expect(allowed.status).toBe(200);
    expect((await allowed.json()).data).toEqual({ role: 'admin' });
  });

  test('RTR-I05: /__velora/data returns 404 JSON for unknown routes', async () => {
    const app = buildApp();
    const res = await app.handle(new Request('http://localhost/__velora/data?path=/nonexistent'));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('VELORA_ROUTE_INVALID');
  });

  test('RTR-I06 & RTR-S04: loader error returns sanitized 500 with zero secret leak', async () => {
    const app = buildApp();
    const res = await app.handle(
      new Request('http://localhost/boom', { headers: { 'x-velora-data': '1' } }),
    );
    expect(res.status).toBe(500);
    const raw = await res.text();
    expect(raw).not.toContain('SUPER_SECRET_DB_PASSWORD');
    expect(raw).not.toContain('xyz');
    expect(JSON.parse(raw).code).toBe('VELORA_LOADER_ERROR');
  });

  test('RTR-I07 & RTR-I08: loader timeout and AbortSignal cancellation', async () => {
    const app = buildApp();
    const timedOut = await app.handle(
      new Request('http://localhost/hang', { headers: { 'x-velora-data': '1' } }),
    );
    expect(timedOut.status).toBe(408);
    expect((await timedOut.json()).code).toBe('VELORA_LOADER_TIMEOUT');

    const abortController = new AbortController();
    abortController.abort('client-cancelled');
    const aborted = await app.handle(
      new Request('http://localhost/hang', {
        headers: { 'x-velora-data': '1' },
        signal: abortController.signal,
      }),
    );
    expect(aborted.status).toBe(408);
  });

  test('RTR-I09 & RTR-S05: /__velora/data rejects wrong methods and path traversal', async () => {
    const app = buildApp();

    const wrongMethod = await app.handle(
      new Request('http://localhost/__velora/data?path=/users/1', { method: 'POST' }),
    );
    expect(wrongMethod.status).toBe(405);

    for (const badPath of ['/../../etc/passwd', '//evil.com', '/%2e%2e/secret', '/__velora/data?path=/a']) {
      const res = await app.handle(
        new Request(`http://localhost/__velora/data?path=${encodeURIComponent(badPath)}`),
      );
      expect(res.status).toBe(400);
    }
  });

  test('RTR-I10: router modules pass static AST boundary scan with 0 violations', async () => {
    const result = await scanBoundary({
      config: { ...config, rootDir: `${process.cwd()}/packages/renderer-react` },
      files: ['src/router-core.ts', 'src/router.tsx'],
    });
    expect(result.ok).toBe(true);
    expect(result.boundaryDiagnostics).toEqual([]);
    expect(result.secretLeakDiagnostics).toEqual([]);
  });
});
