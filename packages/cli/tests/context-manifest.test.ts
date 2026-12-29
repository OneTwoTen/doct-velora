import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildContextManifest } from '@doct-velora/core';
import { runCli } from '../src/index';

const FIXTURE_ROOT = resolve(import.meta.dir, '../../../examples/gate-c-fixture');

describe('Gate C US1 — Scoped Context Manifest', () => {
  it('reduces scope for a single route and includes direct dependencies', () => {
    const manifest = buildContextManifest({
      rootDir: FIXTURE_ROOT,
      scope: 'app/routes/home.tsx',
    });

    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.command).toBe('context');
    expect(manifest.status).toBe('pass');
    expect(manifest.exitCode).toBe(0);
    expect(manifest.scope).toBe('app/routes/home.tsx');

    const files = manifest.entries.map((e) => e.file);
    expect(files).toContain('app/routes/home.tsx');
    expect(files).toContain('shared/contracts.ts');
    expect(files).not.toContain('app/routes/about.tsx');
    expect(files).not.toContain('server/data.ts');
    expect(manifest.summary.reductionRatio).toBeGreaterThan(0);
    expect(manifest.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produces byte-identical semantic output across repeated runs', () => {
    const a = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: 'app/routes/home.tsx' });
    const b = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: 'app/routes/home.tsx' });

    expect(a.digest).toBe(b.digest);
    expect(a.entries).toEqual(b.entries);
    expect(a.boundaryRules).toEqual(b.boundaryRules);
    expect(a.relevantDiagnosticCodes).toEqual(b.relevantDiagnosticCodes);
  });

  it('handles circular imports without infinite recursion or duplicates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-cycle-'));
    try {
      mkdirSync(join(dir, 'shared'), { recursive: true });
      writeFileSync(join(dir, 'shared/a.ts'), 'import { b } from "./b"; export const a = () => b;\n');
      writeFileSync(join(dir, 'shared/b.ts'), 'import { a } from "./a"; export const b = () => a;\n');

      const manifest = buildContextManifest({ rootDir: dir, scope: 'shared/a.ts' });
      expect(manifest.status).toBe('pass');
      expect(manifest.entries.map((e) => e.file)).toEqual(['shared/a.ts', 'shared/b.ts']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects path traversal and .env files with exitCode 2', () => {
    const traversal = buildContextManifest({ rootDir: FIXTURE_ROOT, scope: '../../etc/passwd' });
    expect(traversal.status).toBe('invalid');
    expect(traversal.exitCode).toBe(2);
    expect(traversal.diagnostics[0]?.code).toBe('VELORA_CONTEXT_SCOPE_INVALID');

    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-env-'));
    try {
      writeFileSync(join(dir, '.env'), 'VELORA_SECRET=do-not-expose\n');
      const envManifest = buildContextManifest({ rootDir: dir, scope: '.env' });
      expect(envManifest.status).toBe('invalid');
      expect(envManifest.exitCode).toBe(2);
      expect(envManifest.diagnostics[0]?.code).toBe('VELORA_CONTEXT_SCOPE_INVALID');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flags boundary crossings inside a scoped manifest without leaking secrets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-ctx-boundary-'));
    try {
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      mkdirSync(join(dir, 'server'), { recursive: true });
      writeFileSync(join(dir, 'server/secret.ts'), 'export const SECRET = "top-secret-value";\n');
      writeFileSync(
        join(dir, 'app/routes/bad.tsx'),
        'import { SECRET } from "../../server/secret";\nexport const Page = () => SECRET;\n',
      );
      const res = await runCli({ command: 'context', json: true, scope: 'app/routes/bad.tsx' }, dir);
      expect(res.exitCode).toBe(0);
      const raw = JSON.stringify(res.report);
      expect(raw).toContain('VELORA_BOUNDARY_VIOLATION');
      expect(raw).not.toContain('top-secret-value');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
