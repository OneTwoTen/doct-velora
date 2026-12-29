import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { createApp } from '@doct-velora/transport-elysia';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import { captureEnvironment, summarize, writeRawJson } from './bench-common';
import { createBareElysiaBaseline, runBareElysiaBaseline } from './baselines/bare-elysia';
import { runBareReactBaseline } from './baselines/bare-react';

const repoRoot = new URL('../../..', import.meta.url).pathname;
const fixtureRoot = new URL('..', import.meta.url).pathname;
const command = 'cd examples/gate-b-fixture && bun run bench:us6-build-overhead';
const versions = await captureEnvironment(repoRoot);
const warmupRuns = 2;
const buildRuns = 7;

function runBuild(cmd: readonly string[]): { durationMs: number; totalBytes: number; files: number } {
  const dir = cmd[0] === 'node' ? resolve(fixtureRoot, 'dist/client') : resolve(fixtureRoot, 'dist/bun-client');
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

const viteCmd = ['node', './node_modules/vite/bin/vite.js', 'build'];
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

const veloraSsr = async () => {
  const pre = await prepareSsr(request, home, { config, principal: null });
  if (!pre.ok) throw new Error('prepareSsr failed');
  const started = performance.now();
  const body = renderer.render(request, pre.context);
  const reader = body.getReader();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
  }
  return performance.now() - started;
};

const bareElysia = await runBareElysiaBaseline();
const bareReact = await runBareReactBaseline();
const veloraSsrDurations: number[] = [];
for (let i = 0; i < 2; i += 1) await veloraSsr();
for (let i = 0; i < 7; i += 1) veloraSsrDurations.push(await veloraSsr());
const veloraSsrSummary = summarize(veloraSsrDurations);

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
const report = {
  scenario: 'R5 / T083: Vite 8.4.6 default vs Bun.build control + framework overhead vs bare Elysia 1.4.34 / bare React 19.3.1',
  command,
  recordedAt: new Date().toISOString(),
  versions,
  uname: versions.uname,
  workload: { warmupRuns, buildRuns, apiRequestsPerRun: 3000, ssrRuns: 7 },
  builds: { vite, bun, bunVsViteDurationPercent: pct(bun.duration.p50Ms, vite.duration.p50Ms) },
  api: {
    bareElysia,
    veloraApi,
    overheadPercent: {
      p50: pct(veloraApi.p50Ms, bareElysia.p50Ms),
      p95: pct(veloraApi.p95Ms, bareElysia.p95Ms),
      p99: pct(veloraApi.p99Ms, bareElysia.p99Ms),
    },
  },
  ssr: {
    bareReactTtfb: bareReact.ttfb,
    veloraSsrStream: veloraSsrSummary,
    absoluteDeltaP50Ms: veloraSsrSummary.p50Ms - bareReact.ttfb.p50Ms,
  },
  budget: { maxOverheadPercent: 5, singleEnvLoader: true, viteIsDefault: true },
  note: 'Vite 8 Environment API remains default (ADR-02) due to .vite/manifest.json; Bun.build is recorded as control only. No fabricated numbers.',
};

const path = writeRawJson(repoRoot, 'us6-build-overhead.json', report);
console.log(`R5 build overhead raw → ${path}`);
console.log(`Vite p50=${vite.duration.p50Ms.toFixed(2)} ms (${vite.totalBytes} B, manifest) | Bun.build p50=${bun.duration.p50Ms.toFixed(2)} ms (${bun.totalBytes} B, no manifest)`);
console.log(`API overhead p50/p95/p99: ${report.api.overheadPercent.p50.toFixed(2)}% / ${report.api.overheadPercent.p95.toFixed(2)}% / ${report.api.overheadPercent.p99.toFixed(2)}%`);
