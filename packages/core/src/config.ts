import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { VeloraConfigError } from './errors.ts';
import type { HydrationMode, RouteModule, RouteModuleFactory } from './types.ts';

export interface BoundaryConfig {
  readonly forbidden: readonly ['app/ -> server/'];
  readonly allowed: readonly ['server/ -> app/'];
  readonly aliases?: Readonly<Record<string, string>>;
  readonly barrels?: boolean;
  readonly sharedTransitive?: boolean;
  readonly serverOnlyEnvPrefixes?: readonly string[];
  readonly secretEnvNames?: readonly string[];
  readonly secretValues?: readonly string[];
}

export interface BuildConfig {
  readonly defaultTool: 'vite';
  readonly viteEnvironments: readonly ['client', 'ssr'];
  readonly viteCommand: 'bun --bun --no-env-file ./node_modules/vite/bin/vite.js build';
  readonly controlTool: 'bun-build';
  readonly manifest: '.vite/manifest.json';
  readonly singleEnvLoader: true;
}

export interface CliConfig {
  readonly schemaVersion: 1;
  readonly stdout: 'json-only';
  readonly stderr: 'human-logs';
  readonly exitCodes: { readonly pass: 0; readonly fail: 1; readonly invalid: 2 };
}

export interface EnvConfig {
  readonly singleSource: 'bun' | 'vite';
  readonly exposeToClientPrefix: 'VITE_';
  readonly forbidInClient: readonly string[];
}

export interface VeloraConfig {
  readonly name: string;
  readonly rootDir: string;
  readonly appDir?: string;
  readonly serverDir?: string;
  readonly sharedDir?: string;
  readonly routeGlob?: string | readonly string[];
  readonly routes?: readonly RouteModule[] | readonly RouteModuleFactory[];
  readonly boundary?: BoundaryConfig;
  readonly hydration?: HydrationMode;
  readonly loaderTimeoutMs?: number;
  readonly build?: BuildConfig;
  readonly cli?: CliConfig;
  readonly env?: EnvConfig;
}

/** Immutable, non-overridable policy constants (Constitution Principle VI / FR-010). */
export const IMMUTABLE_BOUNDARY_POLICY = Object.freeze({
  forbidden: Object.freeze(['app/ -> server/'] as const),
  allowed: Object.freeze(['server/ -> app/'] as const),
});

export const DEFAULT_BUILD_CONFIG: BuildConfig = Object.freeze({
  defaultTool: 'vite',
  viteEnvironments: Object.freeze(['client', 'ssr'] as const),
  viteCommand: 'bun --bun --no-env-file ./node_modules/vite/bin/vite.js build',
  controlTool: 'bun-build',
  manifest: '.vite/manifest.json',
  singleEnvLoader: true,
});

export const DEFAULT_CLI_CONFIG: CliConfig = Object.freeze({
  schemaVersion: 1,
  stdout: 'json-only',
  stderr: 'human-logs',
  exitCodes: Object.freeze({ pass: 0, fail: 1, invalid: 2 }),
});

const NAME_PATTERN = /^(?:doct-velora|@doct-velora\/[a-z0-9][a-z0-9-]*)$/;

function assertString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new VeloraConfigError(`Invalid configuration field "${field}": expected a non-empty string.`);
  }
}

function assertDisjoint(dirs: readonly string[]): void {
  const seen = new Set<string>();
  for (const dir of dirs) {
    const normalized = dir.replace(/\/+$/, '').toLowerCase();
    if (seen.has(normalized)) {
      throw new VeloraConfigError(
        'Invalid configuration: appDir, serverDir, and sharedDir must be pairwise disjoint.',
      );
    }
    seen.add(normalized);
  }
}

