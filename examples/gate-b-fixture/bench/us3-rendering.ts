import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToReadableStream } from 'react-dom/server';
import { Elysia } from 'elysia';
import { chromium } from 'playwright';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { prepareSsr, createReactRenderer } from '@doct-velora/renderer-react';
import { createBareReactShell, createBareReactElement, runBareReactHttpBaseline } from './baselines/bare-react';
import { summarize } from './bench-common';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const warmupRuns = 5;
const runs = 100;
const httpWarmupRuns = 10;
const httpRuns = 100;

type Sample = { ttfbMs: number; streamMs: number; bytes: number };

const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const home = registry.byKey.get('GET:/home')!;
const renderer = createReactRenderer();
const request = new Request('http://127.0.0.1/home');

// Equalized baseline: bare React renders the exact fixture Page inside the same HTML document shell,
// executes the same loader work, and is timed over the same span (prepareSsr included for Velora).
const prepared = await prepareSsr(request, home, { config, principal: null });
if (!prepared.ok) throw new Error('prepareSsr failed');
const bareShell = createBareReactShell(home);

async function veloraSsr(): Promise<Sample> {
  const started = performance.now();
  const pre = await prepareSsr(request, home, { config, principal: null });
  if (!pre.ok) throw new Error('prepareSsr failed');
  const body = renderer.render(request, pre.context);
  const reader = body.getReader();
  let ttfbMs = 0;
  let bytes = 0;
  for (;;) {
    const next = await reader.read();
    if (ttfbMs === 0) ttfbMs = performance.now() - started;
    if (next.done) break;
    bytes += next.value.byteLength;
  }
  return { ttfbMs, streamMs: performance.now() - started, bytes };
}

async function bareReact(): Promise<Sample> {
  const started = performance.now();
  const data = await home.loader({ request, params: {}, principal: null, signal: new AbortController().signal });
  const element = createBareReactElement(home, data);
  const reactStream = await renderToReadableStream(element as Parameters<typeof renderToReadableStream>[0]);
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(bareShell.opening);
      const reader = reactStream.getReader();
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        controller.enqueue(next.value);
      }
      controller.enqueue(bareShell.closing);
      controller.close();
    },
  });
  const reader = body.getReader();
  let ttfbMs = 0;
  let bytes = 0;
  for (;;) {
    const next = await reader.read();
    if (ttfbMs === 0) ttfbMs = performance.now() - started;
    if (next.done) break;
    bytes += next.value.byteLength;
  }
  return { ttfbMs, streamMs: performance.now() - started, bytes };
}

for (let i = 0; i < warmupRuns; i += 1) {
  await bareReact();
  await veloraSsr();
}

const baselineResults: Sample[] = [];
const veloraResults: Sample[] = [];
for (let i = 0; i < runs; i += 1) {
  baselineResults.push(await bareReact());
  veloraResults.push(await veloraSsr());
}

const summarizeGroup = (items: readonly Sample[]) => ({
  ttfb: summarize(items.map((item) => item.ttfbMs)),
  stream: summarize(items.map((item) => item.streamMs)),
  htmlBytes: summarize(items.map((item) => item.bytes)),
});

