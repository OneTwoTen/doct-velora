import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const warmupRuns = 3;
const runs = 7;

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summarize(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    meanMs: sorted.reduce((sum, n) => sum + n, 0) / sorted.length,
  };
}

const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

// Direct static-map baseline: hard-coded equivalent of the 3 validated fixture routes.
function staticMapBaseline(): { byKey: Map<string, unknown>; size: number } {
  const keys = ['GET:/home', 'GET:/interactive', 'GET:/placeholder'];
  const byKey = new Map<string, unknown>();
  for (const key of keys) byKey.set(key, { key, config: { path: key.slice(4) } });
  return { byKey, size: byKey.size };
}

for (let i = 0; i < warmupRuns; i += 1) {
  await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
  staticMapBaseline();
}

const baselineLatencies: number[] = [];
const veloraLatencies: number[] = [];
let routeCount = 0;
let diagnosticsCount = 0;

for (let i = 0; i < runs; i += 1) {
  let started = performance.now();
  const baseline = staticMapBaseline();
  baselineLatencies.push(performance.now() - started);

  started = performance.now();
  const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
  veloraLatencies.push(performance.now() - started);
  routeCount = registry.routes.length;
  diagnosticsCount = registry.diagnostics.length;
}

const baseline = summarize(baselineLatencies);
const velora = summarize(veloraLatencies);
const overheadPercent = (metric: 'p50Ms' | 'p95Ms' | 'p99Ms') =>
  ((velora[metric] - baseline[metric]) / baseline[metric]) * 100;

const report = {
  scenario: 'R2 / T037: startup registry resolution (glob + four-export validation + sorted byKey) vs direct static-map baseline',
  command: 'cd examples/gate-b-fixture && bun run bench:us2-registry',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-13)',
    typescript: (await import('typescript/package.json', { with: { type: 'json' } })).default.version,
    '@doct-velora/core': '0.1.0',
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: { warmupRuns, runs, routeGlob: config.routeGlob, routesResolved: routeCount, diagnostics: diagnosticsCount },
  baseline,
  velora,
  overheadPercent: {
    p50: overheadPercent('p50Ms'),
    p95: overheadPercent('p95Ms'),
    p99: overheadPercent('p99Ms'),
  },
  note: 'One-time startup cost only; zero per-request discovery/allocation on the hot path (Principle V).',
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/raw/us2-registry.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R2 raw → ${outputPath}`);
console.log(`baseline p50/p95/p99: ${baseline.p50Ms.toFixed(4)} / ${baseline.p95Ms.toFixed(4)} / ${baseline.p99Ms.toFixed(4)} ms`);
console.log(`velora   p50/p95/p99: ${velora.p50Ms.toFixed(4)} / ${velora.p95Ms.toFixed(4)} / ${velora.p99Ms.toFixed(4)} ms`);
console.log(`delta    p50/p95/p99: ${report.overheadPercent.p50.toFixed(2)}% / ${report.overheadPercent.p95.toFixed(2)}% / ${report.overheadPercent.p99.toFixed(2)}%`);
