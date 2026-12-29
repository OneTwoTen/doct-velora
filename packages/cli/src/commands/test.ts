import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Diagnostic } from '@doct-velora/core';

export interface TestOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly stderrLogs: readonly string[];
}

const DEFAULT_SUITES = [
  'packages/core/tests',
  'packages/transport-elysia/tests',
  'packages/renderer-react/tests',
  'examples/gate-b-fixture/tests/boundary.test.ts',
  'examples/gate-b-fixture/tests/registry.test.ts',
  'examples/gate-b-fixture/tests/loader-errors.test.ts',
  'examples/gate-b-fixture/tests/api.test.ts',
  'examples/gate-b-fixture/tests/ssr.test.ts',
  'examples/gate-b-fixture/tests/e2e.spec.ts',
];

/**
 * Executes verification suites, capturing runner stdout to stderr (0 stdout pollution, T6).
 * Hard recursion guard: nested `doct-velora test` invocations (VELORA_CLI_SUBTEST=1) never
 * spawn another `bun test` process; CLI contract suites own the outer invocation.
 */
export async function runTest(options: {
  readonly cwd?: string;
  readonly targets?: readonly string[];
}): Promise<TestOutcome> {
  const stderrLogs: string[] = [];
  const incidental = process.env.VELORA_RUNNER_INCIDENTAL_STDOUT;
  if (incidental !== undefined) {
    process.stderr.write(`${incidental}\n`);
    stderrLogs.push(incidental);
  }

  if (process.env.VELORA_CLI_SUBTEST === '1') {
    const diagnostic: Diagnostic = {
      code: 'VELORA_TEST_FAILED',
      severity: 'error',
      file: null,
      line: null,
      message: 'Nested doct-velora test invocation blocked by recursion guard.',
      hint: 'Set VELORA_CLI_SUBTEST only for child runners; do not invoke doct-velora test recursively.',
    };
    return { diagnostics: [diagnostic], checksRun: 1, checksPassed: 0, stderrLogs };
  }

  const cwd = options.cwd ?? process.cwd();
  const repoRoot = resolve(cwd, '..', '..');
  const targets = options.targets ?? DEFAULT_SUITES;
  const proc = spawnSync('bun', ['test', ...targets], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, VELORA_CLI_SUBTEST: '1' },
  });
  const combined = `${proc.stdout ?? ''}${proc.stderr ?? ''}`;
  if (combined.trim().length > 0) {
    process.stderr.write(combined);
    stderrLogs.push(combined.trim());
  }

  const diagnostic: Diagnostic = {
    code: 'VELORA_TEST_FAILED',
    severity: 'error',
    file: null,
    line: null,
    message: 'One or more verification suites failed.',
    hint: 'Inspect stderr logs for the failing test output.',
  };
  return {
    diagnostics: proc.status === 0 ? [] : [diagnostic],
    checksRun: 1,
    checksPassed: proc.status === 0 ? 1 : 0,
    stderrLogs,
  };
}
