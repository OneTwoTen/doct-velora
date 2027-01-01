/**
 * Bun-only pure core for automated beta release version planning and sync (ADR-13 / ADR-14).
 *
 * No `node`/`npm` binary, no git operations in the sync helpers, no real publish.
 * All file edits are targeted line replacements verified by JSON.parse deep comparison
 * so formatting (inline arrays, indentation, newline style) is preserved.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FRAMEWORK_PACKAGES } from './verify-publish-config.ts';

const BETA_RE = /^(\d+)\.(\d+)\.(\d+)-beta\.(0|[1-9]\d*)$/;
const STABLE_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

export interface ParsedReleaseVersion {
  raw: string;
  base: string;
  major: number;
  minor: number;
  patch: number;
  beta: number | null;
  tier: 'beta' | 'stable';
}

/** Only exact X.Y.Z-beta.N (beta) and X.Y.Z (stable) are accepted. */
export function parseReleaseVersion(raw: string): ParsedReleaseVersion | null {
  if (typeof raw !== 'string') return null;
  const beta = BETA_RE.exec(raw);
  if (beta) {
    const major = Number(beta[1]);
    const minor = Number(beta[2]);
    const patch = Number(beta[3]);
    const betaNumber = Number(beta[4]);
    if (![major, minor, patch, betaNumber].every(Number.isSafeInteger)) return null;
    return {
      raw,
      base: `${major}.${minor}.${patch}`,
      major,
      minor,
      patch,
      beta: betaNumber,
      tier: 'beta',
    };
  }
  const stable = STABLE_RE.exec(raw);
  if (stable) {
    const major = Number(stable[1]);
    const minor = Number(stable[2]);
    const patch = Number(stable[3]);
    if (![major, minor, patch].every(Number.isSafeInteger)) return null;
    return {
      raw,
      base: `${major}.${minor}.${patch}`,
      major,
      minor,
      patch,
      beta: null,
      tier: 'stable',
    };
  }
  return null;
}

/** Numeric version order; stable outranks beta at the same base. */
export function compareReleaseVersions(a: ParsedReleaseVersion, b: ParsedReleaseVersion): number {
  for (const field of ['major', 'minor', 'patch'] as const) {
    if (a[field] !== b[field]) return a[field] - b[field];
  }
  if (a.tier !== b.tier) return a.tier === 'stable' ? 1 : -1;
  if (a.beta !== b.beta) return (a.beta ?? 0) - (b.beta ?? 0);
  return 0;
}

export interface BetaPlanInputs {
  currentVersion: string;
  manifestVersions: string[];
  tagVersions: string[];
  publishedVersions: Record<string, string[]>;
  tagCommits?: Record<string, string>;
  headCommit?: string;
  runAttempt?: number;
  approvalRecord?: unknown;
  /**
   * Whether a GitHub Release already exists for `v<currentVersion>`.
   * Undefined = unknown (local/offline planning); `false` with all packages
   * already published lets a fresh run finish the tagged release instead of
   * bumping to the next beta.
   */
  releaseExists?: boolean;
}

export type BetaPlanAction = 'bump' | 'resume';

