import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const DEFAULT_OUT_PATH = join(ROOT, 'docs/research/gate-e/raw/us3-packaging.json');
const SBOM_PATH = join(ROOT, 'docs/research/gate-b/sbom.json');
const OUT_ARG = process.argv.indexOf('--out');
const OUT_PATH = OUT_ARG >= 0 && process.argv[OUT_ARG + 1] ? resolve(process.argv[OUT_ARG + 1]!) : DEFAULT_OUT_PATH;

const PACKAGES = [
  'packages/core',
  'packages/renderer-react',
  'packages/transport-elysia',
  'packages/cli',
];

const ALLOWED_LICENSES = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);

function isForbiddenFile(filePath: string): boolean {
  const norm = filePath.replace(/^\.\//, '');
  if (norm.startsWith('.env') || norm.includes('/.env')) return true;
  if (norm.endsWith('.lock') || norm.endsWith('.log')) return true;
  if (norm.startsWith('tests/') || norm.includes('/tests/')) return true;
  if (norm.startsWith('bench/') || norm.includes('/bench/')) return true;
  if (norm.startsWith('node_modules/') || norm.includes('/node_modules/')) return true;
  if (norm.startsWith('dist/') || norm.includes('/dist/')) return true;
  return false;
}

function checkSbomLicenses(): { status: 'pass' | 'fail'; incompatible: string[] } {
  const sbom = JSON.parse(readFileSync(SBOM_PATH, 'utf8'));
  const incompatible: string[] = [];
  const deps: Array<{ name: string; license: string }> = sbom.dependencies ?? sbom.packages ?? [];
  for (const dep of deps) {
    if (!ALLOWED_LICENSES.has(dep.license)) {
      incompatible.push(`${dep.name}:${dep.license}`);
    }
  }
  return { status: incompatible.length === 0 ? 'pass' : 'fail', incompatible };
}

async function listTarballFiles(tarballPath: string): Promise<string[]> {
  const proc = Bun.spawn(['tar', '-tzf', tarballPath], { stdout: 'pipe', stderr: 'pipe' });
  const exit = await proc.exited;
  if (exit !== 0) {
    throw new Error(`tar -tzf failed for ${tarballPath}: ${await new Response(proc.stderr).text()}`);
  }
  const text = await new Response(proc.stdout).text();
  return text
    .split('\n')
    .map((line) => line.trim().replace(/^package\//, ''))
    .filter(Boolean)
    .sort();
}

async function readTarballText(tarballPath: string, member: string): Promise<string | null> {
  const proc = Bun.spawn(['tar', '-xOzf', tarballPath, `package/${member}`], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const exit = await proc.exited;
  if (exit !== 0) return null;
  return await new Response(proc.stdout).text();
}

function hasMitLicenseText(text: string | null): boolean {
  return (
    typeof text === 'string' &&
    text.includes('MIT License') &&
    text.includes('Copyright (c) 2027 OneTwoTen') &&
    text.includes('Permission is hereby granted')
  );
}

async function main() {
  const tStart = performance.now();
  const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const rootPrivate = rootPkg.private === true;
  const sbomCheck = checkSbomLicenses();

  const tempWork = mkdtempSync(join(tmpdir(), 'velora-gate-e-pack-'));
  const tarballDir = join(tempWork, 'tarballs');
  const consumerDir = join(tempWork, 'consumer');
  mkdirSync(tarballDir, { recursive: true });
  mkdirSync(consumerDir, { recursive: true });

  const audits: Array<{
    name: string;
    version: string;
    private: boolean;
    publishConfig: { access?: string; tag?: string };
    tarballPath: string;
    tarballBytes: number;
    includedFiles: string[];
    forbiddenMatches: string[];
    licenseCheck: 'pass' | 'fail';
    declaredLicense: string | undefined;
    hasReadme: boolean;
    hasLicenseFile: boolean;
    licenseTextOk: boolean;
  }> = [];

  try {
    for (const rel of PACKAGES) {
      const pkgDir = join(ROOT, rel);
      const pkgJson = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
      const proc = Bun.spawn(
        [process.execPath, 'pm', 'pack', '--destination', tarballDir],
        { cwd: pkgDir, stdout: 'pipe', stderr: 'pipe' },
      );
      const exit = await proc.exited;
      const out = await new Response(proc.stdout).text();
      const err = await new Response(proc.stderr).text();
      if (exit !== 0) {
        throw new Error(`bun pm pack failed for ${rel}: ${err || out}`);
      }
      const match = out.match(/([^\s]+\.tgz)/) ?? err.match(/([^\s]+\.tgz)/);
      const tarballPath = match ? resolve(tarballDir, match[1]!) : '';
      if (!tarballPath) {
        throw new Error(`bun pm pack did not report a tarball path for ${rel}: ${out || err}`);
      }
      const tarballBytes = statSync(tarballPath).size;
      const includedFiles = await listTarballFiles(tarballPath);
      const forbiddenMatches = includedFiles.filter(isForbiddenFile);
      const declaredLicense = typeof pkgJson.license === 'string' ? pkgJson.license : undefined;
      const hasReadme = includedFiles.includes('README.md');
      const hasLicenseFile = includedFiles.includes('LICENSE');
      const licenseTextOk = hasMitLicenseText(await readTarballText(tarballPath, 'LICENSE'));
      const packageLicenseOk =
        declaredLicense === 'MIT' && hasReadme && hasLicenseFile && licenseTextOk;

      audits.push({
        name: pkgJson.name,
        version: pkgJson.version,
        private: pkgJson.private === true,
        publishConfig: pkgJson.publishConfig ?? {},
        tarballPath,
        tarballBytes,
        includedFiles,
        forbiddenMatches,
        licenseCheck: sbomCheck.status,
        declaredLicense,
        hasReadme,
        hasLicenseFile,
        licenseTextOk,
      });
      if (!packageLicenseOk) {
        throw new Error(
          `package license audit failed for ${rel}: ` +
            `license=${declaredLicense ?? 'missing'}, README.md=${hasReadme}, ` +
            `LICENSE=${hasLicenseFile}, MIT text=${licenseTextOk}`,
        );
      }
    }

    // Standalone external consumer smoke check (no public registry publish!)
    const consumerPkg = {
      name: 'velora-gate-e-consumer-smoke',
      version: '0.0.0',
      private: true,
      type: 'module',
      dependencies: {
        '@doct-velora/core': `file:${audits.find((a) => a.name === '@doct-velora/core')!.tarballPath}`,
        '@doct-velora/renderer-react': `file:${audits.find((a) => a.name === '@doct-velora/renderer-react')!.tarballPath}`,
        '@doct-velora/transport-elysia': `file:${audits.find((a) => a.name === '@doct-velora/transport-elysia')!.tarballPath}`,
        '@doct-velora/cli': `file:${audits.find((a) => a.name === '@doct-velora/cli')!.tarballPath}`,
      },
      overrides: {
        '@doct-velora/core': `file:${audits.find((a) => a.name === '@doct-velora/core')!.tarballPath}`,
        '@doct-velora/renderer-react': `file:${audits.find((a) => a.name === '@doct-velora/renderer-react')!.tarballPath}`,
        '@doct-velora/transport-elysia': `file:${audits.find((a) => a.name === '@doct-velora/transport-elysia')!.tarballPath}`,
      },
    };
    writeFileSync(join(consumerDir, 'package.json'), JSON.stringify(consumerPkg, null, 2));

    const installStart = performance.now();
    const installProc = Bun.spawn([process.execPath, 'install'], {
      cwd: consumerDir,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const installExit = await installProc.exited;
    const installMs = Number((performance.now() - installStart).toFixed(2));
    if (installExit !== 0) {
      throw new Error(`Consumer install failed: ${await new Response(installProc.stderr).text()}`);
    }

    const smokeStart = performance.now();
    const importProc = Bun.spawn(
      [
        process.execPath,
        '-e',
        `import { loadConfig } from '@doct-velora/core';
         import { createApp } from '@doct-velora/transport-elysia';
         import { createReactRenderer } from '@doct-velora/renderer-react';
         console.log(JSON.stringify({ ok: typeof loadConfig === 'function' && typeof createApp === 'function' && typeof createReactRenderer === 'function' }));`,
      ],
      { cwd: consumerDir, stdout: 'pipe', stderr: 'pipe' },
    );
    const importExit = await importProc.exited;
    const importOut = (await new Response(importProc.stdout).text()).trim();
    const importErr = (await new Response(importProc.stderr).text()).trim();

    const cliProc = Bun.spawn(
      [process.execPath, 'x', '--bun', 'doct-velora', 'diagnostics', '--json'],
      { cwd: consumerDir, stdout: 'pipe', stderr: 'pipe' },
    );
    const cliExit = await cliProc.exited;
    const cliOut = await new Response(cliProc.stdout).text();
    const cliParsed = cliExit === 0 ? JSON.parse(cliOut) : null;
    const smokeMs = Number((performance.now() - smokeStart).toFixed(2));

    // Beta publishing enabled: root remains private, exactly the four framework packages are public.
    const privacyMatrixOk =
      rootPrivate &&
      audits.length === 4 &&
      audits.every(
        (a) =>
          a.private === false &&
          a.publishConfig.access === 'public' &&
          a.publishConfig.tag === 'beta',
      );
    const allClean = audits.every((a) => a.forbiddenMatches.length === 0 && a.licenseCheck === 'pass');
    const consumerOk =
      importExit === 0 &&
      importOut.includes('"ok":true') &&
      cliExit === 0 &&
      cliParsed?.schemaVersion === 1 &&
      Array.isArray(cliParsed?.entries) &&
      cliParsed.entries.length === 17;

    const result = {
      capturedAt: new Date().toISOString(),
      bunVersion: Bun.version,
      nodeInvoked: false,
      publishAttempted: false,
      rootPrivate,
      privacyMatrixOk,
      sbomIncompatibleLicenses: sbomCheck.incompatible,
      packInstallMs: installMs,
      consumerSmokeMs: smokeMs,
      totalMs: Number((performance.now() - tStart).toFixed(2)),
      consumerImportExit: importExit,
      consumerImportOut: importOut,
      consumerImportErr: importErr || undefined,
      consumerCliExit: cliExit,
      consumerDiagnosticCount: cliParsed?.entries?.length ?? 0,
      packages: audits.map((a) => ({
        name: a.name,
        version: a.version,
        private: a.private,
        publishConfig: a.publishConfig,
        tarballBytes: a.tarballBytes,
        includedFiles: a.includedFiles,
        forbiddenMatches: a.forbiddenMatches,
        licenseCheck: a.licenseCheck,
        declaredLicense: a.declaredLicense,
        hasReadme: a.hasReadme,
        hasLicenseFile: a.hasLicenseFile,
        licenseTextOk: a.licenseTextOk,
      })),
      pass: privacyMatrixOk && allClean && consumerOk,
    };

    mkdirSync(dirname(OUT_PATH), { recursive: true });
    writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));

    if (!result.pass) {
      process.exit(1);
    }
  } finally {
    rmSync(tempWork, { recursive: true, force: true });
  }
}

await main();
