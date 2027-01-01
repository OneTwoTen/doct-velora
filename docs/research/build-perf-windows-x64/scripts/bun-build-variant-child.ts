import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const fixtureRoot = process.argv[2]!;
const outDir = process.argv[3]!;
const target = process.argv[4] as 'bun' | 'browser' | 'node';
const minify = process.argv[5] === 'true';

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const startedAt = performance.now();
const result = await Bun.build({
  entrypoints: [resolve(fixtureRoot, 'app/client/entry.tsx')],
  outdir: outDir,
  target,
  format: 'esm',
  minify,
  sourcemap: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const durationMs = performance.now() - startedAt;
if (!result.success) {
  for (const log of result.logs) console.error(String(log));
  process.exit(1);
}
let totalBytes = 0;
for (const artifact of result.outputs) totalBytes += artifact.size;
console.log(JSON.stringify({ durationMs, totalBytes, files: result.outputs.length }));