export interface BetaReleasePlan {
  action: BetaPlanAction;
  reason: string;
  previousVersion: string;
  nextVersion: string;
  tag: string;
  base: string;
  betaNumber: number;
  sources: {
    manifestVersions: string[];
    tagVersions: string[];
    publishedVersions: Record<string, string[]>;
    ignoredVersions: string[];
  };
  resume?: {
    tagExists: boolean;
    tagAtHead: boolean;
    allPublished: boolean;
    approvedRecordMatches: boolean;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Structural validation of the GitHub Environment approval record.
 * The checklist hash itself is verified against docs/guide/releasing.md by the readiness gate.
 */
export function isAutomatedApprovalRecord(record: unknown, version: string): boolean {
  if (!isRecord(record)) return false;
  if (record['approvalVersion'] !== 1) return false;
  if (record['approved'] !== true) return false;
  if (record['approvalSource'] !== 'github-environment') return false;
  if (record['environment'] !== 'npm-beta') return false;
  if (record['releaseTier'] !== 'beta') return false;
  if (record['releaseVersion'] !== version) return false;
  if (record['tag'] !== `v${version}`) return false;
  if (typeof record['approvedBy'] !== 'string' || !record['approvedBy'].trim()) return false;
  if (typeof record['approvedAt'] !== 'string' || !ISO_DATE_RE.test(record['approvedAt'])) return false;
  if (!Number.isFinite(Date.parse(record['approvedAt']))) return false;
  if (typeof record['checklistSha256'] !== 'string' || !SHA256_RE.test(record['checklistSha256'])) return false;
  return true;
}

export function allPackagesPublished(
  publishedVersions: Record<string, string[]>,
  version: string,
  packages: readonly string[] = FRAMEWORK_PACKAGES,
): boolean {
  return packages.every((name) => (publishedVersions[name] ?? []).includes(version));
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function planBetaRelease(input: BetaPlanInputs): BetaReleasePlan {
  const current = parseReleaseVersion(input.currentVersion);
  if (!current) {
    throw new Error(`invalid currentVersion ${JSON.stringify(input.currentVersion)}`);
  }
  const manifestVersions = uniqueSorted(input.manifestVersions);
  const tagVersions = uniqueSorted(input.tagVersions);
  const publishedVersions: Record<string, string[]> = {};
  for (const key of Object.keys(input.publishedVersions).sort()) {
    publishedVersions[key] = uniqueSorted(input.publishedVersions[key] ?? []);
  }

  const allRaw: string[] = [input.currentVersion, ...manifestVersions, ...tagVersions];
  for (const versions of Object.values(publishedVersions)) allRaw.push(...versions);
  const ignoredVersions = uniqueSorted(allRaw.filter((v) => parseReleaseVersion(v) === null));
  const parsed: ParsedReleaseVersion[] = allRaw
    .map((v) => parseReleaseVersion(v))
    .filter((v): v is ParsedReleaseVersion => v !== null);

  const approvedRecordMatches = isAutomatedApprovalRecord(input.approvalRecord, input.currentVersion);
  const tag = `v${input.currentVersion}`;
  const tagExists = input.tagCommits
    ? Object.hasOwn(input.tagCommits, tag)
    : tagVersions.includes(input.currentVersion);
  const tagAtHead = Boolean(input.headCommit && input.tagCommits && input.tagCommits[tag] === input.headCommit);
  const tagOk = !tagExists || tagAtHead;
  const allPublished = allPackagesPublished(publishedVersions, input.currentVersion);
  const anyPublished = Object.values(publishedVersions).some((versions) => versions.includes(input.currentVersion));
  const isRetry = (input.runAttempt ?? 1) > 1;
  const releaseMissing = input.releaseExists === false;

  if (allPublished && releaseMissing && tagExists && !tagAtHead) {
    throw new Error(
      `fail-closed: cannot resume beta ${input.currentVersion} with missing GitHub Release because tag ${tag} does not point at HEAD`,
    );
  }

  if (
    current.tier === 'beta' && tagOk && (
      isRetry ||
      (approvedRecordMatches && !allPublished) ||
      (anyPublished && !allPublished) ||
      (allPublished && releaseMissing)
    )
  ) {
    const reason = isRetry
      ? `resume failed-release retry for beta ${input.currentVersion}`
      : !allPublished
        ? `resume partially-published beta ${input.currentVersion}`
        : `resume published beta ${input.currentVersion} missing GitHub Release`;
    return {
      action: 'resume',
      reason,
      previousVersion: input.currentVersion,
      nextVersion: input.currentVersion,
      tag,
      base: current.base,
      betaNumber: current.beta!,
      sources: { manifestVersions, tagVersions, publishedVersions, ignoredVersions },
      resume: { tagExists, tagAtHead, allPublished, approvedRecordMatches },
    };
  }

  let maxBase = parsed[0]!;
  // Compare base numerically (ignore prerelease tier when finding maxBase).
  for (const candidate of parsed) {
    if (
      candidate.major > maxBase.major ||
      (candidate.major === maxBase.major && candidate.minor > maxBase.minor) ||
      (candidate.major === maxBase.major && candidate.minor === maxBase.minor && candidate.patch > maxBase.patch)
    ) {
      maxBase = candidate;
    }
  }
  const maxBaseKey = maxBase.base;
  const baseParts = maxBaseKey.split('.').map(Number);
  const stableAtMaxBase = parsed.some((v) => v.tier === 'stable' && v.base === maxBaseKey);
  const nextBase = stableAtMaxBase ? `${baseParts[0]}.${baseParts[1]}.${baseParts[2]! + 1}` : maxBaseKey;
  const maxBeta = parsed.reduce(
    (max, v) => (v.tier === 'beta' && v.base === nextBase && v.beta! > max ? v.beta! : max),
    0,
  );
  const nextVersion = `${nextBase}-beta.${maxBeta + 1}`;
  if (!parseReleaseVersion(nextVersion)) {
    throw new Error(`computed invalid next version ${JSON.stringify(nextVersion)}`);
  }
  // Never collide with a claimed version in tags, manifests or published versions.
  const claimed = [...tagVersions, ...manifestVersions, ...Object.values(publishedVersions).flat()];
  if (claimed.includes(nextVersion)) {
    throw new Error(`next version ${nextVersion} collides with an existing tag, manifest or published version`);
  }

  return {
    action: 'bump',
    reason: `bump next beta from manifests, tags (${tagVersions.length}) and npm published versions (${Object.keys(publishedVersions).length} packages)`,
    previousVersion: input.currentVersion,
    nextVersion,
    tag: `v${nextVersion}`,
    base: nextBase,
    betaNumber: maxBeta + 1,
    sources: { manifestVersions, tagVersions, publishedVersions, ignoredVersions },
  };
}

export interface SyncReleaseVersionOptions {
  root: string;
  nextVersion: string;
}

export interface SyncReleaseVersionResult {
  previousVersion: string;
  nextVersion: string;
  changedFiles: string[];
}

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function discoverManifestPaths(root: string): string[] {
  const paths = ['package.json'];
  for (const group of ['packages', 'examples', 'spikes']) {
    const dir = join(root, group);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const manifest = join(dir, entry.name, 'package.json');
      if (entry.isDirectory() && existsSync(manifest)) {
        paths.push(`${group}/${entry.name}/package.json`);
      }
    }
  }
  return paths;
}

/**
 * Replace only JSON string values for exact keys on targeted lines.
 * Preserves indentation, inline arrays, and line endings.
 */
const JSON_STRING_LINE = /^(\s*"((?:[^"\\]|\\.)*)"\s*:\s*)"((?:[^"\\]|\\.)*)"(\s*,?\s*(?:\r?\n|$))$/;

interface JsonStringLine {
  prefix: string;
  key: string;
  value: string;
  suffix: string;
}

function parseJsonStringLine(chunk: string): JsonStringLine | null {
  const match = JSON_STRING_LINE.exec(chunk);
  if (!match) return null;
  try {
    return {
      prefix: match[1]!,
      key: JSON.parse(`"${match[2]}"`) as string,
      value: JSON.parse(`"${match[3]}"`) as string,
      suffix: match[4]!,
    };
  } catch {
    return null;
  }
}

function expectedManifest(manifest: JsonObject, nextVersion: string): JsonObject {
  const copy = structuredClone(manifest);
  if (typeof copy['version'] === 'string') copy['version'] = nextVersion;
  for (const field of DEP_FIELDS) {
    const deps = copy[field];
    if (!isJsonObject(deps)) continue;
    for (const key of Object.keys(deps)) {
      if (key.startsWith('@doct-velora/')) deps[key] = nextVersion;
    }
  }
  return copy;
}

export function syncReleaseVersion(options: SyncReleaseVersionOptions): SyncReleaseVersionResult {
  const root = resolve(options.root);
  const next = parseReleaseVersion(options.nextVersion);
  if (!next || next.tier !== 'beta') {
    throw new Error(`nextVersion must be a beta version X.Y.Z-beta.N, got ${JSON.stringify(options.nextVersion)}`);
  }
  const rootManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as JsonObject;
  const previous = rootManifest['version'];
  if (typeof previous !== 'string' || !parseReleaseVersion(previous)) {
    throw new Error('root package.json must declare a parseable version');
  }
  if (previous === next.raw) {
    // Idempotent re-run: still verify every manifest/lock is already aligned.
  }

  const changedFiles: string[] = [];
  for (const rel of discoverManifestPaths(root)) {
    const abs = join(root, rel);
    const raw = readFileSync(abs, 'utf8');
    const manifest = JSON.parse(raw) as JsonObject;
    const currentVersion = manifest['version'];
    if (currentVersion !== undefined && currentVersion !== previous && currentVersion !== next.raw) {
      throw new Error(`${rel} version ${JSON.stringify(currentVersion)} != ${previous}`);
    }
    const expected = expectedManifest(manifest, next.raw);
    if (JSON.stringify(manifest) !== JSON.stringify(expected)) {
      const escapedNext = JSON.stringify(next.raw);
      const text = raw
        .split(/(\r?\n)/)
        .map((chunk) => {
          const line = parseJsonStringLine(chunk);
          if (!line) return chunk;
          const isVersion = line.key === 'version' && line.value === previous;
          const isInternalPin = line.key.startsWith('@doct-velora/') && line.value !== next.raw;
          return isVersion || isInternalPin
            ? `${line.prefix}${escapedNext}${line.suffix}`
            : chunk;
        })
        .join('');
      const parsedAfter = JSON.parse(text) as JsonObject;
      if (JSON.stringify(parsedAfter) !== JSON.stringify(expected)) {
        throw new Error(`${rel}: targeted replacement produced unexpected manifest changes`);
      }
      if (text !== raw) {
        writeFileSync(abs, text, 'utf8');
        changedFiles.push(rel.split('\\').join('/'));
      }
    }
  }

  const lockRel = 'bun.lock';
  const lockAbs = join(root, lockRel);
  if (existsSync(lockAbs)) {
    const raw = readFileSync(lockAbs, 'utf8');
    const expectedQuoted = JSON.stringify(previous);
    const nextQuoted = JSON.stringify(next.raw);
    // Idempotent lock (already at nextVersion) needs no string replacement.
    const updated = previous === next.raw ? raw : raw.replaceAll(expectedQuoted, nextQuoted);
    if (previous !== next.raw && updated.includes(expectedQuoted)) {
      throw new Error(`bun.lock still contains ${expectedQuoted} after sync`);
    }
    // Verify workspace version fields and internal pins all match nextVersion.
    // bun.lock is JSONC (trailing commas); strip trailing commas for structural validation.
    const lock = JSON.parse(
      updated.replace(/,\s*([}\]])/g, '$1'),
    ) as JsonObject;
    const workspaces = lock['workspaces'];
    if (!isJsonObject(workspaces)) throw new Error('bun.lock missing workspaces object');
    for (const [wsPath, ws] of Object.entries(workspaces)) {
      if (wsPath === '') continue;
      if (!isJsonObject(ws)) continue;
      if (ws['version'] !== undefined && ws['version'] !== next.raw) {
        throw new Error(`bun.lock workspace ${wsPath} version != ${next.raw}`);
      }
      for (const field of DEP_FIELDS) {
        const deps = ws[field];
        if (!isJsonObject(deps)) continue;
        for (const [name, spec] of Object.entries(deps)) {
          if (name.startsWith('@doct-velora/') && spec !== next.raw) {
            throw new Error(`bun.lock workspace ${wsPath} ${name} != ${next.raw}`);
          }
        }
      }
    }
    if (updated !== raw) {
      writeFileSync(lockAbs, updated, 'utf8');
      changedFiles.push(lockRel);
    }
  }

  return {
    previousVersion: previous,
    nextVersion: next.raw,
    changedFiles: [...new Set(changedFiles)].sort(),
  };
}

export interface UpdateChangelogOptions {
  date?: string;
  summary?: string[];
}

export interface UpdateChangelogResult {
  changed: boolean;
  path: string;
}

const CHANGELOG_REL = 'CHANGELOG.md';

/** Insert a new beta section immediately before the first existing `## [` heading. */
export function updateChangelog(
  root: string,
  nextVersion: string,
  options: UpdateChangelogOptions = {},
): UpdateChangelogResult {
  const parsed = parseReleaseVersion(nextVersion);
  if (!parsed || parsed.tier !== 'beta') {
    throw new Error(`nextVersion must be a beta version, got ${JSON.stringify(nextVersion)}`);
  }
  const abs = join(resolve(root), CHANGELOG_REL);
  const raw = readFileSync(abs, 'utf8');
  if (raw.includes(`## [${nextVersion}]`)) {
    return { changed: false, path: CHANGELOG_REL };
  }
  const date = options.date ?? new Date().toISOString().slice(0, 10);
  const lines = [
    `## [${nextVersion}] — ${date}`,
    '',
    '> Automated beta release prepared by the `Release Beta` workflow. Approval binding is recorded after explicit GitHub Environment approval.',
    '',
    '### Changed',
    `- Synchronized root and workspace manifests, internal \`@doct-velora/*\` pins, and \`bun.lock\` to \`${nextVersion}\`.`,
    '- Approval binding recorded after explicit GitHub Environment approval.',
    ...(options.summary ?? []).map((line) => `- ${line}`),
    '',
  ];
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const firstHeading = raw.search(/^## \[/m);
  const insert = lines.join(eol);
  let updated: string;
  if (firstHeading < 0) {
    updated = raw.endsWith(eol) ? `${raw}${eol}${insert}` : `${raw}${eol}${eol}${insert}`;
  } else {
    updated = `${raw.slice(0, firstHeading)}${insert}${raw.slice(firstHeading)}`;
  }
  writeFileSync(abs, updated, 'utf8');
  return { changed: true, path: CHANGELOG_REL };
}
