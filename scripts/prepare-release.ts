/**
 * Bun-only automated beta release preparation (ADR-13 / ADR-14).
 *
 * Collects version truth from workspace manifests, git tags/HEAD, npm packuments
 * and the GitHub Environment approval record, computes the deterministic beta
 * plan, and optionally syncs manifests + bun.lock + CHANGELOG with `--apply`.
 * Never commits, tags, pushes or publishes. Fails closed on registry errors.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { FRAMEWORK_PACKAGES } from './verify-publish-config.ts';
import {
  isAutomatedApprovalRecord,
  parseReleaseVersion,
  planBetaRelease,
  syncReleaseVersion,
  updateChangelog,
  type BetaReleasePlan,
} from './release-version.ts';

const DEFAULT_REGISTRY_BASE = 'https://registry.npmjs.org';
const APPROVAL_RECORD_REL = 'docs/guide/release-approval.json';

export const DEFAULT_BETA_PACKAGES: readonly string[] = FRAMEWORK_PACKAGES;

export interface CollectBetaPlanOptions {
  fetchImpl?: typeof fetch;
  registryBase?: string;
  runAttempt?: number;
  packages?: readonly string[];
  /** GitHub repository "owner/repo"; defaults to GITHUB_REPOSITORY when present. */
  repository?: string;
  /** Optional token for the GitHub Release existence lookup; defaults to GITHUB_TOKEN. */
  githubToken?: string;
  /** Override fetch for the GitHub Release lookup (tests). */
  releaseFetchImpl?: typeof fetch;
  /** Inject a Release-existence check for tests. */
  checkReleaseExists?: (version: string) => Promise<boolean | undefined>;
}

export interface CollectBetaPlanResult {
  plan: BetaReleasePlan;
  currentVersion: string;
}

export interface GitProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

