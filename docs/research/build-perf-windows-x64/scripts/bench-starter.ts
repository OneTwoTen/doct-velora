import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const repoRoot = process.argv[2]!;
const tmpRoot = process.argv[3]!;
const bunBin = process.argv[4] ?? 'bun';
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const starterDir = resolve(fixtureRoot, '.bench-starter');
const nodeLink = resolve(starterDir, 'node_modules');

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}
function mean(v: readonly number[]) { return v.reduce((a, b) => a + b, 0) / v.length; }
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
  };
}
async function runChild(cmd: readonly string[], cwd: string) {
  const started = performance.now();
  const proc = Bun.spawn([...cmd], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { wallMs: performance.now() - started, exitCode, stdout, stderr };
}
function walk(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules') continue;
      out.push(...walk(full));
    } else if (e.isFile()) out.push(full);
  }
  return out;
}

const starterViteConfig = `import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = resolve(import.meta.dirname ?? '.');

// Vite 8 Environment API: client hydration bundle + ssr environment, Bun-only runner.
export default defineConfig({
  plugins: [react()],
  root: rootDir,
  environments: {
    client: {
      build: {
        outDir: resolve(rootDir, 'dist/client'),
        manifest: '.vite/manifest.json',
        rollupOptions: {
          input: {
            entry: resolve(rootDir, 'app/client/entry.tsx'),
          },
        },
      },
    },
    ssr: {
      build: { outDir: resolve(rootDir, 'dist/ssr') },
    },
  },
  build: {
    manifest: '.vite/manifest.json',
    outDir: resolve(rootDir, 'dist/client'),
  },
});
`;

const starterPkg = {
  name: 'bench-velora-starter',
  version: '0.1.0',
  private: true,
  type: 'module',
  velora: {
    env: {
      singleSource: 'bun',
      exposeToClientPrefix: 'VITE_',
      forbidInClient: ['VELORA_SERVER_SECRET'],
    },
  },
};

function cleanup() {
  if (existsSync(nodeLink)) {
    // Use cmd rmdir to remove the junction only, never the target contents.
    Bun.spawnSync(['cmd', '/c', 'rmdir', nodeLink]);
  }
  if (existsSync(starterDir)) rmSync(starterDir, { recursive: true, force: true });
}

cleanup();
mkdirSync(starterDir, { recursive: true });
for (const dir of ['app', 'shared', 'server']) {
  cpSync(resolve(fixtureRoot, dir), resolve(starterDir, dir), { recursive: true });
}
writeFileSync(resolve(starterDir, 'vite.config.ts'), starterViteConfig, 'utf8');
writeFileSync(resolve(starterDir, 'package.json'), JSON.stringify(starterPkg, null, 2) + '\n', 'utf8');
// Junction to fixture node_modules so bare imports and ./node_modules/vite/bin/vite.js resolve.
const j = Bun.spawnSync(['cmd', '/c', 'mklink', '/J', nodeLink, resolve(fixtureRoot, 'node_modules')]);
if (j.exitCode !== 0) throw new Error(`junction failed: ${j.stderr.toString()}`);

try {
  const starterSourcesBefore = walk(starterDir).filter((f) => /\.(ts|tsx|js|jsx)$/.test(f)).length;
  const viteCmd = [bunBin, '--bun', '--no-env-file', './node_modules/vite/bin/vite.js', 'build'];
  const cliBuildCmd = [bunBin, 'run', '../../../packages/cli/src/bin.ts', 'build', '--json', '--config', 'package.json'];
  const cliCheckCmd = [bunBin, 'run', '../../../packages/cli/src/bin.ts', 'check', '--json', '--config', 'package.json'];

  const variants = { vite: viteCmd, cliBuild: cliBuildCmd, cliCheck: cliCheckCmd } as const;
  const raw: Record<string, { wall: number[]; inner: number[]; exitCodes: number[]; sample?: string }> = {
    vite: { wall: [], inner: [], exitCodes: [] },
    cliBuild: { wall: [], inner: [], exitCodes: [] },
    cliCheck: { wall: [], inner: [], exitCodes: [] },
  };
  const order = ['vite', 'cliBuild', 'cliCheck'] as const;
  for (let i = 0; i < 3; i += 1) {
    for (const k of order) {
      const r = await runChild(variants[k], starterDir);
      if (r.exitCode !== 0) throw new Error(`warmup ${k} failed (${r.exitCode}): ${r.stderr.slice(0, 500)}`);
    }
  }
  const measured = 12;
  for (let i = 0; i < measured; i += 1) {
    const roundOrder = i % 2 === 0 ? order : [...order].reverse();
    for (const k of roundOrder) {
      const r = await runChild(variants[k], starterDir);
      raw[k]!.wall.push(r.wallMs);
      raw[k]!.exitCodes.push(r.exitCode);
      if (r.exitCode !== 0) throw new Error(`${k} failed (${r.exitCode}): ${r.stderr.slice(0, 500)}`);
      if (k !== 'vite') {
        const line = r.stdout.trim().split('\n').filter(Boolean).pop()!;
        raw[k]!.sample = line;
        const parsed = JSON.parse(line) as { summary?: { durationMs?: number } };
        if (typeof parsed.summary?.durationMs === 'number') raw[k]!.inner.push(parsed.summary.durationMs);
      }
    }
  }
  const files = walk(resolve(starterDir, 'dist/client'));
  let bytes = 0;
  for (const f of files) bytes += readFileSync(f).length;

  const results: Record<string, unknown> = {};
  for (const k of order) {
    results[k] = {
      command: variants[k].join(' '),
      exitCodes: [...new Set(raw[k]!.exitCodes)],
      wall: summarize(raw[k]!.wall),
      inner: raw[k]!.inner.length > 0 ? summarize(raw[k]!.inner) : null,
      stdoutSample: raw[k]!.sample ?? null,
    };
  }
  const out = {
    scenario: 'Starter-equivalent build (app/shared/server from fixture, starter init.ts vite.config.ts without boundary guard hooks)',
    recordedAt: new Date().toISOString(),
    environment: { bun: Bun.version, bunRevision: Bun.revision, platform: process.platform, arch: process.arch },
    workload: { warmupRuns: 3, measuredRuns: measured, freshProcessPerRun: true, alternatingOrder: true },
    starterSourceFiles: starterSourcesBefore,
    artifact: { files: files.length, totalBytes: bytes },
    results,
  };
  const outPath = resolve(tmpRoot, `starter-results-${Bun.version}.json`);
  writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
  console.log(JSON.stringify({ outPath, starterSourceFiles: starterSourcesBefore, artifact: out.artifact, summary: Object.fromEntries(order.map((k) => [k, { wallP50: (results[k] as any).wall.p50Ms, wallP95: (results[k] as any).wall.p95Ms, innerP50: (results[k] as any).inner?.p50Ms ?? null }])) }, null, 2));
} finally {
  cleanup();
}
