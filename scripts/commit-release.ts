/**
 * Bun-only commit/tag/push helper for the automated Release Beta workflow (ADR-13 / ADR-14).
 *
 * Fail closed: never moves or overwrites existing tags, never force-pushes, never
 * commits files outside the release allowlist, and requires an approved
 * GitHub Environment approval record before any mutation.
 */
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import {
  isAutomatedApprovalRecord,
  parseReleaseVersion,
  type BetaPlanAction,
} from './release-version.ts';
import { computeChecklistHash, RELEASE_GUIDE } from './verify-release-readiness.ts';

const APPROVAL_RECORD_REL = 'docs/guide/release-approval.json';

const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^package\.json$/,
  /^bun\.lock$/,
  /^CHANGELOG\.md$/,
  /^docs\/guide\/release-approval\.json$/,
  /^packages\/.+\/package\.json$/,
  /^examples\/.+\/package\.json$/,
  /^spikes\/.+\/package\.json$/,
];

export interface GitRunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type GitRunner = (args: string[], root: string) => Promise<GitRunResult>;

export interface CommitReleaseOptions {
  root: string;
  version: string;
  tag: string;
  action: BetaPlanAction;
  branch?: string;
  push?: boolean;
  dryRun?: boolean;
  remote?: string;
  git?: GitRunner;
  log?: (line: string) => void;
}

export interface CommitReleaseResult {
  version: string;
  tag: string;
  action: BetaPlanAction;
  commit: string;
  committed: boolean;
  tagged: boolean;
  pushed: boolean;
  dryRun: boolean;
}

