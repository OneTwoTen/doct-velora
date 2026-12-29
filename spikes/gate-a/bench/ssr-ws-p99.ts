#!/usr/bin/env bun
/**
 * ADR-04 R1 / ADR-07: measures WS echo p99 under CPU-bound SSR load in the
 * same Bun/Elysia process, comparing idle-SSR vs heavy-SSR phases.
 * Writes docs/research/gate-a/raw/us5-ssr-ws-p99.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServerRuntime } from '../server/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us5-ssr-ws-p99.json');
const PHASE_MS = 2500;
const WS_MESSAGES = 200;

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => res(ws), { once: true });
    ws.addEventListener('error', () => rej(new Error('WS open failed')), { once: true });
  });
}

async function wsProbe(url: string, count: number): Promise<number[]> {
  const ws = await openWs(url);
  const pending = new Map<string, number>();
  const lat: number[] = [];
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 8000);
    ws.addEventListener('message', (e) => {
      const f = JSON.parse(String(e.data)) as { type?: string; payload?: string };
      if (f.type === 'echo' && f.payload) {
        const t = pending.get(f.payload);
        if (t !== undefined) { lat.push(performance.now() - t); pending.delete(f.payload); }
      }
      if (lat.length >= count) { clearTimeout(timer); resolve(); }
    });
    const send = setInterval(() => {
      while (pending.size < 16 && lat.length + pending.size < count) {
        const id = `p-${lat.length + pending.size}`;
        pending.set(id, performance.now());
        ws.send(id);
      }
    }, 2);
    setTimeout(() => { clearInterval(send); clearTimeout(timer); resolve(); }, 7000);
  });
  ws.close();
  return lat.sort((a, b) => a - b);
}

function stats(lat: number[]) {
  return {
    messages: lat.length,
    p50: Number(percentile(lat, 50).toFixed(3)),
    p95: Number(percentile(lat, 95).toFixed(3)),
    p99: Number(percentile(lat, 99).toFixed(3)),
  };
}

const rt = createServerRuntime({ port: 0 });
const base = `http://127.0.0.1:${rt.port}`;
const wsUrl = `ws://127.0.0.1:${rt.port}/ws`;

// Phase 1: WS probe with no competing SSR load.
const idle = stats(await wsProbe(wsUrl, WS_MESSAGES));

// Phase 2: CPU-bound SSR load (concurrent /ssr requests) + WS probe simultaneously.
const ssrEnd = Date.now() + PHASE_MS;
let ssrCount = 0;
let ssrErrors = 0;
const ssrLoaders = Array.from({ length: 8 }, async () => {
  while (Date.now() < ssrEnd) {
    try {
      const r = await fetch(`${base}/ssr`);
      await r.arrayBuffer();
      if (r.status !== 200) ssrErrors++;
      ssrCount++;
    } catch { ssrErrors++; }
  }
});
const loaded = stats(await wsProbe(wsUrl, WS_MESSAGES));
await Promise.all(ssrLoaders);

const result = {
  feature: 'US5 — WS p99 under CPU-bound SSR load (ADR-04 R1 / ADR-07)',
  date: new Date().toISOString(),
  environment: { bun: Bun.version, node: (await Bun.$`node --version`.text()).trim(), os: (await Bun.$`uname -a`.text()).trim() },
  command: 'bun run bench/ssr-ws-p99.ts',
  workload: { wsMessagesPerPhase: WS_MESSAGES, ssrLoadDurationMs: PHASE_MS, ssrLoaders: 8 },
  idleSsr: idle,
  heavySsr: { ...loaded, ssrRequests: ssrCount, ssrErrors },
  p99DeltaMs: Number((loaded.p99 - idle.p99).toFixed(3)),
  rssBytes: process.memoryUsage().rss,
};

await rt.stop();
await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US5 SSR/WS p99 raw output written to ${OUT}`);
console.log(`idle WS p99=${idle.p99}ms | under SSR load WS p99=${loaded.p99}ms (delta ${result.p99DeltaMs}ms, ssr=${ssrCount})`);
process.exit(0);
