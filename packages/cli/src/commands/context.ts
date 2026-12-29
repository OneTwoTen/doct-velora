import { buildContextManifest } from '@doct-velora/core';
import type { ContextManifest } from '@doct-velora/core';

export interface ContextCommandOptions {
  readonly cwd: string;
  readonly scope?: string;
}

export function runContext(options: ContextCommandOptions): ContextManifest {
  return buildContextManifest({
    rootDir: options.cwd,
    ...(options.scope === undefined ? {} : { scope: options.scope }),
  });
}
