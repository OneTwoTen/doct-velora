import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { createElement as CreateElement } from 'react';
import type { renderToReadableStream as RenderToReadableStream } from 'react-dom/server';
import { loadConfig } from '../../../packages/core/src/index';
import { createApp, registerWsChannel } from '../../../packages/transport-elysia/src/index';

const requireFromRenderer = createRequire(
  new URL('../../../packages/renderer-react/package.json', import.meta.url),
);
const { createElement } = requireFromRenderer('react') as { createElement: typeof CreateElement };
const { renderToReadableStream } = requireFromRenderer('react-dom/server') as {
  renderToReadableStream: typeof RenderToReadableStream;
};

const WS_SAMPLES = 400;
const SSR_CONCURRENCY = 4;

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

function SsrPage() {
  const items = Array.from({ length: 40 }, (_, i) => createElement('li', { key: i }, `Item ${i}`));
  return createElement('html', null, createElement('body', null, createElement('ul', null, items)));
}

async function sampleWs(url: string, count: number): Promise<number[]> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve) => ws.addEventListener('open', () => resolve(), { once: true }));
  let pending: (() => void) | null = null;
  ws.addEventListener('message', () => pending?.());

  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      pending = resolve;
      ws.send(`ping-${i}`);
    });
    out.push(performance.now() - start);
  }
  ws.close(1000, 'done');
  await new Promise<void>((resolve) => ws.addEventListener('close', () => resolve(), { once: true }));
  return out;
}

const config = loadConfig({
  name: '@doct-velora/gate-d-r9-bench',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const app = createApp({ config });
app.native()
  .get('/api/items', () => ({ ok: true, items: [1, 2, 3, 4, 5] }))
  .get('/ssr', async () => {
    const stream = await renderToReadableStream(createElement(SsrPage));
    return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });

registerWsChannel<string>(app, {
  path: '/ws',
  delivery: 'local',
  onMessage(msg, ctx) {
    ctx.send(msg);
  },
});

const server = await app.listen({ port: 0, hostname: '127.0.0.1' });

try {
  const baseUrl = `http://127.0.0.1:${server.port}`;
  const wsUrl = `ws://127.0.0.1:${server.port}/ws`;

  // Idle baseline
  const idleWs = await sampleWs(wsUrl, WS_SAMPLES);

  // Mixed load: concurrent SSR + API requests while sampling WS echo latency
  let running = true;
  let ssrCount = 0;
  let apiCount = 0;
  let errors = 0;

  const ssrWorkers = Array.from({ length: SSR_CONCURRENCY }, async () => {
    while (running) {
      try {
        const res = await fetch(`${baseUrl}/ssr`);
        await res.text();
        if (res.ok) ssrCount += 1;
        else errors += 1;
      } catch {
        errors += 1;
      }
    }
  });

  const apiWorker = (async () => {
    while (running) {
      try {
        const res = await fetch(`${baseUrl}/api/items`);
        await res.json();
        if (res.ok) apiCount += 1;
        else errors += 1;
      } catch {
        errors += 1;
      }
    }
  })();

  const mixedWs = await sampleWs(wsUrl, WS_SAMPLES);
  running = false;
  await Promise.all([...ssrWorkers, apiWorker]);

  const idleStats = summarize(idleWs);
  const mixedStats = summarize(mixedWs);
  const deltaP99Ms = Number((mixedStats.p99Ms - idleStats.p99Ms).toFixed(4));
  const adr07ThresholdMs = 5;

  const outDir = join(import.meta.dir, '../../../docs/research/gate-d/raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'R9-mixed-load-ssr-api-ws',
    env: {
      bun: Bun.version,
      platform: process.platform,
      arch: process.arch,
      command: 'bun run examples/gate-d-fixture/bench/r9-mixed-load.ts',
    },
    workload: { wsSamples: WS_SAMPLES, ssrConcurrency: SSR_CONCURRENCY, ssrCompleted: ssrCount, apiCompleted: apiCount, errors },
    wsIdle: idleStats,
    wsUnderMixedLoad: mixedStats,
    deltaP99Ms,
    adr07ThresholdMs,
    withinSingleProcessBudget: mixedStats.p99Ms <= adr07ThresholdMs && errors === 0,
  };

  writeFileSync(join(outDir, 'r9-mixed-load.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await app.shutdown({ timeoutMs: 2_000 });
}
