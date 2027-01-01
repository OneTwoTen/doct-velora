import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.argv[2]!;
const tmpRoot = process.argv[3]!;
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');
const coldChild = resolve(import.meta.dir, 'scan-cold-child.ts');

const core = await import(pathToFileURL(resolve(repoRoot, 'packages/core/src/index.ts')).href);
const { loadConfig, scanBoundary } = core;
const checkMod = await import(pathToFileURL(resolve(repoRoot, 'packages/cli/src/commands/check.ts')).href);
const { collectArtifacts } = checkMod;

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}
function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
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
  };
}

async function coldRun(targetRoot: string, mode: 'source' | 'artifact' | 'combined') {
  const proc = Bun.spawn([process.execPath, coldChild, repoRoot, targetRoot, mode], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) throw new Error(`cold scan child failed (${mode}, exit ${exitCode}): ${stderr.slice(0, 500)}`);
  const line = stdout.trim().split('\n').filter(Boolean).pop()!;
  return JSON.parse(line) as { durationMs: number; filesScanned: number; ok: boolean };
}

async function coldSeries(targetRoot: string, mode: 'source' | 'artifact' | 'combined', warmup: number, runs: number) {
  for (let i = 0; i < warmup; i += 1) await coldRun(targetRoot, mode);
  const durations: number[] = [];
  let filesScanned = 0;
  let ok = true;
  for (let i = 0; i < runs; i += 1) {
    const result = await coldRun(targetRoot, mode);
    durations.push(result.durationMs);
    filesScanned = result.filesScanned;
    ok = result.ok;
  }
  return { ...summarize(durations), filesScanned, ok };
}

const fixtureConfig = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    aliases: { '@fixture': '.' },
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const fixtureArtifacts = collectArtifacts(fixtureRoot);
const fixtureColdSource = await coldSeries(fixtureRoot, 'source', 2, 10);
const fixtureColdCombined = await coldSeries(fixtureRoot, 'combined', 2, 10);

// Warm in-process: one warming scan then repeated scans reuse parsed source summaries.
for (let i = 0; i < 2; i += 1) await scanBoundary({ config: fixtureConfig });
const fixtureWarmSourceTimes: number[] = [];
const fixtureCombinedTimes: number[] = [];
const fixtureArtifactTimes: number[] = [];
let fixtureWarmFiles = 0;
for (let i = 0; i < 12; i += 1) {
  const t0 = performance.now();
  const result = await scanBoundary({ config: fixtureConfig });
  fixtureWarmSourceTimes.push(performance.now() - t0);
  fixtureWarmFiles = result.filesScanned;
}
for (let i = 0; i < 12; i += 1) {
  const t0 = performance.now();
  const result = await scanBoundary({ config: fixtureConfig, files: [], artifacts: fixtureArtifacts });
  fixtureArtifactTimes.push(performance.now() - t0);
}
for (let i = 0; i < 12; i += 1) {
  const t0 = performance.now();
  const result = await scanBoundary({ config: fixtureConfig, artifacts: fixtureArtifacts });
  fixtureCombinedTimes.push(performance.now() - t0);
}

// Synthetic source-tree scaling: N route files under app/routes importing shared helpers.
const sourceScaling: Array<Record<string, unknown>> = [];
const counts = [10, 50, 100, 250, 500];
const synthBase = resolve(tmpRoot, 'synth-src');
rmSync(synthBase, { recursive: true, force: true });

