import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const SCRATCH =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/75aa4f95-e898-405f-93c3-12698985a283/scratch/framework-compare';
const SCRATCH_NEXT =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/75aa4f95-e898-405f-93c3-12698985a283/scratch/next-compare';

const WRK_THREADS = 2;
const WRK_CONNECTIONS = 64;
const WRK_DURATION = '5s';
const WS_RUNS = 5;
const WS_MESSAGES_PER_RUN = 500;
const WS_WARMUP = 100;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      if (addr && typeof addr === 'object') {
        const { port } = addr;
        s.close(() => resolve(port));
      } else {
        s.close(() => reject(new Error('Failed to get free port')));
      }
    });
  });
}

function readRssMiB(pid: number): number | null {
  try {
    const txt = readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = txt.match(/VmRSS:\s+(\d+)\s+kB/);
    return m ? Number((Number(m[1]) / 1024).toFixed(2)) : null;
  } catch {
    return null;
  }
}

function parseWrkMs(value: string): number | null {
  const m = value.trim().match(/^([0-9.]+)(us|ms|s|m)$/);
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case 'us':
      return Number((n / 1000).toFixed(4));
    case 'ms':
      return Number(n.toFixed(4));
    case 's':
      return Number((n * 1000).toFixed(4));
    case 'm':
      return Number((n * 60_000).toFixed(4));
    default:
      return null;
  }
}

function parseWrkOutput(raw: string) {
  const rpsMatch = raw.match(/Requests\/sec:\s+([0-9.]+)/);
  const transferMatch = raw.match(/Transfer\/sec:\s+([0-9.]+\S+)/);
  const latMatch = raw.match(/Latency\s+([0-9.]+\S+)\s+([0-9.]+\S+)\s+([0-9.]+\S+)/);
  const p50Match = raw.match(/50%\s+([0-9.]+\S+)/);
  const p75Match = raw.match(/75%\s+([0-9.]+\S+)/);
  const p90Match = raw.match(/90%\s+([0-9.]+\S+)/);
  const p99Match = raw.match(/99%\s+([0-9.]+\S+)/);
  const errMatch = raw.match(/Socket errors:\s+connect (\d+), read (\d+), write (\d+), timeout (\d+)/);
  const non2xxMatch = raw.match(/Non-2xx or 3xx responses:\s+(\d+)/);
  const reqTotalMatch = raw.match(/(\d+)\s+requests in/);

  return {
    requestsPerSec: rpsMatch ? Number(rpsMatch[1]) : null,
    totalRequests: reqTotalMatch ? Number(reqTotalMatch[1]) : null,
    transferPerSec: transferMatch ? transferMatch[1] : null,
    latencyAvgMs: latMatch ? parseWrkMs(latMatch[1]) : null,
    latencyMaxMs: latMatch ? parseWrkMs(latMatch[3]) : null,
    p50Ms: p50Match ? parseWrkMs(p50Match[1]) : null,
    p75Ms: p75Match ? parseWrkMs(p75Match[1]) : null,
    p90Ms: p90Match ? parseWrkMs(p90Match[1]) : null,
    p99Ms: p99Match ? parseWrkMs(p99Match[1]) : null,
    socketErrors: errMatch
      ? {
          connect: Number(errMatch[1]),
          read: Number(errMatch[2]),
          write: Number(errMatch[3]),
          timeout: Number(errMatch[4]),
        }
      : { connect: 0, read: 0, write: 0, timeout: 0 },
    non2xx: non2xxMatch ? Number(non2xxMatch[1]) : 0,
    rawStdout: raw.trim(),
  };
}

async function runWrk(url: string) {
  const warm = Bun.spawn(['wrk', `-t${WRK_THREADS}`, '-c16', '-d1s', url], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  await warm.exited;

  const proc = Bun.spawn(
    ['wrk', `-t${WRK_THREADS}`, `-c${WRK_CONNECTIONS}`, `-d${WRK_DURATION}`, '--latency', url],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    throw new Error(`wrk failed (${exitCode}) on ${url}: ${stderr}`);
  }
  return parseWrkOutput(stdout);
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[idx] ?? 0).toFixed(4));
}

