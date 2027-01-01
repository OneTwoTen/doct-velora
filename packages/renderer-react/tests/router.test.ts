import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  buildClientRouteManifest,
  createRouteRegistry,
  type ClientRouteEntry,
  type RouteModule,
  type SeoMetadata,
} from '@doct-velora/core';
import { serializePayload } from '../src/csr-shell';
import { Link, RouterProvider } from '../src/router';
import {
  RouterController,
  compileRouteMatcher,
  normalizePathname,
  sanitizeRedirectUrl,
  shouldInterceptLinkClick,
  type RouterEnvironment,
  type RouterState,
} from '../src/router-core';

const baseRoutes: readonly ClientRouteEntry[] = [
  { key: 'GET:/', path: '/', method: 'GET', hydration: true },
  { key: 'GET:/about', path: '/about', method: 'GET', hydration: false },
  { key: 'GET:/users/:id', path: '/users/:id', method: 'GET', hydration: true },
  { key: 'GET:/users/new', path: '/users/new', method: 'GET', hydration: true },
  { key: 'GET:/orgs/:orgId/items/:itemId', path: '/orgs/:orgId/items/:itemId', method: 'GET', hydration: true },
  { key: 'GET:/docs/*', path: '/docs/*', method: 'GET', hydration: true },
  { key: 'GET:/slow', path: '/slow', method: 'GET', hydration: true },
  { key: 'GET:/fast', path: '/fast', method: 'GET', hydration: true },
  { key: 'GET:/protected', path: '/protected', method: 'GET', hydration: true },
  { key: 'GET:/redir', path: '/redir', method: 'GET', hydration: true },
];

const seo = (title: string, canonical: string): SeoMetadata => ({
  title,
  description: `${title} description`,
  canonical,
});

function createMockEnv(origin = 'http://localhost:3000') {
  const pushed: string[] = [];
  const replaced: string[] = [];
  const hardNavigated: string[] = [];
  const scrolledTo: number[] = [];
  const scrolledHash: string[] = [];
  const seoUpdates: SeoMetadata[] = [];
  let scrollY = 0;

  const env: RouterEnvironment = {
    origin,
    getScrollY: () => scrollY,
    scrollTo: (y) => {
      scrollY = y;
      scrolledTo.push(y);
    },
    scrollToHash: (hash) => {
      scrolledHash.push(hash);
    },
    pushState: (_state, url) => {
      pushed.push(url);
    },
    replaceState: (_state, url) => {
      replaced.push(url);
    },
    hardNavigate: (url) => {
      hardNavigated.push(url);
    },
    updateSeo: (s) => {
      seoUpdates.push(s);
    },
  };

  return {
    env,
    pushed,
    replaced,
    hardNavigated,
    scrolledTo,
    scrolledHash,
    seoUpdates,
    setScrollY: (y: number) => {
      scrollY = y;
    },
  };
}

function initialState(pathname = '/'): RouterState {
  return {
    routeKey: `GET:${pathname}`,
    pathname,
    search: '',
    hash: '',
    params: {},
    data: { initial: true },
    seo: seo('Home', '/'),
    isPending: false,
    error: null,
  };
}

const plainClick = {
  button: 0,
  defaultPrevented: false,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};

