import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const ROOT = resolve(import.meta.dir, '..');
const FIXTURE_ROOT = join(ROOT, 'examples/gate-b-fixture');
const TARGET_FILE = join(FIXTURE_ROOT, 'app/client/InteractiveBoundary.tsx');
const HARNESS_HTML = join(FIXTURE_ROOT, '__velora_hmr_probe.html');
const OUT_PATH = join(ROOT, 'docs/research/gate-e/raw/us1-example-hmr.json');

const SENTINEL = 'VELORA_HMR_SENTINEL_SECRET_DO_NOT_LEAK_7a2d';
const ORIGINAL_LABEL = 'Gate B Interactive — Opt-In Hydration';
const UPDATED_LABEL = 'Gate B Interactive — HMR Verified Probe';
const PORT = 5189;
const CHROME_CANDIDATES = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

function findChromePath(): string | undefined {
  return CHROME_CANDIDATES.find((p) => existsSync(p));
}

async function waitForHttp(url: string, timeoutMs: number): Promise<string> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status === 200) {
        return await res.text();
      }
    } catch {
      // retry until Vite is ready
    }
    await Bun.sleep(150);
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

async function main() {
  const originalSource = readFileSync(TARGET_FILE, 'utf8');
  if (!originalSource.includes(ORIGINAL_LABEL)) {
    throw new Error(`Expected label not found in ${TARGET_FILE}`);
  }

  const probeHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="data:," />
    <title>Velora HMR Probe</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module">
      import { createRoot } from 'react-dom/client';
      import { createElement } from 'react';
      import { InteractiveBoundary } from '/app/client/InteractiveBoundary.tsx';
      window.__VELORA_HMR_MARKER = 'alive';
      createRoot(document.getElementById('root')).render(createElement(InteractiveBoundary));
    </script>
  </body>
</html>
`;

  writeFileSync(HARNESS_HTML, probeHtml, 'utf8');

  const viteBin = join(FIXTURE_ROOT, 'node_modules/vite/bin/vite.js');
  const t0 = performance.now();
  const proc = Bun.spawn(
    [
      process.execPath,
      '--bun',
      '--no-env-file',
      viteBin,
      '--host',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--strictPort',
    ],
    {
      cwd: FIXTURE_ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        VELORA_SERVER_SECRET: SENTINEL,
      },
    },
  );

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let restored = false;

  const restoreFiles = () => {
    if (!restored) {
      writeFileSync(TARGET_FILE, originalSource, 'utf8');
      restored = true;
    }
    if (existsSync(HARNESS_HTML)) {
      rmSync(HARNESS_HTML, { force: true });
    }
  };

  try {
    const url = `http://127.0.0.1:${PORT}/__velora_hmr_probe.html`;
    const html = await waitForHttp(url, 15_000);
    const devStartupMs = Number((performance.now() - t0).toFixed(2));

    const moduleText = await waitForHttp(
      `http://127.0.0.1:${PORT}/app/client/InteractiveBoundary.tsx`,
      5_000,
    );
    const secretLeakCount =
      (html.includes(SENTINEL) ? 1 : 0) + (moduleText.includes(SENTINEL) ? 1 : 0);

    // Connect a passive Vite HMR WebSocket listener to capture exact protocol frames.
    const hmrEvents: Array<{ type: string; paths: string[] }> = [];
    let wsConnected = false;
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`, 'vite-hmr');
    await new Promise<void>((res, rej) => {
      const timer = setTimeout(() => rej(new Error('Vite HMR WebSocket connect timeout')), 5_000);
      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            updates?: Array<{ path?: string; acceptedPath?: string }>;
          };
          const paths = (msg.updates ?? []).map((u) => u.path ?? u.acceptedPath ?? '').filter(Boolean);
          hmrEvents.push({ type: msg.type ?? 'unknown', paths });
          if (msg.type === 'connected') {
            wsConnected = true;
            clearTimeout(timer);
            res();
          }
        } catch {
          // ignore non-JSON frames
        }
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        rej(new Error(`Vite HMR WebSocket error: ${String(err)}`));
      });
    });

    const executablePath = findChromePath();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const page = await browser.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('#velora-increment');
    const initialText = await page.textContent('p');

    // Mutate component state before HMR edit to prove Fast Refresh preserves state.
    await page.click('#velora-increment');
    await page.click('#velora-increment');
    const countBeforeEdit = await page.textContent('#velora-count');

    // Apply live edit
    const editStart = performance.now();
    const updatedSource = originalSource.replace(ORIGINAL_LABEL, UPDATED_LABEL);
    writeFileSync(TARGET_FILE, updatedSource, 'utf8');

    await page.waitForFunction(
      (expected) => document.querySelector('p')?.textContent?.includes(expected) ?? false,
      UPDATED_LABEL,
      { timeout: 10_000 },
    );
    const hmrUpdateMs = Number((performance.now() - editStart).toFixed(2));

    const markerAfterEdit = await page.evaluate(
      () => (window as unknown as { __VELORA_HMR_MARKER?: string }).__VELORA_HMR_MARKER ?? null,
    );
    const countAfterEdit = await page.textContent('#velora-count');

    // Allow filesystem watcher debounce/mtime tick to settle before second HMR edit.
    await Bun.sleep(500);

    // Revert live edit and confirm second HMR cycle returns to original label
    const revertStart = performance.now();
    writeFileSync(TARGET_FILE, originalSource, 'utf8');
    restored = true;
    await page.waitForFunction(
      (expected) => document.querySelector('p')?.textContent?.includes(expected) ?? false,
      ORIGINAL_LABEL,
      { timeout: 10_000 },
    );
    const hmrRevertMs = Number((performance.now() - revertStart).toFixed(2));

    ws.close();
    await browser.close();
    browser = null;

    const stopStart = performance.now();
    proc.kill('SIGTERM');
    const exitTimer = setTimeout(() => proc.kill('SIGKILL'), 5_000);
    await proc.exited;
    clearTimeout(exitTimer);
    const devShutdownMs = Number((performance.now() - stopStart).toFixed(2));

    const wsUpdateEvents = hmrEvents.filter((e) => e.type === 'update');
    const result = {
      capturedAt: new Date().toISOString(),
      bunVersion: Bun.version,
      nodeInvoked: false,
      browserExecutable: executablePath ?? 'playwright-default',
      fixture: 'examples/gate-b-fixture',
      targetFile: 'examples/gate-b-fixture/app/client/InteractiveBoundary.tsx',
      devStartupMs,
      devShutdownMs,
      hmrUpdateMs,
      hmrRevertMs,
      wsConnected,
      wsUpdateEventCount: wsUpdateEvents.length,
      wsUpdatedPaths: Array.from(new Set(wsUpdateEvents.flatMap((e) => e.paths))),
      initialText,
      updatedTextObserved: UPDATED_LABEL,
      revertedTextObserved: ORIGINAL_LABEL,
      markerAfterEdit,
      noFullReload: markerAfterEdit === 'alive',
      countBeforeEdit,
      countAfterEdit,
      reactStatePreserved: countBeforeEdit === '2' && countAfterEdit === '2',
      consoleErrors,
      pageErrors,
      secretLeakCount,
      pass:
        wsConnected &&
        wsUpdateEvents.length >= 1 &&
        markerAfterEdit === 'alive' &&
        consoleErrors.length === 0 &&
        pageErrors.length === 0 &&
        secretLeakCount === 0,
    };

    mkdirSync(resolve(OUT_PATH, '..'), { recursive: true });
    writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify(result, null, 2));

    if (!result.pass) {
      process.exitCode = 1;
    }
  } catch (err) {
    if (browser) await browser.close().catch(() => {});
    proc.kill('SIGKILL');
    await proc.exited.catch(() => {});
    throw err;
  } finally {
    restoreFiles();
  }
}

await main();