async function runWsBench(port: number) {
  const url = `ws://127.0.0.1:${port}/ws`;
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', (e) => reject(e), { once: true });
  });
  let pending: (() => void) | null = null;
  ws.addEventListener('message', () => pending?.());

  const roundTrip = (payload: string) =>
    new Promise<number>((resolve) => {
      const start = performance.now();
      pending = () => resolve(performance.now() - start);
      ws.send(payload);
    });

  for (let i = 0; i < WS_WARMUP; i += 1) {
    await roundTrip(`warm-${i}`);
  }

  const all: number[] = [];
  const rates: number[] = [];
  for (let r = 0; r < WS_RUNS; r += 1) {
    const t0 = performance.now();
    for (let i = 0; i < WS_MESSAGES_PER_RUN; i += 1) {
      all.push(await roundTrip(`msg-${r}-${i}`));
    }
    const elapsedSec = (performance.now() - t0) / 1000;
    rates.push(WS_MESSAGES_PER_RUN / elapsedSec);
  }
  ws.close(1000, 'done');
  await new Promise<void>((resolve) => ws.addEventListener('close', () => resolve(), { once: true }));

  const sorted = [...all].sort((a, b) => a - b);
  const sortedRates = [...rates].sort((a, b) => a - b);
  return {
    runs: WS_RUNS,
    messagesPerRun: WS_MESSAGES_PER_RUN,
    medianMsgPerSec: Number((sortedRates[Math.floor(sortedRates.length / 2)] ?? 0).toFixed(2)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: percentile(sorted, 100),
  };
}

async function waitForReady(port: number, timeoutMs = 15_000): Promise<{ apiBytes: number; ssrBytes: number }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const apiRes = await fetch(`http://127.0.0.1:${port}/api/items`);
      if (apiRes.ok) {
        const apiBody = await apiRes.arrayBuffer();
        const ssrRes = await fetch(`http://127.0.0.1:${port}/ssr`);
        if (ssrRes.ok) {
          const ssrBody = await ssrRes.arrayBuffer();
          return { apiBytes: apiBody.byteLength, ssrBytes: ssrBody.byteLength };
        }
      }
    } catch {
      // retry
    }
    await Bun.sleep(25);
  }
  throw new Error(`Timed out waiting for server on port ${port}`);
}

interface Target {
  id: string;
  label: string;
  version: string;
  category: string;
  cmd: (port: number) => string[];
  cwd: string;
  hasWs: boolean;
  readPortFromStdout: boolean;
  notes?: string;
}

const targets: Target[] = [
  {
    id: 'bare-bun',
    label: 'Bare Bun.serve',
    version: '1.5.0',
    category: 'runtime-baseline',
    cmd: () => ['bun', join(SCRATCH, 'servers/bare-bun.ts')],
    cwd: SCRATCH,
    hasWs: true,
    readPortFromStdout: true,
  },
  {
    id: 'elysia',
    label: 'Elysia',
    version: '1.4.34',
    category: 'http-ws-framework',
    cmd: () => ['bun', join(SCRATCH, 'servers/elysia.ts')],
    cwd: SCRATCH,
    hasWs: true,
    readPortFromStdout: true,
  },
  {
    id: 'velora',
    label: 'Velora (doct-velora)',
    version: '0.1.0',
    category: 'thin-fullstack-framework',
    cmd: () => ['bun', join(SCRATCH, 'servers/velora.ts')],
    cwd: SCRATCH,
    hasWs: true,
    readPortFromStdout: true,
  },
  {
    id: 'hono',
    label: 'Hono',
    version: '5.0.6',
    category: 'http-framework',
    cmd: () => ['bun', join(SCRATCH, 'servers/hono.ts')],
    cwd: SCRATCH,
    hasWs: false,
    readPortFromStdout: true,
    notes: 'Hono 5.0.6 dropped built-in ./bun WS adapter; HTTP/SSR measured via Bun.serve({ fetch: app.fetch }).',
  },
  {
    id: 'fastify',
    label: 'Fastify',
    version: '5.12.10',
    category: 'http-framework-node-compat',
    cmd: () => ['bun', join(SCRATCH, 'servers/fastify.ts')],
    cwd: SCRATCH,
    hasWs: false,
    readPortFromStdout: true,
    notes: 'Runs on Bun Node-compat http.Server; SSR stream materialized to HTML string before reply.send().',
  },
  {
    id: 'express',
    label: 'Express',
    version: '5.3.0',
    category: 'http-framework-node-compat',
    cmd: () => ['bun', join(SCRATCH, 'servers/express.ts')],
    cwd: SCRATCH,
    hasWs: false,
    readPortFromStdout: true,
    notes: 'Runs on Bun Node-compat http.Server; SSR stream materialized to HTML string before res.send().',
  },
  {
    id: 'nextjs',
    label: 'Next.js (App Router, force-dynamic)',
    version: '16.5.3',
    category: 'fullstack-rsc-framework',
    cmd: (port) => ['bun', '--bun', join(SCRATCH_NEXT, 'node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(port)],
    cwd: SCRATCH_NEXT,
    hasWs: false,
    readPortFromStdout: false,
    notes: 'Production build with export const dynamic = "force-dynamic" on both routes; includes RSC flight payload & Next.js runtime.',
  },
];

async function readFirstJsonLine(stream: ReadableStream<Uint8Array>): Promise<{ port: number; pid: number }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    for (const line of buf.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        reader.releaseLock();
        return JSON.parse(trimmed);
      }
    }
  }
  throw new Error(`No JSON startup line received: ${buf}`);
}

