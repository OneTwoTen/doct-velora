import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface ViteManifestEntry {
  readonly file: string;
  readonly css?: readonly string[];
  readonly isEntry?: boolean;
  readonly imports?: readonly string[];
}

export type ViteManifest = Readonly<Record<string, ViteManifestEntry>>;

export interface ResolvedClientAssets {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
}

/**
 * Resolve manifest-hashed client assets for `hydration: true` from `.vite/manifest.json`.
 * Returns empty arrays for `hydration: false` (0B framework JS guarantee, FR-009 / SC-003).
 */
export function resolveClientAssets(options: {
  readonly config: Readonly<import('@doct-velora/core').VeloraConfig>;
  readonly rootDir: string;
  readonly hydration: boolean;
  readonly manifestPath?: '.vite/manifest.json';
}): ResolvedClientAssets {
  if (!options.hydration) return { scripts: [], styles: [] };

  const manifestFile = resolve(options.rootDir, 'dist/client', options.manifestPath ?? '.vite/manifest.json');
  if (!existsSync(manifestFile)) {
    throw new Error('Vite client manifest missing for hydration:true route; run `bun run build:vite` first.');
  }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as ViteManifest;
  const entry = Object.values(manifest).find((item) => item.isEntry === true)
    ?? manifest['app/client/entry.tsx']
    ?? manifest['entry'];
  if (entry === undefined) {
    throw new Error('Vite client manifest contains no client entry for hydration:true route.');
  }

  const scripts = [`/${entry.file.replace(/^\//, '')}`];
  const styles = (entry.css ?? []).map((css) => `/${css.replace(/^\//, '')}`);
  return { scripts, styles };
}
