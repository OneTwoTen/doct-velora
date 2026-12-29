import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { createApp } from '@doct-velora/transport-elysia';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import { createBareReactShell, createBareReactElement } from './baselines/bare-react';
import { captureEnvironment, summarize, writeRawJson } from './bench-common';
import { createBareElysiaBaseline, runBareElysiaBaseline } from './baselines/bare-elysia';
import { renderToReadableStream } from 'react-dom/server';

const repoRoot = new URL('../../..', import.meta.url).pathname;
const fixtureRoot = new URL('..', import.meta.url).pathname;
const command = 'cd examples/gate-b-fixture && bun run bench:us6-build-overhead';
const versions = await captureEnvironment(repoRoot);
const warmupRuns = 2;
const buildRuns = 7;

function runBuild(cmd: readonly string[]): { durationMs: number; totalBytes: number; files: number } {
  const dir = cmd.includes('./node_modules/vite/bin/vite.js')
    ? resolve(fixtureRoot, 'dist/client')
    : resolve(fixtureRoot, 'dist/bun-client');
  const started = performance.now();
  const proc = execFileSync(cmd[0]!, cmd.slice(1), { cwd: fixtureRoot, encoding: 'utf8', stdio: 'pipe' });
  void proc;
  const durationMs = performance.now() - started;
  const walk = (path: string): { bytes: number; files: number } => {
    let bytes = 0;
    let files = 0;
    for (const entry of execFileSync('find', [path, '-type', 'f'], { encoding: 'utf8' }).trim().split('\n')) {
      if (entry.length === 0) continue;
      bytes += statSync(entry).size;
      files += 1;
    }
    return { bytes, files };
  };
  const { bytes, files } = walk(dir);
  return { durationMs, totalBytes: bytes, files };
}

const viteCmd = ['bun', '--bun', '--no-env-file', './node_modules/vite/bin/vite.js', 'build'];
const bunCmd = ['bun', 'run', 'scripts/build-bun.ts'];

for (let i = 0; i < warmupRuns; i += 1) {
  runBuild(viteCmd);
  runBuild(bunCmd);
}

const viteRuns = [];
const bunRuns = [];
for (let i = 0; i < buildRuns; i += 1) {
  viteRuns.push(runBuild(viteCmd));
  bunRuns.push(runBuild(bunCmd));
}

const vite = {
  duration: summarize(viteRuns.map((r) => r.durationMs)),
  totalBytes: viteRuns[0]?.totalBytes ?? 0,
  files: viteRuns[0]?.files ?? 0,
  manifest: '.vite/manifest.json',
};
const bun = {
  duration: summarize(bunRuns.map((r) => r.durationMs)),
  totalBytes: bunRuns[0]?.totalBytes ?? 0,
  files: bunRuns[0]?.files ?? 0,
  manifest: null,
};

// Request overhead: Velora API + SSR vs bare Elysia 1.4.34 / bare React 19.3.1.
const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const home = registry.byKey.get('GET:/home')!;
const renderer = createReactRenderer();
const request = new Request('http://127.0.0.1/home');
const ssrRuns = 40;
const ssrWarmup = 5;

const prepared = await prepareSsr(request, home, { config, principal: null });
if (!prepared.ok) throw new Error('prepareSsr failed');
const bareShell = createBareReactShell(home);
const bareElement = createBareReactElement(home, prepared.context.data);
const veloraSsr = async (): Promise<{ ttfbMs: number; streamMs: number }> => {
  const started = performance.now();
  const pre = await prepareSsr(request, home, { config, principal: null });
  if (!pre.ok) throw new Error('prepareSsr failed');
  const body = renderer.render(request, pre.context);
  const reader = body.getReader();
  let ttfbMs = 0;
  for (;;) {
    const next = await reader.read();
    if (ttfbMs === 0) ttfbMs = performance.now() - started;
    if (next.done) break;
  }
  return { ttfbMs, streamMs: performance.now() - started };
};

const bareReact = async (): Promise<{ ttfbMs: number; streamMs: number }> => {
  const started = performance.now();
  await home.loader({ request, params: {}, principal: null, signal: new AbortController().signal });
  const reactStream = await renderToReadableStream(bareElement as Parameters<typeof renderToReadableStream>[0]);
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(bareShell.opening);
      const reader = reactStream.getReader();
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        controller.enqueue(next.value);
      }
      controller.enqueue(bareShell.closing);
      controller.close();
    },
  });
  const reader = body.getReader();
  let ttfbMs = 0;
  for (;;) {
    const next = await reader.read();
    if (ttfbMs === 0) ttfbMs = performance.now() - started;
    if (next.done) break;
  }
  return { ttfbMs, streamMs: performance.now() - started };
};

