#!/usr/bin/env bun
/**
 * US5 Bun native mixed-load harness (substitute for absent oha/autocannon/k6):
 * concurrent HTTP JSON (/api/items), SSR (/ssr), WebSocket (/ws), and SSE (/sse)
 * against a single Bun/Elysia process. Records p50/p95/p99 per workload,
 * error rate, and RSS memory. Writes docs/research/gate-a/raw/us5-mixed-load.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServerRuntime } from '../server/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us5-mixed-load.json');

const DURATION_MS = 4000;
const HTTP_CONCURRENCY = 8;
const SSR_CONCURRENCY = 4;
const WS_CLIENTS = 4;
const WS_MESSAGES_PER_CLIENT = 100;
const SSE_CLIENTS = 4;
const SSE_EVENTS_PER_CLIENT = 40;

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function summary(latencies: number[], errors: number, total: number) {
  const s = [...latencies].sort((a, b) => a - b);
  return {
    requests: total,
    errors,
    errorRate: total ? Number((errors / total).toFixed(5)) : 0,
    throughputPerSec: Number(((total / DURATION_MS) * 1000).toFixed(2)),
    latencyMs: {
      p50: Number(percentile(s, 50).toFixed(3)),
      p95: Number(percentile(s, 95).toFixed(3)),
      p99: Number(percentile(s, 99).toFixed(3)),
      max: s.length ? Number(s[s.length - 1]!.toFixed(3)) : 0,
    },
  };
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error('WS open failed')), { once: true });
  });
}

const rt = createServerRuntime({ port: 0 });
const base = `http://127.0.0.1:${rt.port}`;
const wsUrl = `ws://127.0.0.1:${rt.port}/ws`;
const sseUrl = `${base}/sse`;

const httpLat: number[] = [];
const ssrLat: number[] = [];
let httpErrors = 0;
let ssrErrors = 0;
let httpTotal = 0;
let ssrTotal = 0;
const start = performance.now();
const end = start + DURATION_MS;
const stopLoop = false ? () => {} : () => {};

async function httpLoop() {
  while (performance.now() < end) {
    const t = performance.now();
    try {
      const res = await fetch(`${base}/api/items`);
      await res.arrayBuffer();
      if (res.status !== 200) httpErrors++;
    } catch { httpErrors++; }
    httpLat.push(performance.now() - t);
    httpTotal++;
  }
}

async function ssrLoop() {
  while (performance.now() < end) {
    const t = performance.now();
    try {
      const res = await fetch(`${base}/ssr`);
      await res.arrayBuffer();
      if (res.status !== 200) ssrErrors++;
    } catch { ssrErrors++; }
    ssrLat.push(performance.now() - t);
    ssrTotal++;
  }
}

const wsLat: number[] = [];
let wsErrors = 0;
const wsTasks: Promise<void>[] = [];
for (let c = 0; c < WS_CLIENTS; c++) {
  wsTasks.push((async () => {
    const ws = await openWs(wsUrl);
    const pending = new Map<string, number>();
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(sendTimer);
        clearTimeout(timeout);
        resolve();
      };
      ws.addEventListener('message', (e) => {
        const frame = JSON.parse(String(e.data)) as { type?: string; payload?: string };
        if (frame.type === 'echo' && frame.payload) {
          const t = pending.get(frame.payload);
          if (t !== undefined) { wsLat.push(performance.now() - t); pending.delete(frame.payload); }
        }
        if (wsLat.length >= WS_MESSAGES_PER_CLIENT) finish();
      });
      const sendTimer = setInterval(() => {
        while (pending.size < 32 && wsLat.length + pending.size < WS_MESSAGES_PER_CLIENT) {
          const id = `m-${c}-${wsLat.length + pending.size}`;
          pending.set(id, performance.now());
          ws.send(id);
        }
      }, 1);
      const timeout = setTimeout(finish, DURATION_MS + 5000);
    });
    ws.close();
  })().catch(() => { wsErrors++; }));
}

const sseLat: number[] = [];
let sseErrors = 0;
const sseTasks: Promise<void>[] = [];
for (let c = 0; c < SSE_CLIENTS; c++) {
  sseTasks.push((async () => {
    const ctrl = new AbortController();
    const res = await fetch(sseUrl, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let count = 0;
    let last = 0;
    try {
      while (count < SSE_EVENTS_PER_CLIENT) {
        const { done, value } = await reader.read();
        if (done) break;
        const now = performance.now();
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop()!;
        for (const p of parts) {
          if (!p) continue;
          if (last > 0) sseLat.push(now - last);
          last = now;
          count++;
        }
      }
    } catch { sseErrors++; }
    finally { ctrl.abort(); }
  })().catch(() => { sseErrors++; }));
}

await Promise.all([
  ...Array.from({ length: HTTP_CONCURRENCY }, () => httpLoop()),
  ...Array.from({ length: SSR_CONCURRENCY }, () => ssrLoop()),
  ...wsTasks,
  ...sseTasks,
]);
void stopLoop;

const elapsedMs = performance.now() - start;
const results = {
  httpJson: summary(httpLat, httpErrors, httpTotal),
  ssr: summary(ssrLat, ssrErrors, ssrTotal),
  wsEcho: summary(wsLat, wsErrors, wsLat.length + wsErrors),
  sseInterEvent: summary(sseLat, sseErrors, sseLat.length),
};

const stats = (await (await fetch(`${base}/api/realtime/stats`)).json()) as {
  ws: { active: number; dropped: number; backpressured: number };
  sse: { active: number; aborted: number; cleanupCount: number };
};

const result = {
  feature: 'US5 — Mixed-Load Baseline (HTTP JSON + SSR + WS + SSE)',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: (await Bun.$`node --version`.text()).trim(),
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      elysia: (await Bun.file(resolve(ROOT, 'node_modules/elysia/package.json')).json()).version,
      react: (await Bun.file(resolve(ROOT, 'node_modules/react/package.json')).json()).version,
      vite: (await Bun.file(resolve(ROOT, 'node_modules/vite/package.json')).json()).version,
    },
  },
  command: 'bun run bench/mixed-load.ts',
  workload: {
    durationMs: DURATION_MS,
    actualElapsedMs: Number(elapsedMs.toFixed(2)),
    httpConcurrency: HTTP_CONCURRENCY,
    ssrConcurrency: SSR_CONCURRENCY,
    wsClients: WS_CLIENTS,
    wsMessagesPerClient: WS_MESSAGES_PER_CLIENT,
    sseClients: SSE_CLIENTS,
    sseEventsPerClient: SSE_EVENTS_PER_CLIENT,
    note: 'Single Bun/Elysia process on loopback 127.0.0.1; Bun native fetch/WebSocket harness.',
  },
  results,
  realtimeStatsAfter: stats,
  rssBytes: process.memoryUsage().rss,
  externalLoadTools: 'oha/autocannon/k6: NOT RUN (absent on host; Bun native harness used)',
  declaredBaseline: 'N/A — first Gate A mixed-load baseline; no optimization performed before measurement.',
};

await rt.stop();
await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US5 mixed-load raw output written to ${OUT}`);
console.log(`HTTP ${results.httpJson.throughputPerSec} rps p99=${results.httpJson.latencyMs.p99}ms | SSR ${results.ssr.throughputPerSec} rps p99=${results.ssr.latencyMs.p99}ms | WS p99=${results.wsEcho.latencyMs.p99}ms | SSE p99=${results.sseInterEvent.latencyMs.p99}ms`);
process.exit(0);
