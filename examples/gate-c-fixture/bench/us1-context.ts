import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildContextManifest } from '@doct-velora/core';

const rootDir = resolve(import.meta.dir, '..');
const outPath = resolve(import.meta.dir, '../../../docs/research/gate-c/raw/us1-context.json');

const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const p = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? 0;
  return { p50: Number(p(0.5).toFixed(4)), p95: Number(p(0.95).toFixed(4)), p99: Number(p(0.99).toFixed(4)), runs: s };
};

// Warm-up
buildContextManifest({ rootDir, scope: 'app/routes/home.tsx' });
buildContextManifest({ rootDir });

const scopedRuns: number[] = [];
const fullRuns: number[] = [];
let scopedCount = 0;
let fullCount = 0;
let reductionRatio = 0;

for (let i = 0; i < 7; i += 1) {
  const t0 = performance.now();
  const scoped = buildContextManifest({ rootDir, scope: 'app/routes/home.tsx' });
  scopedRuns.push(Number((performance.now() - t0).toFixed(4)));
  scopedCount = scoped.summary.includedFiles;
  reductionRatio = scoped.summary.reductionRatio;

  const t1 = performance.now();
  const full = buildContextManifest({ rootDir });
  fullRuns.push(Number((performance.now() - t1).toFixed(4)));
  fullCount = full.summary.includedFiles;
}

const payload = {
  scenario: 'US1 context manifest scoped vs full scan',
  bun: Bun.version,
  node: 'N/A (100% Bun per ADR-13)',
  platform: process.platform,
  arch: process.arch,
  command: '~/.bun/bin/bun run examples/gate-c-fixture/bench/us1-context.ts',
  warmupRuns: 1,
  measuredRuns: 7,
  scoped: { includedFiles: scopedCount, reductionRatio, latencyMs: stats(scopedRuns) },
  full: { includedFiles: fullCount, latencyMs: stats(fullRuns) },
};

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(JSON.stringify(payload));