async function git(args: string[], root: string): Promise<GitProcessResult> {
  const proc = spawn('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const chunksOut: Uint8Array[] = [];
  const chunksErr: Uint8Array[] = [];
  proc.stdout.on('data', (c: Uint8Array) => chunksOut.push(c));
  proc.stderr.on('data', (c: Uint8Array) => chunksErr.push(c));
  const exitCode: number = await new Promise((res, rej) => {
    proc.on('error', rej);
    proc.on('close', (code) => res(code ?? 1));
  });
  const dec = new TextDecoder();
  return {
    stdout: chunksOut.map((c) => dec.decode(c)).join(''),
    stderr: chunksErr.map((c) => dec.decode(c)).join(''),
    exitCode,
  };
}

async function mustGit(args: string[], root: string): Promise<string> {
  const result = await git(args, root);
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${result.exitCode}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

function discoverManifestPaths(root: string): string[] {
  const paths = ['package.json'];
  for (const group of ['packages', 'examples', 'spikes']) {
    const dir = join(root, group);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const manifest = join(dir, entry.name, 'package.json');
      if (entry.isDirectory() && existsSync(manifest)) {
        paths.push(`${group}/${entry.name}/package.json`);
      }
    }
  }
  return paths;
}

export function readManifestVersions(root: string): { currentVersion: string; manifestVersions: string[] } {
  const paths = discoverManifestPaths(root);
  const versions: string[] = [];
  let currentVersion = '';
  for (const rel of paths) {
    const parsed = JSON.parse(readFileSync(join(root, rel), 'utf8')) as { version?: unknown };
    if (typeof parsed.version === 'string' && parsed.version.trim()) {
      versions.push(parsed.version.trim());
      if (rel === 'package.json') currentVersion = parsed.version.trim();
    }
  }
  if (!parseReleaseVersion(currentVersion)) {
    throw new Error(`root package.json has invalid version ${JSON.stringify(currentVersion)}`);
  }
  return { currentVersion, manifestVersions: versions };
}

async function readGitTagState(root: string): Promise<{
  tagVersions: string[];
  tagCommits: Record<string, string>;
  headCommit: string;
}> {
  const headCommit = await mustGit(['rev-parse', 'HEAD'], root);
  const refs = await mustGit(
    ['for-each-ref', '--format=%(refname:short) %(objectname) %(*objectname)', 'refs/tags'],
    root,
  );
  const tagVersions: string[] = [];
  const tagCommits: Record<string, string> = {};
  for (const line of refs.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [tag, object, peeled] = trimmed.split(/\s+/);
    if (!tag || !tag.startsWith('v')) continue;
    const version = tag.slice(1);
    if (!parseReleaseVersion(version)) continue;
    tagVersions.push(version);
    tagCommits[tag] = peeled && peeled !== '' ? peeled : object!;
  }
  return { tagVersions, tagCommits, headCommit };
}

async function readPublishedVersions(
  packages: readonly string[],
  registryBase: string,
  fetchImpl: typeof fetch,
): Promise<Record<string, string[]>> {
  const base = registryBase.replace(/\/+$/, '');
  const result: Record<string, string[]> = {};
  for (const name of packages) {
    const url = `${base}/${name.replace('/', '%2F')}`;
    let response: Response;
    try {
      response = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' } });
    } catch (error) {
      throw new Error(
        `fail-closed: cannot query npm registry for ${name} at ${url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (response.status === 404) {
      result[name] = [];
      continue;
    }
    if (response.status !== 200) {
      throw new Error(`fail-closed: npm registry returned HTTP ${response.status} for ${name} at ${url}`);
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      throw new Error(
        `fail-closed: invalid JSON from npm registry for ${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
      throw new Error(`fail-closed: invalid packument for ${name}`);
    }
    const packument = json as Record<string, unknown>;
    const versions: string[] = [];
    if (typeof packument['versions'] === 'object' && packument['versions'] !== null && !Array.isArray(packument['versions'])) {
      versions.push(...Object.keys(packument['versions'] as Record<string, unknown>));
    }
    if (typeof packument['dist-tags'] === 'object' && packument['dist-tags'] !== null && !Array.isArray(packument['dist-tags'])) {
      for (const value of Object.values(packument['dist-tags'] as Record<string, unknown>)) {
        if (typeof value === 'string') versions.push(value);
      }
    }
    result[name] = versions;
  }
  return result;
}

function readApprovalRecord(root: string): unknown {
  const path = join(root, APPROVAL_RECORD_REL);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

async function readReleaseExists(
  version: string,
  options: CollectBetaPlanOptions,
): Promise<boolean | undefined> {
  if (options.checkReleaseExists) return options.checkReleaseExists(version);
  const repository = options.repository ?? process.env['GITHUB_REPOSITORY'];
  if (!repository || !/^[^/\s]+\/[^/\s]+$/.test(repository)) return undefined;
  const token = options.githubToken ?? process.env['GITHUB_TOKEN'] ?? '';
  const fetchImpl = options.releaseFetchImpl ?? options.fetchImpl ?? fetch;
  const url = `https://api.github.com/repos/${repository}/releases/tags/v${encodeURIComponent(version)}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'doct-velora-release',
        ...(token.trim() ? { authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (error) {
    throw new Error(
      `fail-closed: cannot check GitHub Release v${version}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response.status === 200) return true;
  if (response.status === 404) return false;
  throw new Error(
    `fail-closed: GitHub Release lookup for v${version} returned HTTP ${response.status} (${url})`,
  );
}

function resolveRunAttempt(explicit?: number): number {
  if (explicit !== undefined) return explicit;
  const raw = process.env['GITHUB_RUN_ATTEMPT'];
  if (raw === undefined || raw.trim() === '') return 1;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

export async function collectBetaPlan(
  root: string,
  options: CollectBetaPlanOptions = {},
): Promise<CollectBetaPlanResult> {
  const absRoot = resolve(root);
  const { currentVersion, manifestVersions } = readManifestVersions(absRoot);
  const [{ tagVersions, tagCommits, headCommit }, publishedVersions] = await Promise.all([
    readGitTagState(absRoot),
    readPublishedVersions(
      options.packages ?? DEFAULT_BETA_PACKAGES,
      options.registryBase ?? DEFAULT_REGISTRY_BASE,
      options.fetchImpl ?? fetch,
    ),
  ]);
  const approvalRecord = readApprovalRecord(absRoot);
  const parsedCurrent = parseReleaseVersion(currentVersion);
  const releaseExists = parsedCurrent?.tier === 'beta'
    && isAutomatedApprovalRecord(approvalRecord, currentVersion)
    ? await readReleaseExists(currentVersion, options)
    : undefined;
  const plan = planBetaRelease({
    currentVersion,
    manifestVersions,
    tagVersions,
    publishedVersions,
    tagCommits,
    headCommit,
    runAttempt: resolveRunAttempt(options.runAttempt),
    approvalRecord,
    releaseExists,
  });
  return { plan, currentVersion };
}

export interface GithubOutputs {
  version: string;
  tag: string;
  action: string;
  previous_version: string;
  dry_run: string;
}

/** Append single-line key=value pairs to a GitHub Actions output file. */
export function writeGithubOutputs(path: string, outputs: GithubOutputs): void {
  for (const [key, value] of Object.entries(outputs)) {
    if (typeof value !== 'string' || /[\r\n]/.test(value)) {
      throw new Error(`GitHub output ${key} must be a single-line string`);
    }
  }
  const payload = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
  appendFileSync(path, payload, 'utf8');
}

export interface PrepareReleaseOutput {
  dryRun: boolean;
  applied: boolean;
  previousVersion: string;
  nextVersion: string;
  tag: string;
  action: BetaReleasePlan['action'];
  reason: string;
  changedFiles: string[];
  plan: BetaReleasePlan;
}

export async function prepareRelease(
  root: string,
  options: CollectBetaPlanOptions & { apply?: boolean; dryRun?: boolean; outputFile?: string } = {},
): Promise<PrepareReleaseOutput> {
  const apply = options.apply === true;
  const { plan, currentVersion } = await collectBetaPlan(root, options);
  const changedFiles: string[] = [];
  if (apply && plan.action === 'bump') {
    const synced = syncReleaseVersion({ root, nextVersion: plan.nextVersion });
    changedFiles.push(...synced.changedFiles);
    const changelog = updateChangelog(root, plan.nextVersion);
    if (changelog.changed) changedFiles.push(changelog.path);
  }
  const dryRun = options.dryRun ?? !apply;
  const outputs: GithubOutputs = {
    version: plan.nextVersion,
    tag: plan.tag,
    action: plan.action,
    previous_version: currentVersion,
    dry_run: String(dryRun),
  };
  const outputFile = options.outputFile ?? process.env['GITHUB_OUTPUT'];
  if (outputFile) writeGithubOutputs(outputFile, outputs);
  return {
    dryRun,
    applied: apply && plan.action === 'bump',
    previousVersion: currentVersion,
    nextVersion: plan.nextVersion,
    tag: plan.tag,
    action: plan.action,
    reason: plan.reason,
    changedFiles: [...new Set(changedFiles)].sort(),
    plan,
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--apply' && a !== '--dry-run')) {
    throw new Error(`usage: bun run scripts/prepare-release.ts [--apply] [--dry-run], got ${args.join(' ')}`);
  }
  const apply = args.includes('--apply');
  const result = await prepareRelease(resolve(import.meta.dir, '..'), {
    apply,
    dryRun: args.includes('--dry-run'),
  });
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
