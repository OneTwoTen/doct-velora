import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildNdjsonStream, serializeCliEvent } from '../../../packages/cli/src/ndjson';
import { runDiagnostics } from '../../../packages/cli/src/commands/diagnostics';

const outPath = resolve(import.meta.dir, '../../../docs/research/gate-c/raw/us3-ndjson.json');

const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const p = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? 0;
  return { p50: Number(p(0.5).toFixed(4)), p95: Number(p(0.95).toFixed(4)), p99: Number(p(0.99).toFixed(4)), runs: s };
};

const sample = runDiagnostics();
const jsonRuns: number[] = [];
const ndjsonRuns: number[] = [];
let jsonBytes = 0;
let ndjsonBytes = 0;

// Warm-up
JSON.stringify(sample);
buildNdjsonStream({
  command: sample.command,
  status: sample.status,
  exitCode: sample.exitCode,
  diagnostics: sample.diagnostics,
  summary: sample.summary,
});

for (let i = 0; i < 7; i += 1) {
  const t0 = performance.now();
  const j = `${JSON.stringify(sample)}\n`;
  jsonRuns.push(Number((performance.now() - t0).toFixed(4)));
  jsonBytes = Buffer.byteLength(j);

  const t1 = performance.now();
  const events = buildNdjsonStream({
    command: sample.command,
    status: sample.status,
    exitCode: sample.exitCode,
    diagnostics: sample.diagnostics,
    summary: sample.summary,
  });
  const n = events.map(serializeCliEvent).join('');
  ndjsonRuns.push(Number((performance.now() - t1).toFixed(4)));
  ndjsonBytes = Buffer.byteLength(n);
}

const payload = {
  scenario: 'US3 single-document JSON vs NDJSON event serialization',
  bun: Bun.version,
  node: 'N/A (100% Bun per ADR-13)',
  platform: process.platform,
  arch: process.arch,
  command: '~/.bun/bin/bun run examples/gate-c-fixture/bench/us3-ndjson.ts',
  warmupRuns: 1,
  measuredRuns: 7,
  json: { bytes: jsonBytes, latencyMs: stats(jsonRuns) },
  ndjson: { bytes: ndjsonBytes, latencyMs: stats(ndjsonRuns) },
};

writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(JSON.stringify(payload));
