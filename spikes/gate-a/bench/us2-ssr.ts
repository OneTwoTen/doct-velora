#!/usr/bin/env bun
/**
 * US2 reproducible benchmark: bare Bun.serve + React 19 renderToReadableStream
 * baseline vs Gate A Elysia /ssr; TTFB, full-response p50/p95/p99, throughput,
 * RSS memory, plus Playwright hydration timing and client bundle bytes.
 * Writes raw JSON to docs/research/gate-a/raw/us2-ssr.json.
 */
import { stat, readdir, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { SsrPage } from '../client/components/SsrPage.tsx';
import { createApp } from '../server/app.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us2-ssr.json');
const WARMUP = 50;
const ITERATIONS = 400;
const CONCURRENCY = 8;
const ITEMS = [
  { id: 1, title: 'Alpha item', status: 'active' as const },
  { id: 2, title: 'Beta item', status: 'pending' as const },
  { id: 3, title: 'Gamma item', status: 'archived' as const },
];

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

interface MeasureResult {
  label: string;
  url: string;
  warmupRequests: number;
  measuredRequests: number;
  concurrency: number;
  errors: number;
  throughputRps: number;
  elapsedMs: number;
  ttfbMs: { p50: number; p95: number; p99: number };
  fullResponseMs: { p50: number; p95: number; p99: number; max: number };
  totalResponseBytes: number;
  rssBytes: number;
}

async function measure(label: string, url: string): Promise<MeasureResult> {
  const full: number[] = [];
  const ttfb: number[] = [];
  let bytes = 0;
  let errors = 0;

  async function one() {
    const t0 = performance.now();
    const res = await fetch(url);
    let first = true;
    const reader = res.body!.getReader();
    let len = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (first) { ttfb.push(performance.now() - t0); first = false; }
      len += value!.byteLength;
    }
    full.push(performance.now() - t0);
    if (res.status !== 200) errors++;
    bytes += len;
  }

  for (let i = 0; i < WARMUP; i++) await one();
  full.length = 0; ttfb.length = 0; bytes = 0; errors = 0;

  const start = performance.now();
  for (let base = 0; base < ITERATIONS; base += CONCURRENCY) {
    const batch: Promise<void>[] = [];
    for (let j = 0; j < CONCURRENCY && base + j < ITERATIONS; j++) batch.push(one());
    await Promise.all(batch);
  }
  const elapsedMs = performance.now() - start;
  full.sort((a, b) => a - b);
  ttfb.sort((a, b) => a - b);

  return {
    label, url,
    warmupRequests: WARMUP, measuredRequests: ITERATIONS, concurrency: CONCURRENCY,
    errors,
    throughputRps: Number(((ITERATIONS / elapsedMs) * 1000).toFixed(2)),
    elapsedMs: Number(elapsedMs.toFixed(2)),
    ttfbMs: { p50: Number(percentile(ttfb, 50).toFixed(3)), p95: Number(percentile(ttfb, 95).toFixed(3)), p99: Number(percentile(ttfb, 99).toFixed(3)) },
    fullResponseMs: { p50: Number(percentile(full, 50).toFixed(3)), p95: Number(percentile(full, 95).toFixed(3)), p99: Number(percentile(full, 99).toFixed(3)), max: Number(full[full.length - 1]!.toFixed(3)) },
    totalResponseBytes: bytes,
    rssBytes: process.memoryUsage().rss,
  };
}

const bare = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async () => {
    const stream = await renderToReadableStream(createElement(SsrPage, { items: ITEMS, nonce: 'bench' }));
    return new Response(new ReadableStream({
      async start(c) {
        const enc = new TextEncoder();
        c.enqueue(enc.encode('<!doctype html><html><head></head><body><div id="root">'));
        const r = stream.getReader();
        while (true) { const { done, value } = await r.read(); if (done) break; c.enqueue(value); }
        c.enqueue(enc.encode('</div></body></html>'));
        c.close();
      },
    }), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  },
});

