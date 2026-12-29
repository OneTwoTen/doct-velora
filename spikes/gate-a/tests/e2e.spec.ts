import { chromium, type Browser } from 'playwright';
import { spawn, type ChildProcess } from 'node:child_process';

// Standalone E2E runner using local `playwright` (no @playwright/test dependency).
// Runs with: bun run test:e2e  (via scripts/run-e2e.ts wrapper or directly)
let browser: Browser;
let server: ChildProcess;
let baseURL: string;

async function setup(): Promise<void> {
  browser = await chromium.launch();
  server = spawn('bun', ['run', 'server/index.ts'], {
    cwd: import.meta.dirname + '/..',
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  baseURL = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 15_000);
    let out = '';
    server.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) { clearTimeout(timer); resolve(`http://127.0.0.1:${m[1]}`); }
    });
    server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited early: ${code}`)); });
  });
}

async function teardown(): Promise<void> {
  if (browser) await browser.close();
  if (server && !server.killed) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 5_000);
      server.once('exit', () => { clearTimeout(timer); resolve(); });
      server.kill('SIGTERM');
    });
  }
}

async function testUs1Csr(): Promise<void> {
  const page = await browser.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(`${baseURL}/csr`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid="csr-items"]').waitFor({ state: 'visible' });
  const count = await page.locator('[data-testid="csr-item"]').count();
  if (count !== 3) throw new Error(`US1: expected 3 CSR items, got ${count}`);
  if (!(await page.getByText('Alpha item').isVisible())) throw new Error('US1: Alpha item not visible');
  if (consoleErrors.length) throw new Error(`US1 console errors: ${consoleErrors.join(' | ')}`);
  if (pageErrors.length) throw new Error(`US1 page errors: ${pageErrors.join(' | ')}`);
  await page.close();
  console.log('PASS US1: GET /csr mounts React 19 with 0 console/page errors and renders /api/items data');
}

async function testUs2Seo(): Promise<void> {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${baseURL}/ssr`, { waitUntil: 'load' });
  const h1 = await page.locator('h1').textContent();
  if (!h1?.includes('Gate A SSR')) throw new Error(`US2 SEO: unexpected h1: ${h1}`);
  if (!(await page.getByText('Alpha item').isVisible())) throw new Error('US2 SEO: Alpha item not in SSR HTML');
  const count = await page.locator('[data-testid="ssr-item"]').count();
  if (count !== 3) throw new Error(`US2 SEO: expected 3 SSR items, got ${count}`);
  await context.close();
  console.log('PASS US2 SEO: GET /ssr contains server-rendered item data with JS disabled');
}

async function testUs2Hydration(): Promise<void> {
  const page = await browser.newPage();
  const hydrationWarnings: string[] = [];
  const consoleErrors: string[] = [];
  const apiItemFetches: string[] = [];

  page.on('console', (msg) => {
    const text = msg.text();
    if (/hydrat|mismatch|did not match/i.test(text)) hydrationWarnings.push(text);
    if (msg.type() === 'error') consoleErrors.push(text);
  });
  page.on('request', (req) => {
    if (req.url().includes('/api/items')) apiItemFetches.push(req.url());
  });

  await page.goto(`${baseURL}/ssr`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid="ssr-item"]').first().waitFor({ state: 'visible' });
  if (hydrationWarnings.length) throw new Error(`US2 hydration warnings: ${hydrationWarnings.join(' | ')}`);
  if (consoleErrors.length) throw new Error(`US2 console errors: ${consoleErrors.join(' | ')}`);
  if (apiItemFetches.length) throw new Error(`US2 duplicate /api/items fetches: ${apiItemFetches.join(' | ')}`);

  await page.evaluate(() => { (window as unknown as { __NO_RELOAD__: boolean }).__NO_RELOAD__ = true; });
  const hydrationMs = await page.evaluate(() => {
    const start = performance.now();
    return { start, nav: performance.getEntriesByType('navigation')[0]?.duration ?? 0 };
  });
  void hydrationMs;

  await page.getByRole('button', { name: 'Toggle filter' }).click();
  await page.locator('[data-testid="ssr-filter-state"]').waitFor({ state: 'visible' });
  const state = await page.locator('[data-testid="ssr-filter-state"]').textContent();
  if (state !== 'filtered') throw new Error(`US2 interactive control failed: ${state}`);
  const stillSameDoc = await page.evaluate(() => (window as unknown as { __NO_RELOAD__?: boolean }).__NO_RELOAD__);
  if (stillSameDoc !== true) throw new Error('US2: full page reload occurred on interaction');
  const activeCount = await page.locator('[data-testid="ssr-item"]').count();
  if (activeCount !== 1) throw new Error(`US2 filter expected 1 active item, got ${activeCount}`);
  if (hydrationWarnings.length) throw new Error(`US2 hydration warnings after interaction: ${hydrationWarnings.join(' | ')}`);
  await page.close();
  console.log('PASS US2 hydration: 0 mismatch warnings, 0 duplicate /api/items fetches, interactive control updates DOM without reload');
}

export async function runE2E(): Promise<void> {
  await setup();
  try {
    await testUs1Csr();
    await testUs2Seo();
    await testUs2Hydration();
    console.log('E2E: ALL PASS (3/3)');
  } finally {
    await teardown();
  }
}

// Allow direct execution: `bun run tests/e2e.spec.ts`
if (process.argv[1] && import.meta.path === process.argv[1]) {
  await runE2E();
}