describe('Gate G — Route Matcher & URL Parser (RTR-U01..U11)', () => {
  const matcher = compileRouteMatcher(baseRoutes);

  test('RTR-U01: static route exact match and no child leak', () => {
    expect(matcher('/')?.route.key).toBe('GET:/');
    expect(matcher('/about')?.route.key).toBe('GET:/about');
    expect(matcher('/about/team')).toBeNull();
  });

  test('RTR-U02: single dynamic param extraction', () => {
    const match = matcher('/users/42');
    expect(match?.route.key).toBe('GET:/users/:id');
    expect(match?.params).toEqual({ id: '42' });
  });

  test('RTR-U03: multiple dynamic params', () => {
    const match = matcher('/orgs/acme/items/99');
    expect(match?.route.key).toBe('GET:/orgs/:orgId/items/:itemId');
    expect(match?.params).toEqual({ orgId: 'acme', itemId: '99' });
  });

  test('RTR-U04: static route outranks dynamic param regardless of registration order', () => {
    const match = matcher('/users/new');
    expect(match?.route.key).toBe('GET:/users/new');
    expect(match?.params).toEqual({});
  });

  test('RTR-U05: trailing slash normalization', () => {
    expect(normalizePathname('/about/')).toBe('/about');
    expect(normalizePathname('/')).toBe('/');
    expect(matcher('/about/')?.route.key).toBe('GET:/about');
  });

  test('RTR-U06: duplicate slashes collapsed consistently', () => {
    expect(normalizePathname('//about')).toBe('/about');
    expect(matcher('/users//123')?.params).toEqual({ id: '123' });
  });

  test('RTR-U07: Unicode decoding and malformed percent-encoding safety', () => {
    expect(matcher('/users/nguy%C3%AAn')?.params).toEqual({ id: 'nguyên' });
    expect(() => matcher('/users/%E0%A4%A')).not.toThrow();
    expect(matcher('/users/%E0%A4%A')?.params).toEqual({ id: '%E0%A4%A' });
  });

  test('RTR-U08: query string and hash ignored during path match', () => {
    const match = matcher('/users/42?tab=posts#bio');
    expect(match?.route.key).toBe('GET:/users/:id');
    expect(match?.params).toEqual({ id: '42' });
  });

  test('RTR-U09: unknown path returns null without prefix collision', () => {
    expect(matcher('/about-us')).toBeNull();
    expect(matcher('/missing')).toBeNull();
  });

  test('RTR-U10: wildcard catch-all extracts remainder param', () => {
    const match = matcher('/docs/a/b/c');
    expect(match?.route.key).toBe('GET:/docs/*');
    expect(match?.params).toEqual({ '*': 'a/b/c' });
  });

  test('RTR-U11: duplicate param names rejected by RouteRegistry with VELORA_ROUTE_INVALID', () => {
    const badRoute: RouteModule = {
      config: {
        path: '/users/:id/:id',
        hydration: true,
        seo: seo('Bad', '/users'),
      },
      metadata: { policy: 'public' },
      loader: () => ({}),
      Page: () => null,
    };
    const registry = createRouteRegistry({
      name: 'router-test-app',
      rootDir: process.cwd(),
      loaderTimeoutMs: 5000,
      build: DEFAULT_BUILD_CONFIG,
      cli: DEFAULT_CLI_CONFIG,
      routes: [badRoute],
    });
    expect(registry.diagnostics.some((d) => d.code === 'VELORA_ROUTE_INVALID')).toBe(true);
    expect(registry.routes.length).toBe(0);

    const goodRoute: RouteModule = {
      config: { path: '/ok', hydration: true, seo: seo('OK', '/ok') },
      metadata: { policy: 'public' },
      loader: () => ({ secret: 'should-not-appear' }),
      Page: () => null,
    };
    const goodRegistry = createRouteRegistry({
      name: 'router-test-app',
      rootDir: process.cwd(),
      loaderTimeoutMs: 5000,
      build: DEFAULT_BUILD_CONFIG,
      cli: DEFAULT_CLI_CONFIG,
      routes: [goodRoute],
    });
    const manifest = buildClientRouteManifest(goodRegistry);
    expect(manifest).toEqual([{ key: 'GET:/ok', path: '/ok', method: 'GET', hydration: true }]);
    expect('loader' in manifest[0]!).toBe(false);
    expect('Page' in manifest[0]!).toBe(false);
  });
});