// T6 real-server loopback HTTP workload: bare Elysia + React vs Velora createApp().listen(0),
// plus bare Bun.serve + React as a secondary reference for transparency.
const { startFixtureServer } = await import('../server/app');
const veloraHttp = await startFixtureServer({ port: 0, hostname: '127.0.0.1' });
const bareReactHttpSummary = await runBareReactHttpBaseline(home, prepared.context.data, httpWarmupRuns, httpRuns);
const bareElysiaApp = new Elysia().get('/home', async ({ request: req }) => {
  const data = await home.loader({ request: req, params: {}, principal: null, signal: req.signal });
  const element = createBareReactElement(home, data);
  const reactStream = await renderToReadableStream(element as Parameters<typeof renderToReadableStream>[0]);
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(bareShell.opening);
      const reader = reactStream.getReader();
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        controller.enqueue(next.value);
      }
      controller.enqueue(bareShell.closing);
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
});
const bareElysiaServer = bareElysiaApp.listen({ port: 0, hostname: '127.0.0.1' });
const bareElysiaPort = (bareElysiaServer.server?.port as number | undefined) ?? 0;
const bareElysiaUrl = `http://127.0.0.1:${bareElysiaPort}/home`;
const measureLoopback = async (url: string): Promise<Sample> => {
  const started = performance.now();
  const res = await fetch(url);
  const reader = res.body!.getReader();
  let ttfbMs = 0;
  let bytes = 0;
  for (;;) {
    const next = await reader.read();
    if (ttfbMs === 0) ttfbMs = performance.now() - started;
    if (next.done) break;
    bytes += next.value.byteLength;
  }
  return { ttfbMs, streamMs: performance.now() - started, bytes };
};
const httpUrl = `http://127.0.0.1:${veloraHttp.port}/home`;
for (let i = 0; i < httpWarmupRuns; i += 1) {
  await measureLoopback(bareElysiaUrl);
  await measureLoopback(httpUrl);
}
const bareElysiaResults: Sample[] = [];
const httpResults: Sample[] = [];
const totalHttpRuns = 200;
for (let i = 0; i < totalHttpRuns; i += 1) {
  if (i % 2 === 0) {
    bareElysiaResults.push(await measureLoopback(bareElysiaUrl));
    httpResults.push(await measureLoopback(httpUrl));
  } else {
    httpResults.push(await measureLoopback(httpUrl));
    bareElysiaResults.push(await measureLoopback(bareElysiaUrl));
  }
}
const bareElysiaSummary = summarizeGroup(bareElysiaResults);
const veloraHttpSummary = summarizeGroup(httpResults);
await bareElysiaServer.stop(true);
await veloraHttp.stop();

// Browser network-trace framework JS bytes + hydration metrics via Playwright Chromium.
const server = await startFixtureServer({ port: 0, hostname: '127.0.0.1' });
const browser = await chromium.launch({ headless: true });
let zeroJsBytes = 0;
let hydratedJsBytes = 0;
let hydrationMismatches = 0;
let interactiveUpdated = false;
try {
  const zeroPage = await browser.newPage();
  zeroPage.on('response', async (res) => {
    if (res.request().resourceType() === 'script') {
      zeroJsBytes += (await res.body().catch(() => new Uint8Array())).byteLength;
    }
  });
  await zeroPage.goto(`http://127.0.0.1:${server.port}/home`, { waitUntil: 'networkidle' });

  const hydratedPage = await browser.newPage();
  hydratedPage.on('console', (msg) => {
    if (/hydrat|mismatch/i.test(msg.text())) hydrationMismatches += 1;
  });
  hydratedPage.on('response', async (res) => {
    if (res.request().resourceType() === 'script') {
      hydratedJsBytes += (await res.body().catch(() => new Uint8Array())).byteLength;
    }
  });
  await hydratedPage.goto(`http://127.0.0.1:${server.port}/interactive`, { waitUntil: 'networkidle' });
  await hydratedPage.locator('#velora-increment').click();
  interactiveUpdated = (await hydratedPage.locator('#velora-count').textContent()) === '1';
} finally {
  await browser.close();
  await server.stop();
}

const manifestEntry = JSON.parse(readFileSync(resolve(fixtureRoot, 'dist/client/.vite/manifest.json'), 'utf8')) as Record<string, { file: string }>;
const baselineSummary = summarizeGroup(baselineResults);
const veloraSummary = summarizeGroup(veloraResults);

type SummaryGroup = ReturnType<typeof summarizeGroup>;
const overheadPercent = (velora: SummaryGroup, baseline: SummaryGroup) => ({
  ttfbP50: ((velora.ttfb.p50Ms - baseline.ttfb.p50Ms) / baseline.ttfb.p50Ms) * 100,
  ttfbP95: ((velora.ttfb.p95Ms - baseline.ttfb.p95Ms) / baseline.ttfb.p95Ms) * 100,
  ttfbP99: ((velora.ttfb.p99Ms - baseline.ttfb.p99Ms) / baseline.ttfb.p99Ms) * 100,
  streamP50: ((velora.stream.p50Ms - baseline.stream.p50Ms) / baseline.stream.p50Ms) * 100,
  streamP95: ((velora.stream.p95Ms - baseline.stream.p95Ms) / baseline.stream.p95Ms) * 100,
  streamP99: ((velora.stream.p99Ms - baseline.stream.p99Ms) / baseline.stream.p99Ms) * 100,
});

