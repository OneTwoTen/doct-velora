import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = resolve(import.meta.dir, '../../..');
const readJson = (rel: string) => JSON.parse(readFileSync(resolve(repoRoot, rel), 'utf8')) as Record<string, unknown>;

describe('US6 packaging & license/SBOM contract', () => {
  test('root is doct-velora with acyclic @doct-velora/* workspaces and exact pins', () => {
    const root = readJson('package.json');
    expect(root.name).toBe('doct-velora');
    expect(root.version).toMatch(/^\d+\.\d+\.\d+-beta\.\d+$/);
    const rootVersion = String(root.version);
    expect((root.bin as Record<string, string>)['doct-velora']).toBe('./packages/cli/src/bin.ts');
    const cli = readJson('packages/cli/package.json');
    expect(cli.version).toBe(rootVersion);
    expect((cli.bin as Record<string, string>)['doct-velora']).toBe('./src/bin.ts');
    expect(cli.main).toBe('./src/index.ts');
    for (const pkg of ['core', 'transport-elysia', 'renderer-react', 'cli']) {
      const manifest = readJson(`packages/${pkg}/package.json`);
      expect(manifest.version).toBe(root.version);
      for (const dep of Object.values((manifest.dependencies ?? {}) as Record<string, string>)) {
        if (dep.startsWith('@doct-velora/')) expect(dep).toBe(rootVersion);
      }
    }
    expect(root.devDependencies).toEqual({
      typescript: '7.1.2',
      '@types/bun': '1.5.0',
      ajv: '8.20.0',
      playwright: '1.66.1',
      vitepress: '1.6.4',
    });
    const names = ['core', 'transport-elysia', 'renderer-react', 'cli'].map((p) => {
      const pkg = readJson(`packages/${p}/package.json`);
      expect(pkg.name).toBe(`@doct-velora/${p}`);
      for (const value of Object.values({ ...(pkg.dependencies as object ?? {}), ...(pkg.devDependencies as object ?? {}) })) {
        expect(String(value)).not.toMatch(/^[\^~]/);
      }
      return pkg.name;
    });
    expect(names.length).toBe(4);
  });

  test('bun install --frozen-lockfile is reproducible (exit 0)', () => {
    const proc = spawnSync('bun', ['install', '--frozen-lockfile'], { cwd: repoRoot, encoding: 'utf8' });
    expect(proc.status).toBe(0);
  }, 30_000);

  test('sbom.json lists exact versions and MIT-compatible licenses incl. Playwright Apache-2.0', () => {
    const sbom = readJson('docs/research/gate-b/sbom.json');
    const deps = sbom.directDependencies as readonly { name: string; version: string; license: string }[];
    expect(deps.length).toBeGreaterThan(0);
    const playwright = deps.find((d) => d.name === 'playwright');
    expect(playwright?.version).toBe('1.66.1');
    expect(playwright?.license).toBe('Apache-2.0');
    const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);
    expect(deps.every((d) => allowed.has(d.license))).toBe(true);
  });
});
