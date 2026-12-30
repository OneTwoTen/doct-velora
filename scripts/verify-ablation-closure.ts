import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const MANIFEST_PATH = join(ROOT, 'examples/gate-c-fixture/harness/ablation-manifest.json');
const OUT_PATH = join(ROOT, 'docs/research/gate-e/raw/us4-ablation-closure.json');

const LLM_SDK_PATTERNS = [
  /^openai$/i,
  /^@anthropic-ai\//i,
  /^@google\/generative-ai$/i,
  /^@google\/genai$/i,
  /^langchain/i,
  /^@langchain\//i,
  /^ai$/i,
  /^@ai-sdk\//i,
  /^llamaindex/i,
];

function checkZeroLlmDeps(): string[] {
  const found: string[] = [];
  const pkgPaths = [
    'package.json',
    'packages/core/package.json',
    'packages/renderer-react/package.json',
    'packages/transport-elysia/package.json',
    'packages/cli/package.json',
  ];
  for (const rel of pkgPaths) {
    const pkg = JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    };
    for (const name of Object.keys(allDeps)) {
      if (LLM_SDK_PATTERNS.some((re) => re.test(name))) {
        found.push(`${rel}:${name}`);
      }
    }
  }
  return found;
}

async function main() {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const llmDepsFound = checkZeroLlmDeps();

  const armCount = Array.isArray(manifest.arms) ? manifest.arms.length : 0;
  const taskCount = Array.isArray(manifest.tasks) ? manifest.tasks.length : 0;
  const plannedCells = armCount * taskCount;

  const hasPinnedCredentials = Boolean(
    process.env.VELORA_ABLATION_API_KEY && process.env.VELORA_ABLATION_MODEL_ID,
  );

  const closureItems = [
    {
      id: 'gate-c-live-ablation',
      sourceGate: 'C',
      status: hasPinnedCredentials ? 'INCONCLUSIVE' : 'NOT RUN',
      evidencePath: hasPinnedCredentials ? null : 'docs/research/gate-e/raw/us4-ablation-closure.json',
      reason: hasPinnedCredentials
        ? 'Credentials detected but live execution is intentionally gated to manual invocation.'
        : 'No pinned LLM provider credentials (VELORA_ABLATION_API_KEY / VELORA_ABLATION_MODEL_ID) configured; comparative AI-DX hypothesis remains INCONCLUSIVE.',
      command: hasPinnedCredentials ? 'bun run scripts/verify-ablation-closure.ts' : null,
    },
  ];

  const validManifest =
    manifest.schemaVersion === 1 &&
    armCount === 4 &&
    taskCount === 6 &&
    manifest.status === 'NOT RUN' &&
    manifest.conclusion === 'INCONCLUSIVE';

  const result = {
    capturedAt: new Date().toISOString(),
    bunVersion: Bun.version,
    nodeInvoked: false,
    manifestValid: validManifest,
    arms: armCount,
    tasks: taskCount,
    plannedCells,
    llmRuntimeDepsFound: llmDepsFound,
    hasPinnedCredentials,
    liveStatus: manifest.status,
    conclusion: manifest.conclusion,
    closureItems,
    pass: validManifest && llmDepsFound.length === 0,
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));

  if (!result.pass) {
    process.exit(1);
  }
}

await main();