function validateBoundary(boundary: BoundaryConfig | undefined): BoundaryConfig | undefined {
  if (boundary === undefined) return undefined;
  if (
    boundary.forbidden.length !== 1 ||
    boundary.forbidden[0] !== 'app/ -> server/' ||
    boundary.allowed.length !== 1 ||
    boundary.allowed[0] !== 'server/ -> app/'
  ) {
    throw new VeloraConfigError(
      'Invalid configuration: boundary.forbidden and boundary.allowed are immutable policy constants and cannot be weakened.',
    );
  }
  return Object.freeze({
    ...IMMUTABLE_BOUNDARY_POLICY,
    ...(boundary.aliases === undefined ? {} : { aliases: Object.freeze({ ...boundary.aliases }) }),
    barrels: boundary.barrels ?? true,
    sharedTransitive: boundary.sharedTransitive ?? true,
    serverOnlyEnvPrefixes: Object.freeze(boundary.serverOnlyEnvPrefixes ?? ['VELORA_', 'SERVER_', 'DATABASE_']),
    ...(boundary.secretEnvNames === undefined ? {} : { secretEnvNames: Object.freeze([...boundary.secretEnvNames]) }),
    ...(boundary.secretValues === undefined ? {} : { secretValues: Object.freeze([...boundary.secretValues]) }),
  });
}

function validateBuild(build: BuildConfig | undefined): BuildConfig {
  if (build === undefined) return DEFAULT_BUILD_CONFIG;
  if (build.defaultTool !== 'vite' || build.controlTool !== 'bun-build' || build.singleEnvLoader !== true) {
    throw new VeloraConfigError(
      'Invalid configuration: build.defaultTool must be "vite", controlTool "bun-build", and singleEnvLoader true.',
    );
  }
  if (
    build.viteEnvironments.length !== 2 ||
    build.viteEnvironments[0] !== 'client' ||
    build.viteEnvironments[1] !== 'ssr' ||
    build.viteCommand !== DEFAULT_BUILD_CONFIG.viteCommand ||
    build.manifest !== '.vite/manifest.json'
  ) {
    throw new VeloraConfigError('Invalid configuration: Vite 8 Environment API settings are fixed for Gate B.');
  }
  return Object.freeze({ ...DEFAULT_BUILD_CONFIG });
}

function validateCli(cli: CliConfig | undefined): CliConfig {
  if (cli === undefined) return DEFAULT_CLI_CONFIG;
  if (
    cli.schemaVersion !== 1 ||
    cli.stdout !== 'json-only' ||
    cli.stderr !== 'human-logs' ||
    cli.exitCodes.pass !== 0 ||
    cli.exitCodes.fail !== 1 ||
    cli.exitCodes.invalid !== 2
  ) {
    throw new VeloraConfigError('Invalid configuration: cli must declare schemaVersion 1, json-only stdout, and exit codes 0/1/2.');
  }
  return Object.freeze({
    ...DEFAULT_CLI_CONFIG,
    exitCodes: Object.freeze({ ...DEFAULT_CLI_CONFIG.exitCodes }),
  });
}

function validateEnv(env: EnvConfig | undefined): EnvConfig {
  if (env === undefined) {
    throw new VeloraConfigError(
      'Invalid configuration: env.singleSource must be set explicitly to "bun" or "vite" to prevent double-loading .env.',
    );
  }
  if (env.singleSource !== 'bun' && env.singleSource !== 'vite') {
    throw new VeloraConfigError('Invalid configuration: env.singleSource must be "bun" or "vite".');
  }
  if (env.exposeToClientPrefix !== 'VITE_') {
    throw new VeloraConfigError('Invalid configuration: env.exposeToClientPrefix must be "VITE_".');
  }
  return Object.freeze({
    singleSource: env.singleSource,
    exposeToClientPrefix: 'VITE_',
    forbidInClient: Object.freeze([...env.forbidInClient]),
  });
}

/**
 * Load declared configuration once at app entry.
 * `input` may be a JSON config file path or a partial config object.
 * Invalid config throws VeloraConfigError (VELORA_CONFIG_INVALID).
 */
