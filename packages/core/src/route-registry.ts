import { readdirSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { sanitizeDiagnostic } from './errors.ts';
import type { Diagnostic } from './errors.ts';
import type { VeloraConfig } from './config.ts';
import type {
  RegisteredRoute,
  RouteConfig,
  RouteLoader,
  RouteMetadata,
  RouteModule,
  RoutePage,
  RouteRegistry,
  SeoMetadata,
} from './types.ts';

/** Normalize diagnostic/registry file paths so contracts stay POSIX on every OS. */
function toPosixPath(file: string): string {
  return file.replace(/\\/g, '/');
}

function invalidDiagnostic(file: string, message: string): Diagnostic {
  return sanitizeDiagnostic({
    code: 'VELORA_ROUTE_INVALID',
    severity: 'error',
    file,
    line: null,
    message,
    hint: 'Export all four required symbols (config, metadata, loader, Page) and ensure (path, method) is unique.',
  });
}

/** Never echo raw resolver, package-manager, network, or stack text from a failed import. */
function routeLoadDiagnostic(file: string): Diagnostic {
  return invalidDiagnostic(
    file,
    `Failed to load route module ${file}. Check syntax and ensure all route dependencies are installed.`,
  );
}

function hasValidRouteParams(path: string): boolean {
  if (path.includes('*')) {
    const idx = path.indexOf('*');
    if (idx !== path.length - 1 || path.slice(0, idx).includes('*')) return false;
  }
  const seen = new Set<string>();
  const segments = path.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg.startsWith(':')) {
      const name = seg.slice(1);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return false;
      if (seen.has(name)) return false;
      seen.add(name);
    }
  }
  return true;
}

function isRouteConfig(value: unknown): value is RouteConfig {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const seo = candidate.seo as Partial<SeoMetadata> | undefined;
  return (
    typeof candidate.path === 'string' && candidate.path.startsWith('/') &&
    hasValidRouteParams(candidate.path) &&
    (candidate.method === undefined || ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(candidate.method))) &&
    (candidate.hydration === false || candidate.hydration === true) &&
    (candidate.loaderTimeoutMs === undefined || (Number.isInteger(candidate.loaderTimeoutMs) && (candidate.loaderTimeoutMs as number) > 0)) &&
    typeof seo === 'object' && seo !== null &&
    typeof seo.title === 'string' && seo.title.length > 0 &&
    typeof seo.description === 'string' && seo.description.length > 0 &&
    typeof seo.canonical === 'string' && seo.canonical.length > 0
  );
}

function isRouteMetadata(value: unknown): value is RouteMetadata {
  if (typeof value !== 'object' || value === null) return false;
  return true;
}

async function loadRouteModule(file: string): Promise<Record<string, unknown>> {
  return (await import(file)) as Record<string, unknown>;
}

function collectGlobFiles(rootDir: string, pattern: string): string[] {
  // Supports the Gate B gate glob conventions: app/routes/**/*.tsx, *.ts, and single-directory wildcards.
  const normalized = pattern.replace(/^\.\//, '');
  const globIndex = normalized.search(/[*?]/);
  if (globIndex === -1) {
    const direct = resolve(rootDir, normalized);
    return [direct];
  }
  const beforeWildcard = normalized.slice(0, globIndex);
  const lastSlash = beforeWildcard.lastIndexOf('/');
  const basePart = lastSlash === -1 ? '' : beforeWildcard.slice(0, lastSlash);
  const baseDir = resolve(rootDir, basePart);
  const suffix = normalized.slice(lastSlash + 1);
  const recursive = suffix.includes('**');
  const globToRegex = (pattern: string): string => {
    let out = '';
    for (let i = 0; i < pattern.length; i += 1) {
      const ch = pattern[i];
      if (ch === '*') {
        if (pattern[i + 1] === '*') {
          if (pattern[i + 2] === '/') {
            out += '(?:(?:[^/]+/)*)';
            i += 2;
          } else {
            out += '.*';
            i += 1;
          }
        } else {
          out += '[^/]*';
        }
      } else if (ch === '?') {
        out += '[^/]';
      } else if (ch === '{') {
        const close = pattern.indexOf('}', i);
        if (close === -1) {
          out += '\\{';
        } else {
          const options = pattern.slice(i + 1, close).split(',').map((part) => globToRegex(part));
          out += `(?:${options.join('|')})`;
          i = close;
        }
      } else if ('[]().+^$|\\'.includes(ch ?? '')) {
        out += `\\${ch}`;
      } else {
        out += ch;
      }
    }
    return out;
  };
  const relativeRegex = new RegExp(`^${globToRegex(suffix)}$`);

  const found: string[] = [];
  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = resolve(dir, entry.name);
      const rel = relative(baseDir, full);
      if (entry.isDirectory()) {
        if (recursive) walk(full);
      } else if (entry.isFile() && relativeRegex.test(rel)) {
        found.push(full);
      }
    }
  };
  walk(baseDir);
  return found.sort();
}

