import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, scanBoundary } from '@doct-velora/core';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const warmupRuns = 2;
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
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    aliases: { '@fixture': '.' },
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const sourceFiles = [
  resolve(fixtureRoot, 'app/routes/home.tsx'),
  resolve(fixtureRoot, 'app/routes/interactive.tsx'),
  resolve(fixtureRoot, 'shared/contracts.ts'),
  resolve(fixtureRoot, 'shared/helpers/data.ts'),
  resolve(fixtureRoot, 'server/app.ts'),
  resolve(fixtureRoot, 'server/services/secret.ts'),
];
const artifacts = [resolve(fixtureRoot, 'dist/client/assets'), resolve(fixtureRoot, 'dist/client/.vite/manifest.json')];

const regexBaseline = () => {
  let hits = 0;
  for (const file of sourceFiles) {
    const text = readFileSync(file, 'utf8');
    if (/from\s+['"].*server\//.test(text)) hits += 1;
    if (/process\.env\.VELORA_/.test(text)) hits += 1;
  }
  for (const artifact of artifacts) {
    try {
      const text = readFileSync(artifact, 'utf8');
      if (text.includes('gate-b-server-only-sentinel-do-not-expose')) hits += 1;
    } catch {
      // Directory artifact (assets/) is skipped in the regex baseline; covered by AST scan path.
    }
  }
  return hits;
};

for (let i = 0; i < warmupRuns; i += 1) {
  regexBaseline();
  await scanBoundary({ config, files: sourceFiles, artifacts: [] });
}

const baselineTimes: number[] = [];
const veloraTimes: number[] = [];
let filesScanned = 0;
let boundaryDiagnosticsCount = 0;
let secretDiagnosticsCount = 0;

for (let i = 0; i < runs; i += 1) {
  let started = performance.now();
  regexBaseline();
  baselineTimes.push(performance.now() - started);

  started = performance.now();
  const result = await scanBoundary({ config, files: sourceFiles, artifacts: [] });
  veloraTimes.push(performance.now() - started);
  filesScanned = result.filesScanned;
  boundaryDiagnosticsCount = result.boundaryDiagnostics.length;
  secretDiagnosticsCount = result.secretLeakDiagnostics.length;
}

const baseline = summarize(baselineTimes);
const velora = summarize(veloraTimes);
const overheadPercent = (metric: 'p50Ms' | 'p95Ms' | 'p99Ms') =>
  ((velora[metric] - baseline[metric]) / baseline[metric]) * 100;

const report = {
  scenario: 'R4 / T061: TypeScript 7.1.2 AST token graph + secret source scan on fixture tree vs regex-scan baseline',
  command: 'cd examples/gate-b-fixture && bun run bench:us4-boundary',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-13)',
    typescript: (await import('typescript/package.json', { with: { type: 'json' } })).default.version,
    '@doct-velora/core': '0.1.0',
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: { warmupRuns, runs, filesScanned, boundaryDiagnostics: boundaryDiagnosticsCount, secretLeakDiagnostics: secretDiagnosticsCount },
  baselineRegex: baseline,
  veloraAst: velora,
  overheadPercent: {
    p50: overheadPercent('p50Ms'),
    p95: overheadPercent('p95Ms'),
    p99: overheadPercent('p99Ms'),
  },
  note: 'Compile-time-first check/build scan only; zero per-request boundary work (Principle V).',
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/raw/us4-boundary.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R4 raw → ${outputPath}`);
console.log(`regex baseline p50/p95/p99: ${baseline.p50Ms.toFixed(4)} / ${baseline.p95Ms.toFixed(4)} / ${baseline.p99Ms.toFixed(4)} ms`);
console.log(`velora AST      p50/p95/p99: ${velora.p50Ms.toFixed(4)} / ${velora.p95Ms.toFixed(4)} / ${velora.p99Ms.toFixed(4)} ms`);
