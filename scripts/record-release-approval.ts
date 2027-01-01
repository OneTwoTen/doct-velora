/**
 * Bun-only recorder for genuine GitHub Environment `npm-beta` approval evidence
 * (ADR-13 / ADR-14; specs/010-release-readiness-tier-policy).
 *
 * Reads the real approval review history of the current workflow run from
 * `GET /repos/{repository}/actions/runs/{runId}/approvals` and writes
 * `docs/guide/release-approval.json` bound to the root version, tag and SHA-256
 * of the canonical pre-publish checklist in `docs/guide/releasing.md`.
 *
 * Never accepts approver overrides and never fabricates approval: outside
 * GitHub Actions, or without a recorded `approved` review for `npm-beta`
 * in the CURRENT workflow run, the script fails closed. It always calls the
 * GitHub approvals API first; only after real current-run approval is verified
 * will an identical already-approved automated record be reused unchanged
 * (no write), preserving the release commit/tag on retries.
 *
 * No foreign runtime, no real publish, no token output.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { redactSecrets } from './verify-post-publish.ts';
import {
  APPROVAL_RECORD,
  APPROVAL_VERSION,
  computeChecklistHash,
  RELEASE_GUIDE,
  type ReleaseApprovalRecord,
} from './verify-release-readiness.ts';

export const APPROVAL_ENV = 'npm-beta';
export const APPROVAL_SOURCE = 'github-environment';
export const USER_AGENT = 'doct-velora-release';
export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_SERVER_URL = 'https://github.com';

const BETA_VERSION = /^\d+\.\d+\.\d+-beta\.\d+$/;
const MAX_ERROR_BODY = 240;

export interface EnvironmentApprovalEvidence {
  approvedBy: string;
  approvedAt: string; // ISO-8601
  environment: 'npm-beta';
  approvalSource: 'github-environment';
  workflowRunId: string;
  workflowRunUrl: string;
  comment?: string;
}

export interface FetchApprovalOptions {
  repository: string; // "owner/repo"
  runId: string;
  environment?: string; // default npm-beta
  token: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  apiBase?: string; // default https://api.github.com
}

export interface BuildReleaseApprovalRecordInput {
  guideSource: string;
  version: string;
  tag: string;
  evidence: EnvironmentApprovalEvidence;
}

export interface RecordReleaseApprovalOptions {
  root: string;
  repository: string;
  runId: string;
  token: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  apiBase?: string;
  githubActions?: boolean; // default: process.env.GITHUB_ACTIONS === 'true'
  log?: (line: string) => void;
}

export interface RecordReleaseApprovalResult {
  status: 'written' | 'reused';
  path: string;
  record: ReleaseApprovalRecord;
  evidence?: EnvironmentApprovalEvidence;
}

interface ApprovalEnvironment {
  name?: unknown;
}

interface ApprovalEntry {
  state?: unknown;
  environments?: unknown;
  user?: unknown;
  comment?: unknown;
}

function redact(text: string, token: string): string {
  return redactSecrets(text, [token]).slice(0, MAX_ERROR_BODY);
}

function readRootVersion(root: string): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown };
  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    throw new Error('root package.json must declare a non-empty version');
  }
  return manifest.version.trim();
}

function approvalHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': USER_AGENT,
  };
}

/** Fetch the real `npm-beta` environment approval for this workflow run. */
export async function fetchEnvironmentApproval(
  options: FetchApprovalOptions,
): Promise<EnvironmentApprovalEvidence> {
  const environment = options.environment ?? APPROVAL_ENV;
  const token = options.token;
  if (!options.repository.trim() || !options.runId.trim() || !token.trim()) {
    throw new Error('repository, runId and token are required to fetch environment approval');
  }
  const apiBase = (options.apiBase ?? GITHUB_API_BASE).replace(/\/+$/, '');
  const url = `${apiBase}/repos/${options.repository}/actions/runs/${encodeURIComponent(options.runId)}/approvals`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  let response: Response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers: approvalHeaders(token) });
  } catch (error) {
    const detail = redact(error instanceof Error ? error.message : String(error), token);
    throw new Error(`failed to fetch GitHub environment approvals: ${detail}`);
  }

  if (!response.ok) {
    let body = '';
    try {
      body = redact((await response.text()).trim(), token);
    } catch {
      body = '<unreadable body>';
    }
    throw new Error(
      `GitHub approvals request failed with HTTP ${response.status}${body ? `: ${body}` : ''}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch (error) {
    throw new Error(`invalid JSON in GitHub approvals response: ${redact(error instanceof Error ? error.message : String(error), token)}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('GitHub approvals response must be a JSON array');
  }

  const matches = parsed.filter((raw): raw is ApprovalEntry => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const entry = raw as ApprovalEntry;
    if (entry.state !== 'approved') return false;
    if (!Array.isArray(entry.environments)) return false;
    return entry.environments.some((env): boolean => {
      if (!env || typeof env !== 'object') return false;
      return (env as ApprovalEnvironment).name === environment;
    });
  });

  if (matches.length === 0) {
    throw new Error(
      `no recorded approval for environment ${environment} for this run (required reviewers must be configured and approve the run; the workflow will not fabricate approval)`,
    );
  }

  const last = matches[matches.length - 1]!;
  const user = last.user;
  const login = user && typeof user === 'object' && !Array.isArray(user)
    ? (user as { login?: unknown }).login
    : undefined;
  if (typeof login !== 'string' || !login.trim()) {
    throw new Error(`recorded approval for environment ${environment} has no user.login; refusing to fabricate approval`);
  }
  const comment = typeof last.comment === 'string' && last.comment.trim()
    ? last.comment.trim()
    : undefined;

  // approvedAt is the moment the workflow observed/recorded the genuine GitHub
  // Environment approval, not a reviewer timestamp supplied by the API.
  return {
    approvedBy: login.trim(),
    approvedAt: now().toISOString(),
    environment: APPROVAL_ENV,
    approvalSource: APPROVAL_SOURCE,
    workflowRunId: options.runId,
    workflowRunUrl: `${GITHUB_SERVER_URL}/${options.repository}/actions/runs/${options.runId}`,
    ...(comment ? { comment } : {}),
  };
}

