import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { SyntaxKind } from 'typescript/ast';
import { createScanner } from 'typescript/ast/scanner';
import type { VeloraConfig, BoundaryConfig } from './config.ts';
import { IMMUTABLE_BOUNDARY_POLICY } from './config.ts';
import type { BoundaryDiagnostic, SecretLeakDiagnostic } from './errors.ts';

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
}

interface ParsedSource {
  readonly imports: readonly ImportEdge[];
  readonly envRefs: readonly { readonly envName: string; readonly line: number }[];
  readonly secretLines: readonly number[];
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']);

function walkSourceFiles(rootDir: string): string[] {
  const out: string[] = [];
  const skip = new Set(['node_modules', 'dist', '.git', '.vite', 'tests/fixtures', 'spikes']);
  const walk = (dir: string, relPrefix: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relPrefix === '' ? entry.name : `${relPrefix}/${entry.name}`;
      if (skip.has(rel) || rel.startsWith('tests/fixtures')) continue;
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) out.push(full);
    }
  };
  walk(rootDir, '');
  return out.sort();
}

/**
 * Static token scan using TypeScript 7.1.2 `typescript/ast/scanner` (no app code execution,
 * no legacy `import * as ts from 'typescript'` compiler API). Extracts static specifiers from
 * import/export-from/dynamic import(), flags computed import(variable), server-only env reads,
 * and configured secret literals with 1-based line/column attribution.
 */
