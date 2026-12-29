import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { loadConfig, VeloraConfigError } from '@doct-velora/core';
import type { Diagnostic, EnvConfig, VeloraConfig } from '@doct-velora/core';

export interface LoadedCliConfig {
  readonly config: Readonly<VeloraConfig> | null;
  readonly diagnostics: readonly Diagnostic[];
  readonly configPath: string | null;
}

export function discoverConfigPath(startDir: string): string | null {
  let dir = startDir;
  for (;;) {
    const pkg = resolve(dir, 'package.json');
    if (existsSync(pkg)) {
      const raw = JSON.parse(readFileSync(pkg, 'utf8')) as Record<string, unknown>;
      if (typeof raw.name === 'string' && (raw.name.startsWith('@doct-velora/') || raw.name === 'doct-velora')) return pkg;
      if (raw.velora !== undefined && typeof raw.velora === 'object') return pkg;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) return null;
    dir = parent;
  }
}

export function loadCliConfig(configPath?: string, startDir = process.cwd()): LoadedCliConfig {
  const path = configPath === undefined
    ? discoverConfigPath(startDir)
    : isAbsolute(configPath) ? configPath : resolve(startDir, configPath);

  if (path === null || !existsSync(path)) {
    const diagnostic: Diagnostic = {
      code: 'VELORA_CONFIG_INVALID',
      severity: 'error',
      file: configPath ?? null,
      line: null,
      message: configPath === undefined
        ? 'No @doct-velora/* package.json configuration found.'
        : `Configuration file not found: ${configPath}.`,
      hint: 'Provide a valid @doct-velora/* package.json or --config path.',
    };
    return { config: null, diagnostics: [diagnostic], configPath: path };
  }

  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as {
      name?: unknown;
      rootDir?: string;
      routeGlob?: string;
      boundary?: VeloraConfig['boundary'];
      env?: EnvConfig;
      velora?: { env?: EnvConfig };
    };
    const env: EnvConfig = raw.env ?? raw.velora?.env ?? {
      singleSource: 'bun',
      exposeToClientPrefix: 'VITE_',
      forbidInClient: ['VELORA_SERVER_SECRET'],
    };
    const config = loadConfig({
      name: typeof raw.name === 'string' ? raw.name : '',
      rootDir: raw.rootDir ?? resolve(path, '..'),
      routeGlob: raw.routeGlob ?? 'app/routes/**/*.{ts,tsx}',
      ...(raw.boundary === undefined ? {} : { boundary: raw.boundary }),
      env,
    });
    return { config, diagnostics: [], configPath: path };
  } catch (error) {
    const diagnostic: Diagnostic = error instanceof VeloraConfigError
      ? error.diagnostic
      : {
          code: 'VELORA_CONFIG_INVALID',
          severity: 'error',
          file: path,
          line: null,
          message: 'Configuration file is not valid or missing required fields.',
          hint: 'Declare name, rootDir, and env.singleSource in the configuration.',
        };
    return { config: null, diagnostics: [diagnostic], configPath: path };
  }
}
