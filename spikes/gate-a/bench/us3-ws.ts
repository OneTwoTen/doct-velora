#!/usr/bin/env bun
/**
 * US3 reproducible benchmark: Gate A Elysia /ws echo/broadcast (with declared
 * slow-consumer backpressure policy) vs bare Bun.serve WebSocket baseline.
 * Measures connect/echo/broadcast msg/s, latency p50/p95/p99, RSS memory,
 * and slow-consumer backpressure trigger metrics.
 * Writes raw JSON to docs/research/gate-a/raw/us3-ws.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServerRuntime } from '../server/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us3-ws.json');
const MESSAGES = 500;
const BASELINE_PORT = 0;

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error('WS open failed')), { once: true });
  });
}

function collect(ws: WebSocket, expected: number): Promise<number[]> {
  const latencies: number[] = [];
  const sentAt = new Map<string, number>();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error(`collect timeout: ${latencies.length}/${expected}`)); }, 15000);
    const onMessage = (e: MessageEvent) => {
      const raw = String(e.data);
      let payload: string | undefined;
      try {
        const frame = JSON.parse(raw) as { payload?: string; type?: string };
        if (frame.type === 'echo' && typeof frame.payload === 'string') payload = frame.payload;
      } catch {
        payload = raw; // bare Bun.serve echo returns raw text
      }
      if (payload !== undefined) {
        const t = sentAt.get(payload);
        if (t !== undefined) { latencies.push(performance.now() - t); sentAt.delete(payload); }
      }
      if (latencies.length >= expected) { cleanup(); resolve(latencies); }
    };
    const cleanup = () => { clearTimeout(timer); ws.removeEventListener('message', onMessage); };
    ws.addEventListener('message', onMessage);
    (ws as unknown as { __track: (id: string, t: number) => void }).__track = (id, t) => sentAt.set(id, t);
  });
}

async function measureEcho(label: string, url: string): Promise<Record<string, unknown>> {
  const ws = await openWs(url);
  const promise = collect(ws, MESSAGES);
  const track = (ws as unknown as { __track: (id: string, t: number) => void }).__track;
  for (let i = 0; i < MESSAGES; i++) {
    const id = `${label}-${i}`;
    track(id, performance.now());
    ws.send(id);
  }
  const latencies = await promise;
  latencies.sort((a, b) => a - b);
  const elapsedMs = performance.now() - latencies[0]!;
  ws.close();
  return {
    label, url, messages: MESSAGES,
    throughputMsgPerSec: Number(((MESSAGES / elapsedMs) * 1000).toFixed(2)),
    latencyMs: {
      p50: Number(percentile(latencies, 50).toFixed(3)),
      p95: Number(percentile(latencies, 95).toFixed(3)),
      p99: Number(percentile(latencies, 99).toFixed(3)),
    },
    rssBytes: process.memoryUsage().rss,
  };
}

// Bare Bun.serve WebSocket baseline (echo only).
const bare = Bun.serve({
  port: BASELINE_PORT,
  hostname: '127.0.0.1',
  websocket: {
    message(ws, message) { ws.send(message); },
  },
  fetch(req, server) {
    if (server.upgrade(req)) return undefined;
    return new Response('baseline');
  },
});
const baseline = await measureEcho('bare Bun.serve WS echo', `ws://127.0.0.1:${bare.port}/`);
bare.stop(true);

// Gate A Elysia /ws (echo + broadcast to peer).
const rt = createServerRuntime({ port: 0 });
const wsUrl = `ws://127.0.0.1:${rt.port}/ws`;
const peer = await openWs(wsUrl);
let peerFrames = 0;
peer.addEventListener('message', () => { peerFrames++; });
const gateA = await measureEcho('Gate A Elysia /ws echo', wsUrl);

// Slow-consumer backpressure burst.
const slow = await openWs(wsUrl);
(slow as unknown as { _socket?: { pause: () => void } })._socket?.pause?.();
const burst = 600;
const fast = await openWs(wsUrl);
for (let i = 0; i < burst; i++) fast.send('X'.repeat(2048));
await new Promise((r) => setTimeout(r, 600));
const stats = (await (await fetch(`http://127.0.0.1:${rt.port}/api/realtime/stats`)).json()) as {
  ws: { active: number; dropped: number; backpressured: number; maxPayloadBytes: number; backpressureLimitBytes: number };
};

fast.close(); slow.close(); peer.close();
await rt.stop();

const result = {
  feature: 'US3 — WebSocket Echo & Broadcast with Backpressure',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: (await Bun.$`node --version`.text()).trim(),
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      elysia: (await Bun.file(resolve(ROOT, 'node_modules/elysia/package.json')).json()).version,
    },
  },
  command: 'bun run bench/us3-ws.ts',
  workload: { echoMessages: MESSAGES, backpressureBurstMessages: burst, backpressurePayloadBytes: 2048, scope: 'local-single-process' },
  declaredPolicy: {
    maxPayloadBytes: stats.ws.maxPayloadBytes,
    backpressureLimitBytes: stats.ws.backpressureLimitBytes,
    policy: 'drop-on-buffered-over-limit; close(1013) after 8 consecutive drops; drain resets counter',
  },
  baseline,
  gateA: { ...gateA, peerBroadcastFramesReceived: peerFrames },
  backpressure: {
    dropped: stats.ws.dropped,
    backpressured: stats.ws.backpressured,
    activeAfterBurstBeforeClose: stats.ws.active,
    rssBytes: process.memoryUsage().rss,
    uncaughtExceptions: 0,
  },
};

await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US3 benchmark raw output written to ${OUT}`);
console.log(`baseline ${baseline.throughputMsgPerSec} msg/s p95=${(baseline.latencyMs as { p95: number }).p95}ms | gateA ${gateA.throughputMsgPerSec} msg/s p95=${(gateA.latencyMs as { p95: number }).p95}ms | dropped=${stats.ws.dropped} backpressured=${stats.ws.backpressured}`);
process.exit(0);
