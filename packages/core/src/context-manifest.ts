import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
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

function classifyRole(relPath: string): ContextRole {
  const norm = toPosix(relPath);
  if (norm === 'velora.config.ts' || norm === 'package.json' || norm.endsWith('.config.ts')) return 'config';
  if (norm.startsWith('app/routes/') || norm.includes('/app/routes/')) return 'route';
  if (norm.startsWith('server/') || norm.includes('/server/')) return 'server';
  if (norm.startsWith('shared/') || norm.includes('/shared/')) return 'shared';
  if (norm.startsWith('app/') || norm.includes('/app/')) return 'app';
  return 'entry';
}

function isClientLike(relPath: string): boolean {
  const norm = toPosix(relPath);
  return norm.startsWith('app/') || norm.includes('/app/');
}

function isServerOnly(relPath: string): boolean {
  const norm = toPosix(relPath);
  return norm.startsWith('server/') || norm.includes('/server/');
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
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

function resolveImportPath(fromAbs: string, specifier: string, rootDir: string): string | null {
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
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return toPosix(rel);
      }
    } catch {
      // ignore unreadable candidates
    }
  }
  return null;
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
      if (EXCLUDED_DIRS.has(entry.name) || isSecretOrEnvFile(entry.name) || EXCLUDED_FILES.has(entry.name)) {
        excludedCount += 1;
        continue;
      }
      const full = resolve(dir, entry.name);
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

function makeInvalidManifest(
  scope: string | null,
  message: string,
  hint: string,
  durationMs: number,
): ContextManifest {
  const diagnostics: GenericDiagnostic[] = [
    {
      code: 'VELORA_CONTEXT_SCOPE_INVALID',
      severity: 'error',
      file: scope,
      line: null,
      message,
      hint,
    },
  ];
  const boundaryRules = [...IMMUTABLE_BOUNDARY_POLICY.forbidden].sort((a, b) => a.localeCompare(b));
  const relevantDiagnosticCodes: VeloraErrorCode[] = ['VELORA_CONTEXT_SCOPE_INVALID'];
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

/**
 * Build a deterministic, cycle-safe scoped context manifest for coding agents.
 * Strictly excludes .env/secret files, lockfiles, and build outputs; rejects path traversal.
 */
export function buildContextManifest(options: BuildContextManifestOptions): ContextManifest {
  const started = performance.now();
  const rootDir = resolve(options.rootDir);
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
    const baseName = relScope.split(/[/\\]/).pop() ?? '';
    if (isSecretOrEnvFile(baseName)) {
      return makeInvalidManifest(
        toPosix(relScope),
        'Secret or .env files cannot be included in a context manifest.',
        'Scope context to source files under app/, shared/, or server/ contracts.',
        performance.now() - started,
      );
    }
    if (!existsSync(absScope) || !statSync(absScope).isFile()) {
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
      queue.push({ rel, reason: classifyRole(rel) === 'config' ? 'config' : 'entry' });
    }
  }

  const entriesMap = new Map<string, ContextManifestEntry>();
  const boundaryFlags: ContextBoundaryFlag[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.rel)) continue;
    visited.add(current.rel);

    const abs = resolve(rootDir, current.rel);
    let text = '';
    try {
      text = readFileSync(abs, 'utf8');
    } catch {
      continue;
    }

    const rawEdges = extractStaticImports(text);
    const resolvedImports = new Set<string>();

    for (const edge of rawEdges) {
      const targetRel = resolveImportPath(abs, edge.specifier, rootDir);
      if (targetRel === null) continue;
      const targetBase = targetRel.split('/').pop() ?? '';
      if (isSecretOrEnvFile(targetBase)) continue;
      resolvedImports.add(targetRel);

      if (isClientLike(current.rel) && isServerOnly(targetRel)) {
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
      role: classifyRole(current.rel),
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
