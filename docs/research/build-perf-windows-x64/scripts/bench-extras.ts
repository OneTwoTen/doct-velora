import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const repoRoot = process.argv[2]!;
const tmpRoot = process.argv[3]!;
const bunBin = process.argv[4] ?? 'bun';
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');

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
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.isFile()) out.push(full);
  }
  return out;
}
function dirStats(dir: string) {
  const files = walk(dir);
  let bytes = 0;
  let gzip = 0;
  for (const f of files) {
    const b = readFileSync(f);
    bytes += b.length;
    gzip += gzipSync(b).length;
  }
  return { files: files.length, totalBytes: bytes, gzipBytes: gzip };
}

const checkRuns: number[] = [];
const checkInner: number[] = [];
const checkCmd = [bunBin, 'run', '../../packages/cli/src/bin.ts', 'check', '--json', '--config', 'package.json'];
for (let i = 0; i < 3; i += 1) await runChild(checkCmd, fixtureRoot);
for (let i = 0; i < 12; i += 1) {
  const r = await runChild(checkCmd, fixtureRoot);
  if (r.exitCode !== 0) throw new Error(`check failed: ${r.stderr}`);
  checkRuns.push(r.wallMs);
  const line = r.stdout.trim().split('\n').filter(Boolean).pop()!;
  const parsed = JSON.parse(line) as { summary?: { durationMs?: number } };
  if (typeof parsed.summary?.durationMs === 'number') checkInner.push(parsed.summary.durationMs);
}

const variants: Array<{ key: string; target: 'bun' | 'browser'; minify: boolean }> = [
  { key: 'bunTarget_unminified', target: 'bun', minify: false },
  { key: 'browserTarget_unminified', target: 'browser', minify: false },
  { key: 'browserTarget_minified', target: 'browser', minify: true },
];
const variantResults: Record<string, unknown> = {};
const childScript = resolve(import.meta.dir, 'bun-build-variant-child.ts');
for (const v of variants) {
  const outDir = resolve(tmpRoot, `variant-${v.key}`);
  const cmd = [bunBin, childScript, fixtureRoot, outDir, v.target, String(v.minify)];
  for (let i = 0; i < 3; i += 1) {
    const r = await runChild(cmd, fixtureRoot);
    if (r.exitCode !== 0) throw new Error(`variant warmup failed ${v.key}: ${r.stderr}`);
  }
  const wall: number[] = [];
  const inner: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const r = await runChild(cmd, fixtureRoot);
    if (r.exitCode !== 0) throw new Error(`variant failed ${v.key}: ${r.stderr}`);
    wall.push(r.wallMs);
    const parsed = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()!) as { durationMs: number };
    inner.push(parsed.durationMs);
  }
  variantResults[v.key] = {
    target: v.target,
    minify: v.minify,
    wall: summarize(wall),
    inner: summarize(inner),
    artifact: dirStats(outDir),
    manifestPresent: existsSync(resolve(outDir, '.vite/manifest.json')),
  };
}

// Also confirm fixture manifest JSON shape and Vite artifact gzip (consistent with main run)
const manifest = JSON.parse(readFileSync(resolve(fixtureRoot, 'dist/client/.vite/manifest.json'), 'utf8')) as Record<string, { file: string }>;
const out = {
  recordedAt: new Date().toISOString(),
  environment: { bun: Bun.version, bunRevision: Bun.revision, platform: process.platform, arch: process.arch },
  cliCheck: {
    command: checkCmd.join(' '),
    warmupRuns: 3,
    wall: summarize(checkRuns),
    inner: summarize(checkInner),
  },
  bunBuildVariants: variantResults,
  fixtureManifest: manifest,
  fixtureViteArtifact: dirStats(resolve(fixtureRoot, 'dist/client')),
};
const outPath = resolve(tmpRoot, `extras-results-${Bun.version}.json`);
writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify({
  outPath,
  checkP50Wall: out.cliCheck.wall.p50Ms,
  checkP50Inner: out.cliCheck.inner.p50Ms,
  variants: Object.fromEntries(Object.entries(variantResults).map(([k, v]: [string, any]) => [k, {
    wallP50: v.wall.p50Ms,
    innerP50: v.inner.p50Ms,
    totalBytes: v.artifact.totalBytes,
    gzipBytes: v.artifact.gzipBytes,
    files: v.artifact.files,
  }])),
}, null, 2));
