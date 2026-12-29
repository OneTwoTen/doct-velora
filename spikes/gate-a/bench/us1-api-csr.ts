#!/usr/bin/env bun
/**
 * US1 reproducible benchmark: bare Bun.serve JSON baseline vs Gate A Elysia
 * /api/items; throughput + p50/p95/p99 latency + RSS memory + Vite CSR bundle bytes.
 * Writes raw JSON to docs/research/gate-a/raw/us1-api-csr.json.
 */
import { stat, readdir, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createApp } from '../server/app.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us1-api-csr.json');
const WARMUP = 200;
const ITERATIONS = 2000;
const CONCURRENCY = 16;

const PAYLOAD = JSON.stringify({ items: [
  { id: 1, title: 'Alpha item', status: 'active' },
  { id: 2, title: 'Beta item', status: 'pending' },
  { id: 3, title: 'Gamma item', status: 'archived' },
] });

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
  latencyMs: { p50: number; p95: number; p99: number; max: number };
  totalResponseBytes: number;
  rssBytes: number;
}

async function measure(label: string, url: string): Promise<MeasureResult> {
  const latencies: number[] = [];
  let bytes = 0;
  let errors = 0;

  async function one() {
    const t0 = performance.now();
    const res = await fetch(url);
    const text = await res.text();
    latencies.push(performance.now() - t0);
    if (res.status !== 200) errors++;
    bytes += Buffer.byteLength(text);
  }

  for (let i = 0; i < WARMUP; i++) await one();
  latencies.length = 0;
  bytes = 0;
  errors = 0;

  const start = performance.now();
  for (let base = 0; base < ITERATIONS; base += CONCURRENCY) {
    const batch: Promise<void>[] = [];
    for (let j = 0; j < CONCURRENCY && base + j < ITERATIONS; j++) batch.push(one());
    await Promise.all(batch);
  }
  const elapsedMs = performance.now() - start;
  latencies.sort((a, b) => a - b);

  return {
    label,
    url,
    warmupRequests: WARMUP,
    measuredRequests: ITERATIONS,
    concurrency: CONCURRENCY,
    errors,
    throughputRps: Number(((ITERATIONS / elapsedMs) * 1000).toFixed(2)),
    elapsedMs: Number(elapsedMs.toFixed(2)),
    latencyMs: {
      p50: Number(percentile(latencies, 50).toFixed(3)),
      p95: Number(percentile(latencies, 95).toFixed(3)),
      p99: Number(percentile(latencies, 99).toFixed(3)),
      max: Number(latencies[latencies.length - 1]!.toFixed(3)),
    },
    totalResponseBytes: bytes,
    rssBytes: process.memoryUsage().rss,
  };
}

async function csrBundleBytes(): Promise<Record<string, number>> {
  const assets = join(ROOT, 'dist', 'client', 'assets');
  const out: Record<string, number> = {};
  for (const f of await readdir(assets)) {
    out[f] = (await stat(join(assets, f))).size;
  }
  return out;
}

const bare = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => new Response(PAYLOAD, { headers: { 'content-type': 'application/json;charset=utf-8' } }),
});

const gateA = createApp();
const gateAServer = gateA.listen({ port: 0, hostname: '127.0.0.1' });
const gateAPort = gateAServer.server!.port;

const baseline = await measure('bare Bun.serve JSON', `http://127.0.0.1:${bare.port}/api/items`);
const elysia = await measure('Gate A Elysia /api/items', `http://127.0.0.1:${gateAPort}/api/items`);
const bundle = await csrBundleBytes();
const csrEntry = Object.entries(bundle).find(([name]) => name.startsWith('csr-'))?.[1] ?? 0;
const jsxRuntime = Object.entries(bundle).find(([name]) => name.startsWith('jsx-runtime-'))?.[1] ?? 0;

const result = {
  feature: 'US1 — Single-Server JSON API & CSR Route',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: (await Bun.$`node --version`.text()).trim(),
    bunProcessVersionShim: process.version,
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      elysia: (await Bun.file(join(ROOT, 'node_modules/elysia/package.json')).json()).version,
      '@elysiajs/eden': (await Bun.file(join(ROOT, 'node_modules/@elysiajs/eden/package.json')).json()).version,
      react: (await Bun.file(join(ROOT, 'node_modules/react/package.json')).json()).version,
      vite: (await Bun.file(join(ROOT, 'node_modules/vite/package.json')).json()).version,
    },
  },
  command: 'bun run bench/us1-api-csr.ts',
  workload: { warmupRequests: WARMUP, measuredRequests: ITERATIONS, concurrency: CONCURRENCY, note: 'Sequential batched fetch from same process; loopback 127.0.0.1' },
  baseline,
  gateA: elysia,
  comparison: {
    rpsRatioGateAOverBaseline: Number((elysia.throughputRps / baseline.throughputRps).toFixed(3)),
    p95DeltaMs: Number(((elysia.latencyMs as { p95: number }).p95 - (baseline.latencyMs as { p95: number }).p95).toFixed(3)),
  },
  csrBundle: {
    bytesByFile: bundle,
    csrEntryBytes: csrEntry,
    sharedJsxRuntimeBytes: jsxRuntime,
    totalClientJsBytes: Object.values(bundle).reduce((a, b) => a + b, 0),
  },
  declaredBaseline: 'N/A — no prior framework/router overhead reference exists before the first Gate A spike run (plan.md Per-Feature Deliverable Matrix). Bare Bun.serve JSON is used as the in-run control.',
};

await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US1 benchmark raw output written to ${OUT}`);
console.log(`baseline RPS=${result.baseline.throughputRps} p95=${(baseline.latencyMs as { p95: number }).p95}ms | gateA RPS=${result.gateA.throughputRps} p95=${(elysia.latencyMs as { p95: number }).p95}ms | csrEntry=${csrEntry}B`);

bare.stop(true);
gateAServer.stop?.();
process.exit(0);