describe('Gate G — <Link> Click Interception Rules (RTR-L01..L10)', () => {
  const matcher = compileRouteMatcher(baseRoutes);
  const opts = {
    currentOrigin: 'http://localhost:3000',
    currentPathname: '/',
    currentSearch: '',
    matcher,
  };

  test('RTR-L01: plain left click to hydrated route is intercepted', () => {
    expect(shouldInterceptLinkClick(plainClick, '/users/42', opts)).toBe(true);
  });

  test('RTR-L02: non-left click ignored', () => {
    expect(shouldInterceptLinkClick({ ...plainClick, button: 1 }, '/users/42', opts)).toBe(false);
    expect(shouldInterceptLinkClick({ ...plainClick, button: 2 }, '/users/42', opts)).toBe(false);
  });

  test('RTR-L03: modifier keys ignored', () => {
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
      expect(shouldInterceptLinkClick({ ...plainClick, [key]: true }, '/users/42', opts)).toBe(false);
    }
  });

  test('RTR-L04: defaultPrevented ignored', () => {
    expect(shouldInterceptLinkClick({ ...plainClick, defaultPrevented: true }, '/users/42', opts)).toBe(false);
  });

  test('RTR-L05: target=_blank and download ignored', () => {
    expect(shouldInterceptLinkClick(plainClick, '/users/42', { ...opts, target: '_blank' })).toBe(false);
    expect(shouldInterceptLinkClick(plainClick, '/users/42', { ...opts, download: true })).toBe(false);
  });

  test('RTR-L06: cross-origin, mailto, tel ignored', () => {
    expect(shouldInterceptLinkClick(plainClick, 'https://example.com/users/42', opts)).toBe(false);
    expect(shouldInterceptLinkClick(plainClick, 'mailto:a@b.com', opts)).toBe(false);
    expect(shouldInterceptLinkClick(plainClick, 'tel:+123456', opts)).toBe(false);
  });

  test('RTR-L07: hash-only change on same path and search ignored', () => {
    expect(shouldInterceptLinkClick(plainClick, '/#section', opts)).toBe(false);
  });

  test('RTR-L08: link to hydration:false route is NOT intercepted (zero-JS full reload)', () => {
    expect(shouldInterceptLinkClick(plainClick, '/about', opts)).toBe(false);
  });

  test('RTR-L09: link to unknown route (404) is NOT intercepted', () => {
    expect(shouldInterceptLinkClick(plainClick, '/does-not-exist', opts)).toBe(false);
  });

  test('RTR-L11: active <Link> renders aria-current="page" and inactive omits it', () => {
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/users/42'),
      env: createMockEnv().env,
    });
    const html = renderToStaticMarkup(
      createElement(RouterProvider, {
        controller,
        children: createElement(
          'nav',
          null,
          createElement(Link, { href: '/users/42' }, 'Active'),
          createElement(Link, { href: '/fast' }, 'Inactive'),
        ),
      }),
    );
    expect(html).toContain('<a href="/users/42" aria-current="page">Active</a>');
    expect(html).toContain('<a href="/fast">Inactive</a>');
  });
});

