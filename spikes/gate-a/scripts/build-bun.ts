#!/usr/bin/env bun
/**
 * ADR-02 comparison: Bun.build on the exact same React 19 client entrypoints
 * as Vite 8.4.6 (`bun --bun --no-env-file ./node_modules/vite/bin/vite.js build`, ADR-14).
 * Outputs to dist/bun-client/ for direct wall-time + artifact-size comparison.
 */
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, 'dist', 'bun-client');

export async function buildWithBun(): Promise<{
  elapsedMs: number;
  outputs: { path: string; bytes: number }[];
  success: boolean;
  logs: string[];
}> {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const logs: string[] = [];
  const start = performance.now();
  const result = await Bun.build({
    entrypoints: [
      resolve(ROOT, 'client/entry-csr.tsx'),
      resolve(ROOT, 'client/entry-ssr-hydrate.tsx'),
    ],
    outdir: OUT,
    target: 'browser',
    format: 'esm',
    splitting: true,
    minify: false,
    sourcemap: 'none',
    jsx: { runtime: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const elapsedMs = performance.now() - start;

  for (const log of result.logs) logs.push(String(log.message));
  if (!result.success) {
    throw new Error(`Bun.build failed: ${logs.join('\n')}`);
  }
  const outputs = [];
  for (const artifact of result.outputs) {
    outputs.push({ path: artifact.path, bytes: await Bun.file(artifact.path).size });
  }
  return { elapsedMs, outputs, success: result.success, logs };
}

if (process.argv[1] && import.meta.path === process.argv[1]) {
  const res = await buildWithBun();
  console.log(`Bun.build: ${res.outputs.length} output(s) in ${res.elapsedMs.toFixed(2)}ms -> ${OUT}`);
  for (const o of res.outputs) console.log(`  ${o.path.replace(OUT + '/', '')}: ${o.bytes} B`);
}
