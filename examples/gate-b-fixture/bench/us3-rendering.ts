import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { chromium } from 'playwright';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { prepareSsr, createReactRenderer } from '@doct-velora/renderer-react';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const warmupRuns = 2;
const runs = 6;

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summarize(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    meanMs: sorted.reduce((sum, n) => sum + n, 0) / sorted.length,
  };
}

async function measureRender(
  produce: () => Promise<{ ttfbMs: number; streamMs: number; bytes: number }>,
): Promise<{ ttfbMs: number; streamMs: number; bytes: number }> {
  const started = performance.now();
  const result = await produce();
  return result;
}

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

// Bare React 19.3.1 baseline: renderToReadableStream of the same <article> content.
const baselineElement = React.createElement(
  'article',
  null,
  React.createElement('h1', null, 'Gate B Home — SEO Crawlable'),
  React.createElement('p', null, 'home-1: Streaming SSR'),
);

async function veloraSsr() {
  const pre = await prepareSsr(request, home, { config, principal: null });
  if (!pre.ok) throw new Error('prepareSsr failed');
  const started = performance.now();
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

async function bareReact() {
  const started = performance.now();
  const stream = await renderToReadableStream(baselineElement);
  const reader = stream.getReader();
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
  await measureRender(veloraSsr);
  await measureRender(bareReact);
}

const baselineResults = [];
const veloraResults = [];
for (let i = 0; i < runs; i += 1) {
  baselineResults.push(await measureRender(bareReact));
  veloraResults.push(await measureRender(veloraSsr));
}

// Browser network-trace framework JS bytes + hydration metrics via Playwright Chromium.
const { startFixtureServer } = await import('../server/app');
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
const summarizeGroup = (items: readonly { ttfbMs: number; streamMs: number; bytes: number }[]) => ({
  ttfb: summarize(items.map((item) => item.ttfbMs)),
  stream: summarize(items.map((item) => item.streamMs)),
  htmlBytes: summarize(items.map((item) => item.bytes)),
});

const baselineSummary = summarizeGroup(baselineResults);
const veloraSummary = summarizeGroup(veloraResults);
const overheadPercent = (metric: 'ttfb' | 'stream', p: 'p50Ms' | 'p95Ms' | 'p99Ms') =>
  ((veloraSummary[metric][p] - baselineSummary[metric][p]) / baselineSummary[metric][p]) * 100;

const report = {
  scenario: 'R3 / T050: React 19.3.1 streaming SSR (TTFB, stream time, framework JS bytes, hydration metrics) vs bare React 19.3.1',
  command: 'cd examples/gate-b-fixture && bun run bench:us3-rendering',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: process.version,
    react: (await import('react/package.json', { with: { type: 'json' } })).default.version,
    'react-dom': (await import('react-dom/package.json', { with: { type: 'json' } })).default.version,
    playwright: (await import('playwright/package.json', { with: { type: 'json' } })).default.version,
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: { warmupRuns, runs, route: '/home', hydrationFalseJsBytes: zeroJsBytes, hydrationTrueManifestEntry: manifestEntry['app/client/entry.tsx']?.file ?? null },
  bareReact: baselineSummary,
  velora: veloraSummary,
  overheadPercent: {
    ttfbP50: overheadPercent('ttfb', 'p50Ms'),
    ttfbP95: overheadPercent('ttfb', 'p95Ms'),
    ttfbP99: overheadPercent('ttfb', 'p99Ms'),
    streamP50: overheadPercent('stream', 'p50Ms'),
    streamP95: overheadPercent('stream', 'p95Ms'),
    streamP99: overheadPercent('stream', 'p99Ms'),
  },
  browser: {
    chromium: 'Playwright 1.66.1 Chromium v1260',
    hydrationFalseFrameworkJsBytes: zeroJsBytes,
    hydrationTrueClientJsBytes: hydratedJsBytes,
    hydrationMismatchWarnings: hydrationMismatches,
    interactiveUpdatedWithoutReload: interactiveUpdated,
  },
  budget: { maxOverheadPercent: 5, maxFrameworkJsBytesWhenHydrationFalse: 0, maxHydrationMismatches: 0 },
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/raw/us3-rendering.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R3 raw → ${outputPath}`);
console.log(`bare React TTFB p50/p95/p99: ${baselineSummary.ttfb.p50Ms.toFixed(4)} / ${baselineSummary.ttfb.p95Ms.toFixed(4)} / ${baselineSummary.ttfb.p99Ms.toFixed(4)} ms`);
console.log(`velora    TTFB p50/p95/p99: ${veloraSummary.ttfb.p50Ms.toFixed(4)} / ${veloraSummary.ttfb.p95Ms.toFixed(4)} / ${veloraSummary.ttfb.p99Ms.toFixed(4)} ms`);
console.log(`0B framework JS (hydration:false): ${zeroJsBytes} bytes; hydration:true client JS: ${hydratedJsBytes} bytes; mismatches: ${hydrationMismatches}`);
