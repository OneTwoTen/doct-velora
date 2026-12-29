import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Elysia } from 'elysia';
import { loadConfig } from '@doct-velora/core';
import { createApp } from '@doct-velora/transport-elysia';
import { authPlugin, policyPlugin } from '../server/auth-policy/plugins';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const requestsPerRun = 3000;
const warmupRequests = 500;
const runs = 7;
const request = new Request('http://127.0.0.1/api/items', {
  headers: { 'x-principal-id': 'user-reader' },
});

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

async function measure(handle: (req: Request) => Promise<Response>, count: number): Promise<number[]> {
  const latencies: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const started = performance.now();
    const response = await handle(request);
    if (response.status !== 200) throw new Error(`Unexpected status ${response.status}`);
    await response.arrayBuffer();
    latencies.push(performance.now() - started);
  }
  return latencies;
}

function summarizeAll(runLatencies: readonly (readonly number[])[]) {
  const all = runLatencies.flat().sort((a, b) => a - b);
  return {
    samples: all.length,
    p50Ms: percentile(all, 50),
    p95Ms: percentile(all, 95),
    p99Ms: percentile(all, 99),
    meanMs: all.reduce((sum, n) => sum + n, 0) / all.length,
    runs: runLatencies.map((latencies) => {
      const sorted = [...latencies].sort((a, b) => a - b);
      return {
        samples: sorted.length,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
      };
    }),
  };
}

const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: repoRoot,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const payload = {
  ok: true as const,
  items: [{ id: 'item-1', title: 'Typed API', description: 'Eden inferred response' }],
};

// Bare Elysia 1.4.34 baseline with the same auth/policy macro and handler.
const baseline = new Elysia()
  .use(authPlugin)
  .use(policyPlugin)
  .get('/api/items', () => payload, { policy: 'authenticated' });

// Velora app: framework plugin + external auth/policy plugins + native escape hatch route.
const velora = createApp({ config })
  .native()
  .use(authPlugin)
  .use(policyPlugin)
  .use(createApp({ config }).plugin())
  .get('/api/items', () => payload, { policy: 'authenticated' });

await measure(baseline.handle.bind(baseline), warmupRequests);
await measure(velora.handle.bind(velora), warmupRequests);

const baselineRuns: number[][] = [];
const veloraRuns: number[][] = [];
for (let i = 0; i < runs; i += 1) {
  baselineRuns.push(await measure(baseline.handle.bind(baseline), requestsPerRun));
  veloraRuns.push(await measure(velora.handle.bind(velora), requestsPerRun));
}

const baselineSummary = summarizeAll(baselineRuns);
const veloraSummary = summarizeAll(veloraRuns);
const overheadPercent = (metric: 'p50Ms' | 'p95Ms' | 'p99Ms') =>
  ((veloraSummary[metric] - baselineSummary[metric]) / baselineSummary[metric]) * 100;

const report = {
  scenario: 'R1 / T026: in-process app.handle() typed JSON API with auth/policy vs bare Elysia 1.4.34',
  command: 'cd examples/gate-b-fixture && bun run bench:us1-api',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-13)',
    elysia: (await import('elysia/package.json', { with: { type: 'json' } })).default.version,
    '@doct-velora/transport-elysia': '0.1.0',
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: { warmupRequests, requestsPerRun, runs, path: '/api/items', authorized: true },
  baseline: baselineSummary,
  velora: veloraSummary,
  overheadPercent: {
    p50: overheadPercent('p50Ms'),
    p95: overheadPercent('p95Ms'),
    p99: overheadPercent('p99Ms'),
  },
  budget: { maxOverheadPercent: 5 },
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/raw/us1-api.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R1 raw → ${outputPath}`);
console.log(`baseline p50/p95/p99: ${baselineSummary.p50Ms.toFixed(4)} / ${baselineSummary.p95Ms.toFixed(4)} / ${baselineSummary.p99Ms.toFixed(4)} ms`);
console.log(`velora   p50/p95/p99: ${veloraSummary.p50Ms.toFixed(4)} / ${veloraSummary.p95Ms.toFixed(4)} / ${veloraSummary.p99Ms.toFixed(4)} ms`);
console.log(`overhead p50/p95/p99: ${report.overheadPercent.p50.toFixed(2)}% / ${report.overheadPercent.p95.toFixed(2)}% / ${report.overheadPercent.p99.toFixed(2)}%`);
