import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { SyntaxKind } from 'typescript/ast';
import { createScanner } from 'typescript/ast/scanner';
import type { VeloraConfig, BoundaryConfig } from './config.ts';
import { IMMUTABLE_BOUNDARY_POLICY } from './config.ts';
import type { BoundaryDiagnostic, SecretLeakDiagnostic } from './errors.ts';
import { VeloraConfigError } from './errors.ts';

export interface BoundaryScanOptions {
  readonly config: Readonly<VeloraConfig>;
  readonly files?: readonly string[];
  readonly artifacts?: readonly string[];
  readonly tsconfigPath?: string;
}

export interface BoundaryScanResult {
  readonly boundaryDiagnostics: readonly BoundaryDiagnostic[];
  readonly secretLeakDiagnostics: readonly SecretLeakDiagnostic[];
  readonly filesScanned: number;
  readonly ok: boolean;
}

interface ImportEdge {
  readonly target: string;
  readonly line: number;
  readonly column?: number;
  /** True only for top-level `import type ... from` / `export type ... from` declarations. */
  readonly typeOnly: boolean;
}

interface ParsedSource {
  readonly imports: readonly ImportEdge[];
  readonly envRefs: readonly { readonly envName: string | null; readonly line: number }[];
  readonly secretLines: readonly number[];
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']);
type Zone = 'app' | 'server' | 'shared' | 'other';

interface ZoneDirs {
  readonly app: string;
  readonly server: string;
  readonly shared: string;
  readonly uniqueBases: ReadonlyMap<string, Zone>;
}

/** Supported client-safe `@doct-velora/*` entrypoints (workspace/path aliases). */
const CLIENT_SAFE_WORKSPACE_ENTRIES = new Set([
  '@doct-velora/renderer-react/router',
  '@doct-velora/renderer-react/router-core',
]);

/** `@doct-velora/core` exports server-only APIs; only type-only imports may cross into app/. */
const CORE_SERVER_ENTRY = '@doct-velora/core';

const MALFORMED_TSCONFIG_PATHS_HINT =
  'Declare compilerOptions.paths keys as exact names or trailing "/*" wildcards with matching trailing "/*" string targets.';

type ResolvedImport =
  | { readonly kind: 'path'; readonly target: string; readonly serverZone?: boolean }
  | { readonly kind: 'computed' }
  | { readonly kind: 'server-only'; readonly label: string }
  | { readonly kind: 'ignored' };

function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

function normalizeDir(dir: string): string {
  return toPosix(dir).replace(/^\.\//, '').replace(/\/+$/, '');
}

function relativeInsideRoot(rootDir: string, file: string): string | null {
  const target = isAbsolute(file) ? file : resolve(rootDir, file);
  const rel = toPosix(relative(rootDir, target));
  if (rel === '' || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) return null;
  return rel;
}

function zoneDirs(config: Readonly<VeloraConfig>): ZoneDirs {
  const app = normalizeDir(config.appDir ?? 'app');
  const server = normalizeDir(config.serverDir ?? 'server');
  const shared = normalizeDir(config.sharedDir ?? 'shared');
  const entries: readonly (readonly [string, Zone])[] = [
    [app.split('/').pop() ?? app, 'app'],
    [server.split('/').pop() ?? server, 'server'],
    [shared.split('/').pop() ?? shared, 'shared'],
  ];
  const counts = new Map<string, number>();
  for (const [base] of entries) counts.set(base, (counts.get(base) ?? 0) + 1);
  const uniqueBases = new Map<string, Zone>();
  for (const [base, zone] of entries) {
    if (counts.get(base) === 1) uniqueBases.set(base, zone);
  }
  return { app, server, shared, uniqueBases };
}

function matchesDir(rel: string, dir: string): boolean {
  return dir !== '' && (rel === dir || rel.startsWith(`${dir}/`));
}

function isClientSafeWorkspaceEntry(file: string): boolean {
  const norm = toPosix(file);
  return (
    norm.endsWith('/packages/renderer-react/src/router.tsx') ||
    norm === 'packages/renderer-react/src/router.tsx' ||
    norm.endsWith('/packages/renderer-react/src/router-core.ts') ||
    norm === 'packages/renderer-react/src/router-core.ts'
  );
}

function isCoreWorkspaceEntry(file: string): boolean {
  const norm = toPosix(file);
  return norm.endsWith('/packages/core/src/index.ts') || norm === 'packages/core/src/index.ts';
}

/** Dependency/VCS directories are never application source, even inside app/. */
const DEPENDENCY_DIR_NAMES = new Set(['node_modules', '.git']);

/**
 * Build/tool output directories are skipped at the project root and outside protected
 * source zones. Inside app/server/shared or a route-glob base they are treated as source:
 * routes such as `app/routes/build/...` must never escape the boundary scan.
 */
const OUTPUT_DIR_NAMES = new Set([
  'dist',
  '.vite',
  'coverage',
  '.turbo',
  '.next',
  '.nuxt',
  '.cache',
  '.output',
  'build',
]);

/** Non-application top-level directories skipped by default discovery. */
const TOP_LEVEL_SKIP_DIR_NAMES = new Set(['tests', 'test', 'bench', 'scripts', 'spikes']);

function hasDependencySegment(relPath: string): boolean {
  return toPosix(relPath).split('/').some((segment) => DEPENDENCY_DIR_NAMES.has(segment));
}

/**
 * Source-zone prefixes that must never be pruned just because a nested directory is
 * named `build`, `dist`, etc. `''` means the whole root (route glob starts at root).
 */
function protectedSourceBases(config: Readonly<VeloraConfig>): string[] {
  const bases = new Set<string>([
    normalizeDir(config.appDir ?? 'app'),
    normalizeDir(config.serverDir ?? 'server'),
    normalizeDir(config.sharedDir ?? 'shared'),
  ]);
  const patterns = typeof config.routeGlob === 'string' ? [config.routeGlob] : (config.routeGlob ?? []);
  for (const pattern of patterns) {
    const normalized = toPosix(pattern).replace(/^\.\//, '');
    const wildcard = normalized.search(/[*?{]/);
    const prefix = wildcard === -1 ? normalized : normalized.slice(0, wildcard);
    const lastSlash = prefix.lastIndexOf('/');
    bases.add(lastSlash === -1 ? '' : normalizeDir(prefix.slice(0, lastSlash)));
  }
  return [...bases];
}

function withinProtectedSourceBase(relDir: string, bases: readonly string[]): boolean {
  return bases.some((base) => base === '' || relDir === base || relDir.startsWith(`${base}/`));
}

function walkSourceFiles(rootDir: string, sourceBases: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string, relPrefix: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relPrefix === '' ? entry.name : `${relPrefix}/${entry.name}`;
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        if (DEPENDENCY_DIR_NAMES.has(entry.name)) continue;
        if (
          relPrefix === '' &&
          TOP_LEVEL_SKIP_DIR_NAMES.has(entry.name) &&
          !sourceBases.some((base) => base === entry.name || base.startsWith(`${entry.name}/`))
        ) {
          continue;
        }
        if (OUTPUT_DIR_NAMES.has(entry.name)) {
          const atRoot = relPrefix === '';
          const protectedDir = atRoot ? sourceBases.includes(entry.name) : withinProtectedSourceBase(rel, sourceBases);
          if (!protectedDir) continue;
        }
        walk(full, rel);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) {
        out.push(full);
      }
    }
  };
  walk(rootDir, '');
  return out.sort();
}

/** Extract the accessed env name after `process.env`, when it is statically visible. */
function envNameAfterAccess(text: string, tokenEnd: number): string | null {
  const tail = text.slice(tokenEnd);
  const dot = /^\s*(?:\?\.|\.)\s*([A-Z][A-Z0-9_]*)\b/.exec(tail);
  if (dot?.[1]) return dot[1];
  const bracket = /^\s*\[\s*(['"])([A-Z][A-Z0-9_]*)\1\s*\]/.exec(tail);
  if (bracket?.[2]) return bracket[2];
  // `process["env"].NAME` / `process["env"]["NAME"]`: the token ends after `"env"`.
  const bracketObjectDot = /^\s*\]\s*(?:\?\.|\.)\s*([A-Z][A-Z0-9_]*)\b/.exec(tail);
  if (bracketObjectDot?.[1]) return bracketObjectDot[1];
  const bracketObjectIndex = /^\s*\]\s*\[\s*(['"])([A-Z][A-Z0-9_]*)\1\s*\]/.exec(tail);
  return bracketObjectIndex?.[2] ?? null;
}

function isEnvObjectAccess(token: SyntaxKind, rawValue: string, previousSignificant: readonly string[]): boolean {
  const sig = previousSignificant.map((text) => (text === '?.' ? '.' : text));
  if (token === SyntaxKind.Identifier && rawValue === 'env') {
    if (sig.length >= 2) {
      const owner = sig[sig.length - 2];
      const separator = sig[sig.length - 1];
      if ((owner === 'process' || owner === 'Bun') && separator === '.') return true;
    }
    if (sig.length >= 4) {
      const [a, b, c, d] = sig.slice(-4);
      if (a === 'import' && b === '.' && c === 'meta' && d === '.') return true;
    }
    return false;
  }
  if (token === SyntaxKind.StringLiteral && rawValue === 'env') {
    if (sig.length >= 2 && (sig[sig.length - 2] === 'process' || sig[sig.length - 2] === 'Bun') && sig[sig.length - 1] === '[') {
      return true;
    }
    if (sig.length >= 3) {
      const owner = sig[sig.length - 3];
      if ((owner === 'process' || owner === 'Bun') && sig[sig.length - 2] === '.' && sig[sig.length - 1] === '[') return true;
    }
    if (sig.length >= 4) {
      const [a, b, c, d] = sig.slice(-4);
      if (a === 'import' && b === '.' && c === 'meta' && d === '[') return true;
    }
    return false;
  }
  return false;
}

/**
 * Static token scan using TypeScript 7.1.2 `typescript/ast/scanner` (no app code execution,
 * no legacy `import * as ts from 'typescript'` compiler API). Extracts static specifiers from
 * import/export-from/dynamic import(), flags computed import(variable), server-only env reads,
 * and configured secret literals with 1-based line/column attribution.
 */
function parseSource(text: string, config: Readonly<VeloraConfig>): ParsedSource {
  const imports: ImportEdge[] = [];
  const envRefs: { envName: string | null; line: number }[] = [];
  const secretLines: number[] = [];
  const prefixes = config.boundary?.serverOnlyEnvPrefixes ?? ['VELORA_', 'SERVER_', 'DATABASE_'];
  const explicitEnvNames = config.boundary?.secretEnvNames ?? [];
  const forbiddenEnvNames = config.env?.forbidInClient ?? [];
  const secretLiterals = config.boundary?.secretValues ?? [];
  const isServerEnv = (name: string) =>
    forbiddenEnvNames.includes(name) ||
    explicitEnvNames.includes(name) ||
    prefixes.some((prefix) => name.startsWith(prefix));
  const lineStarts = computeLineStarts(text);
  const posToLine = (pos: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if ((lineStarts[mid] ?? 0) <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const posToColumn = (pos: number) => pos - (lineStarts[posToLine(pos) - 1] ?? 0) + 1;

  const scanner = createScanner(false);
  scanner.setText(text);
  let token = scanner.scan();
  let lastWasImportOrFrom = false;
  let lastWasImportKeyword = false;
  let braceDepth = 0;
  let expectTypeModifier = false;
  let expectNamedClause = false;
  let statementTypeOnly = false;
  let clauseDepth = -1;
  let clauseSpecifiers = 0;
  let clauseAllTypeOnly = true;
  let clauseExpectSpecifier = false;
  let clausePendingType = false;
  const isTrivia = (t: SyntaxKind) =>
    t === SyntaxKind.WhitespaceTrivia ||
    t === SyntaxKind.NewLineTrivia ||
    t === SyntaxKind.SingleLineCommentTrivia ||
    t === SyntaxKind.MultiLineCommentTrivia;
  const resetStatement = () => {
    expectTypeModifier = false;
    expectNamedClause = false;
    statementTypeOnly = false;
    clauseDepth = -1;
    clauseSpecifiers = 0;
    clauseAllTypeOnly = true;
    clauseExpectSpecifier = false;
    clausePendingType = false;
  };
  const finishPendingType = (token: SyntaxKind) => {
    // `type` is a modifier only when followed by a specifier name; otherwise it is a value binding.
    clauseSpecifiers += 1;
    if (token !== SyntaxKind.Identifier && token !== SyntaxKind.StringLiteral) clauseAllTypeOnly = false;
    clausePendingType = false;
    clauseExpectSpecifier = token === SyntaxKind.CommaToken;
  };

  let prevStart = -1;
  const previousSignificant: string[] = [];
  while (token !== SyntaxKind.EndOfFile && scanner.getTokenStart() !== prevStart) {
    prevStart = scanner.getTokenStart();
    const pos = scanner.getTokenStart();
    const value = scanner.getTokenValue();
    const prevBraceDepth = braceDepth;
    if (!isTrivia(token)) {
      if (isEnvObjectAccess(token, value, previousSignificant)) {
        const envName = envNameAfterAccess(text, scanner.getTokenEnd());
        // Named access keeps the existing server-only policy so client-exposed VITE_* /
        // NODE_ENV reads remain allowed. Bare/destructured/aliased access cannot be named
        // statically and is fail-closed.
        if (envName === null || isServerEnv(envName)) {
          envRefs.push({ envName, line: posToLine(pos) });
        }
      }
      previousSignificant.push(text.slice(pos, scanner.getTokenEnd()));
      if (previousSignificant.length > 5) previousSignificant.shift();
    }
    if (token === SyntaxKind.OpenBraceToken) braceDepth += 1;
    else if (token === SyntaxKind.CloseBraceToken) braceDepth = Math.max(0, braceDepth - 1);

    if (token === SyntaxKind.ImportKeyword || token === SyntaxKind.ExportKeyword) {
      lastWasImportKeyword = token === SyntaxKind.ImportKeyword;
      lastWasImportOrFrom = false;
      resetStatement();
      expectTypeModifier = braceDepth === 0;
      expectNamedClause = braceDepth === 0;
    } else if (token === SyntaxKind.OpenBraceToken && expectNamedClause && prevBraceDepth === 0) {
      expectTypeModifier = false;
      expectNamedClause = false;
      if (!statementTypeOnly) {
        clauseDepth = braceDepth;
        clauseSpecifiers = 0;
        clauseAllTypeOnly = true;
        clauseExpectSpecifier = true;
        clausePendingType = false;
      }
    } else if (token === SyntaxKind.CloseBraceToken && clauseDepth === prevBraceDepth) {
      if (clausePendingType) finishPendingType(token);
      clauseDepth = -1;
    } else if (token === SyntaxKind.FromKeyword) {
      lastWasImportOrFrom = true;
      lastWasImportKeyword = false;
      expectTypeModifier = false;
      expectNamedClause = false;
    } else if (token === SyntaxKind.StringLiteral && (lastWasImportOrFrom || lastWasImportKeyword)) {
      imports.push({
        target: value,
        line: posToLine(pos),
        column: posToColumn(pos),
        typeOnly: statementTypeOnly || (clauseSpecifiers > 0 && clauseAllTypeOnly),
      });
      lastWasImportOrFrom = false;
      lastWasImportKeyword = false;
      resetStatement();
    } else if (token === SyntaxKind.OpenParenToken && lastWasImportKeyword) {
      // `import(` with a non-literal first token is a computed dynamic specifier (fail-closed).
      const next = scanner.scan();
      if (next !== SyntaxKind.StringLiteral && next !== SyntaxKind.NoSubstitutionTemplateLiteral) {
        imports.push({ target: '<computed>', line: posToLine(pos), column: posToColumn(pos), typeOnly: false });
      } else {
        imports.push({ target: scanner.getTokenValue(), line: posToLine(pos), column: posToColumn(pos), typeOnly: false });
      }
      lastWasImportKeyword = false;
      lastWasImportOrFrom = false;
      resetStatement();
      token = scanner.scan();
      continue;
    } else if (!isTrivia(token)) {
      if (expectTypeModifier && token === SyntaxKind.TypeKeyword) statementTypeOnly = true;
      else expectNamedClause = false;
      expectTypeModifier = false;
      if (clauseDepth !== -1 && braceDepth === clauseDepth) {
        if (clausePendingType) {
          finishPendingType(token);
        } else if (token === SyntaxKind.CommaToken) {
          clauseExpectSpecifier = true;
        } else if (clauseExpectSpecifier) {
          if (token === SyntaxKind.TypeKeyword) {
            clausePendingType = true;
            clauseExpectSpecifier = false;
          } else {
            clauseSpecifiers += 1;
            clauseAllTypeOnly = false;
            clauseExpectSpecifier = false;
          }
        }
      }
      lastWasImportOrFrom = false;
      lastWasImportKeyword = false;
      if (token === SyntaxKind.SemicolonToken && braceDepth === 0) resetStatement();
    }

    if (token === SyntaxKind.StringLiteral) {
      for (const literal of secretLiterals) {
        if (literal.length > 0 && value.includes(literal)) secretLines.push(posToLine(pos));
      }
    }
    token = scanner.scan();
  }

  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    for (const literal of secretLiterals) {
      if (literal.length > 0 && line.includes(literal)) secretLines.push(i + 1);
    }
  }

  return {
    imports: dedupeImports(imports),
    envRefs: dedupeEnvRefs(envRefs),
    secretLines: [...new Set(secretLines)].sort((a, b) => a - b),
  };
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 13) {
      if (text.charCodeAt(i + 1) === 10) i += 1;
      starts.push(i + 1);
    } else if (code === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function dedupeImports(imports: readonly ImportEdge[]): ImportEdge[] {
  const seen = new Set<string>();
  return imports.filter((edge) => {
    const key = `${edge.target}:${edge.line}:${edge.typeOnly ? 'type' : 'value'}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dedupeEnvRefs(
  refs: readonly { envName: string | null; line: number }[],
): { envName: string | null; line: number }[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = `${ref.envName ?? ''}:${ref.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Strip JSONC comments without treating `/*` or `//` inside quoted strings as comments. */
function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i += 1;
      if (i < text.length) out += text[i];
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

/** Remove JSONC trailing commas without altering commas inside quoted strings. */
function stripJsonTrailingCommas(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next] ?? '')) next += 1;
      const after = text[next];
      if (after === '}' || after === ']') continue;
    }
    out += ch;
  }
  return out;
}

/** Load tsconfig path aliases strictly; malformed mappings surface as VELORA_CONFIG_INVALID. */
export function loadTsconfigAliases(rootDir: string, tsconfigPath?: string): Record<string, string> {
  const file = tsconfigPath === undefined ? resolve(rootDir, 'tsconfig.json') : (isAbsolute(tsconfigPath) ? tsconfigPath : resolve(rootDir, tsconfigPath));
  if (!existsSync(file)) return {};
  const malformedPaths = () =>
    new VeloraConfigError(
      'Invalid configuration: tsconfig compilerOptions.paths contains an unsupported mapping.',
      MALFORMED_TSCONFIG_PATHS_HINT,
    );
  const validateWildcard = (value: string): void => {
    const stars = value.split('*').length - 1;
    if (stars > 1 || (stars === 1 && !value.endsWith('/*'))) throw malformedPaths();
  };

  let parsed: unknown;
  try {
    const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    // Valid JSON first: path/glob values such as "@fixture/*" legitimately contain "/*".
    // Fall back to string-aware JSONC comment + trailing-comma stripping for annotated tsconfig files.
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = JSON.parse(stripJsonTrailingCommas(stripJsonComments(raw)));
    }
  } catch {
    throw new VeloraConfigError(
      'Invalid configuration: tsconfig is not valid JSON.',
      'Fix tsconfig syntax so compilerOptions.paths can be parsed safely.',
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new VeloraConfigError('Invalid configuration: tsconfig must contain a JSON object.', MALFORMED_TSCONFIG_PATHS_HINT);
  }
  const compilerOptions = (parsed as { compilerOptions?: unknown }).compilerOptions;
  if (compilerOptions === undefined) return {};
  if (typeof compilerOptions !== 'object' || compilerOptions === null || Array.isArray(compilerOptions)) {
    throw new VeloraConfigError('Invalid configuration: tsconfig compilerOptions must be an object.', MALFORMED_TSCONFIG_PATHS_HINT);
  }
  const { baseUrl, paths } = compilerOptions as { baseUrl?: unknown; paths?: unknown };
  if (baseUrl !== undefined && (typeof baseUrl !== 'string' || baseUrl.trim().length === 0)) {
    throw new VeloraConfigError('Invalid configuration: tsconfig compilerOptions.baseUrl must be a non-empty string.', MALFORMED_TSCONFIG_PATHS_HINT);
  }
  if (paths === undefined) return {};
  if (typeof paths !== 'object' || paths === null || Array.isArray(paths)) {
    throw malformedPaths();
  }

  const baseDir = resolve(file, '..', typeof baseUrl === 'string' ? baseUrl : '.');
  const out: Record<string, string> = {};
  for (const [pattern, targets] of Object.entries(paths as Record<string, unknown>)) {
    if (pattern.trim().length === 0) throw malformedPaths();
    validateWildcard(pattern);
    if (!Array.isArray(targets) || targets.length === 0) throw malformedPaths();
    const first = targets[0];
    if (typeof first !== 'string' || first.trim().length === 0) throw malformedPaths();
    validateWildcard(first);
    if (pattern.includes('*') !== first.includes('*')) throw malformedPaths();
    const cleanPattern = pattern.replace(/\/\*$/, '');
    const cleanTarget = first.replace(/\/\*$/, '');
    out[cleanPattern] = toPosix(relative(rootDir, resolve(baseDir, cleanTarget)));
  }
  return out;
}

function resolveAlias(
  specifier: string,
  config: Readonly<VeloraConfig>,
  extraAliases: Record<string, string>,
): string | null {
  const aliases = { ...extraAliases, ...(config.boundary?.aliases ?? {}) };
  for (const alias of Object.keys(aliases).sort((a, b) => b.length - a.length)) {
    const target = aliases[alias];
    if (target === undefined) continue;
    if (specifier === alias || specifier.startsWith(`${alias}/`)) {
      const suffix = specifier.slice(alias.length).replace(/^\//, '');
      return resolve(config.rootDir, target, suffix);
    }
  }
  return null;
}

function isDirectory(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function resolveCandidate(base: string): string {
  const candidates = [
    `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}.mts`, `${base}.cts`,
    base,
    resolve(base, 'index.ts'), resolve(base, 'index.tsx'), resolve(base, 'index.js'), resolve(base, 'index.jsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && !isDirectory(candidate)) return candidate;
  }
  // Zone classification only needs the syntactic target path when the imported module isn't scanned.
  return SOURCE_EXTENSIONS.has(extname(base)) ? base : `${base}.ts`;
}

function resolveImport(
  fromFile: string,
  specifier: string,
  config: Readonly<VeloraConfig>,
  extraAliases: Record<string, string>,
  dirs: ZoneDirs,
  typeOnly = false,
): ResolvedImport {
  if (specifier === '<computed>') return { kind: 'computed' };

  // Package specifiers are classified before tsconfig/path aliases: a client-safe
  // subpath export (e.g. @doct-velora/renderer-react/router) must never be blocked
  // because its parent package is aliased into a server-side/workspace SSR entry,
  // and the SSR entry itself must never be allowed from app/.
  if (specifier.startsWith('@doct-velora/') || specifier === 'doct-velora') {
    if (specifier === CORE_SERVER_ENTRY) {
      return typeOnly ? { kind: 'ignored' } : { kind: 'server-only', label: specifier };
    }
    return CLIENT_SAFE_WORKSPACE_ENTRIES.has(specifier)
      ? { kind: 'ignored' }
      : { kind: 'server-only', label: specifier };
  }

  const aliased = resolveAlias(specifier, config, extraAliases);
  if (aliased !== null) {
    const target = resolveCandidate(aliased);
    const outsideServer = isOutsideRootServerZone(aliased, config, dirs);
    if (isCoreWorkspaceEntry(target)) {
      return typeOnly ? { kind: 'ignored' } : { kind: 'server-only', label: specifier };
    }
    if (relativeInsideRoot(config.rootDir, aliased) !== null || outsideServer) {
      return isClientSafeWorkspaceEntry(target)
        ? { kind: 'ignored' }
        : { kind: 'path', target, ...(outsideServer ? { serverZone: true } : {}) };
    }
    // Genuinely external aliases (e.g. node_modules or vendor tooling) stay ignored.
    return { kind: 'ignored' };
  }

  if (!specifier.startsWith('.') && !specifier.startsWith('/')) return { kind: 'ignored' };
  return { kind: 'path', target: resolveCandidate(isAbsolute(specifier) ? specifier : resolve(fromFile, '..', specifier)) };
}

function isInsideDir(file: string, dir: string): boolean {
  const rel = relative(dir, file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function isOutsideRootServerZone(target: string, config: Readonly<VeloraConfig>, dirs: ZoneDirs): boolean {
  if (relativeInsideRoot(config.rootDir, target) !== null) return false;
  const parts = toPosix(relative(config.rootDir, target)).split('/');
  if (parts.includes('node_modules')) return false;
  const firstOutside = parts.findIndex((part) => part !== '..' && part !== '.');
  if (firstOutside === -1) return false;

  // Configured serverDir may live in an ancestor of rootDir (sibling/monorepo layouts).
  let ancestor = config.rootDir;
  for (let level = 0; level < firstOutside; level += 1) {
    if (isInsideDir(target, resolve(ancestor, dirs.server))) return true;
    ancestor = resolve(ancestor, '..');
  }
  if (isInsideDir(target, resolve(ancestor, dirs.server))) return true;

  // Recognized server zone by directory name. Do not drop the final segment: an alias
  // to the server directory itself resolves to `<server>/index.ts` and is still a
  // server zone, not an external path.
  const serverBase = dirs.uniqueBases.get('server');
  return serverBase !== undefined && parts.slice(firstOutside).includes(serverBase);
}

function isServerTarget(target: string, config: Readonly<VeloraConfig>, dirs: ZoneDirs): boolean {
  return zoneOf(target, config.rootDir, dirs) === 'server' || isOutsideRootServerZone(target, config, dirs);
}

function zoneOf(file: string, rootDir: string, dirs: ZoneDirs): Zone {
  const rel = relativeInsideRoot(rootDir, file);
  if (rel !== null) {
    if (matchesDir(rel, dirs.app)) return 'app';
    if (matchesDir(rel, dirs.server)) return 'server';
    if (matchesDir(rel, dirs.shared)) return 'shared';
  }
  const parts = (rel ?? toPosix(file)).split('/');
  // Isolated fixtures: tests/fixtures/.../<zone>/... — anchor on segment right after `fixtures`.
  const fixturesIndex = parts.indexOf('fixtures');
  if (fixturesIndex !== -1) {
    for (const part of parts.slice(fixturesIndex + 1)) {
      const zone = dirs.uniqueBases.get(part) ?? 'other';
      if (zone !== 'other') return zone;
    }
  }
  // Standalone fixture roots: <tmp>/<zone>/...
  for (const part of parts) {
    const zone = dirs.uniqueBases.get(part) ?? 'other';
    if (zone !== 'other') return zone;
  }
  return 'other';
}

function rel(file: string, rootDir: string): string {
  return relativeInsideRoot(rootDir, file) ?? toPosix(file);
}

const BOUNDARY_HINT = 'Move shared contracts or serializable types into shared/ and import from there, or move server-only logic into a loader in server/.';
const SECRET_HINT = 'Remove the server-only env reference from app/ and pass only serializable loader data to the client.';

interface ParseCacheEntry {
  readonly mtimeMs: number;
  readonly size: number;
  readonly parsed: ParsedSource;
}

const PARSE_CACHE_MAX_ENTRIES = 4096;
const parseCache = new Map<string, ParseCacheEntry>();

/** Signature of the only config fields read by `parseSource`; invalidates cached summaries on change. */
function parseConfigSignature(config: Readonly<VeloraConfig>): string {
  return JSON.stringify({
    serverOnlyEnvPrefixes: config.boundary?.serverOnlyEnvPrefixes ?? ['VELORA_', 'SERVER_', 'DATABASE_'],
    secretEnvNames: config.boundary?.secretEnvNames ?? [],
    secretValues: config.boundary?.secretValues ?? [],
    forbidInClient: config.env?.forbidInClient ?? [],
  });
}

/** Read and parse a source file, reusing the cached AST summary when mtime/size and config match. */
function cachedParseSource(
  file: string,
  config: Readonly<VeloraConfig>,
  configSignature: string,
): ParsedSource | null {
  let info;
  try {
    info = statSync(file);
  } catch {
    return null;
  }
  if (!info.isFile()) return null;
  const cacheKey = `${configSignature}\u0000${file}`;
  const hit = parseCache.get(cacheKey);
  if (hit !== undefined && hit.mtimeMs === info.mtimeMs && hit.size === info.size) {
    return hit.parsed;
  }
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const parsed = parseSource(text, config);
  if (parseCache.size >= PARSE_CACHE_MAX_ENTRIES) {
    const oldest = parseCache.keys().next().value;
    if (oldest !== undefined) parseCache.delete(oldest);
  }
  parseCache.set(cacheKey, { mtimeMs: info.mtimeMs, size: info.size, parsed });
  return parsed;
}

/** Static boundary + secret isolation guard used by `check` and `build` (FR-010, FR-011). */
export async function scanBoundary(options: BoundaryScanOptions): Promise<BoundaryScanResult> {
  const { config } = options;
  const boundaryPolicy: BoundaryConfig = {
    forbidden: IMMUTABLE_BOUNDARY_POLICY.forbidden,
    allowed: IMMUTABLE_BOUNDARY_POLICY.allowed,
    ...Object.fromEntries(Object.entries(config.boundary ?? {}).filter(([, value]) => value !== undefined)),
  };
  const configWithBoundary = { ...config, boundary: boundaryPolicy };
  const tsconfigAliases = loadTsconfigAliases(config.rootDir, options.tsconfigPath);
  const dirs = zoneDirs(config);
  const sourceBases = protectedSourceBases(configWithBoundary);

  const defaultFiles = walkSourceFiles(config.rootDir, sourceBases).filter(
    (file) => !toPosix(relative(config.rootDir, file)).split('/').includes('fixtures'),
  );
  const sourceFiles = (options.files ?? defaultFiles)
    .map((file) => (isAbsolute(file) ? file : resolve(config.rootDir, file)));
  const artifactFiles = (options.artifacts ?? [])
    .map((file) => (isAbsolute(file) ? file : resolve(config.rootDir, file)));

  const configSignature = parseConfigSignature(configWithBoundary);
  const parsed = new Map<string, ParsedSource>();
  const scannedFiles = new Set<string>();
  for (const file of sourceFiles) {
    if (!existsSync(file) || !SOURCE_EXTENSIONS.has(extname(file))) continue;
    const info = cachedParseSource(file, configWithBoundary, configSignature);
    if (info === null) continue;
    parsed.set(file, info);
    scannedFiles.add(file);
  }

  // Transitive imports inside root are parsed on demand even when their directory was
  // excluded from default discovery (e.g. app -> tests/helper -> server/ or
  // app -> build/generated-helper -> server/), fail-closed. Only dependency/VCS trees are
  // never parsed as source.
  const infoForScannedFile = (file: string): ParsedSource | null => {
    const existing = parsed.get(file);
    if (existing !== undefined) return existing;
    const relPath = relativeInsideRoot(config.rootDir, file);
    if (relPath === null || hasDependencySegment(relPath)) return null;
    const info = cachedParseSource(file, configWithBoundary, configSignature);
    if (info !== null) scannedFiles.add(file);
    return info;
  };

  const boundaryDiagnostics: BoundaryDiagnostic[] = [];
  const secretLeakDiagnostics: SecretLeakDiagnostic[] = [];

  const boundaryDiagnosticFor = (origin: string, edge: ImportEdge): BoundaryDiagnostic | null => {
    const resolved = resolveImport(origin, edge.target, configWithBoundary, tsconfigAliases, dirs, edge.typeOnly);
    const originRel = rel(origin, config.rootDir);
    const column = edge.column === undefined ? {} : { column: edge.column };

    if (resolved.kind === 'computed' || resolved.kind === 'server-only') {
      return {
        code: 'VELORA_BOUNDARY_VIOLATION',
        severity: 'error',
        file: originRel,
        line: edge.line,
        message: resolved.kind === 'computed'
          ? 'Fail-closed: computed dynamic import in app/ cannot be statically verified.'
          : 'Forbidden import from app/ into server/ (direct).',
        hint: BOUNDARY_HINT,
        importChain: [originRel, resolved.kind === 'computed' ? '<computed>' : resolved.label],
        ...column,
      };
    }
    if (resolved.kind === 'ignored') return null;

    const directTarget = rel(resolved.target, config.rootDir);
    if (resolved.kind === 'path' && (resolved.serverZone === true || isServerTarget(resolved.target, configWithBoundary, dirs))) {
      return {
        code: 'VELORA_BOUNDARY_VIOLATION',
        severity: 'error',
        file: originRel,
        line: edge.line,
        message: 'Forbidden import from app/ into server/ (direct).',
        hint: BOUNDARY_HINT,
        importChain: [originRel, directTarget],
        ...column,
      };
    }
    const visited = new Set<string>([origin]);
    const dfs = (current: string, chain: readonly string[]): string[] | null => {
      if (visited.has(current)) return null;
      visited.add(current);
      const currentInfo = infoForScannedFile(current);
      if (currentInfo === null) return null;
      for (const nextEdge of currentInfo.imports) {
        const next = resolveImport(current, nextEdge.target, configWithBoundary, tsconfigAliases, dirs, nextEdge.typeOnly);
        if (next.kind === 'computed' || next.kind === 'server-only') {
          return [...chain, next.kind === 'computed' ? '<computed>' : next.label];
        }
        if (next.kind !== 'path') continue;
        const nextRel = rel(next.target, config.rootDir);
        if (next.serverZone === true || isServerTarget(next.target, configWithBoundary, dirs)) {
          return [...chain, nextRel];
        }
        const found = dfs(next.target, [...chain, nextRel]);
        if (found !== null) return found;
      }
      return null;
    };
    const chain = dfs(resolved.target, [originRel, directTarget]);
    if (chain === null) return null;
    return {
      code: 'VELORA_BOUNDARY_VIOLATION',
      severity: 'error',
      file: originRel,
      line: edge.line,
      message: 'Forbidden import from app/ into server/ (transitive).',
      hint: BOUNDARY_HINT,
      importChain: chain,
      ...column,
    };
  };

  for (const [origin, info] of parsed) {
    if (zoneOf(origin, config.rootDir, dirs) !== 'app') continue;
    for (const edge of info.imports) {
      const diagnostic = boundaryDiagnosticFor(origin, edge);
      if (diagnostic !== null) boundaryDiagnostics.push(diagnostic);
    }
  }

  for (const [file, info] of parsed) {
    if (zoneOf(file, config.rootDir, dirs) !== 'app') continue;
    const fileRel = rel(file, config.rootDir);
    for (const ref of info.envRefs) {
      secretLeakDiagnostics.push({
        code: 'VELORA_SECRET_LEAK',
        severity: 'error',
        file: fileRel,
        line: ref.line,
        message: ref.envName === null
          ? 'Server-only environment access in app/ source (fail-closed).'
          : `Server-only environment reference "${ref.envName}" in app/ source.`,
        hint: SECRET_HINT,
        source: 'ast',
        envName: ref.envName,
      });
    }
    for (const line of info.secretLines) {
      secretLeakDiagnostics.push({
        code: 'VELORA_SECRET_LEAK',
        severity: 'error',
        file: fileRel,
        line,
        message: 'Configured secret value detected in app/ source.',
        hint: SECRET_HINT,
        source: 'ast',
        envName: null,
      });
    }
  }

  const secretLiterals = boundaryPolicy.secretValues ?? [];
  const serverEnvPrefixes = boundaryPolicy.serverOnlyEnvPrefixes ?? ['VELORA_', 'SERVER_', 'DATABASE_'];
  const forbiddenEnvNames = new Set(config.env?.forbidInClient ?? []);
  for (const artifact of artifactFiles) {
    if (!existsSync(artifact) || isDirectory(artifact)) continue;
    const text = readFileSync(artifact, 'utf8');
    const source: 'bundle' | 'ssr-html' = artifact.endsWith('.html') ? 'ssr-html' : 'bundle';
    const fileRel = rel(artifact, config.rootDir);
    let found = false;
    for (const literal of secretLiterals) {
      if (literal.length > 0 && text.includes(literal)) {
        secretLeakDiagnostics.push({
          code: 'VELORA_SECRET_LEAK',
          severity: 'error',
          file: fileRel,
          line: null,
          message: 'Configured secret value detected in client artifact.',
          hint: SECRET_HINT,
          source,
          envName: null,
        });
        found = true;
      }
    }
    const detectedEnvNames = new Set<string>();
    for (const match of text.matchAll(/\b([A-Z][A-Z0-9_]*)\b/g)) {
      const envName = match[1];
      if (envName && (forbiddenEnvNames.has(envName) || serverEnvPrefixes.some((p) => envName.startsWith(p)))) {
        detectedEnvNames.add(envName);
      }
    }
    for (const envName of [...detectedEnvNames].sort()) {
      secretLeakDiagnostics.push({
        code: 'VELORA_SECRET_LEAK',
        severity: 'error',
        file: fileRel,
        line: null,
        message: `Server-only env marker "${envName}" detected in client artifact.`,
        hint: SECRET_HINT,
        source,
        envName,
      });
      found = true;
    }
    if (!found && /server\/services\/|server\/realtime\/|\n\s+at [A-Za-z0-9_./-]+:\d+:\d+/.test(text)) {
      secretLeakDiagnostics.push({
        code: 'VELORA_SECRET_LEAK',
        severity: 'error',
        file: fileRel,
        line: null,
        message: 'Server-only module marker or stack trace detected in client artifact.',
        hint: SECRET_HINT,
        source,
        envName: null,
      });
    }
  }

  const dedupeBoundary = new Map<string, BoundaryDiagnostic>();
  for (const d of boundaryDiagnostics) dedupeBoundary.set(`${d.code}|${d.file}|${d.line}|${d.message}`, d);
  const dedupeSecrets = new Map<string, SecretLeakDiagnostic>();
  for (const d of secretLeakDiagnostics) dedupeSecrets.set(`${d.code}|${d.source}|${d.file}|${d.line}|${d.envName ?? ''}|${d.message}`, d);
  const sortedBoundary = [...dedupeBoundary.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const sortedSecrets = [...dedupeSecrets.values()].sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

  return {
    boundaryDiagnostics: sortedBoundary,
    secretLeakDiagnostics: sortedSecrets,
    filesScanned: scannedFiles.size + artifactFiles.length,
    ok: sortedBoundary.length === 0 && sortedSecrets.length === 0,
  };
}
