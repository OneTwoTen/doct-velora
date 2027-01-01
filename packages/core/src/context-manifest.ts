import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { SyntaxKind } from 'typescript/ast';
import { createScanner } from 'typescript/ast/scanner';
import { IMMUTABLE_BOUNDARY_POLICY } from './config.ts';
import type { GenericDiagnostic, VeloraErrorCode } from './errors.ts';

export type ContextRole = 'route' | 'server' | 'shared' | 'app' | 'config' | 'entry';
export type ContextReason = 'target' | 'dependency' | 'config' | 'entry';

export interface ContextManifestEntry {
  readonly file: string;
  readonly role: ContextRole;
  readonly reason: ContextReason;
  readonly imports: readonly string[];
}

export interface ContextBoundaryFlag {
  readonly from: string;
  readonly to: string;
  readonly line: number;
  readonly code: 'VELORA_BOUNDARY_VIOLATION';
}

export interface ContextManifestSummary {
  readonly totalFiles: number;
  readonly includedFiles: number;
  readonly reductionRatio: number;
  readonly durationMs?: number;
}

export interface ContextManifest {
  readonly schemaVersion: 1;
  readonly command: 'context';
  readonly status: 'pass' | 'invalid';
  readonly exitCode: 0 | 2;
  readonly scope: string | null;
  readonly entries: readonly ContextManifestEntry[];
  readonly boundaryRules: readonly string[];
  readonly relevantDiagnosticCodes: readonly VeloraErrorCode[];
  readonly boundaryFlags: readonly ContextBoundaryFlag[];
  readonly excludedCount: number;
  readonly digest: string;
  readonly diagnostics: readonly GenericDiagnostic[];
  readonly summary: ContextManifestSummary;
}

export interface BuildContextManifestOptions {
  readonly rootDir: string;
  readonly scope?: string;
  readonly appDir?: string;
  readonly serverDir?: string;
  readonly sharedDir?: string;
  readonly routeGlob?: string | readonly string[];
  /** Structured config errors that must fail the manifest instead of falling back to defaults. */
  readonly configDiagnostics?: readonly GenericDiagnostic[];
}

