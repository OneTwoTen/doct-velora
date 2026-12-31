import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { Elysia } from '../packages/transport-elysia/node_modules/elysia';
import {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  buildClientRouteManifest,
  createRouteRegistry,
  type RouteModule,
} from '../packages/core/src/index';
import { veloraPlugin } from '../packages/transport-elysia/src/index';

interface CheckResult {
  readonly id: string;
  readonly pass: boolean;
  readonly detail?: string;
}

const rootDir = resolve(import.meta.dir, '..');
const tempRoot = mkdtempSync(join(tmpdir(), 'velora-gate-g-e2e-'));
const clientOutDir = join(tempRoot, 'dist/client');
mkdirSync(join(clientOutDir, '.vite'), { recursive: true });
mkdirSync(join(clientOutDir, 'assets'), { recursive: true });

const sharedAppSrc = `
import React from ${JSON.stringify(resolve(rootDir, 'packages/renderer-react/node_modules/react'))};
import { Link, useRouter } from ${JSON.stringify(resolve(rootDir, 'packages/renderer-react/src/router.tsx'))};

export function App() {
  const router = useRouter();
  React.useEffect(() => {
    window.__hydrated = true;
  }, []);
  const data = (router.data || {});
  return React.createElement('div', { id: 'app-shell' },
    React.createElement('nav', { style: { position: 'sticky', top: 0, background: '#fff' } },
      React.createElement(Link, { href: '/', id: 'link-home' }, 'Home'),
      ' | ',
      React.createElement(Link, { href: '/users/42', id: 'link-user' }, 'User 42'),
      ' | ',
      React.createElement(Link, { href: '/users/42#bio', id: 'link-user-bio' }, 'User 42 Bio'),
      ' | ',
      React.createElement(Link, { href: '/slow', id: 'link-slow' }, 'Slow'),
      ' | ',
      React.createElement(Link, { href: '/fast', id: 'link-fast' }, 'Fast'),
      ' | ',
      React.createElement(Link, { href: '/static', id: 'link-static' }, 'Static'),
      ' | ',
      React.createElement(Link, { href: '/secret', id: 'link-secret' }, 'Secret'),
      ' | ',
      React.createElement(Link, { href: '/boom', id: 'link-boom' }, 'Boom'),
    ),
    React.createElement('h1', { id: 'page-title' }, router.error ? 'ERROR:' + router.error.code : String(data.title || router.pathname)),
    React.createElement('p', { id: 'page-path' }, router.pathname),
    React.createElement('p', { id: 'page-status' }, router.isPending ? 'pending' : 'idle'),
    React.createElement('p', { id: 'page-error' }, router.error ? String(router.error.status) + ':' + router.error.message : ''),
    React.createElement('div', { style: { height: '1400px' } }, 'spacer'),
    React.createElement('section', { id: 'bio' }, 'Bio section'),
  );
}
`;

const sharedAppPath = join(tempRoot, 'app.ts');
writeFileSync(sharedAppPath, sharedAppSrc);

// Client entrypoint bundled with Bun.build using the real @doct-velora/renderer-react/router.
const clientEntrySrc = `
import React from ${JSON.stringify(resolve(rootDir, 'packages/renderer-react/node_modules/react'))};
import { hydrateRoot } from ${JSON.stringify(resolve(rootDir, 'packages/renderer-react/node_modules/react-dom/client'))};
import { RouterController, RouterProvider } from ${JSON.stringify(resolve(rootDir, 'packages/renderer-react/src/router.tsx'))};
import { App } from './app.ts';

const routes = JSON.parse(document.getElementById('velora-routes')?.textContent || '[]');
const initialData = JSON.parse(document.getElementById('velora-data')?.textContent || 'null');
const initialSeo = {
  title: document.title,
  description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
  canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '',
};

const controller = new RouterController({
  routes,
  initialState: {
    routeKey: null,
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    params: {},
    data: initialData,
    seo: initialSeo,
    isPending: false,
    error: null,
  },
  loadChunk: async (routeKey) => {
    if (window.__failChunkFor === routeKey) {
      window.__failChunkFor = null;
      throw new Error('Failed to fetch dynamically imported module /stale-chunk.js');
    }
    return null;
  },
});

const rootEl = document.getElementById('velora-root');
if (rootEl) {
  hydrateRoot(rootEl, React.createElement(RouterProvider, { controller, children: React.createElement(App) }));
}
`;

