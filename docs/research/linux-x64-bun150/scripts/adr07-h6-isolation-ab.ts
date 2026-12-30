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

const WS_SAMPLES = 600;
const WARMUP_WS_SAMPLES = 150;
const AUTH_SAMPLES = 50;
const ADR07_THRESHOLD_MS = 5;
const SHARED_TOKEN = 'velora-h6-local-bench-token';

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(4));
}

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    samples: samples.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    minMs: percentile(sorted, 0),
    maxMs: percentile(sorted, 100),
  };
}

function SsrPage(props: { itemsCount: number }) {
  const items = Array.from({ length: props.itemsCount }, (_, i) => createElement('li', { key: i }, `Item ${i}`));
  return createElement('html', null, createElement('body', null, createElement('ul', null, items)));
}

async function sampleWs(url: string, count: number): Promise<number[]> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', (err) => reject(err), { once: true });
  });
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

async function sampleAuthHandshake(url: string, count: number): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = performance.now();
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    out.push(performance.now() - start);
    ws.close(1000, 'done');
    await new Promise<void>((resolve) => ws.addEventListener('close', () => resolve(), { once: true }));
  }
  return out;
}

function buildServer(role: 'all' | 'ssr' | 'ws') {
  const config = loadConfig({
    name: `@doct-velora/adr07-h6-${role}`,
    rootDir: import.meta.dir,
    routeGlob: 'none',
    env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
  });
  const app = createApp({ config });
  if (role === 'all' || role === 'ssr') {
    app.native()
      .get('/api/items', () => ({ ok: true, items: [1, 2, 3, 4, 5] }))
      .get('/ssr', async ({ query }) => {
        const count = Number(query.items ?? '40');
        const stream = await renderToReadableStream(createElement(SsrPage, { itemsCount: count }));
        return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      });
  }
  if (role === 'all' || role === 'ws') {
    registerWsChannel<string>(app, {
      path: '/ws',
      delivery: 'local',
      authorize(req) {
        const url = new URL(req.url);
        const token = url.searchParams.get('token');
        return token === SHARED_TOKEN ? { ok: true, principal: { id: 'h6-client' } } : { ok: false, status: 401 };
      },
      onMessage(msg, ctx) {
        ctx.send(msg);
      },
    });
  }
  return app;
}

// Child mode: spawn an isolated server process and print READY:<port>
const roleArg = process.argv.indexOf('--serve');
if (roleArg >= 0) {
  const role = (process.argv[roleArg + 1] ?? 'all') as 'all' | 'ssr' | 'ws';
  const app = buildServer(role);
  const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
  console.log(`READY:${server.port}:${Math.round(process.memoryUsage.rss() / 1024 / 1024 * 100) / 100}`);

  process.stdin.resume();
  process.stdin.on('data', async (chunk) => {
    const cmd = chunk.toString().trim();
    if (cmd === 'RSS') {
      console.log(`RSS:${(process.memoryUsage.rss() / 1024 / 1024).toFixed(2)}`);
    } else if (cmd === 'STOP') {
      await app.shutdown({ timeoutMs: 2_000 });
      process.exit(0);
    }
  });
  await new Promise(() => {});
}

interface SpawnedProc {
  port: number;
  getRssMb(): Promise<number>;
  stop(): Promise<void>;
}