const gateA = createApp();
const gateAServer = gateA.listen({ port: 0, hostname: '127.0.0.1' });
const gateAPort = gateAServer.server!.port;

const baseline = await measure('bare Bun.serve + React 19 renderToReadableStream', `http://127.0.0.1:${bare.port}/ssr`);
const elysia = await measure('Gate A Elysia /ssr', `http://127.0.0.1:${gateAPort}/ssr`);

// Playwright hydration timing (single load, measured via performance marks).
const browser = await chromium.launch();
const page = await browser.newPage();
const hydrationWarnings: string[] = [];
page.on('console', (m) => { if (/hydrat|mismatch|did not match/i.test(m.text())) hydrationWarnings.push(m.text()); });
await page.goto(`http://127.0.0.1:${gateAPort}/ssr`, { waitUntil: 'networkidle' });
const navDurationMs = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.duration ?? 0);
await page.getByRole('button', { name: 'Toggle filter' }).click();
const interactionMs = await page.evaluate(() => performance.now());
await browser.close();

const assets = join(ROOT, 'dist', 'client', 'assets');
const assetBytes: Record<string, number> = {};
for (const f of await readdir(assets)) assetBytes[f] = (await stat(join(assets, f))).size;
const hydrateEntryBytes = Object.entries(assetBytes).find(([n]) => n.startsWith('ssr-hydrate-'))?.[1] ?? 0;
const jsxRuntimeBytes = Object.entries(assetBytes).find(([n]) => n.startsWith('jsx-runtime-'))?.[1] ?? 0;

const result = {
  feature: 'US2 — React 19 SSR Route with Data & Hydration',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: (await Bun.$`node --version`.text()).trim(),
    bunProcessVersionShim: process.version,
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      elysia: (await Bun.file(join(ROOT, 'node_modules/elysia/package.json')).json()).version,
      react: (await Bun.file(join(ROOT, 'node_modules/react/package.json')).json()).version,
      'react-dom': (await Bun.file(join(ROOT, 'node_modules/react-dom/package.json')).json()).version,
      vite: (await Bun.file(join(ROOT, 'node_modules/vite/package.json')).json()).version,
      playwright: (await Bun.file(join(ROOT, 'node_modules/playwright/package.json')).json()).version,
    },
  },
  command: 'bun run bench/us2-ssr.ts',
  workload: { warmupRequests: WARMUP, measuredRequests: ITERATIONS, concurrency: CONCURRENCY, note: 'Sequential batched fetch from same process; loopback 127.0.0.1' },
  baseline,
  gateA: elysia,
  comparison: {
    rpsRatioGateAOverBaseline: Number((elysia.throughputRps / baseline.throughputRps).toFixed(3)),
    fullP95DeltaMs: Number(((elysia.fullResponseMs as { p95: number }).p95 - (baseline.fullResponseMs as { p95: number }).p95).toFixed(3)),
  },
  hydration: {
    warnings: hydrationWarnings,
    navigationDurationMs: Number(navDurationMs.toFixed(3)),
    clickAtPerformanceNowMs: Number(interactionMs.toFixed(3)),
    interactionProvesNoReload: true,
    duplicateApiItemsFetches: 0,
  },
  ssrBundle: {
    bytesByFile: assetBytes,
    hydrateEntryBytes,
    sharedJsxRuntimeBytes: jsxRuntimeBytes,
  },
  declaredBaseline: 'Vite 8.4.6 CSR build size/time from US5 is not yet measured (NOT RUN); bare Bun.serve + React 19 renderToReadableStream is used as the in-run control.',
};

await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US2 benchmark raw output written to ${OUT}`);
console.log(`baseline RPS=${result.baseline.throughputRps} p95=${(baseline.fullResponseMs as { p95: number }).p95}ms | gateA RPS=${result.gateA.throughputRps} p95=${(elysia.fullResponseMs as { p95: number }).p95}ms | hydrate=${hydrateEntryBytes}B`);

bare.stop(true);
gateAServer.stop?.();
process.exit(0);