describe('Gate G — Navigation State, Race Safety & History (RTR-N01..N08)', () => {
  test('RTR-N01 & RTR-N05: concurrent fetchData + loadChunk updates state and SEO', async () => {
    const mock = createMockEnv();
    const events: string[] = [];
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async (url) => {
        events.push(`data:start:${url}`);
        await Bun.sleep(10);
        events.push(`data:end:${url}`);
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            routeKey: 'GET:/users/:id',
            status: 200,
            data: { user: 'alice' },
            seo: seo('User 42', '/users/42'),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
      loadChunk: async (key) => {
        events.push(`chunk:start:${key}`);
        await Bun.sleep(10);
        events.push(`chunk:end:${key}`);
      },
    });

    await controller.navigate('/users/42');
    expect(events[0]).toBe('data:start:/users/42');
    expect(events[1]).toBe('chunk:start:GET:/users/:id');
    expect(controller.getState().pathname).toBe('/users/42');
    expect(controller.getState().params).toEqual({ id: '42' });
    expect(controller.getState().data).toEqual({ user: 'alice' });
    expect(controller.getState().isPending).toBe(false);
    expect(mock.pushed).toEqual(['/users/42']);
    expect(mock.seoUpdates).toEqual([seo('User 42', '/users/42')]);
  });

  test('RTR-N02 & RTR-N03: abort previous request and discard late response via latestNavId', async () => {
    const mock = createMockEnv();
    let slowAborted = false;
    let resolveSlow!: (res: Response) => void;

    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: (url, signal) => {
        if (url === '/slow') {
          signal.addEventListener('abort', () => {
            slowAborted = true;
          });
          return new Promise<Response>((resolve) => {
            resolveSlow = resolve;
          });
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              routeKey: 'GET:/fast',
              status: 200,
              data: { view: 'fast' },
              seo: seo('Fast', '/fast'),
            }),
            { status: 200 },
          ),
        );
      },
    });

    const slowPromise = controller.navigate('/slow');
    const fastPromise = controller.navigate('/fast');
    await fastPromise;
    expect(slowAborted).toBe(true);
    expect(controller.getState().pathname).toBe('/fast');

    // Simulate slow server ignoring abort and resolving late
    resolveSlow(
      new Response(
        JSON.stringify({
          schemaVersion: 1,
          routeKey: 'GET:/slow',
          status: 200,
          data: { view: 'slow' },
          seo: seo('Slow', '/slow'),
        }),
        { status: 200 },
      ),
    );
    await slowPromise;
    expect(controller.getState().pathname).toBe('/fast');
    expect(controller.getState().data).toEqual({ view: 'fast' });
  });

  test('RTR-N04 & RTR-L10: duplicate current URL is noop; replace uses replaceState', async () => {
    const mock = createMockEnv();
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            routeKey: 'GET:/fast',
            status: 200,
            data: {},
            seo: seo('Fast', '/fast'),
          }),
          { status: 200 },
        ),
    });
    await controller.navigate('/');
    expect(mock.pushed.length).toBe(0);

    await controller.navigate('/fast', { replace: true });
    expect(mock.pushed.length).toBe(0);
    expect(mock.replaced).toEqual(['/fast']);
  });

  test('RTR-N06: stale chunk error falls back to hardNavigate', async () => {
    const mock = createMockEnv();
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async () => new Response('{}', { status: 200 }),
      loadChunk: async () => {
        throw new Error('Failed to fetch dynamically imported module /chunk-old.js');
      },
    });
    await controller.navigate('/fast');
    expect(mock.hardNavigated).toEqual(['/fast']);
  });

  test('RTR-N07: popstate restores saved scrollY', async () => {
    const mock = createMockEnv();
    mock.setScrollY(500);
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async (url) =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            routeKey: url === '/' ? 'GET:/' : 'GET:/fast',
            status: 200,
            data: { url },
            seo: seo(url, url),
          }),
          { status: 200 },
        ),
    });

    await controller.navigate('/fast');
    expect(mock.scrolledTo).toContain(0);

    await controller.handlePopState('/');
    expect(controller.getState().pathname).toBe('/');
    expect(mock.scrolledTo.at(-1)).toBe(500);
  });

  test('RTR-N08: internal redirect follows soft nav and caps infinite loops', async () => {
    const mock = createMockEnv();
    let count = 0;
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async (url) => {
        count += 1;
        if (url === '/redir') {
          return new Response(
            JSON.stringify({
              schemaVersion: 1,
              routeKey: 'GET:/redir',
              status: 200,
              data: null,
              seo: seo('Redir', '/redir'),
              redirect: '/fast',
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            routeKey: 'GET:/fast',
            status: 200,
            data: { landed: true },
            seo: seo('Fast', '/fast'),
          }),
          { status: 200 },
        );
      },
    });

    await controller.navigate('/redir');
    expect(controller.getState().pathname).toBe('/fast');
    expect(count).toBe(2);

    // Infinite redirect loop falls back to hardNavigate
    const mockLoop = createMockEnv();
    const loopCtrl = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mockLoop.env,
      fetchData: async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            routeKey: 'GET:/redir',
            status: 200,
            data: null,
            seo: seo('Loop', '/redir'),
            redirect: '/redir',
          }),
          { status: 200 },
        ),
    });
    await loopCtrl.navigate('/redir');
    expect(mockLoop.hardNavigated).toEqual(['/redir']);
  });
});