async function spawnServer(role: 'all' | 'ssr' | 'ws'): Promise<SpawnedProc> {
  const proc = Bun.spawn([process.execPath, import.meta.path, '--serve', role], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  async function nextLine(): Promise<string> {
    for (;;) {
      const nl = buffer.indexOf('\n');
      if (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line.length > 0) return line;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error(`Child (${role}) exited prematurely`);
      buffer += decoder.decode(value, { stream: true });
    }
  }

  const readyLine = await nextLine();
  const parts = readyLine.split(':');
  if (parts[0] !== 'READY') throw new Error(`Unexpected child output: ${readyLine}`);
  const port = Number(parts[1]);

  return {
    port,
    async getRssMb() {
      proc.stdin.write('RSS\n');
      await proc.stdin.flush();
      const line = await nextLine();
      const [tag, val] = line.split(':');
      if (tag !== 'RSS') throw new Error(`Unexpected RSS output: ${line}`);
      return Number(val);
    },
    async stop() {
      proc.stdin.write('STOP\n');
      await proc.stdin.flush();
      proc.stdin.end();
      await proc.exited;
    },
  };
}

async function runTier(
  ssrBaseUrl: string,
  wsUrl: string,
  opts: { name: string; ssrConcurrency: number; apiConcurrency: number; itemsCount: number },
) {
  // Warmup SSR + API + WS
  await Promise.all([
    ...Array.from({ length: opts.ssrConcurrency }, () => fetch(`${ssrBaseUrl}/ssr?items=${opts.itemsCount}`).then((r) => r.text())),
    ...Array.from({ length: opts.apiConcurrency }, () => fetch(`${ssrBaseUrl}/api/items`).then((r) => r.json())),
  ]);
  await sampleWs(wsUrl, WARMUP_WS_SAMPLES);

  let running = true;
  let ssrCompleted = 0;
  let apiCompleted = 0;
  let errors = 0;

  const ssrWorkers = Array.from({ length: opts.ssrConcurrency }, async () => {
    while (running) {
      try {
        const res = await fetch(`${ssrBaseUrl}/ssr?items=${opts.itemsCount}`);
        await res.text();
        if (res.ok) ssrCompleted += 1;
        else errors += 1;
      } catch {
        errors += 1;
      }
    }
  });

  const apiWorkers = Array.from({ length: opts.apiConcurrency }, async () => {
    while (running) {
      try {
        const res = await fetch(`${ssrBaseUrl}/api/items`);
        await res.json();
        if (res.ok) apiCompleted += 1;
        else errors += 1;
      } catch {
        errors += 1;
      }
    }
  });

  const started = performance.now();
  const wsSamples = await sampleWs(wsUrl, WS_SAMPLES);
  const durationSec = (performance.now() - started) / 1000;
  running = false;
  await Promise.all([...ssrWorkers, ...apiWorkers]);

  const wsStats = summarize(wsSamples);
  return {
    tier: opts.name,
    ssrConcurrency: opts.ssrConcurrency,
    apiConcurrency: opts.apiConcurrency,
    itemsCount: opts.itemsCount,
    durationSec: Number(durationSec.toFixed(3)),
    ssrCompleted,
    ssrRps: Number((ssrCompleted / durationSec).toFixed(2)),
    apiCompleted,
    errors,
    wsUnderLoad: wsStats,
    withinAdr07Budget: wsStats.p99Ms <= ADR07_THRESHOLD_MS && errors === 0,
  };
}

const tiers = [
  { name: 'light_4ssr_2api_40items', ssrConcurrency: 4, apiConcurrency: 2, itemsCount: 40 },
  { name: 'heavy_8ssr_2api_400items', ssrConcurrency: 8, apiConcurrency: 2, itemsCount: 400 },
];

// Arm 1: Single-process
const singleProc = await spawnServer('all');
let armSingle: unknown;
try {
  const ssrBaseUrl = `http://127.0.0.1:${singleProc.port}`;
  const wsUrl = `ws://127.0.0.1:${singleProc.port}/ws?token=${SHARED_TOKEN}`;
  const idleRssMb = await singleProc.getRssMb();
  await sampleWs(wsUrl, WARMUP_WS_SAMPLES);
  const wsIdle = summarize(await sampleWs(wsUrl, WS_SAMPLES));
  const wsAuthHandshake = summarize(await sampleAuthHandshake(wsUrl, AUTH_SAMPLES));
  const tierResults = [];
  for (const tier of tiers) {
    tierResults.push(await runTier(ssrBaseUrl, wsUrl, tier));
  }
  const loadRssMb = await singleProc.getRssMb();
  armSingle = {
    topology: 'single-process (SSR + API + WS in 1 Bun process)',
    processes: 1,
    rssIdleMb: idleRssMb,
    rssLoadMb: loadRssMb,
    wsIdle,
    wsAuthHandshake,
    tiers: tierResults,
  };
} finally {
  await singleProc.stop();
}

// Arm 2: Isolated WS process
const ssrProc = await spawnServer('ssr');
const wsProc = await spawnServer('ws');
let armIsolated: unknown;
try {
  const ssrBaseUrl = `http://127.0.0.1:${ssrProc.port}`;
  const wsUrl = `ws://127.0.0.1:${wsProc.port}/ws?token=${SHARED_TOKEN}`;
  const idleRssSsr = await ssrProc.getRssMb();
  const idleRssWs = await wsProc.getRssMb();
  await sampleWs(wsUrl, WARMUP_WS_SAMPLES);
  const wsIdle = summarize(await sampleWs(wsUrl, WS_SAMPLES));
  const wsAuthHandshake = summarize(await sampleAuthHandshake(wsUrl, AUTH_SAMPLES));
  const tierResults = [];
  for (const tier of tiers) {
    tierResults.push(await runTier(ssrBaseUrl, wsUrl, tier));
  }
  const loadRssSsr = await ssrProc.getRssMb();
  const loadRssWs = await wsProc.getRssMb();
  armIsolated = {
    topology: 'isolated-ws (SSR+API process + separate WS process with shared-token auth)',
    processes: 2,
    rssIdleMb: Number((idleRssSsr + idleRssWs).toFixed(2)),
    rssIdleBreakdownMb: { ssr: idleRssSsr, ws: idleRssWs },
    rssLoadMb: Number((loadRssSsr + loadRssWs).toFixed(2)),
    rssLoadBreakdownMb: { ssr: loadRssSsr, ws: loadRssWs },
    wsIdle,
    wsAuthHandshake,
    tiers: tierResults,
  };
} finally {
  await Promise.all([ssrProc.stop(), wsProc.stop()]);
}

const report = {
  scenario: 'ADR-07 H6: single-process vs isolated-ws process A/B benchmark',
  recordedAt: new Date().toISOString(),
  env: {
    bun: Bun.version,
    platform: process.platform,
    arch: process.arch,
    command: 'PATH="$HOME/.bun/bin:$PATH" bun run docs/research/linux-x64-bun150/scripts/adr07-h6-isolation-ab.ts',
  },
  adr07ThresholdMs: ADR07_THRESHOLD_MS,
  singleProcess: armSingle,
  isolatedWs: armIsolated,
};

const outDir = join(import.meta.dir, '../raw');
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'supplemental-adr07-h6.json');
writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