const bareElysia = await runBareElysiaBaseline();
for (let i = 0; i < ssrWarmup; i += 1) {
  await bareReact();
  await veloraSsr();
}
const bareReactTtfb: number[] = [];
const bareReactStream: number[] = [];
const veloraTtfb: number[] = [];
const veloraStream: number[] = [];
for (let i = 0; i < ssrRuns; i += 1) {
  const b = await bareReact();
  bareReactTtfb.push(b.ttfbMs);
  bareReactStream.push(b.streamMs);
  const v = await veloraSsr();
  veloraTtfb.push(v.ttfbMs);
  veloraStream.push(v.streamMs);
}
const bareReactTtfbSummary = summarize(bareReactTtfb);
const bareReactStreamSummary = summarize(bareReactStream);
const veloraTtfbSummary = summarize(veloraTtfb);
const veloraStreamSummary = summarize(veloraStream);

const veloraApiApp = createApp({ config, registry })
  .native()
  .use(createBareElysiaBaseline());
const apiRequest = new Request('http://127.0.0.1/api/items');
const measureApi = async (count: number) => {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const started = performance.now();
    const res = await veloraApiApp.handle(apiRequest);
    await res.arrayBuffer();
    out.push(performance.now() - started);
  }
  return out;
};
await measureApi(500);
const apiRuns: number[][] = [];
for (let i = 0; i < 7; i += 1) apiRuns.push(await measureApi(3000));
const veloraApi = summarize(apiRuns.flat());

const pct = (a: number, b: number) => ((a - b) / b) * 100;
const apiOverheadP50 = pct(veloraApi.p50Ms, bareElysia.p50Ms);
const enforceBudget = process.argv.includes('--enforce-budget') || process.env.VELORA_ENFORCE_BUDGET === '1';
const maxOverheadPercent = 5;
const budgetCheck = {
  apiP50OverheadWithinBudget: apiOverheadP50 <= maxOverheadPercent,
  enforceTimingBudget: enforceBudget,
  passed: apiOverheadP50 <= maxOverheadPercent,
};

const report = {
  scenario: 'R5 / T083: Vite 8.4.6 default vs Bun.build control + framework overhead vs bare Elysia 1.4.34 / bare React 19.3.1',
  command,
  recordedAt: new Date().toISOString(),
  versions,
  uname: versions.uname,
  workload: { warmupRuns, buildRuns, ssrWarmup, ssrRuns, apiRequestsPerRun: 3000 },
  builds: { vite, bun, bunVsViteDurationPercent: pct(bun.duration.p50Ms, vite.duration.p50Ms) },
  api: {
    mode: 'in-process app.handle()',
    bareElysia,
    veloraApi,
    overheadPercent: {
      p50: apiOverheadP50,
      p95: pct(veloraApi.p95Ms, bareElysia.p95Ms),
      p99: pct(veloraApi.p99Ms, bareElysia.p99Ms),
    },
  },
  ssr: {
    equalizedBaseline: 'same fixture Page, SEO head/tail shell, loader work; prepareSsr included in Velora timing',
    bareReactTtfb: bareReactTtfbSummary,
    bareReactStream: bareReactStreamSummary,
    veloraSsrTtfb: veloraTtfbSummary,
    veloraSsrStream: veloraStreamSummary,
    ttfbOverheadPercent: {
      p50: pct(veloraTtfbSummary.p50Ms, bareReactTtfbSummary.p50Ms),
      p95: pct(veloraTtfbSummary.p95Ms, bareReactTtfbSummary.p95Ms),
      p99: pct(veloraTtfbSummary.p99Ms, bareReactTtfbSummary.p99Ms),
    },
    streamOverheadPercent: {
      p50: pct(veloraStreamSummary.p50Ms, bareReactStreamSummary.p50Ms),
      p95: pct(veloraStreamSummary.p95Ms, bareReactStreamSummary.p95Ms),
      p99: pct(veloraStreamSummary.p99Ms, bareReactStreamSummary.p99Ms),
    },
    absoluteDeltaTtfbP50Ms: veloraTtfbSummary.p50Ms - bareReactTtfbSummary.p50Ms,
    absoluteDeltaStreamP50Ms: veloraStreamSummary.p50Ms - bareReactStreamSummary.p50Ms,
  },
  budget: { maxOverheadPercent, singleEnvLoader: true, viteIsDefault: true },
  budgetCheck,
  note: 'Vite 8 Environment API remains default (ADR-02) due to .vite/manifest.json; Bun.build is recorded as control only. No fabricated numbers.',
};

const path = writeRawJson(repoRoot, 'us6-build-overhead.json', report);
console.log(`R5 build overhead raw → ${path}`);
console.log(`Vite p50=${vite.duration.p50Ms.toFixed(2)} ms (${vite.totalBytes} B, manifest) | Bun.build p50=${bun.duration.p50Ms.toFixed(2)} ms (${bun.totalBytes} B, no manifest)`);
console.log(`API (${report.api.mode}) overhead p50/p95/p99: ${report.api.overheadPercent.p50.toFixed(2)}% / ${report.api.overheadPercent.p95.toFixed(2)}% / ${report.api.overheadPercent.p99.toFixed(2)}%`);
if (enforceBudget && !budgetCheck.passed) {
  console.error(`R5 budget FAILED: API p50 overhead ${apiOverheadP50.toFixed(2)}% exceeds max ${maxOverheadPercent}%`);
  process.exitCode = 1;
}
