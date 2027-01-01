import { describe, expect, test } from 'bun:test';
import { DEFAULT_BUILD_CONFIG, loadConfig, VeloraConfigError, IMMUTABLE_BOUNDARY_POLICY } from '../src/index';

const base = {
  name: '@doct-velora/config-test',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun' as const, exposeToClientPrefix: 'VITE_' as const, forbidInClient: ['VELORA_SERVER_SECRET'] },
};

describe('T089 immutable policy and explicit single-source env (Constitution VI)', () => {
  test('boundary.forbidden and boundary.allowed cannot be weakened', () => {
    expect(IMMUTABLE_BOUNDARY_POLICY.forbidden).toEqual(['app/ -> server/']);
    expect(IMMUTABLE_BOUNDARY_POLICY.allowed).toEqual(['server/ -> app/']);
    expect(() => loadConfig({
      ...base,
      boundary: {
        forbidden: ['app/ -> app/'] as unknown as ['app/ -> server/'],
        allowed: ['server/ -> app/'],
      },
    })).toThrow(VeloraConfigError);
    expect(() => loadConfig({
      ...base,
      boundary: {
        forbidden: ['app/ -> server/'],
        allowed: ['app/ -> server/'] as unknown as ['server/ -> app/'],
      },
    })).toThrow(VeloraConfigError);
  });

  test('env.singleSource must be explicit; unset or invalid fails with VELORA_CONFIG_INVALID', () => {
    expect(() => loadConfig({ ...base, env: undefined })).toThrow(VeloraConfigError);
    const valid = loadConfig(base);
    expect(valid.env?.singleSource).toBe('bun');
    expect(valid.boundary?.forbidden).toEqual(['app/ -> server/']);
    expect(valid.boundary?.allowed).toEqual(['server/ -> app/']);
  });

  test('config can add secret scanners but never override immutable direction rules', () => {
    const config = loadConfig({
      ...base,
      boundary: {
        forbidden: ['app/ -> server/'],
        allowed: ['server/ -> app/'],
        secretEnvNames: ['VELORA_SERVER_SECRET'],
        secretValues: ['sentinel-value'],
      },
    });
    expect(config.boundary?.secretEnvNames).toEqual(['VELORA_SERVER_SECRET']);
    expect(config.boundary?.forbidden).toEqual(['app/ -> server/']);
  });
});

describe('T085 diagnostic hygiene', () => {
  test('sanitizeDiagnostic strips stack frames and inline secret assignments', async () => {
    const { sanitizeDiagnostic } = await import('../src/errors.ts');
    const diagnostic = sanitizeDiagnostic({
      code: 'VELORA_LOADER_ERROR',
      severity: 'error',
      file: 'server/services/secret.ts',
      line: 42,
      message: 'Loader failed: VELORA_SERVER_SECRET=gate-b-server-only-sentinel-do-not-expose\n    at secret.ts:42:11',
      hint: 'Secret=super-secret-value ignored; check logs',
    });
    const text = JSON.stringify(diagnostic);
    expect(text).not.toContain('at secret.ts');
    expect(text).not.toContain('gate-b-server-only-sentinel-do-not-expose');
    expect(text).not.toContain('super-secret-value');
    expect(text).toContain('[REDACTED]');
  });

  test('sanitizeDiagnosticText redacts Authorization/Bearer and space-separated credentials without over-redacting', async () => {
    const { sanitizeDiagnosticText, VeloraConfigError } = await import('../src/errors.ts');
    const secret = 'SUPER_SECRET_VALUE';
    const inputs = [
      `Loader failed with Authorization: Bearer ${secret}`,
      `Loader failed with Authorization: ${secret}`,
      `Upstream rejected Bearer ${secret}`,
      `Invalid token ${secret}`,
      `Invalid password ${secret}`,
      `Bad config: api-key ${secret}`,
    ];
    for (const input of inputs) {
      const sanitized = sanitizeDiagnosticText(input);
      expect(sanitized).not.toContain(secret);
      expect(sanitized).toContain('[REDACTED]');
    }

    // Ordinary short messages and diagnostic prose must stay intact.
    expect(sanitizeDiagnosticText('Expected { text: string } for route /users/:id')).toBe(
      'Expected { text: string } for route /users/:id',
    );
    expect(sanitizeDiagnosticText('Move shared contracts into shared/ and import from there.')).toBe(
      'Move shared contracts into shared/ and import from there.',
    );

    const err = new VeloraConfigError(`Bad config: Authorization: Bearer ${secret}`);
    expect(err.message).not.toContain(secret);
    expect(err.diagnostic.message).not.toContain(secret);
  });
});

describe('ADR-13 100% Bun build command', () => {
  test('DEFAULT_BUILD_CONFIG.viteCommand hosts Vite on Bun with --no-env-file', () => {
    expect(DEFAULT_BUILD_CONFIG.viteCommand)
      .toBe('bun --bun --no-env-file ./node_modules/vite/bin/vite.js build');
    expect(DEFAULT_BUILD_CONFIG.viteCommand.startsWith('bun ')).toBe(true);
    expect(DEFAULT_BUILD_CONFIG.viteCommand).toContain('--no-env-file');
    expect(DEFAULT_BUILD_CONFIG.viteCommand).not.toContain('node ');
    expect(DEFAULT_BUILD_CONFIG.singleEnvLoader).toBe(true);
  });
});