export interface CreateRouteRegistryOptions {
  readonly resolvedAt?: 'build' | 'startup';
}

/** Deterministic, build/startup-time registry resolution. Never call per request (FR-005). */
export async function createRouteRegistryAsync(
  config: Readonly<VeloraConfig>,
  options: CreateRouteRegistryOptions = {},
): Promise<Readonly<RouteRegistry>> {
  const resolvedAt = options.resolvedAt ?? 'startup';
  const diagnostics: Diagnostic[] = [];
  const candidates: { file: string; module: Record<string, unknown> }[] = [];

  const patterns = typeof config.routeGlob === 'string' ? [config.routeGlob] : (config.routeGlob ?? []);
  const globFiles = patterns.flatMap((pattern) => collectGlobFiles(config.rootDir, pattern));
  const uniqueFiles = [...new Set(globFiles)].sort();
  for (const file of uniqueFiles) {
    const routeFile = toPosixPath(isAbsolute(file) ? relative(config.rootDir, file) : file);
    try {
      candidates.push({ file: routeFile, module: await loadRouteModule(file) });
    } catch {
      diagnostics.push(routeLoadDiagnostic(routeFile));
    }
  }

  const inline = config.routes ?? [];
  for (const [index, entry] of inline.entries()) {
    try {
      const module = typeof entry === 'function' ? await entry() : entry;
      candidates.push({
        file: `<inline:${String(module.config?.path ?? 'unknown')}:${String(module.config?.method ?? 'GET')}>`,
        module: module as unknown as Record<string, unknown>,
      });
    } catch {
      diagnostics.push(invalidDiagnostic(
        `<route-factory:${index}>`,
        `Failed to resolve route factory at index ${index}.`,
      ));
    }
  }

  candidates.sort((a, b) => a.file.localeCompare(b.file));

  const routes: RegisteredRoute[] = [];
  const byKey = new Map<string, RegisteredRoute>();

  for (const candidate of candidates) {
    const { file, module } = candidate;
    const missingExports = (['config', 'metadata', 'loader', 'Page'] as const).filter(
      (name) => module[name] === undefined || module[name] === null,
    );
    if (missingExports.length > 0) {
      for (const missingExport of missingExports) {
        diagnostics.push(invalidDiagnostic(file, `Missing required export "${missingExport}" in route module ${file}.`));
      }
      continue;
    }
    if (!isRouteConfig(module.config)) {
      diagnostics.push(invalidDiagnostic(file, `Invalid config export (path, hydration, seo required) in ${file}.`));
      continue;
    }
    if (!isRouteMetadata(module.metadata)) {
      diagnostics.push(invalidDiagnostic(file, `Invalid metadata export in ${file}.`));
      continue;
    }
    if (typeof module.loader !== 'function') {
      diagnostics.push(invalidDiagnostic(file, `Missing required export "loader" in route module ${file}.`));
      continue;
    }
    if (typeof module.Page !== 'function') {
      diagnostics.push(invalidDiagnostic(file, `Missing required export "Page" in route module ${file}.`));
      continue;
    }

    const routeConfig = module.config;
    const method = routeConfig.method ?? 'GET';
    const key = `${method}:${routeConfig.path}`;
    if (byKey.has(key)) {
      diagnostics.push(invalidDiagnostic(file, `Duplicate route (${method}, ${routeConfig.path}) in ${file}; previously registered by ${byKey.get(key)?.file}.`));
      continue;
    }

    const route: RegisteredRoute = Object.freeze({
      key,
      file,
      config: Object.freeze({ ...routeConfig }),
      metadata: Object.freeze({ ...module.metadata }),
      loader: module.loader as RouteLoader<unknown>,
      Page: module.Page as RoutePage<unknown>,
      assetManifest: routeConfig.hydration === false ? [] : null,
    });
    routes.push(route);
    byKey.set(key, route);
  }

  routes.sort((a, b) => a.config.path.localeCompare(b.config.path) || (a.config.method ?? 'GET').localeCompare(b.config.method ?? 'GET'));
  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0));

  return Object.freeze({
    version: 1,
    routes: Object.freeze(routes),
    byKey,
    resolvedAt,
    diagnostics: Object.freeze(diagnostics),
  });
}

/**
 * Synchronous deterministic registry resolution for statically declared route modules.
 * `contracts/public-api.md` §1 declares this signature; glob-based async resolution uses
 * `createRouteRegistryAsync` when filesystem discovery is required.
 */