/** Build the versioned, checklist-bound approval record for a beta release. */
export function buildReleaseApprovalRecord(
  input: BuildReleaseApprovalRecordInput,
): ReleaseApprovalRecord {
  const { guideSource, version, tag, evidence } = input;
  if (!BETA_VERSION.test(version)) {
    throw new Error(`record-release-approval: only beta versions are supported, got "${version}"`);
  }
  if (tag !== `v${version}`) {
    throw new Error(`record-release-approval: tag "${tag}" must equal "v${version}"`);
  }
  if (evidence.environment !== APPROVAL_ENV || evidence.approvalSource !== APPROVAL_SOURCE) {
    throw new Error('record-release-approval: evidence must come from the npm-beta GitHub Environment');
  }
  if (typeof evidence.approvedBy !== 'string' || !evidence.approvedBy.trim()) {
    throw new Error('record-release-approval: evidence.approvedBy must be a non-empty login');
  }
  if (typeof evidence.approvedAt !== 'string' || Number.isNaN(Date.parse(evidence.approvedAt))) {
    throw new Error('record-release-approval: evidence.approvedAt must be an ISO-8601 timestamp');
  }
  const checklistSha256 = computeChecklistHash(guideSource);
  return {
    approvalVersion: APPROVAL_VERSION,
    approved: true,
    approvedBy: evidence.approvedBy,
    approvedAt: evidence.approvedAt,
    releaseTier: 'beta',
    releaseVersion: version,
    tag,
    checklistSha256,
    approvalSource: APPROVAL_SOURCE,
    environment: APPROVAL_ENV,
    workflowRunId: evidence.workflowRunId,
    workflowRunUrl: evidence.workflowRunUrl,
    ...(evidence.comment ? { approvalComment: evidence.comment } : {}),
  };
}

