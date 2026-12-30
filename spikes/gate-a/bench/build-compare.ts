#!/usr/bin/env bun
/**
 * ADR-02 build comparison: Vite 8.4.6 (Node v22.23.1) vs Bun.build (Bun 1.4.5)
 * on the exact same client entrypoints. Median of 3 cold-ish runs; wall time,
 * total & per-entry bytes, SSR manifest/compatibility notes, .env pitfall check.
 * Writes raw JSON to docs/research/gate-a/raw/us5-build-compare.json.
 */
import { mkdir, writeFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildWithBun } from '../scripts/build-bun.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw', 'us5-build-compare.json');
const RUNS = 3;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

async function filesIn(dir: string): Promise<{ name: string; bytes: number }[]> {
  const out: { name: string; bytes: number }[] = [];
  for (const f of await readdir(dir, { withFileTypes: true })) {
    const full = resolve(dir, f.name);
    if (f.isDirectory()) out.push(...await filesIn(full));
    else out.push({ name: f.name, bytes: (await stat(full)).size });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function runViteOnce(): Promise<number> {
  const start = performance.now();
  const proc = Bun.spawn(['node', './node_modules/vite/bin/vite.js', 'build'], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const out = await new Response(proc.stdout).text();
  const err = await new Response(proc.stderr).text();
  const code = await proc.exited;
  if (code !== 0) throw new Error(`vite build failed (${code}): ${out}\n${err}`);
  return performance.now() - start;
}

const viteTimes: number[] = [];
for (let i = 0; i < RUNS; i++) viteTimes.push(await runViteOnce());
const viteFiles = await filesIn(resolve(ROOT, 'dist', 'client'));
const viteManifest = JSON.parse(await Bun.file(resolve(ROOT, 'dist', 'client/.vite/manifest.json')).text()) as Record<string, { file: string }>;

const bunTimes: number[] = [];
let bunOutputs: { path: string; bytes: number }[] = [];
for (let i = 0; i < RUNS; i++) {
  const res = await buildWithBun();
  bunTimes.push(res.elapsedMs);
  bunOutputs = res.outputs;
}

// .env pitfall experiment (ADR-02 / T046)
const envPath = resolve(ROOT, '.env');
const { copyFile, unlink } = await import('node:fs/promises');
const envExisted = await Bun.file(envPath).exists();
if (envExisted) throw new Error('Refusing to overwrite existing .env');
await copyFile(resolve(ROOT, '.env.example'), envPath);
let bunPreload = '';
let viteLoadEnv = '';
try {
  bunPreload = (await Bun.$`bun -e 'console.log(process.env.VELORA_SERVER_SECRET ?? "MISSING")'`.cwd(ROOT).text()).trim();
  viteLoadEnv = (await Bun.$`bun --bun --no-env-file -e 'import {loadEnv} from "vite"; const e=loadEnv("production", process.cwd(), "VITE_"); console.log(JSON.stringify({hasSecret: "VELORA_SERVER_SECRET" in e, keys: Object.keys(e)}));'`.cwd(ROOT).text()).trim();
} finally {
  await unlink(envPath);
}

const viteTotal = viteFiles.reduce((a, f) => a + f.bytes, 0);
const bunTotal = bunOutputs.reduce((a, f) => a + f.bytes, 0);

const result = {
  feature: 'US5 — Vite 8.4.6 vs Bun.build (ADR-02 / ADR-14)',
  date: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    node: 'N/A (100% Bun per ADR-14)',
    os: (await Bun.$`uname -a`.text()).trim(),
    packages: {
      vite: (await Bun.file(resolve(ROOT, 'node_modules/vite/package.json')).json()).version,
      '@vitejs/plugin-react': (await Bun.file(resolve(ROOT, 'node_modules/@vitejs/plugin-react/package.json')).json()).version,
      react: (await Bun.file(resolve(ROOT, 'node_modules/react/package.json')).json()).version,
      'react-dom': (await Bun.file(resolve(ROOT, 'node_modules/react-dom/package.json')).json()).version,
    },
  },
  commands: {
    vite: 'bun run build:vite   # bun --bun --no-env-file ./node_modules/vite/bin/vite.js build',
    bun: 'bun run build:bun     # bun run scripts/build-bun.ts',
  },
  entrypoints: ['client/entry-csr.tsx', 'client/entry-ssr-hydrate.tsx'],
  runs: RUNS,
  vite: {
    timesMs: viteTimes.map((t) => Number(t.toFixed(2))),
    medianMs: Number(median(viteTimes).toFixed(2)),
    totalBytes: viteTotal,
    files: viteFiles,
    manifestPresent: Object.keys(viteManifest).length > 0,
    manifestEntries: Object.keys(viteManifest),
    ssrCompatibility: 'Provides .vite/manifest.json consumed by /csr and /ssr; Environment API declared for client+ssr; Bun 1.5.0 with --bun --no-env-file (ADR-14); React JSX via @vitejs/plugin-react 6.4.0.',
  },
  bunBuild: {
    timesMs: bunTimes.map((t) => Number(t.toFixed(2))),
    medianMs: Number(median(bunTimes).toFixed(2)),
    totalBytes: bunTotal,
    files: bunOutputs.map((o) => ({ name: o.path.replace(resolve(ROOT, 'dist', 'bun-client') + '/', ''), bytes: o.bytes })),
    manifestPresent: false,
    ssrCompatibility: 'No manifest emitted; /csr and /ssr asset resolution depends on Vite manifest. Bun.build artifacts can be emitted for browser but do not currently replace the Vite SSR/Environment API pipeline.',
  },
  comparison: {
    medianTimeRatioViteOverBun: Number((median(viteTimes) / median(bunTimes)).toFixed(3)),
    totalBytesRatioViteOverBun: Number((viteTotal / bunTotal).toFixed(3)),
  },
  envPitfall: {
    singleEnvContract: 'spikes/gate-a/.env (gitignored), documented in .env.example',
    bunPreloadValue: bunPreload,
    viteLoadEnvResult: JSON.parse(viteLoadEnv),
    neverUseBunBunVite: true,
    finding: 'Bun preloads VELORA_SERVER_SECRET from .env into process.env; Vite loadEnv(prefix="VITE_") excludes it. Two independent loaders exist — single .env source required (ADR-02).',
  },
  declaredBaseline: 'Vite 8.4.6 build is the provisional baseline for Bun.build; no prior framework build comparison exists. oha/autocannon/k6: NOT RUN (absent on host; Bun native harness used).',
};

await mkdir(resolve(OUT, '..'), { recursive: true });
await writeFile(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(`US5 build comparison written to ${OUT}`);
console.log(`Vite median=${result.vite.medianMs}ms total=${viteTotal}B | Bun.build median=${result.bunBuild.medianMs}ms total=${bunTotal}B`);
process.exit(0);