const clientSrcPath = join(tempRoot, 'client-entry.ts');
writeFileSync(clientSrcPath, clientEntrySrc);

const buildRes = await Bun.build({
  entrypoints: [clientSrcPath],
  outdir: join(clientOutDir, 'assets'),
  target: 'browser',
  format: 'esm',
  naming: 'entry.js',
  minify: true,
});
if (!buildRes.success) {
  throw new Error(`Client E2E build failed: ${buildRes.logs.map((l) => l.message).join('; ')}`);
}

writeFileSync(
  join(clientOutDir, '.vite/manifest.json'),
  JSON.stringify({ 'app/client/entry.tsx': { file: 'assets/entry.js', isEntry: true, css: [] } }),
);

const { App: SharedApp } = await import(sharedAppPath);
const ReactServer = await import(resolve(rootDir, 'packages/renderer-react/node_modules/react'));
const { RouterController: ServerRouterController, RouterProvider: ServerRouterProvider } = await import(
  resolve(rootDir, 'packages/renderer-react/src/router.tsx')
);

const config = {
  name: 'gate-g-e2e-app',
  rootDir: tempRoot,
  loaderTimeoutMs: 5000,
  build: DEFAULT_BUILD_CONFIG,
  cli: DEFAULT_CLI_CONFIG,
};

let routeManifestRef: ReturnType<typeof buildClientRouteManifest> = [];

function makeRoutes(): RouteModule[] {
  const mkPage = (pathname: string, seo: { title: string; description: string; canonical: string }) =>
    (data: unknown) => {
      const controller = new ServerRouterController({
        routes: routeManifestRef,
        initialState: {
          routeKey: `GET:${pathname}`,
          pathname,
          search: '',
          hash: '',
          params: {},
          data,
          seo,
          isPending: false,
          error: null,
        },
      });
      return ReactServer.createElement(ServerRouterProvider, {
        controller,
        children: ReactServer.createElement(SharedApp),
      });
    };

  const homeSeo = { title: 'Home', description: 'Home desc', canonical: '/' };
  const userSeo = { title: 'User 42', description: 'User desc', canonical: '/users/42' };
  const slowSeo = { title: 'Slow', description: 'Slow desc', canonical: '/slow' };
  const fastSeo = { title: 'Fast', description: 'Fast desc', canonical: '/fast' };
  const secretSeo = { title: 'Secret', description: 'Protected', canonical: '/secret' };
  const boomSeo = { title: 'Boom', description: 'Error route', canonical: '/boom' };

  return [
    {
      config: { path: '/', hydration: true, seo: homeSeo },
      metadata: { policy: 'public' },
      loader: () => ({ title: 'Home Page' }),
      Page: mkPage('/', homeSeo),
    },
    {
      config: { path: '/users/:id', hydration: true, seo: userSeo },
      metadata: { policy: 'public' },
      loader: ({ params }) => ({ title: `User ${params.id}` }),
      Page: mkPage('/users/42', userSeo),
    },
    {
      config: { path: '/slow', hydration: true, seo: slowSeo },
      metadata: { policy: 'public' },
      loader: async ({ signal }) => {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 350);
          signal.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
        return { title: 'Slow Page' };
      },
      Page: mkPage('/slow', slowSeo),
    },
    {
      config: { path: '/fast', hydration: true, seo: fastSeo },
      metadata: { policy: 'public' },
      loader: () => ({ title: 'Fast Page' }),
      Page: mkPage('/fast', fastSeo),
    },
    {
      config: { path: '/static', hydration: false, seo: { title: 'Static', description: 'Zero JS', canonical: '/static' } },
      metadata: { policy: 'public' },
      loader: () => ({ title: 'Static Zero JS' }),
      Page: () => 'Static Zero JS',
    },
    {
      config: { path: '/secret', hydration: true, seo: secretSeo },
      metadata: { policy: 'authenticated' },
      loader: () => ({ title: 'Secret Data' }),
      Page: mkPage('/secret', secretSeo),
    },
    {
      config: { path: '/boom', hydration: true, seo: boomSeo },
      metadata: { policy: 'public' },
      loader: () => {
        throw new Error('internal boom');
      },
      Page: mkPage('/boom', boomSeo),
    },
  ];
}