function parseSource(text: string, config: Readonly<VeloraConfig>): ParsedSource {
  const imports: ImportEdge[] = [];
  const envRefs: { envName: string; line: number }[] = [];
  const secretLines: number[] = [];
  const prefixes = config.boundary?.serverOnlyEnvPrefixes ?? ['VELORA_', 'SERVER_', 'DATABASE_'];
  const explicitEnvNames = config.boundary?.secretEnvNames ?? [];
  const secretLiterals = config.boundary?.secretValues ?? [];
  const isServerEnv = (name: string) =>
    explicitEnvNames.includes(name) || prefixes.some((prefix) => name.startsWith(prefix));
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

  let prevStart = -1;
  while (token !== SyntaxKind.EndOfFile && scanner.getTokenStart() !== prevStart) {
    prevStart = scanner.getTokenStart();
    const pos = scanner.getTokenStart();
    const value = scanner.getTokenValue();

    if (token === SyntaxKind.ImportKeyword) {
      lastWasImportKeyword = true;
      lastWasImportOrFrom = false;
    } else if (token === SyntaxKind.FromKeyword) {
      lastWasImportOrFrom = true;
      lastWasImportKeyword = false;
    } else if (token === SyntaxKind.StringLiteral && (lastWasImportOrFrom || lastWasImportKeyword)) {
      imports.push({ target: value, line: posToLine(pos), column: posToColumn(pos) });
      lastWasImportOrFrom = false;
      lastWasImportKeyword = false;
    } else if (token === SyntaxKind.OpenParenToken && lastWasImportKeyword) {
      // `import(` with a non-literal first token is a computed dynamic specifier (fail-closed).
      const next = scanner.scan();
      if (next !== SyntaxKind.StringLiteral && next !== SyntaxKind.NoSubstitutionTemplateLiteral) {
        imports.push({ target: '<computed>', line: posToLine(pos), column: posToColumn(pos) });
      } else {
        imports.push({ target: scanner.getTokenValue(), line: posToLine(pos), column: posToColumn(pos) });
      }
      lastWasImportKeyword = false;
      token = scanner.scan();
      continue;
    } else if (!(token === SyntaxKind.WhitespaceTrivia || token === SyntaxKind.NewLineTrivia || token === SyntaxKind.SingleLineCommentTrivia || token === SyntaxKind.MultiLineCommentTrivia)) {
      lastWasImportOrFrom = false;
      lastWasImportKeyword = false;
    }

    if (token === SyntaxKind.StringLiteral) {
      for (const literal of secretLiterals) {
        if (literal.length > 0 && value.includes(literal)) secretLines.push(posToLine(pos));
      }
    }
    token = scanner.scan();
  }

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    for (const match of line.matchAll(/(?:process\.env|Bun\.env|import\.meta\.env)(?:\.([A-Z][A-Z0-9_]*)|\[['"]([A-Z][A-Z0-9_]*)['"]\])/g)) {
      const name = match[1] ?? match[2];
      if (name && isServerEnv(name)) envRefs.push({ envName: name, line: i + 1 });
    }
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
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function dedupeImports(imports: readonly ImportEdge[]): ImportEdge[] {
  const seen = new Set<string>();
  return imports.filter((edge) => {
    const key = `${edge.target}:${edge.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dedupeEnvRefs(refs: readonly { envName: string; line: number }[]): { envName: string; line: number }[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = `${ref.envName}:${ref.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function loadTsconfigAliases(rootDir: string, tsconfigPath?: string): Record<string, string> {
  const file = tsconfigPath === undefined ? resolve(rootDir, 'tsconfig.json') : (isAbsolute(tsconfigPath) ? tsconfigPath : resolve(rootDir, tsconfigPath));
  if (!existsSync(file)) return {};
  try {
    const raw = readFileSync(file, 'utf8');
    // Strip single-line and block comments for basic JSONC tsconfig support without executing code.
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const parsed = JSON.parse(stripped) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } };
    const baseDir = resolve(file, '..', parsed.compilerOptions?.baseUrl ?? '.');
    const out: Record<string, string> = {};
    for (const [pattern, targets] of Object.entries(parsed.compilerOptions?.paths ?? {})) {
      const first = targets[0];
      if (typeof first !== 'string') continue;
      const cleanPattern = pattern.replace(/\/\*$/, '');
      const cleanTarget = first.replace(/\/\*$/, '');
      out[cleanPattern] = relative(rootDir, resolve(baseDir, cleanTarget));
    }
    return out;
  } catch {
    return {};
  }
}

function resolveAlias(specifier: string, config: Readonly<VeloraConfig>, extraAliases: Record<string, string>): string {
  const aliases = { ...extraAliases, ...(config.boundary?.aliases ?? {}) };
  for (const [alias, target] of Object.entries(aliases)) {
    if (specifier === alias || specifier.startsWith(`${alias}/`)) {
      const suffix = specifier.slice(alias.length).replace(/^\//, '');
      return resolve(config.rootDir, target, suffix);
    }
  }
  return specifier;
}

function isDirectory(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function resolveCandidate(base: string): string | null {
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
): string | null {
  if (specifier === '<computed>') return '<computed>';
  if (specifier.startsWith('@doct-velora/')) return null;
  if (!specifier.startsWith('.') && !specifier.startsWith('/')) {
    const aliased = resolveAlias(specifier, config, extraAliases);
    return aliased === specifier ? null : resolveCandidate(aliased);
  }
  return resolveCandidate(isAbsolute(specifier) ? specifier : resolve(fromFile, '..', specifier));
}

function zoneOf(file: string, rootDir: string): 'app' | 'server' | 'shared' | 'other' {
  const parts = (isAbsolute(file) ? relative(rootDir, file) : file).split('/');
  const first = parts[0];
  if (first === 'app' || first === 'server' || first === 'shared') return first;
  // Isolated fixtures: tests/fixtures/.../<zone>/... — anchor on segment right after `fixtures`.
  const fixturesIndex = parts.indexOf('fixtures');
  if (fixturesIndex !== -1) {
    const candidate = parts.slice(fixturesIndex + 1).find((part) => part === 'app' || part === 'server' || part === 'shared');
    if (candidate === 'app' || candidate === 'server' || candidate === 'shared') return candidate;
  }
  // Standalone fixture roots: <tmp>/<zone>/...
  const zone = parts.find((part) => part === 'app' || part === 'server' || part === 'shared');
  return zone === 'app' || zone === 'server' || zone === 'shared' ? zone : 'other';
}

function rel(file: string, rootDir: string): string {
  return isAbsolute(file) ? relative(rootDir, file) : file;
}

const BOUNDARY_HINT = 'Move shared contracts or serializable types into shared/ and import from there, or move server-only logic into a loader in server/.';
const SECRET_HINT = 'Remove the server-only env reference from app/ and pass only serializable loader data to the client.';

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

  const defaultFiles = walkSourceFiles(config.rootDir).filter(
    (file) => !relative(config.rootDir, file).split('/').includes('fixtures'),
  );
  const sourceFiles = (options.files ?? defaultFiles)
    .map((file) => (isAbsolute(file) ? file : resolve(config.rootDir, file)));
  const artifactFiles = (options.artifacts ?? [])
    .map((file) => (isAbsolute(file) ? file : resolve(config.rootDir, file)));

  const parsed = new Map<string, ParsedSource>();
  for (const file of sourceFiles) {
    if (!existsSync(file) || !SOURCE_EXTENSIONS.has(extname(file))) continue;
    parsed.set(file, parseSource(readFileSync(file, 'utf8'), configWithBoundary));
  }

  const boundaryDiagnostics: BoundaryDiagnostic[] = [];
  const secretLeakDiagnostics: SecretLeakDiagnostic[] = [];

  for (const [origin, info] of parsed) {
    if (zoneOf(origin, config.rootDir) !== 'app') continue;
    const visited = new Set<string>();
    const dfs = (current: string, chain: string[], originEdge: ImportEdge) => {
      if (visited.has(current)) return;
      visited.add(current);
      for (const edge of parsed.get(current)?.imports ?? []) {
        const resolved = resolveImport(current, edge.target, configWithBoundary, tsconfigAliases);
        if (resolved === null) continue;
        const nextChain = [...chain, resolved];
        if (resolved === '<computed>' || zoneOf(resolved, config.rootDir) === 'server') {
          boundaryDiagnostics.push({
            code: 'VELORA_BOUNDARY_VIOLATION',
            severity: 'error',
            file: rel(origin, config.rootDir),
            line: originEdge.line,
            message: resolved === '<computed>'
              ? 'Fail-closed: computed dynamic import in app/ cannot be statically verified.'
              : `Forbidden import from app/ into server/ (${chain.length === 1 ? 'direct' : 'transitive'}).`,
            hint: BOUNDARY_HINT,
            importChain: nextChain.map((c) => rel(c, config.rootDir)),
            ...(originEdge.column === undefined ? {} : { column: originEdge.column }),
          });
        } else if (parsed.has(resolved)) {
          dfs(resolved, nextChain, originEdge);
        }
      }
    };
    for (const edge of info.imports) {
      const resolved = resolveImport(origin, edge.target, configWithBoundary, tsconfigAliases);
      if (resolved === '<computed>' || (resolved !== null && zoneOf(resolved, config.rootDir) === 'server')) {
        boundaryDiagnostics.push({
          code: 'VELORA_BOUNDARY_VIOLATION',
          severity: 'error',
          file: rel(origin, config.rootDir),
          line: edge.line,
          message: resolved === '<computed>'
            ? 'Fail-closed: computed dynamic import in app/ cannot be statically verified.'
            : 'Forbidden import from app/ into server/ (direct).',
          hint: BOUNDARY_HINT,
          importChain: resolved === '<computed>'
            ? [rel(origin, config.rootDir), '<computed>']
            : [rel(origin, config.rootDir), rel(resolved, config.rootDir)],
          ...(edge.column === undefined ? {} : { column: edge.column }),
        });
      } else if (resolved !== null && parsed.has(resolved)) {
        dfs(resolved, [origin, resolved], edge);
      }
    }
  }

  for (const [file, info] of parsed) {
    if (zoneOf(file, config.rootDir) !== 'app') continue;
    const fileRel = rel(file, config.rootDir);
    for (const ref of info.envRefs) {
      secretLeakDiagnostics.push({
        code: 'VELORA_SECRET_LEAK',
        severity: 'error',
        file: fileRel,
        line: ref.line,
        message: `Server-only environment reference "${ref.envName}" in app/ source.`,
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
    for (const match of text.matchAll(/\b(VELORA_[A-Z0-9_]*|SERVER_[A-Z0-9_]*|DATABASE_[A-Z0-9_]*)\b/g)) {
      const envName = match[1];
      if (envName && serverEnvPrefixes.some((p) => envName.startsWith(p))) {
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
    filesScanned: parsed.size + artifactFiles.length,
    ok: sortedBoundary.length === 0 && sortedSecrets.length === 0,
  };
}