export function createRouteRegistry(
  config: Readonly<VeloraConfig>,
  options: CreateRouteRegistryOptions = {},
): Readonly<RouteRegistry> {
  const diagnostics: Diagnostic[] = [];
  const routes: RegisteredRoute[] = [];
  const byKey = new Map<string, RegisteredRoute>();

  const inlineEntries: RouteModule[] = [];
  for (const [i, entry] of (config.routes ?? []).entries()) {
    if (typeof entry !== 'function') {
      inlineEntries.push(entry);
      continue;
    }
    diagnostics.push({
      code: 'VELORA_ROUTE_INVALID',
      severity: 'error',
      file: `<route-factory:${i}>`,
      line: null,
      message: `Route factory at index ${i} was skipped by synchronous createRouteRegistry.`,
      hint: 'Use createRouteRegistryAsync(config) to resolve route factories and glob-based route modules.',
    });
  }
  const globFiles = typeof config.routeGlob === 'string'
    ? collectGlobFiles(config.rootDir, config.routeGlob)
    : (config.routeGlob ?? []).flatMap((pattern) => collectGlobFiles(config.rootDir, pattern));
  const globFilesSorted = [...new Set(globFiles)].sort();
  const allEntries: { file: string; module: Record<string, unknown> }[] = [];
  for (const file of globFilesSorted) {
    const routeFile = toPosixPath(isAbsolute(file) ? relative(config.rootDir, file) : file);
    try {
      allEntries.push({ file: routeFile, module: require(file) as Record<string, unknown> });
    } catch {
      diagnostics.push(routeLoadDiagnostic(routeFile));
    }
  }
  allEntries.push(...inlineEntries.map((entry) => ({
      file: entry.file ?? `<inline:${String(entry.config?.path ?? 'unknown')}:${String(entry.config?.method ?? 'GET')}>`,
      module: entry as unknown as Record<string, unknown>,
    })));

  for (const { file, module: entry } of allEntries) {
    const module = entry as unknown as Record<string, unknown>;
    const missingExports = (['config', 'metadata', 'loader', 'Page'] as const).filter(
      (name) => module[name] === undefined || module[name] === null,
    );
    if (missingExports.length > 0) {
      for (const missingExport of missingExports) {
        diagnostics.push(invalidDiagnostic(file, `Missing required export "${missingExport}" in route module ${file}.`));
      }
      continue;
    }
    if (!isRouteConfig(module.config) || !isRouteMetadata(module.metadata)) {
      diagnostics.push(invalidDiagnostic(file, `Invalid config or metadata export in ${file}.`));
      continue;
    }
    const routeConfig = module.config;
    const method = routeConfig.method ?? 'GET';
    const key = `${method}:${routeConfig.path}`;
    if (byKey.has(key)) {
      diagnostics.push(invalidDiagnostic(file, `Duplicate route (${method}, ${routeConfig.path}) in ${file}; previously registered by ${byKey.get(key)?.file}.`));
      continue;
    }
    const route: RegisteredRoute = Object.freeze({
      key,
      file,
      config: Object.freeze({ ...routeConfig }),
      metadata: Object.freeze({ ...module.metadata }),
      loader: module.loader as RouteLoader<unknown>,
      Page: module.Page as RoutePage<unknown>,
      assetManifest: routeConfig.hydration === false ? [] : null,
    });
    routes.push(route);
    byKey.set(key, route);
  }

  routes.sort((a, b) => a.config.path.localeCompare(b.config.path) || (a.config.method ?? 'GET').localeCompare(b.config.method ?? 'GET'));
  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0));

  return Object.freeze({
    version: 1,
    routes: Object.freeze(routes),
    byKey,
    resolvedAt: options.resolvedAt ?? 'startup',
    diagnostics: Object.freeze(diagnostics),
  });
}

/** Serializable, client-safe route projection derived directly from RouteRegistry (never includes loaders or server paths). */
export interface ClientRouteEntry {
  readonly key: string;
  readonly path: string;
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly hydration: boolean;
}

/** Structured JSON payload returned for soft navigation (`x-velora-data: 1`). */
export interface SoftNavPayload<TData = unknown> {
  readonly schemaVersion: 1;
  readonly routeKey: string;
  readonly status: number;
  readonly data: TData;
  readonly seo: Readonly<SeoMetadata>;
  readonly redirect?: string;
}

export function buildClientRouteManifest(registry: Readonly<RouteRegistry>): readonly ClientRouteEntry[] {
  return Object.freeze(
    registry.routes.map((route) =>
      Object.freeze({
        key: route.key,
        path: route.config.path,
        method: route.config.method ?? 'GET',
        hydration: route.config.hydration === true,
      }),
    ),
  );
}

export { isAbsolute };