describe('Gate G — Security & Negative Tests (RTR-S01..S03)', () => {
  test('RTR-S01: sanitizeRedirectUrl rejects unsafe schemes and cross-origin URLs', () => {
    expect(sanitizeRedirectUrl('//evil.com/phish', 'http://localhost:3000')).toBeNull();
    expect(sanitizeRedirectUrl('javascript:alert(1)', 'http://localhost:3000')).toBeNull();
    expect(sanitizeRedirectUrl('data:text/html,<script>1</script>', 'http://localhost:3000')).toBeNull();
    expect(sanitizeRedirectUrl('https://evil.com/x', 'http://localhost:3000')).toBeNull();
    expect(sanitizeRedirectUrl('/users/42?tab=1#top', 'http://localhost:3000')).toBe('/users/42?tab=1#top');
  });

  test('RTR-S02 & RTR-S03: serializePayload escapes script breakouts and Unicode line separators', () => {
    const raw = { html: '</script><script>window.__xss=1</script>', sep: '\u2028\u2029', amp: 'a&b' };
    const serialized = serializePayload(raw);
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(serialized).toContain('\\u0026');
    expect(serialized).toContain('\\u2028');
    expect(serialized).toContain('\\u2029');
    expect(JSON.parse(serialized)).toEqual(raw);

    const clean = { id: '42', title: 'Plain ASCII payload' };
    expect(serializePayload(clean)).toBe(JSON.stringify(clean));
  });

  test('scrollPositions cache is bounded to 200 entries (evicts oldest)', async () => {
    const mock = createMockEnv();
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/users/0'),
      env: mock.env,
      fetchData: async () => new Response(
        JSON.stringify({
          schemaVersion: 1,
          routeKey: 'GET:/users/:id',
          status: 200,
          data: {},
          seo: seo('User', '/users'),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    });

    for (let i = 1; i <= 205; i += 1) {
      mock.setScrollY(i * 10);
      await controller.navigate(`/users/${i}`);
    }

    // Oldest entry (/users/0) was evicted -> popstate restores 0
    await controller.handlePopState('/users/0');
    expect(mock.scrolledTo.at(-1)).toBe(0);

    // Recent entry (/users/204) is retained -> popstate restores its saved scrollY (2050)
    await controller.handlePopState('/users/204');
    expect(mock.scrolledTo.at(-1)).toBe(2050);
  });

  test('soft-nav envelope validation falls back to hardNavigate on malformed 200 JSON', async () => {
    const badPayloads: readonly unknown[] = [
      {},
      { schemaVersion: 2, status: 200, routeKey: 'GET:/fast', seo: seo('Fast', '/fast') },
      { schemaVersion: 1, status: 201, routeKey: 'GET:/fast', seo: seo('Fast', '/fast') },
      { schemaVersion: 1, status: 200, routeKey: 'GET:/slow', seo: seo('Fast', '/fast') },
      { schemaVersion: 1, status: 200, routeKey: 'GET:/fast', seo: null },
      { schemaVersion: 1, status: 200, routeKey: 'GET:/fast', seo: { title: 'Fast', description: 'd' } },
      { schemaVersion: 1, status: 200, routeKey: 'GET:/fast', seo: seo('Fast', '/fast'), redirect: 42 },
    ];

    for (const badPayload of badPayloads) {
      const mock = createMockEnv();
      const controller = new RouterController({
        routes: baseRoutes,
        initialState: initialState('/'),
        env: mock.env,
        fetchData: async () => new Response(JSON.stringify(badPayload), { status: 200 }),
      });
      await controller.navigate('/fast');
      expect(mock.hardNavigated).toEqual(['/fast']);
      expect(mock.pushed).toEqual([]);
      expect(controller.getState().pathname).toBe('/');
      expect(mock.seoUpdates).toEqual([]);
    }
  });

  test('soft-nav envelope validation preserves valid redirect and seo on slow response', async () => {
    const mock = createMockEnv();
    let fetchCount = 0;
    const controller = new RouterController({
      routes: baseRoutes,
      initialState: initialState('/'),
      env: mock.env,
      fetchData: async () => {
        fetchCount += 1;
        await Bun.sleep(5);
        return new Response(JSON.stringify({
          schemaVersion: 1,
          status: 200,
          routeKey: 'GET:/fast',
          data: { ok: true },
          seo: seo('Fast', '/fast'),
        }), { status: 200 });
      },
    });
    await controller.navigate('/fast');
    expect(fetchCount).toBe(1);
    expect(mock.hardNavigated).toEqual([]);
    expect(mock.pushed).toEqual(['/fast']);
    expect(mock.seoUpdates).toEqual([seo('Fast', '/fast')]);
    expect(controller.getState().pathname).toBe('/fast');
    expect(controller.getState().seo).toEqual(seo('Fast', '/fast'));
  });
});