export async function defaultGitRunner(args: string[], root: string): Promise<GitRunResult> {
  const proc = spawn('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const out: Uint8Array[] = [];
  const err: Uint8Array[] = [];
  proc.stdout.on('data', (c: Uint8Array) => out.push(c));
  proc.stderr.on('data', (c: Uint8Array) => err.push(c));
  const exitCode: number = await new Promise((res, rej) => {
    proc.on('error', rej);
    proc.on('close', (code) => res(code ?? 1));
  });
  const dec = new TextDecoder();
  return {
    stdout: dec.decode(Buffer.concat(out)),
    stderr: dec.decode(Buffer.concat(err)),
    exitCode,
  };
}

function ensureOk(result: GitRunResult, args: string[]): string {
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${result.exitCode}): ${result.stderr.trim()}`);
  }
  // Never trim raw status output; `.trim()` would remove the leading space of ' M package.json'.
  return /status\s+--porcelain/.test(args.join(' ')) ? result.stdout : result.stdout.trim();
}

/** Parse `git status --porcelain` or `-z` output into exact paths. */
export function parsePorcelainPaths(stdout: string): string[] {
  const paths: string[] = [];
  const fields = stdout.includes('\0') ? stdout.split('\0') : stdout.split('\n');
  for (let i = 0; i < fields.length; i++) {
    let field = fields[i] ?? '';
    if (field.startsWith('\r')) field = field.slice(1);
    if (field.length < 3) continue;
    const status = field.slice(0, 2);
    const body = field.length > 3 && field[2] === ' ' ? field.slice(3) : field.slice(2);
    const arrow = body.indexOf(' -> ');
    const target = arrow >= 0 ? body.slice(arrow + 4) : body;
    const unquoted = target.startsWith('"') && target.endsWith('"')
      ? (JSON.parse(target) as string)
      : target;
    // Rename/copy records in -z format store the source in the next NUL field.
    paths.push(unquoted);
    if (status.startsWith('R') || status.startsWith('C')) i++;
  }
  return paths;
}

export function isAllowedReleasePath(path: string): boolean {
  return ALLOWED_PATH_PATTERNS.some((re) => re.test(path));
}

export async function commitRelease(options: CommitReleaseOptions): Promise<CommitReleaseResult> {
  const absRoot = resolve(options.root);
  const git = options.git ?? defaultGitRunner;
  const log = options.log ?? (() => {});
  const run = async (args: string[]): Promise<string> => ensureOk(await git(args, absRoot), args);
  const version = parseReleaseVersion(options.version);
  if (!version || version.tier !== 'beta') {
    throw new Error(`version must be a beta version X.Y.Z-beta.N, got ${JSON.stringify(options.version)}`);
  }
  if (options.tag !== `v${version.raw}`) {
    throw new Error(`tag ${JSON.stringify(options.tag)} must equal v${version.raw}`);
  }
  const rootVersion = (JSON.parse(readFileSync(join(absRoot, 'package.json'), 'utf8')) as { version?: unknown }).version;
  if (rootVersion !== version.raw) {
    throw new Error(`root package.json version ${JSON.stringify(rootVersion)} != ${version.raw}`);
  }

  const dryRun = options.dryRun === true;
  let approvalRecord: unknown;
  try {
    approvalRecord = JSON.parse(readFileSync(join(absRoot, APPROVAL_RECORD_REL), 'utf8')) as unknown;
  } catch {
    approvalRecord = undefined;
  }
  if (!dryRun && !isAutomatedApprovalRecord(approvalRecord, version.raw)) {
    throw new Error(`missing or invalid automated GitHub Environment approval record for ${version.raw}`);
  }
  if (!dryRun) {
    let guideSource: string;
    try {
      guideSource = readFileSync(join(absRoot, RELEASE_GUIDE), 'utf8');
    } catch {
      throw new Error(`missing ${RELEASE_GUIDE}; refusing to commit without binding the approval record to the release checklist`);
    }
    const expectedHash = computeChecklistHash(guideSource);
    const recordedHash = approvalRecord && typeof approvalRecord === 'object' && !Array.isArray(approvalRecord)
      ? (approvalRecord as Record<string, unknown>)['checklistSha256']
      : undefined;
    if (recordedHash !== expectedHash) {
      throw new Error(`approval record checklistSha256 does not match ${RELEASE_GUIDE}; refusing to commit a stale approval`);
    }
  }

  const headCommit = await run(['rev-parse', 'HEAD']);
  const tagExistsResult = await git(['rev-parse', '--verify', '--quiet', `refs/tags/${options.tag}`], absRoot);
  const tagExists = tagExistsResult.exitCode === 0;
  let tagCommit: string | undefined;
  if (tagExists) {
    tagCommit = ensureOk(tagExistsResult, ['rev-parse', '--verify', '--quiet', `refs/tags/${options.tag}`]);
    const headAtTagCheck = headCommit;
    if (tagCommit !== headAtTagCheck) {
      throw new Error(`refusing to move existing tag ${options.tag} at ${tagCommit} != HEAD ${headAtTagCheck}`);
    }
    if (options.action === 'bump') {
      throw new Error(`action=bump but tag ${options.tag} already exists at HEAD; expected resume`);
    }
  }

  const statusProc = spawn('git', ['-c', 'core.quotepath=false', 'status', '--porcelain'], {
    cwd: absRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const statusOut: Uint8Array[] = [];
  const statusErr: Uint8Array[] = [];
  statusProc.stdout.on('data', (c: Uint8Array) => statusOut.push(c));
  statusProc.stderr.on('data', (c: Uint8Array) => statusErr.push(c));
  const statusCode: number = await new Promise((res, rej) => {
    statusProc.on('error', rej);
    statusProc.on('close', (code) => res(code ?? 1));
  });
  if (statusCode !== 0) {
    throw new Error(`git status --porcelain failed (${statusCode}): ${new TextDecoder().decode(Buffer.concat(statusErr)).trim()}`);
  }
  // Read raw stdout bytes without trimming: first entry may start with a leading space (' M package.json').
  const rawStatus = new TextDecoder().decode(new Uint8Array(Buffer.concat(statusOut)));
  const changedPaths = parsePorcelainPaths(rawStatus);

  let committed = false;
  let tagged = tagExists;
  let pushed = false;

  if (dryRun) {
    return {
      version: version.raw,
      tag: options.tag,
      action: options.action,
      commit: headCommit,
      committed: false,
      tagged,
      pushed: false,
      dryRun: true,
    };
  }

  if (options.action === 'bump') {
    if (changedPaths.length === 0) {
      throw new Error('action=bump requires working tree changes to commit');
    }
    const disallowed = changedPaths.filter((p) => !isAllowedReleasePath(p));
    if (disallowed.length > 0) {
      throw new Error(`refusing to commit paths outside release allowlist: ${disallowed.join(', ')}`);
    }
    if (!changedPaths.includes('package.json')) {
      throw new Error('action=bump requires root package.json among changed files');
    }
    await git(['add', '--', ...changedPaths], absRoot).then((r) => ensureOk(r, ['add', '--', ...changedPaths]));
    await run(['commit', '-m', `chore(release): ${version.raw}`]);
    committed = true;
  } else if (changedPaths.length > 0) {
    throw new Error(`action=resume requires a clean working tree, found: ${changedPaths.join(', ')}`);
  }

  const headAfter = await run(['rev-parse', 'HEAD']);
  if (!tagged) {
    await run(['tag', options.tag]);
    tagged = true;
  }
  const tagHead = await run(['rev-parse', `refs/tags/${options.tag}`]);
  if (tagHead !== headAfter) {
    throw new Error(`tag ${options.tag} points to ${tagHead} != HEAD ${headAfter}`);
  }

  if (options.push !== false) {
    const branch = options.branch;
    if (!branch || !/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('/') || branch.includes('..')) {
      throw new Error('push requires a valid branch name (e.g. main)');
    }
    const remote = options.remote ?? 'origin';
    await run(['push', remote, `HEAD:refs/heads/${branch}`]);
    await run(['push', remote, `refs/tags/${options.tag}`]);
    pushed = true;
  }

  log(`release ${version.raw}: commit=${headAfter} tag=${options.tag} committed=${committed} tagged=${tagged} pushed=${pushed}`);
  return {
    version: version.raw,
    tag: options.tag,
    action: options.action,
    commit: headAfter,
    committed,
    tagged,
    pushed,
    dryRun: false,
  };
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--no-push' || arg === '--dry-run') {
      result[arg] = true;
      continue;
    }
    if (!arg.startsWith('--')) throw new Error(`unknown argument ${arg}`);
    const key = arg.slice(2);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`missing value for ${arg}`);
    result[key] = value;
  }
  return result;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const version = String(args['version'] ?? '');
  const tag = String(args['tag'] ?? '');
  const action = args['action'] === 'resume' ? 'resume' : args['action'] === 'bump' ? 'bump' : undefined;
  if (!version || !tag || !action) {
    throw new Error('usage: bun run scripts/commit-release.ts --version <v> --tag <vX> --action bump|resume [--branch main] [--no-push] [--dry-run]');
  }
  const result = await commitRelease({
    root: resolve(import.meta.dir, '..'),
    version,
    tag,
    action,
    branch: typeof args['branch'] === 'string' ? args['branch'] : process.env['GITHUB_REF_NAME'],
    push: args['--no-push'] !== true,
    dryRun: args['--dry-run'] === true,
  });
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