interface ContextZoneDirs {
  readonly app: string;
  readonly server: string;
  readonly shared: string;
  readonly routeDirs: readonly string[];
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']);
const EXCLUDED_DIRS = new Set(['node_modules', 'dist', '.git', '.vite', 'coverage']);
const EXCLUDED_FILES = new Set(['bun.lock', 'bun.lockb', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);

function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

function isSecretOrEnvFile(name: string): boolean {
  return name === '.env' || name.startsWith('.env.') || name.endsWith('.pem') || name.endsWith('.key');
}

function isExcludedSegment(name: string): boolean {
  return EXCLUDED_DIRS.has(name) || EXCLUDED_FILES.has(name) || isSecretOrEnvFile(name);
}

function isExcludedPath(relPath: string): boolean {
  return toPosix(relPath).split('/').some(isExcludedSegment);
}

function normalizeZoneDir(dir: string | undefined, fallback: string): string {
  const value = dir === undefined ? fallback : toPosix(dir);
  return value.replace(/^\.\//, '').replace(/\/+$/, '') || fallback;
}

function normalizeRouteDir(glob: string): string | null {
  const star = glob.indexOf('*');
  const dir = toPosix(star === -1 ? glob : glob.slice(0, star))
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  return dir.length > 0 ? dir : null;
}

function contextZoneDirs(options: BuildContextManifestOptions): ContextZoneDirs {
  const app = normalizeZoneDir(options.appDir, 'app');
  const globs = options.routeGlob === undefined
    ? []
    : typeof options.routeGlob === 'string' ? [options.routeGlob] : [...options.routeGlob];
  const fromGlobs = globs.map(normalizeRouteDir).filter((dir): dir is string => dir !== null);
  return {
    app,
    server: normalizeZoneDir(options.serverDir, 'server'),
    shared: normalizeZoneDir(options.sharedDir, 'shared'),
    routeDirs: fromGlobs.length > 0 ? [...new Set(fromGlobs)] : [`${app}/routes`],
  };
}

function inZone(relPath: string, dir: string): boolean {
  const norm = toPosix(relPath);
  return norm === dir || norm.startsWith(`${dir}/`);
}

/** Resolve the real path of `abs` and confirm it stays inside the real project root. */
function canonicalWithinRoot(rootReal: string, abs: string): string | null {
  try {
    const real = realpathSync(abs);
    const rel = relative(rootReal, real);
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    return toPosix(rel);
  } catch {
    return null;
  }
}

function classifyRole(relPath: string, dirs: ContextZoneDirs): ContextRole {
  const norm = toPosix(relPath);
  if (norm === 'velora.config.ts' || norm === 'package.json' || norm.endsWith('.config.ts')) return 'config';
  if (dirs.routeDirs.some((dir) => inZone(norm, dir) || norm.includes(`/${dir}/`))) return 'route';
  if (inZone(norm, dirs.server) || norm.includes(`/${dirs.server}/`)) return 'server';
  if (inZone(norm, dirs.shared) || norm.includes(`/${dirs.shared}/`)) return 'shared';
  if (inZone(norm, dirs.app) || norm.includes(`/${dirs.app}/`)) return 'app';
  return 'entry';
}

function isClientLike(relPath: string, dirs: ContextZoneDirs): boolean {
  const norm = toPosix(relPath);
  return inZone(norm, dirs.app) || norm.includes(`/${dirs.app}/`);
}

function isServerOnly(relPath: string, dirs: ContextZoneDirs): boolean {
  const norm = toPosix(relPath);
  return inZone(norm, dirs.server) || norm.includes(`/${dirs.server}/`);
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    if (ch === 13) {
      // Treat CRLF as a single line break; bare CR is also a line break for TS scanner.
      if (text.charCodeAt(i + 1) === 10) i += 1;
      starts.push(i + 1);
    } else if (ch === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function posToLine(lineStarts: readonly number[], pos: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((lineStarts[mid] ?? 0) <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function extractStaticImports(text: string): { specifier: string; line: number }[] {
  const edges: { specifier: string; line: number }[] = [];
  const lineStarts = computeLineStarts(text);
  const scanner = createScanner(false);
  scanner.setText(text);
  let token = scanner.scan();
  let lastWasImportOrFrom = false;
  let prevStart = -1;

  while (token !== SyntaxKind.EndOfFile && scanner.getTokenStart() !== prevStart) {
    prevStart = scanner.getTokenStart();
    if (token === SyntaxKind.ImportKeyword || token === SyntaxKind.FromKeyword) {
      lastWasImportOrFrom = true;
    } else if (token === SyntaxKind.StringLiteral && lastWasImportOrFrom) {
      edges.push({
        specifier: scanner.getTokenValue(),
        line: posToLine(lineStarts, scanner.getTokenStart()),
      });
      lastWasImportOrFrom = false;
    } else if (
      token !== SyntaxKind.OpenParenToken &&
      token !== SyntaxKind.WhitespaceTrivia &&
      token !== SyntaxKind.NewLineTrivia
    ) {
      lastWasImportOrFrom = false;
    }
    token = scanner.scan();
  }
  return edges;
}

function resolveImportPath(fromAbs: string, specifier: string, rootDir: string, rootReal: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(fromAbs), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mts`,
    `${base}.mjs`,
    resolve(base, 'index.ts'),
    resolve(base, 'index.tsx'),
    resolve(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    const rel = relative(rootDir, candidate);
    if (rel.startsWith('..') || isAbsolute(rel)) continue;
    if (isExcludedPath(rel)) continue;
    const canonical = canonicalWithinRoot(rootReal, candidate);
    if (canonical === null || isExcludedPath(canonical)) continue;
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return canonical;
      }
    } catch {
      // ignore unreadable candidates
    }
  }
  return null;
}

function countExcludedFiles(dir: string): number {
  let count = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      count += countExcludedFiles(full);
    } else if (entry.isFile()) {
      count += 1;
    }
  }
  return count;
}

function walkProjectFiles(rootDir: string): { sourceFiles: string[]; excludedCount: number } {
  const sourceFiles: string[] = [];
  let excludedCount = 0;

  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = resolve(dir, entry.name);
      if (EXCLUDED_DIRS.has(entry.name)) {
        // Excluded directories are counted by their actual file contents (recursively).
        excludedCount += countExcludedFiles(full);
        continue;
      }
      if (isSecretOrEnvFile(entry.name) || EXCLUDED_FILES.has(entry.name)) {
        excludedCount += 1;
        continue;
      }
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) {
        sourceFiles.push(toPosix(relative(rootDir, full)));
      }
    }
  };

  walk(rootDir);
  return { sourceFiles: sourceFiles.sort((a, b) => a.localeCompare(b)), excludedCount };
}

function computeDigest(payload: unknown): string {
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(JSON.stringify(payload));
  return hasher.digest('hex');
}

function makeInvalidManifestFromDiagnostics(
  scope: string | null,
  diagnostics: readonly GenericDiagnostic[],
  code: VeloraErrorCode,
  durationMs: number,
): ContextManifest {
  const boundaryRules = [...IMMUTABLE_BOUNDARY_POLICY.forbidden].sort((a, b) => a.localeCompare(b));
  const relevantDiagnosticCodes: VeloraErrorCode[] = [code];
  const digest = computeDigest({
    scope,
    entries: [],
    boundaryRules,
    relevantDiagnosticCodes,
    boundaryFlags: [],
  });
  return {
    schemaVersion: 1,
    command: 'context',
    status: 'invalid',
    exitCode: 2,
    scope,
    entries: [],
    boundaryRules,
    relevantDiagnosticCodes,
    boundaryFlags: [],
    excludedCount: 0,
    digest,
    diagnostics,
    summary: {
      totalFiles: 0,
      includedFiles: 0,
      reductionRatio: 0,
      durationMs,
    },
  };
}

function makeInvalidManifest(
  scope: string | null,
  message: string,
  hint: string,
  durationMs: number,
): ContextManifest {
  return makeInvalidManifestFromDiagnostics(
    scope,
    [{
      code: 'VELORA_CONTEXT_SCOPE_INVALID',
      severity: 'error',
      file: scope,
      line: null,
      message,
      hint,
    }],
    'VELORA_CONTEXT_SCOPE_INVALID',
    durationMs,
  );
}

/**
 * Build a deterministic, cycle-safe scoped context manifest for coding agents.
 * Strictly excludes .env/secret files, lockfiles, and build outputs; rejects path traversal.
 */
export function buildContextManifest(options: BuildContextManifestOptions): ContextManifest {
  const started = performance.now();
  if (options.configDiagnostics !== undefined && options.configDiagnostics.length > 0) {
    return makeInvalidManifestFromDiagnostics(
      null,
      options.configDiagnostics,
      'VELORA_CONFIG_INVALID',
      performance.now() - started,
    );
  }
  const rootDir = resolve(options.rootDir);
  const dirs = contextZoneDirs(options);
  let rootReal: string;
  try {
    rootReal = realpathSync(rootDir);
  } catch {
    rootReal = rootDir;
  }
  const boundaryRules = [...IMMUTABLE_BOUNDARY_POLICY.forbidden].sort((a, b) => a.localeCompare(b));

  const { sourceFiles, excludedCount } = walkProjectFiles(rootDir);
  const totalFiles = sourceFiles.length;

  let normalizedScope: string | null = null;
  if (options.scope !== undefined) {
    const absScope = isAbsolute(options.scope)
      ? resolve(options.scope)
      : resolve(rootDir, options.scope);
    const relScope = relative(rootDir, absScope);
    if (relScope.startsWith('..') || isAbsolute(relScope)) {
      return makeInvalidManifest(
        options.scope,
        'Context scope escapes project root directory.',
        'Pass a relative source file path inside the project root via --scope <path>.',
        performance.now() - started,
      );
    }
    if (isExcludedPath(relScope)) {
      return makeInvalidManifest(
        toPosix(relScope),
        'Secret, lockfile, or build-output files cannot be included in a context manifest.',
        'Scope context to source files under app/, shared/, or server/ contracts.',
        performance.now() - started,
      );
    }
    const canonicalScope = canonicalWithinRoot(rootReal, absScope);
    if (canonicalScope === null) {
      return makeInvalidManifest(
        toPosix(relScope),
        'Context scope resolves outside project root directory.',
        'Pass a relative source file path inside the project root via --scope <path>.',
        performance.now() - started,
      );
    }
    if (isExcludedPath(canonicalScope)) {
      return makeInvalidManifest(
        toPosix(relScope),
        'Secret, lockfile, or build-output files cannot be included in a context manifest.',
        'Scope context to source files under app/, shared/, or server/ contracts.',
        performance.now() - started,
      );
    }
    const canonicalScopeAbs = resolve(rootReal, canonicalScope);
    if (!existsSync(canonicalScopeAbs) || !statSync(canonicalScopeAbs).isFile()) {
      return makeInvalidManifest(
        toPosix(relScope),
        'Context scope target does not exist or is not a file.',
        'Verify the file path exists inside the project root.',
        performance.now() - started,
      );
    }
    normalizedScope = toPosix(relScope);
  }

  const visited = new Set<string>();
  const queue: { rel: string; reason: ContextReason }[] = [];

  if (normalizedScope !== null) {
    queue.push({ rel: normalizedScope, reason: 'target' });
  } else {
    for (const rel of sourceFiles) {
      queue.push({ rel, reason: classifyRole(rel, dirs) === 'config' ? 'config' : 'entry' });
    }
  }

  const entriesMap = new Map<string, ContextManifestEntry>();
  const boundaryFlags: ContextBoundaryFlag[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.rel)) continue;
    visited.add(current.rel);

    const abs = resolve(rootDir, current.rel);
    const canonical = canonicalWithinRoot(rootReal, abs);
    if (canonical === null || isExcludedPath(current.rel) || isExcludedPath(canonical)) continue;
    let text = '';
    try {
      text = readFileSync(resolve(rootReal, canonical), 'utf8');
    } catch {
      continue;
    }

    const rawEdges = extractStaticImports(text);
    const resolvedImports = new Set<string>();

    for (const edge of rawEdges) {
      const targetRel = resolveImportPath(abs, edge.specifier, rootDir, rootReal);
      if (targetRel === null) continue;
      if (isExcludedPath(targetRel)) continue;
      resolvedImports.add(targetRel);

      if (isClientLike(current.rel, dirs) && isServerOnly(targetRel, dirs)) {
        boundaryFlags.push({
          from: current.rel,
          to: targetRel,
          line: edge.line,
          code: 'VELORA_BOUNDARY_VIOLATION',
        });
      }

      if (!visited.has(targetRel)) {
        queue.push({ rel: targetRel, reason: 'dependency' });
      }
    }

    entriesMap.set(current.rel, {
      file: current.rel,
      role: classifyRole(current.rel, dirs),
      reason: current.reason,
      imports: [...resolvedImports].sort((a, b) => a.localeCompare(b)),
    });
  }

  const entries = [...entriesMap.values()].sort((a, b) => a.file.localeCompare(b.file));
  const sortedFlags = [...boundaryFlags].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.line - b.line,
  );

  const codeSet = new Set<VeloraErrorCode>(['VELORA_CONFIG_INVALID']);
  if (entries.some((e) => e.role === 'route')) {
    codeSet.add('VELORA_ROUTE_INVALID');
    codeSet.add('VELORA_LOADER_ERROR');
    codeSet.add('VELORA_SEO_MISSING');
    codeSet.add('VELORA_HYDRATION_MISMATCH');
  }
  if (entries.some((e) => e.role === 'app' || e.role === 'route') || sortedFlags.length > 0) {
    codeSet.add('VELORA_BOUNDARY_VIOLATION');
    codeSet.add('VELORA_SECRET_LEAK');
  }
  if (entries.some((e) => e.role === 'shared')) {
    codeSet.add('VELORA_SCHEMA_INVALID');
  }
  const relevantDiagnosticCodes = [...codeSet].sort((a, b) => a.localeCompare(b));

  const digest = computeDigest({
    scope: normalizedScope,
    entries,
    boundaryRules,
    relevantDiagnosticCodes,
    boundaryFlags: sortedFlags,
  });

  const includedFiles = entries.length;
  const reductionRatio =
    totalFiles === 0 ? 0 : Math.max(0, Math.min(1, Number((1 - includedFiles / totalFiles).toFixed(6))));

  return {
    schemaVersion: 1,
    command: 'context',
    status: 'pass',
    exitCode: 0,
    scope: normalizedScope,
    entries,
    boundaryRules,
    relevantDiagnosticCodes,
    boundaryFlags: sortedFlags,
    excludedCount,
    digest,
    diagnostics: [],
    summary: {
      totalFiles,
      includedFiles,
      reductionRatio,
      durationMs: performance.now() - started,
    },
  };
}
