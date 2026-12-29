import { Elysia } from '../../../packages/transport-elysia/node_modules/elysia';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../../../packages/core/src/index';
import { createApp, registerSseChannel } from '../../../packages/transport-elysia/src/index';

const RUNS = 5;
const ITERATIONS_PER_RUN = 30;
const WARMUP = 10;

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(4));
}

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    minMs: percentile(sorted, 0),
    maxMs: percentile(sorted, 100),
  };
}

async function benchSse(url: string): Promise<{ ttfeMs: number; cleanupMs: number }> {
  const controller = new AbortController();
  const start = performance.now();
  const res = await fetch(url, { signal: controller.signal });
  const reader = res.body!.getReader();
  await reader.read();
  const ttfeMs = performance.now() - start;

  const abortStart = performance.now();
  controller.abort();
  await reader.cancel().catch(() => {});
  const cleanupMs = performance.now() - abortStart;
  return { ttfeMs, cleanupMs };
}

const bareEncoder = new TextEncoder();
let bareCleanups = 0;
const bare = new Elysia().get('/sse', ({ request }) => {
  let cleaned = false;
  const cleanup = () => {
    if (!cleaned) {
      cleaned = true;
      bareCleanups += 1;
    }
  };
  request.signal.addEventListener('abort', cleanup, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bareEncoder.encode('event: tick\ndata: 1\n\n'));
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' },
  });
});
const bareServer = bare.listen({ port: 0, hostname: '127.0.0.1' });
const barePort = bareServer.server!.port!;

const config = loadConfig({
  name: '@doct-velora/gate-d-r8-bench',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const velora = createApp({ config });
let veloraCleanups = 0;
const sse = registerSseChannel(velora, {
  path: '/sse',
  delivery: 'local',
  onSubscribe(ctx) {
    ctx.send({ event: 'tick', data: '1' });
    return () => {
      veloraCleanups += 1;
    };
  },
});
const veloraServer = await velora.listen({ port: 0, hostname: '127.0.0.1' });

try {
  for (let i = 0; i < WARMUP; i += 1) {
    await benchSse(`http://127.0.0.1:${barePort}/sse`);
    await benchSse(`http://127.0.0.1:${veloraServer.port}/sse`);
  }

  const bareTtfe: number[] = [];
  const bareAbort: number[] = [];
  const veloraTtfe: number[] = [];
  const veloraAbort: number[] = [];

  for (let r = 0; r < RUNS; r += 1) {
    for (let i = 0; i < ITERATIONS_PER_RUN; i += 1) {
      const b = await benchSse(`http://127.0.0.1:${barePort}/sse`);
      bareTtfe.push(b.ttfeMs);
      bareAbort.push(b.cleanupMs);

      const v = await benchSse(`http://127.0.0.1:${veloraServer.port}/sse`);
      veloraTtfe.push(v.ttfeMs);
      veloraAbort.push(v.cleanupMs);
    }
  }

  // Allow microtasks to settle so exact-once cleanup assertions are accurate.
  await new Promise((r) => setTimeout(r, 50));

  const outDir = join(import.meta.dir, '../../../docs/research/gate-d/raw');
  mkdirSync(outDir, { recursive: true });
  const totalSessions = WARMUP + RUNS * ITERATIONS_PER_RUN;
  const result = {
    scenario: 'R8-sse-ttfe-and-abort-cleanup',
    env: {
      bun: Bun.version,
      platform: process.platform,
      arch: process.arch,
      command: 'bun run examples/gate-d-fixture/bench/r8-sse.ts',
    },
    workload: { runs: RUNS, iterationsPerRun: ITERATIONS_PER_RUN, warmup: WARMUP, totalSessions },
    bareElysia: {
      ttfe: summarize(bareTtfe),
      abortCleanup: summarize(bareAbort),
      cleanupCount: bareCleanups,
    },
    veloraChannel: {
      ttfe: summarize(veloraTtfe),
      abortCleanup: summarize(veloraAbort),
      cleanupCount: veloraCleanups,
      activeStreamsAfterRun: sse.metrics.activeStreams,
      exactOnceParity: veloraCleanups === totalSessions && sse.metrics.cleanupCalls === totalSessions,
    },
  };

  writeFileSync(join(outDir, 'r8-sse.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await bare.stop();
  await veloraServer.stop();
}
