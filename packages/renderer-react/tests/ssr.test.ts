import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import type { RegisteredRoute } from '@doct-velora/core';
import { createReactRenderer, escapeHtml, prepareSsr, precomputeSeoTags, renderCsrShell, resolveClientAssets, serializePayload } from '../src/index';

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

  test('V01: shared evaluator is authoritative for authenticated and denies null before hook', async () => {
    const protectedRoute = {
      ...home,
      metadata: { ...home.metadata, policy: 'authenticated' },
    };
    let hookCalls = 0;
    const policyHook = ({ principal }: { principal: { id: string } | null }) => {
      hookCalls += 1;
      return principal?.id === 'allowed';
    };

    const denied = await prepareSsr(new Request('http://127.0.0.1/home'), protectedRoute, {
      config,
      principal: { id: 'blocked', roles: ['user'] },
      policyHook,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.status).toBe(403);

    const nullPrincipal = await prepareSsr(new Request('http://127.0.0.1/home'), protectedRoute, {
      config,
      principal: null,
      policyHook: () => true,
    });
    expect(nullPrincipal.ok).toBe(false);
    if (!nullPrincipal.ok) expect(nullPrincipal.error.status).toBe(401);

    const allowed = await prepareSsr(new Request('http://127.0.0.1/home'), protectedRoute, {
      config,
      principal: { id: 'allowed', roles: [] },
      policyHook,
    });
    expect(allowed.ok).toBe(true);
    expect(hookCalls).toBe(2);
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

describe('US3 hot-path safety and sync/async loader contracts', () => {
  test('asset href/src and SEO metadata are HTML-escaped', async () => {
    const assets = {
      scripts: ['/assets/entry.js" onclick="alert(1)'],
      styles: ['/assets/app.css"><script>'],
    };
    const html = renderCsrShell({
      route: home,
      htmlBody: '<p>ok</p>',
      data: { value: '<script>' },
      assets,
    });
    expect(html).not.toContain('onclick="alert(1)"');
    expect(html).not.toContain('<script>');
    expect(escapeHtml('/a"&<>')).toBe('/a&quot;&amp;&lt;&gt;');
    expect(precomputeSeoTags({ title: '<t>', description: '"d"', canonical: '/c&\'x' }))
      .toBe('<title>&lt;t&gt;</title><meta name="description" content="&quot;d&quot;"><link rel="canonical" href="/c&amp;&#39;x">');

    const escapedRoute = {
      ...home,
      config: { ...home.config, seo: { title: '<t>', description: '"d"', canonical: '/c" onload="x' } },
    };
    const prepared = await prepareSsr(new Request('http://127.0.0.1/home'), escapedRoute, { config, principal: null });
    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      let output = '';
      for await (const chunk of createReactRenderer().render(new Request('http://127.0.0.1/home'), prepared.context)) {
        output += new TextDecoder().decode(chunk);
      }
      expect(output).toContain('<title>&lt;t&gt;</title>');
      expect(output).not.toContain('onload="x');
    }
  });

  test('sync loader skips timer/AbortSignal wait and returns data once', async () => {
    let calls = 0;
    const syncRoute = {
      ...home,
      loader: () => {
        calls += 1;
        return { heading: 'sync', labels: ['ok'] };
      },
    };
    const prepared = await prepareSsr(new Request('http://127.0.0.1/home'), syncRoute, { config, principal: null });
    expect(prepared.ok).toBe(true);
    expect(calls).toBe(1);
    if (prepared.ok) expect(prepared.context.data).toEqual({ heading: 'sync', labels: ['ok'] });
  });

  test('async loader enforces timeout with single invocation and 408 VELORA_LOADER_TIMEOUT', async () => {
    let calls = 0;
    const slowRoute = {
      ...home,
      config: { ...home.config, loaderTimeoutMs: 10 },
      loader: ({ signal }: { signal: AbortSignal }) => {
        calls += 1;
        return new Promise<unknown>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      },
    };
    const prepared = await prepareSsr(new Request('http://127.0.0.1/slow'), slowRoute, { config, principal: null });
    expect(calls).toBe(1);
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.error.code).toBe('VELORA_LOADER_TIMEOUT');
      expect(prepared.response.status).toBe(408);
      expect(await prepared.response.text()).not.toContain('aborted');
    }
  });

  test('post-stream render error emits <!-- VELORA_SSR_ERROR --> without stack leaks', async () => {
    const failingRoute = {
      ...home,
      Page: () => {
        throw new Error('VELORA_SERVER_SECRET=should-never-leak');
      },
    };
    const prepared = {
      ok: true as const,
      context: { config, route: failingRoute, data: {}, principal: null },
    };
    let output = '';
    for await (const chunk of createReactRenderer().render(new Request('http://127.0.0.1/home'), prepared.context)) {
      output += new TextDecoder().decode(chunk);
    }
    expect(output).toContain('<!-- VELORA_SSR_ERROR -->');
    expect(output).not.toContain('VELORA_SERVER_SECRET');
    expect(output).not.toContain('should-never-leak');
    expect(output).toContain('</html>');
  });

  test('cached shell fragments keep first-chunk SEO tags stable across requests', async () => {
    const renderer = createReactRenderer();
    const first = await prepareSsr(new Request('http://127.0.0.1/home'), home, { config, principal: null });
    const second = await prepareSsr(new Request('http://127.0.0.1/home'), home, { config, principal: null });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    const outputs: string[] = [];
    for (const ctx of [first.context, second.context]) {
      let output = '';
      for await (const chunk of renderer.render(new Request('http://127.0.0.1/home'), ctx)) {
        output += new TextDecoder().decode(chunk);
      }
      outputs.push(output);
    }
    expect(outputs[0]).toBe(outputs[1]);
    expect(outputs[0]).toContain('<title>Gate B Home — SEO Crawlable</title>');
  });

  test('hydrated SSR output closes main/div exactly once with scripts before </body></html>', async () => {
    // Self-contained: never depend on an already-built fixture dist/ on fresh CI checkouts.
    const tempDir = mkdtempSync(join(tmpdir(), 'velora-ssr-test-'));
    try {
      mkdirSync(join(tempDir, 'dist/client/.vite'), { recursive: true });
      writeFileSync(
        join(tempDir, 'dist/client/.vite/manifest.json'),
        JSON.stringify({ 'app/client/entry.tsx': { file: 'assets/entry-test.js', isEntry: true } }),
      );
      const tempConfig = loadConfig({
        name: '@doct-velora/renderer-react-test',
        rootDir: tempDir,
        routeGlob: 'none',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const hydratedRoute: RegisteredRoute = {
        ...interactive,
        config: { ...interactive.config, hydration: true },
      };
      const prepared = await prepareSsr(new Request('http://127.0.0.1/interactive'), hydratedRoute, {
        config: tempConfig,
        principal: null,
      });
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) return;
      let output = '';
      for await (const chunk of createReactRenderer().render(new Request('http://127.0.0.1/interactive'), prepared.context)) {
        output += new TextDecoder().decode(chunk);
      }
      expect(output.split('</div></main>').length - 1).toBe(1);
      expect(output.indexOf('</script>')).toBeGreaterThan(-1);
      expect(output.indexOf('</script>')).toBeLessThan(output.indexOf('</body></html>'));
      expect(output).toContain('<script type="module" src="/assets/entry-test.js"></script>');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('loader ignoring AbortSignal still times out with 408 VELORA_LOADER_TIMEOUT', async () => {
    const stubbornRoute = {
      ...home,
      config: { ...home.config, loaderTimeoutMs: 15 },
      loader: () => new Promise<unknown>(() => {
        // Intentionally ignores signal and never resolves.
      }),
    };
    const started = performance.now();
    const prepared = await prepareSsr(new Request('http://127.0.0.1/stubborn'), stubbornRoute, { config, principal: null });
    const elapsedMs = performance.now() - started;
    expect(elapsedMs).toBeLessThan(200);
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.error.code).toBe('VELORA_LOADER_TIMEOUT');
      expect(prepared.error.status).toBe(408);
    }
  });

  test('V03: ctx.signal actually aborts on timeout and on client disconnect with cleanup', async () => {
    const observed: { aborted: boolean; reason: unknown; cleared: boolean } = {
      aborted: false,
      reason: undefined,
      cleared: false,
    };
    const timedOutRoute = {
      ...home,
      config: { ...home.config, loaderTimeoutMs: 20 },
      loader: ({ signal }: { signal: AbortSignal }) => new Promise<unknown>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('loader finished late')), 500);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          observed.aborted = signal.aborted;
          observed.reason = signal.reason;
          observed.cleared = true;
          reject(new Error('aborted by signal'));
        }, { once: true });
      }),
    };
    const timeout = await prepareSsr(new Request('http://127.0.0.1/timeout'), timedOutRoute, {
      config,
      principal: null,
    });
    expect(timeout.ok).toBe(false);
    if (!timeout.ok) {
      expect(timeout.error.code).toBe('VELORA_LOADER_TIMEOUT');
      expect(timeout.error.status).toBe(408);
    }
    expect(observed).toEqual({
      aborted: true,
      reason: 'velora-loader-timeout',
      cleared: true,
    });

    const disconnectSignal: { aborted: boolean; reason: unknown } = { aborted: false, reason: undefined };
    const controller = new AbortController();
    const disconnectRoute = {
      ...home,
      config: { ...home.config, loaderTimeoutMs: 1_000 },
      loader: ({ signal }: { signal: AbortSignal }) => new Promise<unknown>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          disconnectSignal.aborted = signal.aborted;
          disconnectSignal.reason = signal.reason;
          reject(new DOMException('aborted', 'AbortError'));
        }, { once: true });
      }),
    };
    const pending = prepareSsr(
      new Request('http://127.0.0.1/disconnect', { signal: controller.signal }),
      disconnectRoute,
      { config, principal: null },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort('client-gone');
    const disconnected = await pending;
    expect(disconnected.ok).toBe(false);
    if (!disconnected.ok) expect(disconnected.error.status).toBe(408);
    expect(disconnectSignal.aborted).toBe(true);
    expect(disconnectSignal.reason).toBe('client-gone');
  });

  test('streaming consumer cancel() and pre-aborted request.signal terminate cleanly', async () => {
    const renderer = createReactRenderer();
    const prepared = await prepareSsr(new Request('http://127.0.0.1/home'), home, { config, principal: null });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const stream = renderer.render(new Request('http://127.0.0.1/home'), prepared.context);
    const reader = stream.getReader();
    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    await reader.cancel('client-disconnected');

    const abortedController = new AbortController();
    abortedController.abort('already-gone');
    const abortedStream = renderer.render(
      new Request('http://127.0.0.1/home', { signal: abortedController.signal }),
      prepared.context,
    );
    const abortedReader = abortedStream.getReader();
    const result = await abortedReader.read();
    expect(result.done).toBe(true);
  });

  test('resolveClientAssets selects route-specific entryKey and collects transitive import CSS', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'velora-manifest-test-'));
    try {
      mkdirSync(join(tempDir, 'dist/client/.vite'), { recursive: true });
      writeFileSync(
        join(tempDir, 'dist/client/.vite/manifest.json'),
        JSON.stringify({
          'app/client/default.tsx': { file: 'assets/default.js', isEntry: true, css: ['assets/default.css'] },
          'app/client/dashboard.tsx': {
            file: 'assets/dashboard.js',
            isEntry: true,
            css: ['assets/dashboard.css'],
            imports: ['_shared.js'],
          },
          '_shared.js': { file: 'assets/shared.js', css: ['assets/shared.css'] },
        }),
      );
      const tempConfig = loadConfig({
        name: '@doct-velora/renderer-react-manifest-test',
        rootDir: tempDir,
        routeGlob: 'none',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const assets = resolveClientAssets({
        config: tempConfig,
        rootDir: tempDir,
        hydration: true,
        entryKey: 'app/client/dashboard.tsx',
      });
      expect(assets.scripts).toEqual(['/assets/dashboard.js']);
      expect(assets.styles).toEqual(['/assets/dashboard.css', '/assets/shared.css']);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('serializePayload returns valid JSON null for undefined, function and symbol, and preserves throw for cycles', () => {
    expect(serializePayload(undefined)).toBe('null');
    expect(serializePayload(() => 1)).toBe('null');
    expect(serializePayload(Symbol('x'))).toBe('null');
    expect(JSON.parse(serializePayload(undefined))).toBeNull();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => serializePayload(cyclic)).toThrow();
  });

  test('shellCache distinguishes ctx.config and manifestPath for identical route objects', async () => {
    const tempDirs = [mkdtempSync(join(tmpdir(), 'velora-shell-a-')), mkdtempSync(join(tmpdir(), 'velora-shell-b-'))];
    try {
      const scripts = ['assets/first.js', 'assets/second.js'];
      tempDirs.forEach((dir, index) => {
        mkdirSync(join(dir, 'dist/client/.vite'), { recursive: true });
        writeFileSync(
          join(dir, 'dist/client/.vite/manifest.json'),
          JSON.stringify({ 'app/client/entry.tsx': { file: scripts[index], isEntry: true } }),
        );
      });
      const configs = tempDirs.map((rootDir) => loadConfig({
        name: '@doct-velora/renderer-react-test',
        rootDir,
        routeGlob: 'none',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
      }));
      const hydratedRoute: RegisteredRoute = {
        ...interactive,
        config: { ...interactive.config, hydration: true },
      };
      const ctxA = { config: configs[0]!, route: hydratedRoute, data: {}, principal: null };
      const ctxB = { config: configs[1]!, route: hydratedRoute, data: {}, principal: null };
      const rendererA = createReactRenderer();
      const rendererB = createReactRenderer({ manifestPath: '.vite/manifest.json' });

      const render = async (renderer: ReturnType<typeof createReactRenderer>, ctx: typeof ctxA) => {
        let output = '';
        for await (const chunk of renderer.render(new Request('http://127.0.0.1/interactive'), ctx)) {
          output += new TextDecoder().decode(chunk);
        }
        return output;
      };

      const first = await render(rendererA, ctxA);
      const second = await render(rendererB, ctxB);
      const repeat = await render(rendererA, ctxA);
      expect(first).toContain('/assets/first.js');
      expect(second).toContain('/assets/second.js');
      expect(repeat).toBe(first);
    } finally {
      for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    }
  });
});
