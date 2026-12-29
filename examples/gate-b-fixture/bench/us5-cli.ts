import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname ?? '.', '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const cliEntry = resolve(repoRoot, 'packages/cli/src/index.ts');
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

function invokeCli(): { durationMs: number; reportBytes: number; status: number | null } {
  const started = performance.now();
  const proc = spawnSync('bun', [cliEntry, 'check', '--json'], { cwd: fixtureRoot, encoding: 'utf8' });
  const durationMs = performance.now() - started;
  if (proc.status !== 0) throw new Error(`CLI check failed with status ${proc.status}: ${proc.stdout}`);
  return { durationMs, reportBytes: Buffer.byteLength(proc.stdout, 'utf8'), status: proc.status };
}

// Baseline: a minimal JSON-printing Bun process with equivalent startup cost.
function invokeBaseline(): { durationMs: number; reportBytes: number; status: number } {
  const started = performance.now();
  const proc = spawnSync('bun', ['-e', 'process.stdout.write(JSON.stringify({schemaVersion:1,command:"check",status:"pass",exitCode:0,diagnostics:[],summary:{errors:0,warnings:0,checksRun:2,checksPassed:2}})+"\\n")'], {
    cwd: fixtureRoot,
    encoding: 'utf8',
  });
  const durationMs = performance.now() - started;
  if (proc.status !== 0) throw new Error(`Baseline failed: ${proc.stderr}`);
  return { durationMs, reportBytes: Buffer.byteLength(proc.stdout, 'utf8'), status: proc.status };
}

for (let i = 0; i < warmupRuns; i += 1) {
  invokeBaseline();
  invokeCli();
}

const baselineRuns = [];
const veloraRuns = [];
for (let i = 0; i < runs; i += 1) {
  baselineRuns.push(invokeBaseline());
  veloraRuns.push(invokeCli());
}

const baseline = summarize(baselineRuns.map((r) => r.durationMs));
const velora = summarize(veloraRuns.map((r) => r.durationMs));
const reportBytes = veloraRuns[0]?.reportBytes ?? 0;
const baselineBytes = baselineRuns[0]?.reportBytes ?? 0;
const overheadPercent = (metric: 'p50Ms' | 'p95Ms' | 'p99Ms') =>
  ((velora[metric] - baseline[metric]) / baseline[metric]) * 100;

const report = {
  scenario: 'R5 / T073: `doct-velora check --json` invocation latency and report size vs bare JSON-printing baseline',
  command: 'cd examples/gate-b-fixture && bun run bench:us5-cli',
  recordedAt: new Date().toISOString(),
  versions: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-13)',
    typescript: (await import('typescript/package.json', { with: { type: 'json' } })).default.version,
    '@doct-velora/cli': '0.1.0',
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  workload: { warmupRuns, runs, command: 'bun packages/cli/src/index.ts check --json', cwd: 'examples/gate-b-fixture' },
  baseline: { ...baseline, reportBytes: baselineBytes },
  veloraCli: { ...velora, reportBytes },
  overheadPercent: {
    p50: overheadPercent('p50Ms'),
    p95: overheadPercent('p95Ms'),
    p99: overheadPercent('p99Ms'),
  },
  note: 'Includes Bun process startup + config validation + registry + AST boundary guard; zero recursion (VELORA_CLI_SUBTEST guard).',
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/raw/us5-cli.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`R5 raw → ${outputPath}`);
console.log(`baseline p50/p95/p99: ${baseline.p50Ms.toFixed(2)} / ${baseline.p95Ms.toFixed(2)} / ${baseline.p99Ms.toFixed(2)} ms (${baselineBytes} B)`);
console.log(`velora   p50/p95/p99: ${velora.p50Ms.toFixed(2)} / ${velora.p95Ms.toFixed(2)} / ${velora.p99Ms.toFixed(2)} ms (${reportBytes} B)`);
