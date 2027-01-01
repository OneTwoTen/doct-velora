import { buildContextManifest } from '@doct-velora/core';
import type { ContextManifest } from '@doct-velora/core';
import { loadCliConfig } from '../config-loader';

export interface ContextCommandOptions {
  readonly cwd: string;
  readonly scope?: string;
  readonly configPath?: string;
}

export function runContext(options: ContextCommandOptions): ContextManifest {
  // No discovered config retains default app/server/shared zones; an explicitly supplied
  // or discovered invalid config must fail with a structured invalid manifest (exit 2).
  const loaded = loadCliConfig(options.configPath, options.cwd);
  if (loaded.config === null && loaded.configPath !== null) {
    return buildContextManifest({
      rootDir: options.cwd,
      configDiagnostics: loaded.diagnostics,
      ...(options.scope === undefined ? {} : { scope: options.scope }),
    });
  }
  return buildContextManifest({
    rootDir: loaded.config === null ? options.cwd : loaded.config.rootDir,
    ...(loaded.config === null ? {} : {
      appDir: loaded.config.appDir,
      serverDir: loaded.config.serverDir,
      sharedDir: loaded.config.sharedDir,
      routeGlob: loaded.config.routeGlob,
    }),
    ...(options.scope === undefined ? {} : { scope: options.scope }),
  });
}
