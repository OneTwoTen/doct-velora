#!/usr/bin/env bun
/**
 * US4 reproducible benchmark: Gate A Elysia /sse vs bare Bun.serve SSE baseline.
 * Measures time-to-first-event (TTFE), event delivery throughput, p50/p95/p99
 * inter-event jitter, and abort cleanup latency (ms until active producer = 0).
 * Writes raw JSON to docs/research/gate-a/raw/us4-sse.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServerRuntime } from '../server/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us4-sse.json');
const EVENTS = 60;

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

async function measureStream(label: string, url: string, signal?: AbortSignal) {
  const t0 = performance.now();
  const res = await fetch(url, { signal });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let ttfeMs = 0;
  let lastArrival = 0;
  const arrivals: number[] = [];
  let seq = -1;
  let outOfOrder = 0;
  let events = 0;

  while (events < EVENTS) {
    const { done, value } = await reader.read();
    if (done) break;
    const now = performance.now();
    buf += dec.decode(value, { stream: true });
    const parts = buf.split('\n\n');
    buf = parts.pop()!;
    for (const part of parts) {
      if (!part) continue;
      const id = Number(part.match(/^id: (\d+)$/m)?.[1] ?? -1);
      if (id !== -1) {
        if (id !== seq + 1) outOfOrder++;
        seq = id;
      }
      if (ttfeMs === 0) ttfeMs = now - t0;
      if (lastArrival > 0) arrivals.push(now - lastArrival);
      lastArrival = now;
      events++;
    }
  }
  arrivals.sort((a, b) => a - b);
  const elapsedMs = performance.now() - t0;
  return {
    label,
    events,
    outOfOrder,
    contentType: res.headers.get('content-type'),
    ttfeMs: Number(ttfeMs.toFixed(3)),
    eventThroughputPerSec: Number(((events / elapsedMs) * 1000).toFixed(2)),
    interEventMs: {
      p50: Number(percentile(arrivals, 50).toFixed(3)),
      p95: Number(percentile(arrivals, 95).toFixed(3)),
      p99: Number(percentile(arrivals, 99).toFixed(3)),
    },
    rssBytes: process.memoryUsage().rss,
    reader,
  };
}

// Bare Bun.serve SSE baseline.
const bare = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch() {
    let seq = 0;
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      start(controller) {
        let closed = false;
        const emit = () => {
          if (closed) return;
          try {
            controller.enqueue(enc.encode(`id: ${seq}\ndata: ${JSON.stringify({ sequence: seq })}\n\n`));
          } catch { closed = true; return; }
          seq++;
          setTimeout(emit, 10);
        };
        emit();
      },
      cancel() { /* timer self-terminates on enqueue failure */ },
    }), { headers: { 'content-type': 'text/event-stream' } });
  },
});
const baseline = await measureStream('bare Bun.serve SSE', `http://127.0.0.1:${bare.port}/sse`);
await baseline.reader.cancel().catch(() => {});
bare.stop(true);

// Gate A Elysia /sse.
const rt = createServerRuntime({ port: 0 });
const base = `http://127.0.0.1:${rt.port}`;
const ctrl = new AbortController();
const gateA = await measureStream('Gate A Elysia /sse', `${base}/sse`, ctrl.signal);

const beforeAbort = (await (await fetch(`${base}/api/realtime/stats`)).json()) as {
  sse: { active: number; aborted: number; cleanupCount: number };
};
const abortStart = performance.now();
ctrl.abort();
let active = beforeAbort.sse.active;
const deadline = Date.now() + 2000;
while (active > 0 && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 2));
  active = (await (await fetch(`${base}/api/realtime/stats`)).json() as { sse: { active: number } }).sse.active;
}
const abortCleanupMs = Number((performance.now() - abortStart).toFixed(3));
const afterAbort = (await (await fetch(`${base}/api/realtime/stats`)).json()) as {
  sse: { active: number; aborted: number; cleanupCount: number };
};

await rt.stop();

const result = {
  feature: 'US4 — SSE Stream with Client Abort Cancellation',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: (await Bun.$`node --version`.text()).trim(),
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      elysia: (await Bun.file(resolve(ROOT, 'node_modules/elysia/package.json')).json()).version,
    },
  },
  command: 'bun run bench/us4-sse.ts',
  workload: { eventsPerStream: EVENTS, producerIntervalMs: 10, scope: 'local-single-process' },
  baseline: { ...baseline, reader: undefined },
  gateA: { ...gateA, reader: undefined },
  abortCleanup: {
    activeBeforeAbort: beforeAbort.sse.active,
    activeAfterAbort: afterAbort.sse.active,
    abortedCount: afterAbort.sse.aborted,
    cleanupCount: afterAbort.sse.cleanupCount,
    abortCleanupMs,
    exactlyOnce: afterAbort.sse.cleanupCount === 1,
  },
  notRun: {
    unboundedNoAbortProducer: 'NOT RUN — unbounded producer work without cancellation is unsafe by design (plan.md Per-Feature Deliverable Matrix).',
  },
};

await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US4 benchmark raw output written to ${OUT}`);
console.log(`baseline TTFE=${baseline.ttfeMs}ms ${baseline.eventThroughputPerSec} ev/s | gateA TTFE=${gateA.ttfeMs}ms ${gateA.eventThroughputPerSec} ev/s | abort cleanup=${abortCleanupMs}ms count=${afterAbort.sse.cleanupCount}`);
process.exit(0);
