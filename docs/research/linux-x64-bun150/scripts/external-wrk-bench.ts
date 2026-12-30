import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { createElement as CreateElement } from 'react';
import type { renderToReadableStream as RenderToReadableStream } from 'react-dom/server';
import { loadConfig } from '../../../../packages/core/src/index';
import { createApp } from '../../../../packages/transport-elysia/src/index';

const requireFromTransport = createRequire(
  new URL('../../../../packages/transport-elysia/package.json', import.meta.url),
);
const { Elysia } = requireFromTransport('elysia') as { Elysia: new () => any };

const requireFromRenderer = createRequire(
  new URL('../../../../packages/renderer-react/package.json', import.meta.url),
);
const { createElement } = requireFromRenderer('react') as { createElement: typeof CreateElement };
const { renderToReadableStream } = requireFromRenderer('react-dom/server') as {
  renderToReadableStream: typeof RenderToReadableStream;
};

const WRK_THREADS = 2;
const WRK_CONNECTIONS = 64;
const WRK_DURATION = '5s';

const itemsPayload = [
  { id: '1', name: 'Alpha' },
  { id: '2', name: 'Beta' },
  { id: '3', name: 'Gamma' },
];

function SsrPage() {
  const rows = Array.from({ length: 20 }, (_, i) => createElement('li', { key: i }, `Item ${i}`));
  return createElement(
    'html',
    null,
    createElement('head', null, createElement('title', null, 'Velora Benchmark')),
    createElement('body', null, createElement('h1', null, 'Velora'), createElement('ul', null, rows)),
  );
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
    latencyStdevMs: latMatch ? parseWrkMs(latMatch[2]) : null,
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
  // Warmup
  const warm = Bun.spawn(['wrk', `-t${WRK_THREADS}`, `-c16`, `-d1s`, url], { stdout: 'pipe', stderr: 'pipe' });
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

const bareBun = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/items') {
      return Response.json({ ok: true, items: itemsPayload });
    }
    if (url.pathname === '/ssr') {
      const stream = await renderToReadableStream(createElement(SsrPage));
      return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return new Response('Not found', { status: 404 });
  },
});

const bareElysiaApp = new Elysia()
  .get('/api/items', () => ({ ok: true, items: itemsPayload }))
  .get('/ssr', async () => {
    const stream = await renderToReadableStream(createElement(SsrPage));
    return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  })
  .listen({ port: 0, hostname: '127.0.0.1' });

const config = loadConfig({
  name: '@doct-velora/wrk-bench',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const veloraApp = createApp({ config });
veloraApp
  .native()
  .get('/api/items', () => ({ ok: true, items: itemsPayload }))
  .get('/ssr', async () => {
    const stream = await renderToReadableStream(createElement(SsrPage));
    return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
const veloraServer = await veloraApp.listen({ port: 0, hostname: '127.0.0.1' });

try {
  const bareElysiaPort = bareElysiaApp.server!.port;
  console.log('Running wrk external load benchmarks...');

  const jsonApi = {
    bareBunServe: await runWrk(`http://127.0.0.1:${bareBun.port}/api/items`),
    bareElysia: await runWrk(`http://127.0.0.1:${bareElysiaPort}/api/items`),
    veloraCreateApp: await runWrk(`http://127.0.0.1:${veloraServer.port}/api/items`),
  };

  const ssrStreaming = {
    bareBunServeReact: await runWrk(`http://127.0.0.1:${bareBun.port}/ssr`),
    bareElysiaReact: await runWrk(`http://127.0.0.1:${bareElysiaPort}/ssr`),
    veloraCreateAppReact: await runWrk(`http://127.0.0.1:${veloraServer.port}/ssr`),
  };

  const pct = (val: number | null, base: number | null) =>
    val !== null && base !== null && base !== 0 ? Number((((val - base) / base) * 100).toFixed(2)) : null;

  const wrkVersionProc = Bun.spawn(['wrk', '--version'], { stdout: 'pipe', stderr: 'pipe' });
  const wrkVersion = (await new Response(wrkVersionProc.stderr).text() + await new Response(wrkVersionProc.stdout).text())
    .split('\n')[0]
    ?.trim();
  await wrkVersionProc.exited;

  const outDir = join(import.meta.dir, '../raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'supplemental-external-wrk-load',
    recordedAt: new Date().toISOString(),
    env: {
      bun: Bun.version,
      node: 'N/A (100% Bun per ADR-14)',
      wrk: wrkVersion,
      platform: process.platform,
      arch: process.arch,
      command: 'bun run docs/research/linux-x64-bun150/scripts/external-wrk-bench.ts',
    },
    workload: {
      threads: WRK_THREADS,
      connections: WRK_CONNECTIONS,
      duration: WRK_DURATION,
      warmup: '1s at -c16',
    },
    jsonApi,
    ssrStreaming,
    comparisons: {
      jsonApiVeloraVsBareElysiaRpsPct: pct(jsonApi.veloraCreateApp.requestsPerSec, jsonApi.bareElysia.requestsPerSec),
      jsonApiVeloraVsBareElysiaP99Pct: pct(jsonApi.veloraCreateApp.p99Ms, jsonApi.bareElysia.p99Ms),
      jsonApiVeloraVsBareBunRpsPct: pct(jsonApi.veloraCreateApp.requestsPerSec, jsonApi.bareBunServe.requestsPerSec),
      ssrVeloraVsBareElysiaRpsPct: pct(ssrStreaming.veloraCreateAppReact.requestsPerSec, ssrStreaming.bareElysiaReact.requestsPerSec),
      ssrVeloraVsBareElysiaP99Pct: pct(ssrStreaming.veloraCreateAppReact.p99Ms, ssrStreaming.bareElysiaReact.p99Ms),
      ssrVeloraVsBareBunRpsPct: pct(ssrStreaming.veloraCreateAppReact.requestsPerSec, ssrStreaming.bareBunServeReact.requestsPerSec),
    },
  };

  writeFileSync(join(outDir, 'supplemental-wrk.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({
    jsonApi: {
      bareBunServe: { rps: jsonApi.bareBunServe.requestsPerSec, p50: jsonApi.bareBunServe.p50Ms, p99: jsonApi.bareBunServe.p99Ms },
      bareElysia: { rps: jsonApi.bareElysia.requestsPerSec, p50: jsonApi.bareElysia.p50Ms, p99: jsonApi.bareElysia.p99Ms },
      veloraCreateApp: { rps: jsonApi.veloraCreateApp.requestsPerSec, p50: jsonApi.veloraCreateApp.p50Ms, p99: jsonApi.veloraCreateApp.p99Ms },
    },
    ssrStreaming: {
      bareBunServeReact: { rps: ssrStreaming.bareBunServeReact.requestsPerSec, p50: ssrStreaming.bareBunServeReact.p50Ms, p99: ssrStreaming.bareBunServeReact.p99Ms },
      bareElysiaReact: { rps: ssrStreaming.bareElysiaReact.requestsPerSec, p50: ssrStreaming.bareElysiaReact.p50Ms, p99: ssrStreaming.bareElysiaReact.p99Ms },
      veloraCreateAppReact: { rps: ssrStreaming.veloraCreateAppReact.requestsPerSec, p50: ssrStreaming.veloraCreateAppReact.p50Ms, p99: ssrStreaming.veloraCreateAppReact.p99Ms },
    },
    comparisons: result.comparisons,
  }, null, 2));
} finally {
  bareBun.stop(true);
  await bareElysiaApp.stop(true);
  await veloraApp.shutdown({ timeoutMs: 2_000 });
}
