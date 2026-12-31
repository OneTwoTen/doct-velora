import { VeloraConfigError } from '@doct-velora/core';
import type { CliCommand, CliVerificationReport, Diagnostic } from '@doct-velora/core';
import { buildReport, serializeReport } from './report';
import { loadCliConfig } from './config-loader';
import { runCheck } from './commands/check';
import { runBuild } from './commands/build';
import { runTest } from './commands/test';
import { runVerify } from './commands/verify';
import { runContext } from './commands/context';
import { runDiagnostics } from './commands/diagnostics';
import { runInit } from './commands/init';
import { buildNdjsonStream, serializeCliEvent } from './ndjson';
import type { CliOutputFormat } from './ndjson';

export interface CliInvocation {
  readonly command: CliCommand;
  readonly json?: true;
  readonly format?: CliOutputFormat;
  readonly configPath?: string;
  readonly scope?: string;
  readonly code?: string;
  readonly targetDir?: string;
  readonly packageName?: string;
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
      hint: 'Use: doct-velora check|test|verify|build|context|diagnostics|init [target-dir] [--name <pkg>] [--json] [--format json|ndjson] [--config <path>] [--scope <path>] [--code <code>]',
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

  if (invocation.command === 'init') {
    const initReport = runInit({
      cwd,
      targetDir: invocation.targetDir,
      name: invocation.packageName,
    });
    if (initReport.status === 'invalid') {
      writeHuman(`doct-velora init: ${initReport.diagnostics[0]?.message ?? 'invalid target'}`);
    }
    return {
      report: initReport as unknown as CliVerificationReport,
      exitCode: initReport.exitCode,
      stderrLogs,
    };
  }

  if (invocation.command === 'context') {
    const manifest = runContext({ cwd, scope: invocation.scope, configPath: invocation.configPath });
    if (manifest.status === 'invalid') {
      writeHuman(manifest.diagnostics.some((d) => d.code === 'VELORA_CONFIG_INVALID')
        ? 'doct-velora context: invalid configuration'
        : 'doct-velora context: invalid scope');
    }
    return {
      report: manifest as unknown as CliVerificationReport,
      exitCode: manifest.exitCode,
      stderrLogs,
    };
  }

  if (invocation.command === 'diagnostics') {
    const catalog = runDiagnostics({ code: invocation.code });
    if (catalog.status === 'invalid') writeHuman(`doct-velora diagnostics: unknown code ${invocation.code}`);
    return {
      report: catalog as unknown as CliVerificationReport,
      exitCode: catalog.exitCode,
      stderrLogs,
    };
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

  let outcome: {
    readonly diagnostics: readonly Diagnostic[];
    readonly checksRun: number;
    readonly checksPassed: number;
    readonly invalid?: boolean;
    readonly artifacts?: readonly string[];
  };
  try {
    outcome = invocation.command === 'check'
      ? await runCheck({ configPath: invocation.configPath, cwd, loaded })
      : invocation.command === 'build'
        ? await runBuild({ configPath: invocation.configPath, cwd, loaded, log: writeHuman })
        : invocation.command === 'test'
          ? await runTest({ cwd })
          : await runVerify({ configPath: invocation.configPath, cwd });
  } catch (error) {
    if (error instanceof VeloraConfigError) {
      writeHuman(`doct-velora ${invocation.command}: invalid configuration`);
      const report = buildReport({
        command: invocation.command,
        status: 'invalid',
        diagnostics: [error.diagnostic],
        checksRun: 1,
        checksPassed: 0,
        durationMs: performance.now() - started,
      });
      return { report, exitCode: 2, stderrLogs };
    }
    throw error;
  }

  if (outcome.invalid) {
    writeHuman(`doct-velora ${invocation.command}: invalid configuration`);
    const report = buildReport({
      command: invocation.command,
      status: 'invalid',
      diagnostics: outcome.diagnostics,
      checksRun: outcome.checksRun,
      checksPassed: outcome.checksPassed,
      durationMs: performance.now() - started,
    });
    return { report, exitCode: 2, stderrLogs };
  }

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

function isKnownCommand(raw: string | undefined): raw is CliCommand {
  return raw === 'check' || raw === 'test' || raw === 'verify' || raw === 'build' || raw === 'context' || raw === 'diagnostics' || raw === 'init';
}

/** Binary entry point: schema v1 JSON by default, or opt-in --format ndjson; human logs on stderr. */
async function main(argv: readonly string[]): Promise<void> {
  const [rawCommand, ...rest] = argv;
  const command: CliCommand = isKnownCommand(rawCommand) ? rawCommand : 'check';
  let invalidFlag = !isKnownCommand(rawCommand);
  let configPath: string | undefined;
  let scope: string | undefined;
  let code: string | undefined;
  let targetDir: string | undefined;
  let packageName: string | undefined;
  let format: CliOutputFormat = 'json';

  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === '--config') {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) {
        invalidFlag = true;
      } else {
        configPath = next;
        i += 1;
      }
    } else if (flag === '--scope') {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) {
        invalidFlag = true;
      } else {
        scope = next;
        i += 1;
      }
    } else if (flag === '--code') {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) {
        invalidFlag = true;
      } else {
        code = next;
        i += 1;
      }
    } else if (flag === '--dir') {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) {
        invalidFlag = true;
      } else {
        targetDir = next;
        i += 1;
      }
    } else if (flag === '--name') {
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) {
        invalidFlag = true;
      } else {
        packageName = next;
        i += 1;
      }
    } else if (flag === '--format') {
      const next = rest[i + 1];
      if (next === 'json' || next === 'ndjson') {
        format = next;
        i += 1;
      } else {
        invalidFlag = true;
        if (next !== undefined && !next.startsWith('--')) i += 1;
      }
    } else if (flag === '--json') {
      format = 'json';
    } else if (command === 'init' && flag !== undefined && !flag.startsWith('-') && targetDir === undefined) {
      targetDir = flag;
    } else {
      invalidFlag = true;
    }
  }

  const result = await runCli({ command, json: true, format, configPath, scope, code, targetDir, packageName, invalidFlag });
  if (format === 'ndjson') {
    const events = buildNdjsonStream({
      command: result.report.command,
      status: result.report.status,
      exitCode: result.exitCode,
      diagnostics: result.report.diagnostics,
      summary: result.report.summary as unknown as Record<string, unknown>,
    });
    for (const event of events) {
      process.stdout.write(serializeCliEvent(event));
    }
  } else {
    process.stdout.write(serializeReport(result.report));
  }
  process.exit(result.exitCode);
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}

export { buildReport, serializeReport, sortDiagnostics } from './report';
export { runCheck } from './commands/check';
export { runBuild } from './commands/build';
export type { BuildOutcome } from './commands/build';
export { runTest } from './commands/test';
export { runVerify } from './commands/verify';
export { runContext } from './commands/context';
export { runDiagnostics } from './commands/diagnostics';
export { runInit } from './commands/init';
export type { InitOptions, InitReport } from './commands/init';
export { buildNdjsonStream, createNdjsonEmitter, serializeCliEvent } from './ndjson';
export type { CliEvent, CliEventType, CliOutputFormat, NdjsonEmitter } from './ndjson';