function canReuse(
  existing: ReleaseApprovalRecord,
  checklistSha256: string,
  version: string,
  tag: string,
): boolean {
  return existing.approvalVersion === APPROVAL_VERSION
    && existing.approved === true
    && existing.releaseTier === 'beta'
    && existing.releaseVersion === version
    && existing.tag === tag
    && existing.checklistSha256 === checklistSha256
    && existing.approvalSource === APPROVAL_SOURCE
    && existing.environment === APPROVAL_ENV
    && typeof existing.approvedBy === 'string' && existing.approvedBy.trim().length > 0
    && typeof existing.approvedAt === 'string' && existing.approvedAt.trim().length > 0;
}

/** Record (or reuse) authentic approval evidence in `docs/guide/release-approval.json`. */
export async function recordReleaseApproval(
  options: RecordReleaseApprovalOptions,
): Promise<RecordReleaseApprovalResult> {
  const githubActions = options.githubActions ?? (process.env['GITHUB_ACTIONS'] === 'true');
  if (
    !githubActions
    || !options.repository.trim()
    || !options.runId.trim()
    || !options.token.trim()
  ) {
    throw new Error('automated release approval can only be recorded inside GitHub Actions with GITHUB_TOKEN; refusing to fabricate approval');
  }

  const path = join(options.root, APPROVAL_RECORD);
  const version = readRootVersion(options.root);
  if (!BETA_VERSION.test(version)) {
    throw new Error(`record-release-approval: only beta versions are supported, got "${version}"`);
  }
  const tag = `v${version}`;
  const guideSource = readFileSync(join(options.root, RELEASE_GUIDE), 'utf8');
  const checklistSha256 = computeChecklistHash(guideSource);

  let existing: ReleaseApprovalRecord | null = null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      existing = parsed as ReleaseApprovalRecord;
    }
  } catch {
    existing = null;
  }
  // Always verify a genuine approval for the CURRENT run first, even when a
  // valid existing record is present: a stale record must never bypass the
  // environment gate on resume/retry.
  const evidence = await fetchEnvironmentApproval({
    repository: options.repository,
    runId: options.runId,
    token: options.token,
    fetchImpl: options.fetchImpl,
    now: options.now,
    apiBase: options.apiBase,
  });
  // A fresh workflow run that resumes a partially-published release must keep
  // the already-committed approval record byte-identical so the release commit
  // and its immutable tag stay unchanged; the current-run approval above is
  // still required. Only the binding fields (version/tag/hash/environment)
  // must match, not the workflow run id recorded on the original run.
  if (existing && canReuse(existing, checklistSha256, version, tag)) {
    options.log?.(`reuse existing approval for ${version} (${APPROVAL_ENV})`);
    return { status: 'reused', path, record: existing, evidence };
  }

  const record = buildReleaseApprovalRecord({ guideSource, version, tag, evidence });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  options.log?.(`recorded approval for ${version} by ${evidence.approvedBy} (${APPROVAL_ENV})`);
  return { status: 'written', path, record, evidence };
}

async function main(): Promise<void> {
  try {
    const result = await recordReleaseApproval({
      root: resolve(import.meta.dir, '..'),
      repository: process.env['GITHUB_REPOSITORY'] ?? '',
      runId: process.env['GITHUB_RUN_ID'] ?? '',
      token: process.env['GITHUB_TOKEN'] ?? '',
    });
    const record = result.record;
    console.log(JSON.stringify({
      status: result.status,
      path: APPROVAL_RECORD,
      approvedBy: record.approvedBy,
      approvedAt: record.approvedAt,
      approvalSource: record.approvalSource,
      environment: record.environment,
      releaseVersion: record.releaseVersion,
      tag: record.tag,
      checklistSha256: record.checklistSha256,
      workflowRunId: record.workflowRunId,
      workflowRunUrl: record.workflowRunUrl,
    }, null, 2));
  } catch (error) {
    const detail = redact(error instanceof Error ? error.message : String(error), process.env['GITHUB_TOKEN'] ?? '');
    console.error(`record-release-approval: ${detail}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