// Serve client bundle + routes JSON script + veloraPlugin routes.
const baseRegistry = createRouteRegistry({ ...config, routes: makeRoutes() });
const manifest = buildClientRouteManifest(baseRegistry);
routeManifestRef = manifest;
const manifestJson = JSON.stringify(manifest);

const app = new Elysia()
  .get('/assets/entry.js', () => new Response(Bun.file(join(clientOutDir, 'assets/entry.js')), {
    headers: { 'content-type': 'text/javascript; charset=utf-8' },
  }))
  .use(veloraPlugin({ routes: baseRegistry.routes, config }));

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const response = await app.handle(request);
    const ct = response.headers.get('content-type') ?? '';
    const pathname = new URL(request.url).pathname;
    if (!ct.includes('text/html') || pathname === '/static') return response;
    const html = await response.text();
    const injected = html.replace(
      '<script type="module"',
      `<script type="application/json" id="velora-routes">${manifestJson}</script><script type="module"`,
    );
    return new Response(injected, {
      status: response.status,
      headers: response.headers,
    });
  },
});
const baseUrl = `http://127.0.0.1:${server.port}`;
const checks: CheckResult[] = [];
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#page-title');

  // Mark window to detect full reloads vs soft navigation.
  await page.evaluate(() => {
    (window as unknown as { __marker?: string }).__marker = 'alive';
  });

  // RTR-E01 & RTR-E02: soft nav preserves window marker and updates SEO tags
  await page.click('#link-user');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'User 42');
  const e01 = await page.evaluate(() => ({
    marker: (window as unknown as { __marker?: string }).__marker,
    path: window.location.pathname,
    title: document.title,
    desc: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
  }));
  checks.push({ id: 'RTR-E01', pass: e01.marker === 'alive' && e01.path === '/users/42', detail: JSON.stringify(e01) });
  checks.push({
    id: 'RTR-E02',
    pass: e01.title === 'User 42' && e01.desc === 'User desc' && e01.canonical === '/users/42',
    detail: JSON.stringify(e01),
  });

  // RTR-E03: hard reload on dynamic route /users/42
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#page-title');
  checks.push({
    id: 'RTR-E03',
    pass: (await page.textContent('#page-title')) === 'User 42' && pageErrors.length === 0,
    detail: `title=${await page.textContent('#page-title')} pageErrors=${pageErrors.length}`,
  });

  // RTR-E04: scroll restoration on Back/Forward
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.click('#link-fast');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Fast Page');
  const scrollOnFast = await page.evaluate(() => window.scrollY);
  await page.goBack();
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Home Page');
  const scrollBackHome = await page.evaluate(() => window.scrollY);
  checks.push({
    id: 'RTR-E04',
    pass: scrollOnFast === 0 && Math.abs(scrollBackHome - 500) <= 20,
    detail: `fast=${scrollOnFast} backHome=${scrollBackHome}`,
  });

  // RTR-E05: #anchor navigation scrolls to target element
  await page.click('#link-user-bio');
  await page.waitForFunction(() => window.location.hash === '#bio');
  const bioScroll = await page.evaluate(() => window.scrollY);
  checks.push({ id: 'RTR-E05', pass: bioScroll > 100, detail: `bioScroll=${bioScroll}` });

  // RTR-E06: Ctrl/Cmd+Click opens new tab without navigating current tab
  // macOS `Control` modifier timed out in Playwright; `ControlOrMeta` selects Meta on macOS.
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  const [newPage] = await Promise.all([
    context.waitForEvent('page'),
    page.click('#link-fast', { modifiers: ['ControlOrMeta'] }),
  ]);
  await newPage.waitForLoadState('domcontentloaded');
  checks.push({
    id: 'RTR-E06',
    pass: newPage.url().endsWith('/fast') && page.url().endsWith('/'),
    detail: `new=${newPage.url()} current=${page.url()}`,
  });
  await newPage.close();

  // RTR-E08: rapid clicks /slow -> /fast settle on /fast
  await page.evaluate(() => {
    (window as unknown as { __marker?: string }).__marker = 'alive';
  });
  await page.click('#link-slow');
  await page.waitForTimeout(20);
  await page.click('#link-fast');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Fast Page');
  await page.waitForTimeout(450);
  const e08Title = await page.textContent('#page-title');
  checks.push({ id: 'RTR-E08', pass: e08Title === 'Fast Page', detail: `finalTitle=${e08Title}` });

  // RTR-E09: stale chunk error falls back to hard reload
  await page.evaluate(() => {
    (window as unknown as { __marker?: string; __failChunkFor?: string }).__marker = 'alive';
    (window as unknown as { __failChunkFor?: string }).__failChunkFor = 'GET:/users/:id';
  });
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.click('#link-user'),
  ]);
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'User 42');
  await page.waitForFunction(() => (window as unknown as { __hydrated?: boolean }).__hydrated === true);
  const e09Marker = await page.evaluate(() => (window as unknown as { __marker?: string }).__marker);
  checks.push({ id: 'RTR-E09', pass: e09Marker === undefined, detail: `markerAfterFallback=${String(e09Marker)}` });

  // RTR-E10: 500 error shows structured error state without hanging
  await page.click('#link-boom');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent?.startsWith('ERROR:'), undefined, { timeout: 5000 }).catch(async () => {
    const info = await page.evaluate(() => ({
      url: window.location.href,
      bodyText: document.body.innerText.slice(0, 300),
    }));
    console.error('RTR-E10 DEBUG:', { ...info, consoleErrors, pageErrors });
  });
  const e10Text = await page.evaluate(() => document.getElementById('page-error')?.textContent ?? '');
  checks.push({ id: 'RTR-E10', pass: e10Text.startsWith('500:'), detail: `error=${e10Text}` });

  // RTR-E11: 401 session expired / protected route shows VELORA_POLICY_DENIED
  await page.click('#link-secret');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'ERROR:VELORA_POLICY_DENIED');
  const e11Text = await page.textContent('#page-error');
  checks.push({ id: 'RTR-E11', pass: (e11Text ?? '').startsWith('401:'), detail: `error=${e11Text}` });

  // RTR-E12: keyboard Enter activation performs soft navigation
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    (window as unknown as { __marker?: string }).__marker = 'alive';
  });
  await page.focus('#link-fast');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Fast Page');
  const e12Marker = await page.evaluate(() => (window as unknown as { __marker?: string }).__marker);
  checks.push({ id: 'RTR-E12', pass: e12Marker === 'alive', detail: `marker=${String(e12Marker)}` });

  // RTR-E07: clicking link to hydration:false (/static) triggers full reload and 0 <script> tags
  await page.evaluate(() => {
    (window as unknown as { __marker?: string }).__marker = 'alive';
  });
  await page.click('#link-static');
  await page.waitForURL(`${baseUrl}/static`);
  const e07 = await page.evaluate(() => ({
    marker: (window as unknown as { __marker?: string }).__marker,
    scriptCount: document.querySelectorAll('script').length,
    body: document.body.textContent,
  }));
  checks.push({
    id: 'RTR-E07',
    pass: e07.marker === undefined && e07.scriptCount === 0 && (e07.body ?? '').includes('Static Zero JS'),
    detail: JSON.stringify(e07),
  });

  const outDir = resolve(rootDir, 'docs/research/gate-g/raw');
  mkdirSync(outDir, { recursive: true });
  const report = {
    schemaVersion: 1,
    suite: 'gate-g-client-router-e2e',
    timestamp: new Date().toISOString(),
    runtime: { bun: Bun.version, browser: 'playwright-chromium-v1260' },
    total: checks.length,
    passed: checks.filter((c) => c.pass).length,
    failed: checks.filter((c) => !c.pass).length,
    consoleErrors,
    pageErrors,
    checks,
  };
  writeFileSync(join(outDir, 'router-e2e.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));

  if (report.failed > 0 || pageErrors.length > 0) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.stop(true);
  rmSync(tempRoot, { recursive: true, force: true });
}
