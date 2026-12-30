import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { createElement as CreateElement } from 'react';
import type { renderToReadableStream as RenderToReadableStream } from 'react-dom/server';
import { loadConfig } from '../../../../packages/core/src/index';
import { createApp, registerWsChannel } from '../../../../packages/transport-elysia/src/index';

const requireFromRenderer = createRequire(
  new URL('../../../../packages/renderer-react/package.json', import.meta.url),
);
const { createElement } = requireFromRenderer('react') as { createElement: typeof CreateElement };
const { renderToReadableStream } = requireFromRenderer('react-dom/server') as {
  renderToReadableStream: typeof RenderToReadableStream;
};

const ROUNDS = 5;
const WS_SAMPLES_PER_ROUND = 300;
const SSR_TIERS = [4, 8];

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(4));
}

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
  const variance = samples.reduce((acc, v) => acc + (v - mean) ** 2, 0) / Math.max(1, samples.length);
  return {
    samples: samples.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    minMs: percentile(sorted, 0),
    maxMs: percentile(sorted, 100),
    meanMs: Number(mean.toFixed(4)),
    stdevMs: Number(Math.sqrt(variance).toFixed(4)),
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

  // Warmup 20 messages
  for (let i = 0; i < 20; i += 1) {
    await new Promise<void>((resolve) => {
      pending = resolve;
      ws.send(`warm-${i}`);
    });
  }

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
  name: '@doct-velora/r9-sustained-bench',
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

  const idleSamples: number[] = [];
  for (let r = 0; r < ROUNDS; r += 1) {
    idleSamples.push(...(await sampleWs(wsUrl, WS_SAMPLES_PER_ROUND)));
  }
  const idleSummary = summarize(idleSamples);

  const tiers: Record<string, unknown> = {};
  for (const ssrConcurrency of SSR_TIERS) {
    const roundStats = [];
    const allWs: number[] = [];
    let totalSsr = 0;
    let totalApi = 0;
    let totalErrors = 0;
    const rssStart = process.memoryUsage().rss;

    for (let r = 0; r < ROUNDS; r += 1) {
      let running = true;
      let ssrCount = 0;
      let apiCount = 0;
      let errors = 0;
      const t0 = performance.now();

      const ssrWorkers = Array.from({ length: ssrConcurrency }, async () => {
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

      const apiWorkers = Array.from({ length: 2 }, async () => {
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
      });

      const wsSamples = await sampleWs(wsUrl, WS_SAMPLES_PER_ROUND);
      running = false;
      await Promise.all([...ssrWorkers, ...apiWorkers]);
      const elapsedSec = (performance.now() - t0) / 1000;

      allWs.push(...wsSamples);
      totalSsr += ssrCount;
      totalApi += apiCount;
      totalErrors += errors;
      roundStats.push({
        round: r + 1,
        ssrCompleted: ssrCount,
        ssrRps: Number((ssrCount / elapsedSec).toFixed(1)),
        apiCompleted: apiCount,
        apiRps: Number((apiCount / elapsedSec).toFixed(1)),
        errors,
        ws: summarize(wsSamples),
      });
    }

    const rssEnd = process.memoryUsage().rss;
    const aggregate = summarize(allWs);
    tiers[`ssrConcurrency_${ssrConcurrency}`] = {
      ssrConcurrency,
      apiConcurrency: 2,
      rounds: roundStats,
      aggregateWs: aggregate,
      deltaP99Ms: Number((aggregate.p99Ms - idleSummary.p99Ms).toFixed(4)),
      totalSsrCompleted: totalSsr,
      totalApiCompleted: totalApi,
      totalErrors,
      rssDeltaMb: Number(((rssEnd - rssStart) / (1024 * 1024)).toFixed(2)),
      withinAdr07Budget5ms: aggregate.p99Ms <= 5 && totalErrors === 0,
    };
  }

  const outDir = join(import.meta.dir, '../raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'supplemental-r9-sustained-mixed-load',
    recordedAt: new Date().toISOString(),
    env: {
      bun: Bun.version,
      node: 'N/A (100% Bun per ADR-14)',
      platform: process.platform,
      arch: process.arch,
      command: 'bun run docs/research/linux-x64-bun150/scripts/r9-sustained-mixed-load.ts',
    },
    workload: {
      roundsPerTier: ROUNDS,
      wsSamplesPerRound: WS_SAMPLES_PER_ROUND,
      totalWsSamplesPerTier: ROUNDS * WS_SAMPLES_PER_ROUND,
      ssrTiers: SSR_TIERS,
      apiConcurrency: 2,
    },
    wsIdle: idleSummary,
    tiers,
    adr07ThresholdMs: 5,
  };

  writeFileSync(join(outDir, 'supplemental-r9-sustained.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await app.shutdown({ timeoutMs: 2_000 });
}
