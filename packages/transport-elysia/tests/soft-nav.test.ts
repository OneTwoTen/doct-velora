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

function makeRoutes(onSignal?: (signal: AbortSignal) => void): RouteModule[] {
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
        onSignal?.(signal);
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

  test('V01: hook is authoritative for authenticated on soft-nav and null denies', async () => {
    const registry = createRouteRegistry({ ...config, routes: makeRoutes() });
    const app = new Elysia()
      .derive(({ request }) => ({
        principal: request.headers.get('x-test-role')
          ? { id: 'u1', roles: [request.headers.get('x-test-role')!] }
          : null,
      }))
      .use(veloraPlugin({
        routes: registry.routes,
        config,
        policyHook: ({ principal, policy }) =>
          principal !== null && (policy !== 'authenticated' || principal.roles.includes('admin')),
      }));

    const denied = await app.handle(new Request('http://localhost/secret-page', {
      headers: { 'x-velora-data': '1', 'x-test-role': 'user' },
    }));
    expect(denied.status).toBe(403);
    expect((await denied.json()).code).toBe('VELORA_POLICY_DENIED');

    const anonymous = await app.handle(new Request('http://localhost/secret-page', {
      headers: { 'x-velora-data': '1' },
    }));
    expect(anonymous.status).toBe(401);

    const allowed = await app.handle(new Request('http://localhost/secret-page', {
      headers: { 'x-velora-data': '1', 'x-test-role': 'admin' },
    }));
    expect(allowed.status).toBe(200);
    expect((await allowed.json()).data).toEqual({ ok: true });
  });

  test('V02: /__velora/data dispatches through parent derive and guards with parity', async () => {
    const registry = createRouteRegistry({ ...config, routes: makeRoutes() });
    const app = new Elysia()
      .derive(({ request }) => {
        const role = request.headers.get('x-test-role');
        return { principal: role ? { id: 'u1', roles: [role] } : null };
      })
      .onBeforeHandle(({ request, path }) => {
        if (path === '/admin' && request.headers.get('x-parent-guard') !== 'allow') {
          return new Response(JSON.stringify({ code: 'VELORA_PARENT_DENIED' }), { status: 403 });
        }
      })
      .use(veloraPlugin({
        routes: registry.routes,
        config,
        policyHook: ({ principal, policy }) =>
          principal !== null && (policy !== 'authenticated' || principal.roles.includes('admin')),
      }));

    const direct = await app.handle(new Request('http://localhost/secret-page', {
      headers: { 'x-velora-data': '1', 'x-test-role': 'admin' },
    }));
    const viaQuery = await app.handle(new Request('http://localhost/__velora/data?path=/secret-page', {
      headers: { 'x-test-role': 'admin' },
    }));
    expect(viaQuery.status).toBe(direct.status);
    expect(await viaQuery.json()).toEqual(await direct.json());

    const directDenied = await app.handle(new Request('http://localhost/secret-page', {
      headers: { 'x-velora-data': '1', 'x-test-role': 'user' },
    }));
    const queryDenied = await app.handle(new Request('http://localhost/__velora/data?path=/secret-page', {
      headers: { 'x-test-role': 'user' },
    }));
    expect(queryDenied.status).toBe(directDenied.status);
    expect(await queryDenied.json()).toEqual(await directDenied.json());

    const guardDirect = await app.handle(new Request('http://localhost/admin', {
      headers: { 'x-velora-data': '1', 'x-test-role': 'admin' },
    }));
    const guardQuery = await app.handle(new Request('http://localhost/__velora/data?path=/admin', {
      headers: { 'x-test-role': 'admin' },
    }));
    expect(guardDirect.status).toBe(403);
    expect(guardQuery.status).toBe(403);
    expect((await guardQuery.json()).code).toBe('VELORA_PARENT_DENIED');

    const guardPass = await app.handle(new Request('http://localhost/__velora/data?path=/admin', {
      headers: { 'x-test-role': 'admin', 'x-parent-guard': 'allow' },
    }));
    expect(guardPass.status).toBe(200);

    const recursive = await app.handle(new Request(
      `http://localhost/__velora/data?path=${encodeURIComponent('/__velora/data?path=/users/1')}`,
    ));
    expect(recursive.status).toBe(400);
    expect((await recursive.json()).code).toBe('VELORA_ROUTE_INVALID');

    const marker = await app.handle(new Request('http://localhost/__velora/data?path=/users/1', {
      headers: { 'x-velora-data-dispatch': '1' },
    }));
    expect(marker.status).toBe(400);
  });

  test('V02: nested mounts inherit the outer principal and exclude native GET handlers', async () => {
    let nativeCalls = 0;
    const { routes } = createRouteRegistry({ ...config, routes: makeRoutes() });
    const group = new Elysia().use(veloraPlugin({ routes, config }));
    const app = new Elysia()
      .derive(() => ({ principal: { id: 'outer', roles: [] } }))
      .get('/native', () => { nativeCalls++; return 'native'; })
      .use(group);
    const request = (path: string) => app.handle(new Request('http://localhost/__velora/data?path=' + path));
    expect((await request('/secret-page')).status).toBe(200);
    expect((await request('/native')).status).toBe(404);
    expect(nativeCalls).toBe(0);
  });

  test('V03: client disconnect aborts actual ctx.signal inside loader', async () => {
    const started = Promise.withResolvers<AbortSignal>();
    const registry = createRouteRegistry({
      ...config,
      routes: makeRoutes(started.resolve),
    });
    const app = new Elysia()
      .use(veloraPlugin({ routes: registry.routes, config }));
    const controller = new AbortController();
    const pending = app.handle(new Request('http://localhost/hang', {
      headers: { 'x-velora-data': '1' },
      signal: controller.signal,
    }));
    const capturedSignal = await started.promise;
    controller.abort('client-disconnected');
    const res = await pending;
    expect(res.status).toBe(408);
    expect(capturedSignal?.aborted).toBe(true);
    expect(capturedSignal?.reason).toBe('client-disconnected');
  });

  test('preencoded soft-nav envelope handles undefined data and __veloraRedirect identically', async () => {
    const customRoutes: RouteModule[] = [
      {
        config: {
          path: '/empty',
          hydration: true,
          seo: { title: 'Empty', description: 'Undefined data', canonical: '/empty' },
        },
        metadata: { policy: 'public' },
        loader: () => undefined,
        Page: () => 'empty',
      },
      {
        config: {
          path: '/go',
          hydration: true,
          seo: { title: 'Go', description: 'Redirect', canonical: '/go' },
        },
        metadata: { policy: 'public' },
        loader: () => ({ __veloraRedirect: '/empty' }),
        Page: () => 'go',
      },
    ];
    const registry = createRouteRegistry({ ...config, routes: customRoutes });
    const app = new Elysia().use(veloraPlugin({ routes: registry.routes, config }));

    const emptyRes = await app.handle(new Request('http://localhost/empty', {
      headers: { 'x-velora-data': '1' },
    }));
    expect(emptyRes.status).toBe(200);
    const emptyJson = await emptyRes.json();
    expect(emptyJson).toEqual({
      schemaVersion: 1,
      routeKey: 'GET:/empty',
      status: 200,
      seo: { title: 'Empty', description: 'Undefined data', canonical: '/empty' },
    });
    expect('data' in emptyJson).toBe(false);

    const redirRes = await app.handle(new Request('http://localhost/go', {
      headers: { 'x-velora-data': '1' },
    }));
    expect(redirRes.status).toBe(200);
    expect(await redirRes.json()).toEqual({
      schemaVersion: 1,
      routeKey: 'GET:/go',
      status: 200,
      data: { __veloraRedirect: '/empty' },
      seo: { title: 'Go', description: 'Redirect', canonical: '/go' },
      redirect: '/empty',
    });
  });

  test('soft-nav JSON escapes < > & U+2028 U+2029 in data, seo and redirect while parsing identically', async () => {
    const dangerous = '</script><img src=x onerror=alert(1)>  &';
    const customRoutes: RouteModule[] = [
      {
        config: {
          path: '/unsafe',
          hydration: true,
          seo: { title: dangerous, description: dangerous, canonical: `/unsafe?q=${dangerous}` },
        },
        metadata: { policy: 'public' },
        loader: () => ({ html: dangerous }),
        Page: () => 'unsafe',
      },
      {
        config: {
          path: '/unsafe-redirect',
          hydration: true,
          seo: { title: 'Unsafe redirect', description: 'd', canonical: '/unsafe-redirect' },
        },
        metadata: { policy: 'public' },
        loader: () => ({ __veloraRedirect: `/unsafe?x=${dangerous}` }),
        Page: () => 'redirect',
      },
    ];
    const registry = createRouteRegistry({ ...config, routes: customRoutes });
    const app = new Elysia().use(veloraPlugin({ routes: registry.routes, config }));

    for (const path of ['/unsafe', '/unsafe-redirect']) {
      const res = await app.handle(new Request(`http://localhost${path}`, {
        headers: { 'x-velora-data': '1' },
      }));
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toContain('</script>');
      expect(raw).not.toContain('<img');
      expect(raw).not.toContain(' ');
      expect(raw).not.toContain(' ');
      expect(raw).toContain('\\u2028');
      expect(raw).toContain('\\u2029');
      expect(raw).toContain('\\u003c');
      expect(raw).toContain('\\u0026');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      expect(parsed.schemaVersion).toBe(1);
      expect(parsed.status).toBe(200);
      expect(parsed.routeKey).toBe(`GET:${path}`);
      if (path === '/unsafe') {
        expect(parsed.data).toEqual({ html: dangerous });
        expect(parsed.seo).toEqual(customRoutes[0]!.config.seo);
      } else {
        expect(parsed.redirect).toBe(`/unsafe?x=${dangerous}`);
      }
    }
  });
});
