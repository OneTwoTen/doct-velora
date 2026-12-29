import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Diagnostic } from '@doct-velora/core';
import { runCheck } from './check';
import { runTest } from './test';

export interface VerifyOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly artifacts: readonly string[];
}

function findVeloraRoot(startDir: string): string | null {
  let current = resolve(startDir);
  for (;;) {
    if (existsSync(resolve(current, 'docs/research/gate-b/raw/env-baseline.json'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** End-to-end verification combining check + test + artifact existence verification. */
export async function runVerify(options: {
  readonly configPath?: string;
  readonly cwd?: string;
  readonly artifacts?: readonly string[];
}): Promise<VerifyOutcome> {
  const cwd = options.cwd ?? process.cwd();
  const check = await runCheck(options);
  const test = await runTest({ cwd });
  const diagnostics: Diagnostic[] = [...check.diagnostics, ...test.diagnostics];

  const monorepoRoot = options.artifacts === undefined ? findVeloraRoot(cwd) : null;
  const artifacts = options.artifacts
    ?? (monorepoRoot !== null ? ['docs/research/gate-b/raw/env-baseline.json'] : []);
  const artifactRoot = options.artifacts !== undefined ? cwd : (monorepoRoot ?? cwd);

  let artifactsChecked = 0;
  let artifactsPassed = 0;
  for (const artifact of artifacts) {
    artifactsChecked += 1;
    const fullPath = isAbsolute(artifact) ? artifact : resolve(artifactRoot, artifact);
    if (existsSync(fullPath)) {
      artifactsPassed += 1;
    } else {
      diagnostics.push({
        code: 'VELORA_VERIFY_ARTIFACT_MISSING',
        severity: 'error',
        file: artifact,
        line: null,
        message: `Required verification artifact "${artifact}" was not found.`,
        hint: 'Generate the missing artifact or pass explicit artifact paths to verify.',
      });
    }
  }

  return {
    diagnostics,
    checksRun: check.checksRun + test.checksRun + artifactsChecked,
    checksPassed: check.checksPassed + test.checksPassed + artifactsPassed,
    artifacts,
  };
}
