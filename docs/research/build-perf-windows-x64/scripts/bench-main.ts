import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { cpus, totalmem, platform, arch, release, version } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const repoRoot = process.argv[2]!;
const tmpRoot = process.argv[3]!;
const bunBin = process.argv[4] ?? 'bun';
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const pureConfigPath = resolve(fixtureRoot, 'vite.bench-pure.config.ts');
const bunChildPath = resolve(import.meta.dir, 'bun-build-child.ts');
const bunOutDir = resolve(tmpRoot, 'bun-out');

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}
function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function stdev(values: readonly number[]): number {
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / values.length);
}
function summarize(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    minMs: sorted[0] ?? 0,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted[sorted.length - 1] ?? 0,
    meanMs: mean(sorted),
    stdevMs: stdev(sorted),
  };
}

async function runChild(cmd: readonly string[], cwd: string): Promise<{ wallMs: number; exitCode: number; stdout: string; stderr: string }> {
  const started = performance.now();
  const proc = Bun.spawn([...cmd], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { wallMs: performance.now() - started, exitCode, stdout, stderr };
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

function dirStats(dir: string) {
  const files = walkFiles(dir);
  let bytes = 0;
  let gzipBytes = 0;
  for (const f of files) {
    const buf = readFileSync(f);
    bytes += buf.length;
    gzipBytes += gzipSync(buf).length;
  }
  return { files: files.length, totalBytes: bytes, gzipBytes, relativeFiles: files.map((f) => f.slice(dir.length + 1)) };
}

// Pure Vite config (identical to fixture vite.config.ts but without the boundary guard plugin) to isolate guard cost.
const pureViteConfig = `import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const fixtureRoot = resolve(import.meta.dirname ?? '.');
const repoRoot = resolve(fixtureRoot, '../..');

export default defineConfig({
  plugins: [react()],
  root: fixtureRoot,
  resolve: {
    alias: {
      '@fixture': fixtureRoot,
      '@doct-velora/core': resolve(repoRoot, 'packages/core/src/index.ts'),
      '@doct-velora/transport-elysia': resolve(repoRoot, 'packages/transport-elysia/src/index.ts'),
      '@doct-velora/renderer-react': resolve(repoRoot, 'packages/renderer-react/src/index.ts'),
    },
  },
  environments: {
    client: {
      build: {
        outDir: resolve(fixtureRoot, 'dist/client'),
        manifest: '.vite/manifest.json',
        rollupOptions: { input: { entry: resolve(fixtureRoot, 'app/client/entry.tsx') } },
      },
    },
    ssr: { build: { outDir: resolve(fixtureRoot, 'dist/ssr') } },
  },
  build: { manifest: '.vite/manifest.json', outDir: resolve(fixtureRoot, 'dist/client') },
});
`;

const variants = {
  vite: {
    label: 'Vite 8.4.6 default (fixture config incl. boundary guard)',
    cmd: [bunBin, '--bun', '--no-env-file', './node_modules/vite/bin/vite.js', 'build'],
    cwd: fixtureRoot,
    outDir: resolve(fixtureRoot, 'dist/client'),
  },
  vitePure: {
    label: 'Vite 8.4.6 pure (no boundary guard hooks)',
    cmd: [bunBin, '--bun', '--no-env-file', './node_modules/vite/bin/vite.js', 'build', '--config', 'vite.bench-pure.config.ts'],
    cwd: fixtureRoot,
    outDir: resolve(fixtureRoot, 'dist/client'),
  },
  cliBuild: {
    label: 'doct-velora build --json --config package.json (end-to-end)',
    cmd: [bunBin, 'run', '../../packages/cli/src/bin.ts', 'build', '--json', '--config', 'package.json'],
    cwd: fixtureRoot,
    outDir: resolve(fixtureRoot, 'dist/client'),
  },
  bunBuild: {
    label: 'Bun.build control (same entry/options, minify:false)',
    cmd: [bunBin, bunChildPath, fixtureRoot, bunOutDir],
    cwd: fixtureRoot,
    outDir: bunOutDir,
  },
} as const;

type VariantKey = keyof typeof variants;
const order: VariantKey[] = ['vite', 'vitePure', 'cliBuild', 'bunBuild'];
const warmup = 3;
const measured = 15;

writeFileSync(pureConfigPath, pureViteConfig, 'utf8');

const rawRuns: Record<string, { wallMs: number[]; innerMs: number[]; exitCodes: number[]; stdoutSample?: string; errors?: string[] }> = {};
for (const key of order) rawRuns[key] = { wallMs: [], innerMs: [], exitCodes: [] };

try {
  // Warmups (interleaved)
  for (let i = 0; i < warmup; i += 1) {
    for (const key of order) {
      const v = variants[key];
      const r = await runChild(v.cmd, v.cwd);
      if (r.exitCode !== 0) throw new Error(`warmup ${key} failed exit=${r.exitCode}\n${r.stderr.slice(0, 500)}`);
    }
  }

  // Measured runs, alternate forward/reverse order per round to spread drift.
  for (let i = 0; i < measured; i += 1) {
    const roundOrder = i % 2 === 0 ? order : [...order].reverse();
    for (const key of roundOrder) {
      const v = variants[key];
      const r = await runChild(v.cmd, v.cwd);
      rawRuns[key]!.wallMs.push(r.wallMs);
      rawRuns[key]!.exitCodes.push(r.exitCode);
      if (r.exitCode !== 0) {
        rawRuns[key]!.errors = [...(rawRuns[key]!.errors ?? []), r.stderr.slice(0, 800)];
      }
      if (key === 'cliBuild') {
        try {
          const jsonLine = r.stdout.trim().split('\n').filter(Boolean).pop()!;
          const parsed = JSON.parse(jsonLine) as { summary?: { durationMs?: number }; status?: string };
          if (typeof parsed.summary?.durationMs === 'number') rawRuns[key]!.innerMs.push(parsed.summary.durationMs);
          rawRuns[key]!.stdoutSample = jsonLine;
        } catch {
          rawRuns[key]!.errors = [...(rawRuns[key]!.errors ?? []), `unparseable stdout: ${r.stdout.slice(0, 400)}`];
        }
      } else if (key === 'bunBuild') {
        try {
          const parsed = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()!) as { durationMs: number };
          rawRuns[key]!.innerMs.push(parsed.durationMs);
        } catch {
          rawRuns[key]!.errors = [...(rawRuns[key]!.errors ?? []), `unparseable stdout: ${r.stdout.slice(0, 400)}`];
        }
      }
    }
  }

  const results: Record<string, unknown> = {};
  for (const key of order) {
    const v = variants[key];
    const run = rawRuns[key]!;
    const stats = dirStats(v.outDir);
    results[key] = {
      label: v.label,
      command: v.cmd.join(' '),
      cwd: v.cwd,
      exitCodes: [...new Set(run.exitCodes)],
      wall: summarize(run.wallMs),
      inner: run.innerMs.length > 0 ? summarize(run.innerMs) : null,
      artifact: stats,
      errors: run.errors ?? [],
    };
  }

  // First-run (cold-ish process) vs rest
  const firstRun: Record<string, number> = {};
  for (const key of order) firstRun[key] = rawRuns[key]!.wallMs[0] ?? 0;

  const manifestPath = resolve(fixtureRoot, 'dist/client/.vite/manifest.json');
  const viteManifestPresent = existsSync(manifestPath);
  const manifestContent = viteManifestPresent ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
  const bunManifestPresent = existsSync(resolve(bunOutDir, '.vite/manifest.json'));

  const pkgVersion = (rel: string) => {
    for (const base of [resolve(fixtureRoot, 'node_modules'), resolve(repoRoot, 'node_modules')]) {
      const p = resolve(base, rel, 'package.json');
      if (existsSync(p)) return (JSON.parse(readFileSync(p, 'utf8')) as { version: string }).version;
    }
    return 'unknown';
  };
  const versions = {
    bun: Bun.version,
    bunRevision: Bun.revision,
    vite: pkgVersion('vite'),
    pluginReact: pkgVersion('@vitejs/plugin-react'),
    react: pkgVersion('react'),
    typescript: pkgVersion('typescript'),
  };

  const env = {
    platform: platform(),
    arch: arch(),
    osVersion: version(),
    osRelease: release(),
    cpuModel: cpus()[0]?.model,
    cpuCount: cpus().length,
    totalMemBytes: totalmem(),
  };

  const report = {
    scenario: 'Fresh re-benchmark: fixture build head-to-head (Vite default vs pure Vite vs doct-velora build CLI vs Bun.build control)',
    recordedAt: new Date().toISOString(),
    environment: env,
    versions,
    workload: { warmupRuns: warmup, measuredRuns: measured, alternatingOrder: true, freshProcessPerRun: true },
    fixture: {
      entry: 'app/client/entry.tsx',
      fixtureSourceFiles: keepSourceCount(),
    },
    results,
    firstRunWallMs: firstRun,
    checks: {
      viteManifestPresent,
      manifestEntry: manifestContent?.entry ?? null,
      bunManifestPresent,
      cliBuildStdoutSample: rawRuns.cliBuild?.stdoutSample ?? null,
      cliBuildAllExitZero: rawRuns.cliBuild?.exitCodes.every((c) => c === 0) ?? false,
      viteAllExitZero: rawRuns.vite?.exitCodes.every((c) => c === 0) ?? false,
      vitePureAllExitZero: rawRuns.vitePure?.exitCodes.every((c) => c === 0) ?? false,
      bunBuildAllExitZero: rawRuns.bunBuild?.exitCodes.every((c) => c === 0) ?? false,
    },
  };

  const outPath = resolve(tmpRoot, `main-results-${Bun.version}.json`);
  writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({ outPath, summary: Object.fromEntries(order.map((k) => [k, {
    p50: (results[k] as any).wall.p50Ms,
    p95: (results[k] as any).wall.p95Ms,
    innerP50: (results[k] as any).inner?.p50Ms ?? null,
    bytes: (results[k] as any).artifact.totalBytes,
    gzip: (results[k] as any).artifact.gzipBytes,
    files: (results[k] as any).artifact.files,
  }])) }, null, 2));
} finally {
  if (existsSync(pureConfigPath)) rmSync(pureConfigPath, { force: true });
}

function keepSourceCount() {
  return walkFiles(resolve(fixtureRoot, 'app')).length + walkFiles(resolve(fixtureRoot, 'shared')).length + walkFiles(resolve(fixtureRoot, 'server')).length;
}