function regexBaseline(files: readonly string[]): void {
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (/from\s+['"].*server\//.test(text)) { /* hit */ }
    if (/process\.env\.VELORA_/.test(text)) { /* hit */ }
  }
}

for (const n of counts) {
  const root = resolve(synthBase, `n${n}`);
  const routeDir = resolve(root, 'app/routes');
  const sharedDir = resolve(root, 'shared');
  const serverDir = resolve(root, 'server');
  mkdirSync(routeDir, { recursive: true });
  mkdirSync(sharedDir, { recursive: true });
  mkdirSync(serverDir, { recursive: true });
  const sharedCount = Math.max(1, Math.floor(n / 5));
  const serverCount = Math.max(1, Math.floor(n / 10));
  for (let i = 0; i < sharedCount; i += 1) {
    writeFileSync(
      resolve(sharedDir, `helper-${i}.ts`),
      `export interface Payload${i} { readonly id: number; readonly label: string; }\nexport const helper${i} = (value: number): number => value + ${i};\nexport function describe${i}(p: Payload${i}): string { return p.label + p.id; }\n`,
      'utf8',
    );
  }
  for (let i = 0; i < serverCount; i += 1) {
    writeFileSync(
      resolve(serverDir, `service-${i}.ts`),
      `import { helper0 } from '../shared/helper-0';\nexport const secretService${i} = () => ({ token: process.env.SERVER_TOKEN ?? 'none', n: helper0(${i}) });\n`,
      'utf8',
    );
  }
  const files: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const h1 = i % sharedCount;
    const h2 = (i + 1) % sharedCount;
    const file = resolve(routeDir, `route-${String(i).padStart(4, '0')}.ts`);
    writeFileSync(
      file,
      [
        `import { helper${h1} } from '../../shared/helper-${h1}';`,
        `import { describe${h2} } from '../../shared/helper-${h2}';`,
        `import type { VeloraConfig } from '@doct-velora/core';`,
        `export const route${i} = async (input: number) => {`,
        `  // synthetic route module ${i}`,
        `  const a = helper${h1}(input);`,
        `  const b = describe${h2}({ id: ${i}, label: 'route-${i}' });`,
        `  return { id: ${i}, a, b, ok: a > 0 };`,
        `};`,
        `export type ConfigRef${i} = VeloraConfig;`,
        '',
      ].join('\n'),
      'utf8',
    );
    files.push(file);
  }
  const cfg = loadConfig({
    name: `@doct-velora/synth-${n}`,
    rootDir: root,
    routeGlob: 'app/routes/**/*.ts',
    boundary: { forbidden: ['app/ -> server/'], allowed: ['server/ -> app/'] },
    env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
  });

  // Cold parse: fresh process per measured sample (empty in-process parse cache).
  const cold = await coldSeries(root, 'source', 1, 7);

  // Warm repeat scan: same process reuses parsed AST summaries for unchanged files.
  await scanBoundary({ config: cfg });
  const warmTimes: number[] = [];
  let filesScanned = 0;
  for (let i = 0; i < 7; i += 1) {
    const t0 = performance.now();
    const res = await scanBoundary({ config: cfg });
    warmTimes.push(performance.now() - t0);
    filesScanned = res.filesScanned;
  }
  const warm = summarize(warmTimes);

  const regexTimes: number[] = [];
  regexBaseline(files);
  for (let i = 0; i < 7; i += 1) {
    const t1 = performance.now();
    regexBaseline(files);
    regexTimes.push(performance.now() - t1);
  }
  const regex = summarize(regexTimes);
  sourceScaling.push({
    nRouteFiles: n,
    sharedFiles: sharedCount,
    serverFiles: serverCount,
    filesScanned,
    coldAst: cold,
    warmAst: warm,
    regex,
    coldAstMsPerFile: cold.p50Ms / Math.max(1, filesScanned),
    warmAstMsPerFile: warm.p50Ms / Math.max(1, filesScanned),
    regexMsPerFile: regex.p50Ms / Math.max(1, files.length),
  });
  console.log(`source n=${n}: files=${filesScanned} coldAST p50=${cold.p50Ms.toFixed(2)}ms (${(cold.p50Ms / Math.max(1, filesScanned) * 1000).toFixed(1)} µs/file) warmAST p50=${warm.p50Ms.toFixed(2)}ms regex p50=${regex.p50Ms.toFixed(2)}ms`);
}

// Artifact scan scaling: synthetic client bundle files.
const artifactBase = resolve(tmpRoot, 'synth-artifacts');
rmSync(artifactBase, { recursive: true, force: true });
mkdirSync(artifactBase, { recursive: true });
const artifactSizesMb = [0.25, 1, 4];
const artifactScaling: Array<Record<string, unknown>> = [];
const artifactRootCfg = loadConfig({
  name: '@doct-velora/synth-artifacts',
  rootDir: artifactBase,
  routeGlob: 'app/routes/**/*.ts',
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});
for (const mb of artifactSizesMb) {
  const targetBytes = Math.floor(mb * 1024 * 1024);
  const chunk = 'function alpha_n(v){return "lowercase-payload-"+v;}\n';
  const repeats = Math.ceil(targetBytes / chunk.length);
  const file = resolve(artifactBase, `bundle-${String(mb).replace('.', '_')}mb.js`);
  writeFileSync(file, chunk.repeat(repeats), 'utf8');
  const actualBytes = readFileSync(file).length;
  for (let i = 0; i < 2; i += 1) await scanBoundary({ config: artifactRootCfg, files: [], artifacts: [file] });
  const times: number[] = [];
  const runs = 7;
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    await scanBoundary({ config: artifactRootCfg, files: [], artifacts: [file] });
    times.push(performance.now() - t0);
  }
  const stats = summarize(times);
  artifactScaling.push({
    targetMb: mb,
    actualBytes,
    filesScanned: 1,
    scan: stats,
    msPerMb: stats.p50Ms / (actualBytes / (1024 * 1024)),
  });
  console.log(`artifact ${mb} MB (${actualBytes} B): p50=${stats.p50Ms.toFixed(2)}ms (${(stats.p50Ms / (actualBytes / (1024 * 1024))).toFixed(2)} ms/MB)`);
}

const out = {
  scenario: 'Scan-phase and scaling microbenchmarks (pre/post directory pruning + parse cache; cold = fresh process, warm = in-process repeat)',
  recordedAt: new Date().toISOString(),
  environment: {
    bun: Bun.version,
    bunRevision: Bun.revision,
    platform: process.platform,
    arch: process.arch,
  },
  fixture: {
    coldSourceScan: fixtureColdSource,
    warmSourceScan: { ...summarize(fixtureWarmSourceTimes), filesScanned: fixtureWarmFiles },
    coldCombinedScan: fixtureColdCombined,
    warmCombinedScan: { ...summarize(fixtureCombinedTimes), filesScanned: fixtureWarmFiles + fixtureArtifacts.length },
    artifactScan: { ...summarize(fixtureArtifactTimes), filesScanned: fixtureArtifacts.length },
    artifactPaths: fixtureArtifacts.length,
  },
  sourceScaling,
  artifactScaling,
};
const outPath = resolve(tmpRoot, `scan-results-${Bun.version}.json`);
writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
console.log(`raw -> ${outPath}`);
