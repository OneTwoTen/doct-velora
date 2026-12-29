import { Elysia } from '../../../packages/transport-elysia/node_modules/elysia';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../../../packages/core/src/index';
import { createApp, registerWsChannel } from '../../../packages/transport-elysia/src/index';

const RUNS = 5;
const MESSAGES_PER_RUN = 500;
const WARMUP_MESSAGES = 100;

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

async function benchWs(url: string, count: number): Promise<{ latenciesMs: number[]; msgPerSec: number }> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', (e) => reject(e), { once: true });
  });

  const latenciesMs: number[] = [];
  let pendingResolve: (() => void) | null = null;
  ws.addEventListener('message', () => {
    pendingResolve?.();
  });

  const totalStart = performance.now();
  for (let i = 0; i < count; i += 1) {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      pendingResolve = resolve;
      ws.send(JSON.stringify({ text: `msg-${i}` }));
    });
    latenciesMs.push(performance.now() - start);
  }
  const totalSec = (performance.now() - totalStart) / 1000;

  ws.close(1000, 'done');
  await new Promise<void>((resolve) => ws.addEventListener('close', () => resolve(), { once: true }));
  return { latenciesMs, msgPerSec: Number((count / totalSec).toFixed(2)) };
}

const bare = new Elysia().ws('/ws', {
  message(ws, msg) {
    ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  },
});
const bareServer = bare.listen({ port: 0, hostname: '127.0.0.1' });
const barePort = bareServer.server!.port!;

const config = loadConfig({
  name: '@doct-velora/gate-d-r7-bench',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const velora = createApp({ config });
const channel = registerWsChannel<{ text: string }>(velora, {
  path: '/ws',
  delivery: 'local',
  policy: 'public',
  validateMessage(raw) {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj === 'object' && typeof (obj as { text?: unknown }).text === 'string') {
      return { ok: true, value: { text: (obj as { text: string }).text } };
    }
    return { ok: false, message: 'invalid' };
  },
  onMessage(msg, ctx) {
    ctx.send(JSON.stringify(msg));
  },
});
const veloraServer = await velora.listen({ port: 0, hostname: '127.0.0.1' });

try {
  // Warm-up (excluded from measured runs)
  await benchWs(`ws://127.0.0.1:${barePort}/ws`, WARMUP_MESSAGES);
  await benchWs(`ws://127.0.0.1:${veloraServer.port}/ws`, WARMUP_MESSAGES);

  const bareLatencies: number[] = [];
  const bareRates: number[] = [];
  const veloraLatencies: number[] = [];
  const veloraRates: number[] = [];

  for (let r = 0; r < RUNS; r += 1) {
    const b = await benchWs(`ws://127.0.0.1:${barePort}/ws`, MESSAGES_PER_RUN);
    bareLatencies.push(...b.latenciesMs);
    bareRates.push(b.msgPerSec);

    const v = await benchWs(`ws://127.0.0.1:${veloraServer.port}/ws`, MESSAGES_PER_RUN);
    veloraLatencies.push(...v.latenciesMs);
    veloraRates.push(v.msgPerSec);
  }

  const outDir = join(import.meta.dir, '../../../docs/research/gate-d/raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'R7-ws-echo-validated',
    env: {
      bun: Bun.version,
      platform: process.platform,
      arch: process.arch,
      command: 'bun run examples/gate-d-fixture/bench/r7-ws.ts',
    },
    workload: { runs: RUNS, messagesPerRun: MESSAGES_PER_RUN, warmupMessages: WARMUP_MESSAGES },
    bareElysia: {
      ...summarize(bareLatencies),
      medianMsgPerSec: percentile(bareRates.sort((a, b) => a - b), 50),
    },
    veloraChannel: {
      ...summarize(veloraLatencies),
      medianMsgPerSec: percentile(veloraRates.sort((a, b) => a - b), 50),
      metrics: {
        sent: channel.metrics.sent,
        dropped: channel.metrics.dropped,
        backpressured: channel.metrics.backpressured,
        schemaErrors: channel.metrics.schemaErrors,
      },
    },
  };

  writeFileSync(join(outDir, 'r7-ws.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await bare.stop();
  await veloraServer.stop();
}
