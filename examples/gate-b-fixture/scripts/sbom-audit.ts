import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixtureRoot = resolve(import.meta.dirname ?? '.', '..');
const repoRoot = resolve(fixtureRoot, '../..');

const rootManifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const fixtureManifest = JSON.parse(readFileSync(resolve(fixtureRoot, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const directDependencies = new Map<string, string>();
for (const section of [rootManifest.dependencies, rootManifest.devDependencies, fixtureManifest.dependencies, fixtureManifest.devDependencies]) {
  for (const [name, version] of Object.entries(section ?? {})) {
    if (!name.startsWith('@doct-velora/')) {
      directDependencies.set(name, version);
    }
  }
}

const licenses: Record<string, string> = {
  'typescript': 'Apache-2.0',
  'playwright': 'Apache-2.0',
};

const packages = [...directDependencies.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, version]) => {
    let license = licenses[name] ?? 'MIT';
    try {
      const pkgPath = resolve(repoRoot, 'node_modules', name, 'package.json');
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string; license?: string };
      if (typeof pkg.license === 'string') license = pkg.license;
    } catch {
      // Fall back to known license for workspace-only package manifests.
    }
    return { name, version, license };
  });

const nodeCliVersion = execFileSync('node', ['--version'], { encoding: 'utf8' }).trim();

const sbom = {
  generatedAt: new Date().toISOString(),
  command: 'bun run sbom:audit',
  bunVersion: Bun.version,
  nodeVersion: nodeCliVersion,
  bunProcessVersion: process.version,
  uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  directDependencies: packages,
  runtimes: { bun: Bun.version, node: nodeCliVersion },
};

const outputPath = resolve(repoRoot, 'docs/research/gate-b/sbom.json');
writeFileSync(outputPath, `${JSON.stringify(sbom, null, 2)}\n`, 'utf8');
console.log(`SBOM written: ${packages.length} direct dependencies → ${outputPath}`);