export function loadConfig(input: string | Partial<VeloraConfig>): Readonly<VeloraConfig> {
  let raw: Partial<VeloraConfig>;
  let configFile: string | null = null;

  if (typeof input === 'string') {
    configFile = isAbsolute(input) ? input : resolve(input);
    if (!existsSync(configFile)) {
      throw new VeloraConfigError(`Configuration file not found: ${input}.`);
    }
    try {
      const text = require('node:fs').readFileSync(configFile, 'utf8') as string;
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new VeloraConfigError('Configuration file must contain a JSON object.', undefined, input);
      }
      raw = parsed as Partial<VeloraConfig>;
    } catch (error) {
      if (error instanceof VeloraConfigError) throw error;
      throw new VeloraConfigError('Configuration file is not valid JSON.', undefined, input);
    }
  } else if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    raw = input;
  } else {
    throw new VeloraConfigError('Invalid configuration: expected a config object or path to a JSON config file.');
  }

  assertString(raw.name, 'name');
  if (!NAME_PATTERN.test(raw.name)) {
    throw new VeloraConfigError(
      'Invalid configuration: name must be "doct-velora" or "@doct-velora/*" (ADR-10 identity).',
    );
  }

  const rootDir = isAbsolute(raw.rootDir ?? '')
    ? (raw.rootDir as string)
    : resolve(configFile === null ? process.cwd() : resolve(configFile, '..'), raw.rootDir ?? '.');
  if (!existsSync(rootDir)) {
    throw new VeloraConfigError('Invalid configuration: rootDir must exist.');
  }

  const appDir = raw.appDir ?? 'app';
  const serverDir = raw.serverDir ?? 'server';
  const sharedDir = raw.sharedDir ?? 'shared';
  assertDisjoint([appDir, serverDir, sharedDir]);

  const hasRoutes = (raw.routes?.length ?? 0) > 0;
  const hasGlob =
    typeof raw.routeGlob === 'string'
      ? raw.routeGlob.trim().length > 0
      : (raw.routeGlob?.length ?? 0) > 0;
  if (!hasRoutes && !hasGlob) {
    throw new VeloraConfigError('Invalid configuration: at least one of routes or routeGlob must be non-empty.');
  }

  if (raw.hydration !== undefined && raw.hydration !== false && raw.hydration !== true) {
    throw new VeloraConfigError('Invalid configuration: hydration must be a boolean.');
  }

  const loaderTimeoutMs = raw.loaderTimeoutMs ?? 5000;
  if (!Number.isInteger(loaderTimeoutMs) || loaderTimeoutMs <= 0) {
    throw new VeloraConfigError('Invalid configuration: loaderTimeoutMs must be a positive integer.');
  }
  if (raw.loaderTimeoutMs !== undefined && (!Number.isInteger(raw.loaderTimeoutMs) || raw.loaderTimeoutMs <= 0)) {
    throw new VeloraConfigError('Invalid configuration: loaderTimeoutMs must be a positive integer.');
  }

  let routeGlob: string | readonly string[] | undefined = raw.routeGlob;
  if (Array.isArray(routeGlob)) {
    routeGlob = Object.freeze([...routeGlob].sort());
  }

  let routes: readonly RouteModule[] | readonly RouteModuleFactory[] | undefined;
  if (Array.isArray(raw.routes)) {
    routes = raw.routes.length > 0 && typeof raw.routes[0] === 'function'
      ? Object.freeze([...(raw.routes as readonly RouteModuleFactory[])])
      : Object.freeze([...(raw.routes as readonly RouteModule[])]);
  }

  return Object.freeze({
    name: raw.name,
    rootDir,
    appDir,
    serverDir,
    sharedDir,
    ...(routeGlob === undefined ? {} : { routeGlob }),
    ...(routes === undefined ? {} : { routes }),
    boundary: validateBoundary(raw.boundary) ?? Object.freeze({
      forbidden: IMMUTABLE_BOUNDARY_POLICY.forbidden,
      allowed: IMMUTABLE_BOUNDARY_POLICY.allowed,
      barrels: true,
      sharedTransitive: true,
      serverOnlyEnvPrefixes: Object.freeze(['VELORA_', 'SERVER_', 'DATABASE_']),
    }),
    hydration: raw.hydration ?? false,
    loaderTimeoutMs,
    build: validateBuild(raw.build),
    cli: validateCli(raw.cli),
    env: validateEnv(raw.env),
  });
}
