import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { scanBoundary, createRouteRegistryAsync } from '@doct-velora/core';
import type { Diagnostic, VeloraConfig } from '@doct-velora/core';
import { loadCliConfig } from '../config-loader';

export interface CheckOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
}

function collectArtifacts(rootDir: string): string[] {
  const out: string[] = [];
  const dirs = [resolve(rootDir, 'dist/client/assets'), resolve(rootDir, 'dist/client')];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, entry.name);
        if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.html') || entry.name.endsWith('.css'))) {
          out.push(full);
        }
      }
    } catch {
      // Unreadable artifact dir is ignored; boundary guard still scans source tree.
    }
  }
  return [...new Set(out)].sort();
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
