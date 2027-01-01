import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.argv[2]!;
const targetRoot = process.argv[3]!;
const mode = process.argv[4] ?? 'source';

const core = await import(pathToFileURL(resolve(repoRoot, 'packages/core/src/index.ts')).href);
const { loadConfig, scanBoundary } = core;
const checkMod = await import(pathToFileURL(resolve(repoRoot, 'packages/cli/src/commands/check.ts')).href);
const { collectArtifacts } = checkMod;

const configFor = (rootDir: string) => loadConfig({
  name: '@doct-velora/build-perf-cold-scan',
  rootDir,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    aliases: { '@fixture': '.' },
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

// Warm module JIT on a throwaway root before timing the target; the target's parse
// cache entries are still absent because cache keys include the absolute file path.
const warmRoot = mkdtempSync(join(tmpdir(), 'velora-scan-warmup-'));
try {
  mkdirSync(join(warmRoot, 'app/routes'), { recursive: true });
  writeFileSync(
    join(warmRoot, 'app/routes/index.ts'),
    "import { helper } from '../../shared/helper';\nexport const page = helper;\n",
    'utf8',
  );
  mkdirSync(join(warmRoot, 'shared'), { recursive: true });
  writeFileSync(join(warmRoot, 'shared/helper.ts'), 'export const helper = 1;\n', 'utf8');
  await scanBoundary({ config: configFor(warmRoot) });
} finally {
  rmSync(warmRoot, { recursive: true, force: true });
}

const config = configFor(targetRoot);
const artifacts = mode === 'artifact' || mode === 'combined' ? collectArtifacts(targetRoot) : [];
const options = mode === 'artifact'
  ? { config, files: [], artifacts }
  : mode === 'combined'
    ? { config, artifacts }
    : { config };

const started = performance.now();
const result = await scanBoundary(options);
const durationMs = performance.now() - started;
console.log(JSON.stringify({ durationMs, filesScanned: result.filesScanned, ok: result.ok }));
