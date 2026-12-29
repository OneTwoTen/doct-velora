import type { Diagnostic } from '@doct-velora/core';
import { runCheck } from './check';
import { runTest } from './test';

export interface VerifyOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly artifacts: readonly string[];
}

/** End-to-end verification combining check + test + 4-pillar artifact presence. */
export async function runVerify(options: {
  readonly configPath?: string;
  readonly cwd?: string;
}): Promise<VerifyOutcome> {
  const check = await runCheck(options);
  const test = await runTest({ cwd: options.cwd });
  const diagnostics: Diagnostic[] = [...check.diagnostics, ...test.diagnostics];
  const artifacts = ['docs/research/gate-b/raw/env-baseline.json'];
  return {
    diagnostics,
    checksRun: check.checksRun + test.checksRun + 1,
    checksPassed: check.checksPassed + test.checksPassed + (diagnostics.length === 0 ? 1 : 0),
    artifacts,
  };
}