const results: Record<string, unknown> = {};

for (const target of targets) {
  const fallbackPort = await getFreePort();
  const tStart = performance.now();
  const proc = Bun.spawn(target.cmd(fallbackPort), {
    cwd: target.cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  try {
    let port = fallbackPort;
    let pid = proc.pid;
    if (target.readPortFromStdout) {
      const info = await readFirstJsonLine(proc.stdout);
      port = info.port;
      pid = info.pid;
    }

    const sizes = await waitForReady(port);
    const startupMs = Number((performance.now() - tStart).toFixed(2));
    const rssIdleMiB = readRssMiB(pid);

    console.log(`==> Benchmarking ${target.label} ${target.version} (port ${port}, start ${startupMs}ms, RSS ${rssIdleMiB}MiB)...`);
    const api = await runWrk(`http://127.0.0.1:${port}/api/items`);
    const ssr = await runWrk(`http://127.0.0.1:${port}/ssr`);
    const ws = target.hasWs ? await runWsBench(port) : null;
    const rssAfterLoadMiB = readRssMiB(pid);

    results[target.id] = {
      label: target.label,
      version: target.version,
      category: target.category,
      startupMs,
      rssIdleMiB,
      rssAfterLoadMiB,
      responseBytes: sizes,
      api,
      ssr,
      ws: ws ?? 'N/A (no built-in WS adapter)',
      ...(target.notes ? { notes: target.notes } : {}),
    };

    console.log(
      `    API: ${api.requestsPerSec} RPS (p50 ${api.p50Ms}ms, p99 ${api.p99Ms}ms, ${sizes.apiBytes}B) | ` +
        `SSR: ${ssr.requestsPerSec} RPS (p50 ${ssr.p50Ms}ms, p99 ${ssr.p99Ms}ms, ${sizes.ssrBytes}B) | ` +
        `WS: ${ws ? `${ws.medianMsgPerSec} msg/s (p99 ${ws.p99Ms}ms)` : 'N/A'} | RSS: ${rssAfterLoadMiB}MiB`,
    );
  } finally {
    proc.kill('SIGTERM');
    await proc.exited;
  }
}

const wrkVersionProc = Bun.spawn(['wrk', '--version'], { stdout: 'pipe', stderr: 'pipe' });
const wrkVersion = (await new Response(wrkVersionProc.stderr).text() + await new Response(wrkVersionProc.stdout).text())
  .split('\n')[0]
  ?.trim();
await wrkVersionProc.exited;

const outDir = join(import.meta.dir, '../raw');
mkdirSync(outDir, { recursive: true });
const report = {
  scenario: 'cross-framework-isolated-process-comparison',
  recordedAt: new Date().toISOString(),
  env: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-14)',
    wrk: wrkVersion,
    platform: process.platform,
    arch: process.arch,
    command: 'bun run docs/research/linux-x64-bun150/scripts/compare-frameworks.ts',
  },
  workload: {
    http: { threads: WRK_THREADS, connections: WRK_CONNECTIONS, duration: WRK_DURATION, warmup: '1s at -c16' },
    ws: { runs: WS_RUNS, messagesPerRun: WS_MESSAGES_PER_RUN, warmup: WS_WARMUP },
    isolation: 'Each framework runs in its own fresh Bun 1.5.0 process (NODE_ENV=production)',
  },
  frameworks: results,
};

writeFileSync(join(outDir, 'framework-comparison.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Saved raw comparison to ${join(outDir, 'framework-comparison.json')}`);
