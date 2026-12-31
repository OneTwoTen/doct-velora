import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { scanBoundary, createRouteRegistryAsync } from '@doct-velora/core';
import type { Diagnostic, VeloraConfig } from '@doct-velora/core';
import { loadCliConfig } from '../config-loader';

export interface CheckOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
}

const ARTIFACT_EXTENSIONS = new Set(['.js', '.html', '.css']);

/** Recursively collect client artifacts without following symlinks outside `dist/client`. */
export function collectArtifacts(rootDir: string): string[] {
  const out: string[] = [];
  const root = resolve(rootDir, 'dist/client');
  if (!existsSync(root)) return [];
  let rootReal: string;
  try {
    rootReal = realpathSync(root);
  } catch {
    return [];
  }
  const found = new Set<string>();
  const visitedDirs = new Set<string>();
  const walk = (dir: string): void => {
    let realDir: string;
    try {
      realDir = realpathSync(dir);
    } catch {
      return;
    }
    const relDir = relative(rootReal, realDir);
    if (relDir === '..' || relDir.startsWith(`..${sep}`) || isAbsolute(relDir)) return;
    if (visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = resolve(dir, entry.name);
      const isArtifact = ARTIFACT_EXTENSIONS.has(extname(entry.name));
      if (entry.isSymbolicLink()) {
        let targetReal: string;
        let info;
        try {
          targetReal = realpathSync(full);
          info = statSync(full);
        } catch {
          continue;
        }
        const rel = relative(rootReal, targetReal);
        if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue;
        if (info.isDirectory()) walk(full);
        else if (info.isFile() && isArtifact) found.add(full);
        continue;
      }
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && isArtifact) found.add(full);
    }
  };
  walk(root);
  return [...found].sort();
}

export async function runCheck(options: {
  readonly configPath?: string;
  readonly cwd?: string;
  readonly loaded?: ReturnType<typeof loadCliConfig>;
}): Promise<CheckOutcome> {
  const loaded = options.loaded ?? loadCliConfig(options.configPath, options.cwd ?? process.cwd());
  if (loaded.config === null) {
    return { diagnostics: loaded.diagnostics, checksRun: 1, checksPassed: 0 };
  }
  const config: Readonly<VeloraConfig> = loaded.config;
  const diagnostics: Diagnostic[] = [];
  let checksRun = 0;
  let checksPassed = 0;

  checksRun += 1;
  const registry = await createRouteRegistryAsync(config, { resolvedAt: 'build' });
  if (registry.diagnostics.length === 0) checksPassed += 1;
  diagnostics.push(...registry.diagnostics);

  checksRun += 1;
  const boundary = await scanBoundary({ config, artifacts: collectArtifacts(config.rootDir) });
  if (boundary.ok) checksPassed += 1;
  diagnostics.push(...boundary.boundaryDiagnostics, ...boundary.secretLeakDiagnostics);

  return { diagnostics, checksRun, checksPassed };
}
