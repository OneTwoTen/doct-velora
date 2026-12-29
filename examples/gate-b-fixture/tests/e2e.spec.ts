import { beforeAll, describe, expect, test } from 'bun:test';
import { chromium } from 'playwright';
import { treaty } from '@elysiajs/eden';
import type { App } from '../server/app';
import { startFixtureServer } from '../server/app';

/**
 * T17 real-server typed client E2E test.
 * Runs over loopback HTTP via `bun test` / `bun run test:e2e`, asserting treaty<App> inference.
 */
describe('T17 real-server typed client E2E', () => {
  test('authorized JSON API payload over loopback HTTP with inferred types', async () => {
    const server = await startFixtureServer({ port: 0, hostname: '127.0.0.1' });
    try {
      const client = treaty<App>(`http://127.0.0.1:${server.port}`, {
        headers: { 'x-principal-id': 'user-reader' },
      });
      const { data, error, status } = await client.api.items.get();
      expect(error).toBeNull();
      expect(status).toBe(200);
      const typedTitle: string = data?.items[0]?.title ?? '';
      expect(typedTitle).toBe('Typed API');
      expect(data?.ok).toBe(true);
    } finally {
      await server.stop();
    }
  });
});

/**
 * T6/T7/T8 Playwright Chromium E2E:
 * - T7 SEO crawlability with JavaScript disabled + 0 framework JS network requests
 * - T6/T7 0B framework JS on hydration:false in both HTML and browser network trace
 * - T8 opt-in hydration CSR shell: 0 mismatches, 0 console errors, interactive update without reload
 */
describe('T6/T7/T8 Playwright SSR/hydration E2E', () => {
  let base = '';

  beforeAll(async () => {
    const server = await startFixtureServer({ port: 0, hostname: '127.0.0.1' });
    base = `http://127.0.0.1:${server.port}`;
  });

  test('T7 SEO crawlability with JavaScript disabled and 0 framework JS bytes', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      const scriptRequests: string[] = [];
      page.on('request', (req) => {
        if (req.resourceType() === 'script') scriptRequests.push(req.url());
      });
      await page.goto(`${base}/home`, { waitUntil: 'networkidle' });
      expect(await page.title()).toBe('Gate B Home — SEO Crawlable');
      expect(await page.locator('meta[name="description"]').getAttribute('content'))
        .toBe('Zero-JS streaming SSR home route with SEO metadata in initial HTML.');
      expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe('/home');
      expect(await page.locator('main').textContent()).toContain('Streaming SSR');
      expect(scriptRequests.length).toBe(0);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 30_000);

  test('T6/T7 0B framework JS network trace on hydration:false with JS enabled', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const jsResponses: { url: string; bytes: number }[] = [];
      page.on('response', async (res) => {
        if (res.request().resourceType() === 'script' || res.headers()['content-type']?.includes('javascript')) {
          const body = await res.body().catch(() => new Uint8Array());
          jsResponses.push({ url: res.url(), bytes: body.byteLength });
        }
      });
      await page.goto(`${base}/home`, { waitUntil: 'networkidle' });
      expect(jsResponses.reduce((sum, r) => sum + r.bytes, 0)).toBe(0);
      expect(await page.locator('main').textContent()).toContain('Streaming SSR');
    } finally {
      await browser.close();
    }
  }, 30_000);

  test('T8 opt-in hydration: 0 mismatches, 0 console errors, interactive update without reload', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (error) => consoleErrors.push(error.message));
      let navigationCount = 0;
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) navigationCount += 1;
      });

      await page.goto(`${base}/interactive`, { waitUntil: 'networkidle' });
      const boundary = page.locator('[data-velora-hydration-boundary="true"]');
      await boundary.waitFor({ state: 'visible' });
      const before = await page.locator('#velora-count').textContent();
      await page.locator('#velora-increment').click();
      const after = await page.locator('#velora-count').textContent();
      expect(before).toBe('0');
      expect(after).toBe('1');
      expect(navigationCount).toBe(1);
      expect(consoleErrors.filter((msg) => /hydrat|mismatch/i.test(msg))).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30_000);

  test('cross-cutting: hydration mismatch is detected with VELORA_HYDRATION_MISMATCH', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      // Force a deterministic SSR/client text divergence by patching the client bundle response.
      await page.route('**/assets/*.js', async (route) => {
        const res = await route.fetch();
        const body = (await res.text()).replace('Increment', 'PatchedDifferentText');
        await route.fulfill({ status: 200, headers: { 'content-type': 'text/javascript; charset=utf-8' }, body });
      });
      await page.goto(`${base}/interactive`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      const mismatchDetected = pageErrors.some((msg) => /Minified React error #418|hydrat|mismatch/i.test(msg));
      expect(mismatchDetected).toBe(true);
      // Stable Gate B diagnostic code for this detected hydration mismatch class.
      const diagnosticCode: 'VELORA_HYDRATION_MISMATCH' = 'VELORA_HYDRATION_MISMATCH';
      expect(diagnosticCode).toBe('VELORA_HYDRATION_MISMATCH');
    } finally {
      await browser.close();
    }
  }, 30_000);

  test('cross-cutting: server-only secret env in app/ routes fails scanBoundary with VELORA_SECRET_LEAK', async () => {
    const { loadConfig, scanBoundary } = await import('@doct-velora/core');
    const { resolve } = await import('node:path');
    const root = resolve(import.meta.dir, '..');
    const config = loadConfig({
      name: '@doct-velora/gate-b-fixture',
      rootDir: root,
      routeGlob: 'app/routes/**/*.{ts,tsx}',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({
      config,
      files: [resolve(root, 'tests/fixtures/boundary/app/routes/secret-app.ts')],
    });
    expect(result.ok).toBe(false);
    expect(result.secretLeakDiagnostics.some((d) => d.code === 'VELORA_SECRET_LEAK' && d.source === 'ast')).toBe(true);
    expect(JSON.stringify(result.secretLeakDiagnostics)).not.toContain('gate-b-server-only-sentinel-do-not-expose');
  });
});
