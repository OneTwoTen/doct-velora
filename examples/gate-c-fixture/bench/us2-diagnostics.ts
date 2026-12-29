import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { listDiagnosticCatalog } from '@doct-velora/core';

const outPath = resolve(import.meta.dir, '../../../docs/research/gate-c/raw/us2-diagnostics.json');

const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const p = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? 0;
  return { p50: Number(p(0.5).toFixed(4)), p95: Number(p(0.95).toFixed(4)), p99: Number(p(0.99).toFixed(4)), runs: s };
};

// Warm-up
listDiagnosticCatalog();

const runs: number[] = [];
let totalCodes = 0;
for (let i = 0; i < 7; i += 1) {
  const t0 = performance.now();
  const entries = listDiagnosticCatalog();
  runs.push(Number((performance.now() - t0).toFixed(4)));
  totalCodes = entries.length;
}

const payload = {
  scenario: 'US2 diagnostics catalog query',
  bun: Bun.version,
  node: 'N/A (100% Bun per ADR-13)',
  platform: process.platform,
  arch: process.arch,
  command: '~/.bun/bin/bun run examples/gate-c-fixture/bench/us2-diagnostics.ts',
  warmupRuns: 1,
  measuredRuns: 7,
  totalCodes,
  latencyMs: stats(runs),
};

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(JSON.stringify(payload));
