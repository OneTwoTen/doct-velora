import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

// Control experiment (R-02): Bun.build against the same Gate B fixture.
// Not the default path; Vite 8 Environment API remains the default (ADR-02).
const fixtureRoot = resolve(import.meta.dirname ?? '.', '..');
const repoRoot = resolve(fixtureRoot, '../..');
const outputDir = resolve(fixtureRoot, 'dist/bun-client');

mkdirSync(outputDir, { recursive: true });

const startedAt = performance.now();
const result = await Bun.build({
  entrypoints: [resolve(fixtureRoot, 'app/client/entry.tsx')],
  outdir: outputDir,
  target: 'bun',
  format: 'esm',
  minify: false,
  sourcemap: 'none',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});
const durationMs = performance.now() - startedAt;

if (!result.success) {
  for (const log of result.logs) {
    console.error(String(log));
  }
  throw new Error('Bun.build control experiment failed');
}

let totalBytes = 0;
for (const artifact of result.outputs) {
  totalBytes += artifact.size;
}

const summary = {
  command: 'cd examples/gate-b-fixture && bun run build:bun',
  versions: {
    bun: Bun.version,
    node: execFileSync('node', ['--version'], { encoding: 'utf8' }).trim(),
  },
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  bunVersion: Bun.version,
  nodeVersion: execFileSync('node', ['--version'], { encoding: 'utf8' }).trim(),
  platform: process.platform,
  arch: process.arch,
  durationMs,
  outputs: result.outputs.map((output) => ({ path: output.path, size: output.size })),
  totalBytes,
  manifest: null,
};

const rawPath = resolve(repoRoot, 'docs/research/gate-b/raw/us6-build-bun.json');
writeFileSync(rawPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(`Bun.build control: ${result.outputs.length} outputs, ${totalBytes} bytes, ${durationMs.toFixed(2)} ms; raw → ${rawPath}`);
