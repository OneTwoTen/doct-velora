import { getDiagnosticCatalogEntry, listDiagnosticCatalog } from '@doct-velora/core';
import type { DiagnosticCatalogEntry, GenericDiagnostic } from '@doct-velora/core';

export interface DiagnosticsCatalogReport {
  readonly schemaVersion: 1;
  readonly command: 'diagnostics';
  readonly status: 'pass' | 'invalid';
  readonly exitCode: 0 | 2;
  readonly entries: readonly DiagnosticCatalogEntry[];
  readonly diagnostics: readonly GenericDiagnostic[];
  readonly summary: {
    readonly totalCodes: number;
    readonly durationMs: number;
  };
}

export interface DiagnosticsCommandOptions {
  readonly code?: string;
}

export function runDiagnostics(options: DiagnosticsCommandOptions = {}): DiagnosticsCatalogReport {
  const started = performance.now();

  if (options.code !== undefined) {
    const entry = getDiagnosticCatalogEntry(options.code);
    if (entry === null) {
      return {
        schemaVersion: 1,
        command: 'diagnostics',
        status: 'invalid',
        exitCode: 2,
        entries: [],
        diagnostics: [
          {
            code: 'VELORA_CLI_INVALID_FLAG',
            severity: 'error',
            file: null,
            line: null,
            message: `Unknown diagnostic code: ${options.code}`,
            hint: 'Run doct-velora diagnostics --json to list all registered VELORA_* codes.',
          },
        ],
        summary: {
          totalCodes: 0,
          durationMs: performance.now() - started,
        },
      };
    }

    return {
      schemaVersion: 1,
      command: 'diagnostics',
      status: 'pass',
      exitCode: 0,
      entries: [entry],
      diagnostics: [],
      summary: {
        totalCodes: 1,
        durationMs: performance.now() - started,
      },
    };
  }

  const entries = listDiagnosticCatalog();
  return {
    schemaVersion: 1,
    command: 'diagnostics',
    status: 'pass',
    exitCode: 0,
    entries,
    diagnostics: [],
    summary: {
      totalCodes: entries.length,
      durationMs: performance.now() - started,
    },
  };
}
