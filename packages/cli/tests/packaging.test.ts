import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = resolve(import.meta.dir, '../../..');
const readJson = (rel: string) => JSON.parse(readFileSync(resolve(repoRoot, rel), 'utf8')) as Record<string, unknown>;

describe('US6 packaging & license/SBOM contract', () => {
  test('root is doct-velora with acyclic @doct-velora/* workspaces and exact pins', () => {
    const root = readJson('package.json');
    expect(root.name).toBe('doct-velora');
    expect(root.license).toBe('MIT');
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
      expect(manifest.license).toBe('MIT');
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

  test('MIT LICENSE and README exist at root and in every published package', () => {
    const mitHeader = 'MIT License';
    const mitCopyright = 'Copyright (c) 2027 OneTwoTen';
    for (const rel of ['', 'packages/core', 'packages/renderer-react', 'packages/transport-elysia', 'packages/cli']) {
      const license = readFileSync(resolve(repoRoot, rel, 'LICENSE'), 'utf8');
      expect(license).toContain(mitHeader);
      expect(license).toContain(mitCopyright);
      expect(license).toContain('Permission is hereby granted');
      const readme = readFileSync(resolve(repoRoot, rel, 'README.md'), 'utf8');
      expect(readme.length).toBeGreaterThan(50);
      if (rel !== '') {
        const manifest = readJson(`${rel}/package.json`);
        expect(manifest.license).toBe('MIT');
        expect((manifest.files as string[])).toContain('README.md');
        expect((manifest.files as string[])).toContain('LICENSE');
      }
    }
  });

  test('verify-pack-dryrun audit passes and includes README/LICENSE for all four packages', () => {
    // Keep historical docs/research evidence untouched: write the audit to a temp file.
    const outDir = mkdtempSync(join(tmpdir(), 'velora-packaging-audit-'));
    try {
      const outPath = join(outDir, 'us3-packaging.json');
      const proc = spawnSync(process.execPath, ['run', 'scripts/verify-pack-dryrun.ts', '--out', outPath], {
        cwd: repoRoot,
        encoding: 'utf8',
      });
      expect(proc.status).toBe(0);
      const report = JSON.parse(readFileSync(outPath, 'utf8')) as {
        pass: boolean;
        packages: Array<{
          declaredLicense?: string;
          hasReadme: boolean;
          hasLicenseFile: boolean;
          licenseTextOk: boolean;
          includedFiles: string[];
        }>;
      };
      expect(report.pass).toBe(true);
      expect(report.packages.length).toBe(4);
      for (const pkg of report.packages) {
        expect(pkg.declaredLicense).toBe('MIT');
        expect(pkg.hasReadme).toBe(true);
        expect(pkg.hasLicenseFile).toBe(true);
        expect(pkg.licenseTextOk).toBe(true);
        expect(pkg.includedFiles).toContain('README.md');
        expect(pkg.includedFiles).toContain('LICENSE');
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);
});
