import { sanitizeDiagnostic } from '@doct-velora/core';
import type {
  CliCommand,
  CliVerificationReport,
  Diagnostic,
} from '@doct-velora/core';

export interface ReportInput {
  readonly command: CliCommand;
  readonly status: 'pass' | 'fail' | 'invalid';
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly durationMs?: number;
  readonly artifacts?: readonly string[];
}

/** Deterministic sorted diagnostics by (code, file, line) with stable field order (R-05). */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics.map(sanitizeDiagnostic).sort((a, b) =>
    a.code.localeCompare(b.code) ||
    (a.file ?? '').localeCompare(b.file ?? '') ||
    (a.line ?? 0) - (b.line ?? 0),
  );
}

export function buildReport(input: ReportInput): CliVerificationReport {
  const diagnostics = sortDiagnostics(input.diagnostics);
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.filter((d) => d.severity === 'warning').length;
  const exitCode: 0 | 1 | 2 = input.status === 'pass' ? 0 : input.status === 'fail' ? 1 : 2;

  return {
    schemaVersion: 1,
    command: input.command,
    status: input.status,
    exitCode,
    diagnostics,
    summary: {
      errors,
      warnings,
      checksRun: input.checksRun,
      checksPassed: Math.min(input.checksPassed, input.checksRun),
      ...(input.durationMs === undefined ? {} : { durationMs: input.durationMs }),
      ...(input.artifacts === undefined || input.artifacts.length === 0 ? {} : { artifacts: input.artifacts }),
    },
  };
}

export function serializeReport(report: CliVerificationReport): string {
  return `${JSON.stringify(report)}\n`;
}
