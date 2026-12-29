import type { CliCommand, CliVerificationReport, Diagnostic } from '@doct-velora/core';
import { buildReport, serializeReport } from './report';
import { loadCliConfig } from './config-loader';
import { runCheck } from './commands/check';
import { runTest } from './commands/test';
import { runVerify } from './commands/verify';

export interface CliInvocation {
  readonly command: CliCommand;
  readonly json?: true;
  readonly configPath?: string;
  readonly invalidFlag?: boolean;
}

export interface CliRunResult {
  readonly report: CliVerificationReport;
  readonly exitCode: 0 | 1 | 2;
  readonly stderrLogs: readonly string[];
}

export async function runCli(invocation: CliInvocation, cwd = process.cwd()): Promise<CliRunResult> {
  const started = performance.now();
  const stderrLogs: string[] = [];
  const writeHuman = (message: string) => {
    process.stderr.write(`${message}\n`);
    stderrLogs.push(message);
  };

  if (invocation.invalidFlag) {
    const diagnostic: Diagnostic = {
      code: 'VELORA_CLI_INVALID_FLAG',
      severity: 'error',
      file: null,
      line: null,
      message: 'Invalid CLI flag or invocation.',
      hint: 'Use: doct-velora check|test|verify --json [--config <path>]',
    };
    const report = buildReport({
      command: invocation.command,
      status: 'invalid',
      diagnostics: [diagnostic],
      checksRun: 0,
      checksPassed: 0,
      durationMs: performance.now() - started,
    });
    return { report, exitCode: 2, stderrLogs };
  }

  const loaded = loadCliConfig(invocation.configPath, cwd);
  if (loaded.config === null && invocation.command !== 'test') {
    const report = buildReport({
      command: invocation.command,
      status: 'invalid',
      diagnostics: loaded.diagnostics,
      checksRun: 1,
      checksPassed: 0,
      durationMs: performance.now() - started,
    });
    writeHuman('doct-velora: invalid configuration');
    return { report, exitCode: 2, stderrLogs };
  }

  const outcome = invocation.command === 'check'
    ? await runCheck({ configPath: invocation.configPath, cwd, loaded })
    : invocation.command === 'test'
      ? await runTest({ cwd })
      : await runVerify({ configPath: invocation.configPath, cwd });

  const status = outcome.diagnostics.length === 0 ? 'pass' : 'fail';
  if (status === 'fail') writeHuman(`doct-velora ${invocation.command}: ${outcome.diagnostics.length} diagnostic(s)`);
  const report = buildReport({
    command: invocation.command,
    status,
    diagnostics: outcome.diagnostics,
    checksRun: outcome.checksRun,
    checksPassed: outcome.checksPassed,
    durationMs: performance.now() - started,
    ...(invocation.command === 'verify' ? { artifacts: (outcome as { artifacts?: readonly string[] }).artifacts } : {}),
  });
  return { report, exitCode: status === 'pass' ? 0 : 1, stderrLogs };
}

/** Binary entry point: exactly one schema v1 JSON document on stdout, human logs on stderr. */
async function main(argv: readonly string[]): Promise<void> {
  const [rawCommand, ...rest] = argv;
  const command: CliCommand = rawCommand === 'test' || rawCommand === 'verify' ? rawCommand : 'check';
  const validFlags = new Set(['--json', '--config']);
  let invalidFlag = rawCommand !== 'check' && rawCommand !== 'test' && rawCommand !== 'verify';
  let configPath: string | undefined;

  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === '--config') {
      configPath = rest[i + 1];
      i += 1;
      if (configPath === undefined) invalidFlag = true;
    } else if (flag === '--json') {
      // JSON is the default contract; accepted explicitly.
    } else {
      invalidFlag = true;
    }
  }
  void validFlags;

  const result = await runCli({ command, json: true, configPath, invalidFlag });
  process.stdout.write(serializeReport(result.report));
  process.exit(result.exitCode);
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}

export { buildReport, serializeReport, sortDiagnostics } from './report';
export { runCheck } from './commands/check';
export { runTest } from './commands/test';
export { runVerify } from './commands/verify';