const loopbackOverhead = overheadPercent(veloraHttpSummary, bareElysiaSummary);
const enforceTimingBudget = process.argv.includes('--enforce-budget') || process.env.VELORA_ENFORCE_BUDGET === '1';
const maxOverheadPercent = 5;
const budgetCheck = {
  zeroJsInvariant: zeroJsBytes === 0,
  zeroHydrationMismatches: hydrationMismatches === 0,
  interactiveUpdated,
  loopbackStreamP50WithinBudget: loopbackOverhead.streamP50 <= maxOverheadPercent,
  enforceTimingBudget,
  passed: zeroJsBytes === 0 && hydrationMismatches === 0 && interactiveUpdated
    && (!enforceTimingBudget || loopbackOverhead.streamP50 <= maxOverheadPercent),
};

const report = {
  scenario: 'R3 / T050 + T6 loopback: React 19.3.1 streaming SSR (TTFB, stream time, framework JS bytes, hydration metrics) vs equalized bare React 19.3.1',
  command: 'cd examples/gate-b-fixture && bun run bench:us3-rendering',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-13)',
    react: (await import('react/package.json', { with: { type: 'json' } })).default.version,
    'react-dom': (await import('react-dom/package.json', { with: { type: 'json' } })).default.version,
    playwright: (await import('playwright/package.json', { with: { type: 'json' } })).default.version,
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: {
    warmupRuns,
    runs,
    httpWarmupRuns,
    httpRuns: totalHttpRuns,
    httpSampling: 'interleaved-alternating',
    route: '/home',
    equalizedBaseline: 'same fixture Page, SEO head/tail shell, loader work; prepareSsr included in Velora timing',
    hydrationFalseJsBytes: zeroJsBytes,
    hydrationTrueManifestEntry: manifestEntry['app/client/entry.tsx']?.file ?? null,
  },
  bareReact: baselineSummary,
  velora: veloraSummary,
  realServerLoopback: {
    bareElysiaReact: bareElysiaSummary,
    bareBunServeReact: bareReactHttpSummary,
    veloraCreateAppListen: veloraHttpSummary,
  },
  overheadPercent: {
    inProcess: overheadPercent(veloraSummary, baselineSummary),
    realServerLoopbackVsBareElysiaReact: loopbackOverhead,
    realServerLoopbackVsBareBunServeReact: overheadPercent(veloraHttpSummary, bareReactHttpSummary),
  },
  browser: {
    chromium: 'Playwright 1.66.1 Chromium v1260',
    hydrationFalseFrameworkJsBytes: zeroJsBytes,
    hydrationTrueClientJsBytes: hydratedJsBytes,
    hydrationMismatchWarnings: hydrationMismatches,
    interactiveUpdatedWithoutReload: interactiveUpdated,
  },
  budget: { maxOverheadPercent, maxFrameworkJsBytesWhenHydrationFalse: 0, maxHydrationMismatches: 0 },
  budgetCheck,
};

const outFlagIndex = process.argv.indexOf('--out');
const outputPath = outFlagIndex >= 0 && process.argv[outFlagIndex + 1]
  ? resolve(process.cwd(), process.argv[outFlagIndex + 1]!)
  : resolve(repoRoot, 'docs/research/gate-b/raw/us3-rendering.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R3 raw → ${outputPath}`);
console.log(`in-process bare React TTFB p50/p95/p99: ${baselineSummary.ttfb.p50Ms.toFixed(4)} / ${baselineSummary.ttfb.p95Ms.toFixed(4)} / ${baselineSummary.ttfb.p99Ms.toFixed(4)} ms`);
console.log(`in-process velora    TTFB p50/p95/p99: ${veloraSummary.ttfb.p50Ms.toFixed(4)} / ${veloraSummary.ttfb.p95Ms.toFixed(4)} / ${veloraSummary.ttfb.p99Ms.toFixed(4)} ms`);
console.log(`T6 loopback (interleaved, n=${totalHttpRuns}) bare Elysia/React vs Velora stream p50: ${bareElysiaSummary.stream.p50Ms.toFixed(4)} / ${veloraHttpSummary.stream.p50Ms.toFixed(4)} ms`);
console.log(`0B framework JS (hydration:false): ${zeroJsBytes} bytes; hydration:true client JS: ${hydratedJsBytes} bytes; mismatches: ${hydrationMismatches}`);
if (!budgetCheck.passed) {
  console.error(`R3 budget FAILED: ${JSON.stringify(budgetCheck)}`);
  process.exitCode = 1;
}
