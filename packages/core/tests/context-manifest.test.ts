import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildContextManifest } from '../src/context-manifest';

function writeAt(root: string, rel: string, content = 'export const value = 1;\n'): void {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

describe('Context manifest hardening — excludedCount, CR line attribution, scope', () => {
  test('excludedCount counts excluded files nested inside skipped directories and secret/lock files', () => {
    const root = mkdtempSync(join(tmpdir(), 'velora-ctx-excluded-'));
    try {
      writeAt(root, 'app/page.ts');
      writeAt(root, '.env', 'VELORA_SERVER_SECRET=do-not-expose\n');
      writeAt(root, 'app/.env.local', 'VELORA_SERVER_SECRET=do-not-expose\n');
      writeAt(root, 'bun.lock', '{}\n');
      writeAt(root, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
      writeAt(root, 'node_modules/pkg/nested/key.pem', 'PRIVATE KEY\n');
      writeAt(root, 'dist/client/assets/entry.js', 'console.log(1);\n');
      writeAt(root, '.git/objects/ab', 'binary\n');

      const manifest = buildContextManifest({ rootDir: root });
      expect(manifest.status).toBe('pass');
      expect(manifest.summary.totalFiles).toBe(1);
      expect(manifest.entries.map((entry) => entry.file)).toEqual(['app/page.ts']);
      // .env (1) + app/.env.local (1) + bun.lock (1) + node_modules (2) + dist (1) + .git (1)
      expect(manifest.excludedCount).toBe(7);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('computeLineStarts attributes boundary flags correctly for CRLF and bare CR line endings', () => {
    for (const [label, newline] of [['CRLF', '\r\n'], ['CR', '\r']] as const) {
      const root = mkdtempSync(join(tmpdir(), `velora-ctx-${label.toLowerCase()}-`));
      try {
        writeAt(root, 'app/x.ts', `export const a = 1;${newline}import { secret } from "../server/secret";${newline}`);
        writeAt(root, 'server/secret.ts', 'export const secret = 1;\n');

        const manifest = buildContextManifest({ rootDir: root, scope: 'app/x.ts' });
        expect(manifest.status).toBe('pass');
        expect(manifest.boundaryFlags).toHaveLength(1);
        expect(manifest.boundaryFlags[0]?.from).toBe('app/x.ts');
        expect(manifest.boundaryFlags[0]?.to).toBe('server/secret.ts');
        expect(manifest.boundaryFlags[0]?.line).toBe(2);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test('scope accepts valid in-root source file and rejects traversal, secrets, and out-of-root symlinks', () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-ctx-scope-'));
    try {
      const root = join(base, 'project');
      const outside = join(base, 'outside');
      writeAt(root, 'app/valid.ts');
      writeAt(outside, 'payload.ts', 'export const secret = "topsecret";\n');
      writeAt(root, '.env', 'VELORA_SERVER_SECRET=do-not-expose\n');
      // On Windows symlink creation may require privileges; junction works for directories.
      try {
        require('node:fs').symlinkSync(outside, join(root, 'external'), 'junction');
      } catch {
        // Skip symlink sub-check only when the OS denies symlink creation.
      }

      const valid = buildContextManifest({ rootDir: root, scope: 'app/valid.ts' });
      expect(valid.status).toBe('pass');
      expect(valid.scope).toBe('app/valid.ts');
      expect(valid.entries.map((entry) => entry.file)).toEqual(['app/valid.ts']);

      for (const badScope of ['../outside/payload.ts', '.env', 'app/missing.ts']) {
        const invalid = buildContextManifest({ rootDir: root, scope: badScope });
        expect(invalid.status).toBe('invalid');
        expect(invalid.exitCode).toBe(2);
        expect(invalid.diagnostics[0]?.code).toBe('VELORA_CONTEXT_SCOPE_INVALID');
      }

      const linked = buildContextManifest({ rootDir: root, scope: 'external/payload.ts' });
      expect(linked.status).toBe('invalid');
      expect(linked.exitCode).toBe(2);
      expect(linked.entries).toEqual([]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
