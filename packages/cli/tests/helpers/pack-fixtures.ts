import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const CLI_REPO_ROOT = resolve(import.meta.dir, '../../../..');
export const FRAMEWORK_PACKAGES = ['core', 'renderer-react', 'transport-elysia', 'cli'] as const;
export type FrameworkPackage = (typeof FRAMEWORK_PACKAGES)[number];

export interface PackedConsumer {
  readonly workDir: string;
  readonly tarballs: Record<FrameworkPackage, string>;
  readonly consumerDir: string;
}

/** Pack the four local framework packages with Bun only (no registry access, no publish). */
export function packFrameworkTarballs(workDir: string): Record<FrameworkPackage, string> {
  const tarballDir = join(workDir, 'tarballs');
  mkdirSync(tarballDir, { recursive: true });
  const tarballs = {} as Record<FrameworkPackage, string>;
  for (const name of FRAMEWORK_PACKAGES) {
    const pkgDir = join(CLI_REPO_ROOT, 'packages', name);
    const proc = Bun.spawnSync([process.execPath, 'pm', 'pack', '--destination', tarballDir], {
      cwd: pkgDir,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    if (proc.exitCode !== 0) {
      throw new Error(`bun pm pack failed for packages/${name}: ${new TextDecoder().decode(proc.stderr)}`);
    }
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { version: string };
    const expected = join(tarballDir, `doct-velora-${name}-${manifest.version}.tgz`);
    // bun pm pack uses the `doct-velora-<name>` tarball prefix for scoped @doct-velora/* packages.
    tarballs[name] = expected;
  }
  return tarballs;
}

/** Create an isolated external consumer outside the monorepo and install the packed tarballs via Bun. */
export function installPackedConsumer(options: {
  readonly workDir?: string;
  readonly extraDependencies?: Record<string, string>;
} = {}): PackedConsumer {
  const workDir = options.workDir ?? mkdtempSync(join(tmpdir(), 'velora-beta3-packed-'));
  const tarballs = packFrameworkTarballs(workDir);
  const consumerDir = join(workDir, 'consumer');
  mkdirSync(consumerDir, { recursive: true });
  const tarballSpecs: Record<string, string> = {
    '@doct-velora/core': `file:${tarballs.core}`,
    '@doct-velora/renderer-react': `file:${tarballs['renderer-react']}`,
    '@doct-velora/transport-elysia': `file:${tarballs['transport-elysia']}`,
  };
  const dependencies: Record<string, string> = {
    ...tarballSpecs,
    '@doct-velora/cli': `file:${tarballs.cli}`,
    ...options.extraDependencies,
  };
  writeFileSync(
    join(consumerDir, 'package.json'),
    `${JSON.stringify({ name: 'velora-packed-consumer', version: '0.0.0', private: true, type: 'module', dependencies, overrides: tarballSpecs }, null, 2)}\n`,
    'utf8',
  );
  const proc = Bun.spawnSync([process.execPath, 'install', '--no-env-file'], {
    cwd: consumerDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (proc.exitCode !== 0) {
    throw new Error(`bun install failed in packed consumer: ${new TextDecoder().decode(proc.stderr)}`);
  }
  return { workDir, tarballs, consumerDir };
}
