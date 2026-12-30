import { describe, expect, it } from 'bun:test';
import { DIAGNOSTIC_CATALOG, getDiagnosticCatalogEntry, listDiagnosticCatalog } from '@doct-velora/core';
import type { VeloraErrorCode } from '@doct-velora/core';
import { runCli, runDiagnostics } from '../src/index';

const ALL_EXPECTED_CODES: VeloraErrorCode[] = [
  'VELORA_BACKPRESSURE_TIMEOUT',
  'VELORA_BOUNDARY_VIOLATION',
  'VELORA_BUILD_FAILED',
  'VELORA_CLI_INVALID_FLAG',
  'VELORA_CONFIG_INVALID',
  'VELORA_CONTEXT_SCOPE_INVALID',
  'VELORA_HYDRATION_MISMATCH',
  'VELORA_LOADER_ERROR',
  'VELORA_LOADER_TIMEOUT',
  'VELORA_PERF_BUDGET_EXCEEDED',
  'VELORA_POLICY_DENIED',
  'VELORA_ROUTE_INVALID',
  'VELORA_SCHEMA_INVALID',
  'VELORA_SECRET_LEAK',
  'VELORA_SEO_MISSING',
  'VELORA_SERVICE_UNAVAILABLE',
  'VELORA_TEST_FAILED',
];

describe('Gate C US2 — Diagnostics Catalog', () => {
  it('registers all 17 VeloraErrorCode values with complete metadata', () => {
    const entries = listDiagnosticCatalog();
    expect(entries.length).toBe(ALL_EXPECTED_CODES.length);
    expect(entries.map((e) => e.code)).toEqual(ALL_EXPECTED_CODES);

    for (const entry of entries) {
      expect(entry.code.startsWith('VELORA_')).toBe(true);
      expect(entry.summary.length).toBeGreaterThan(5);
      expect(entry.cause.length).toBeGreaterThan(5);
      expect(entry.hint.length).toBeGreaterThan(5);
      expect(['error', 'warning']).toContain(entry.severity);
      expect(['B', 'C', 'D']).toContain(entry.sinceGate);
      expect(DIAGNOSTIC_CATALOG[entry.code]).toEqual(entry);
    }
  });

  it('returns deterministic JSON catalog via CLI and supports --code filtering', async () => {
    const full = runDiagnostics();
    expect(full.schemaVersion).toBe(1);
    expect(full.command).toBe('diagnostics');
    expect(full.status).toBe('pass');
    expect(full.exitCode).toBe(0);
    expect(full.summary.totalCodes).toBe(17);

    const single = await runCli({ command: 'diagnostics', json: true, code: 'VELORA_BOUNDARY_VIOLATION' });
    expect(single.exitCode).toBe(0);
    expect(getDiagnosticCatalogEntry('VELORA_BOUNDARY_VIOLATION')?.sinceGate).toBe('B');
    expect(getDiagnosticCatalogEntry('VELORA_SERVICE_UNAVAILABLE')?.sinceGate).toBe('D');
  });

  it('exits with code 2 for unknown diagnostic code', () => {
    const res = runDiagnostics({ code: 'UNKNOWN_CODE' });
    expect(res.status).toBe('invalid');
    expect(res.exitCode).toBe(2);
    expect(res.diagnostics[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');
  });
});
