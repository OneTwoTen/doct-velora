/**
 * Fail-closed PRE-PUBLISH release readiness gate with tiered evidence policy
 * (ADR-13 / ADR-14; specs/010-release-readiness-tier-policy).
 *
 * Reads only the canonical pre-publish checklist items and pre-publish evidence
 * rows in `docs/guide/releasing.md`, computes a SHA-256 over that gating content,
 * and requires an explicit versioned approval record at
 * `docs/guide/release-approval.json` bound to that exact hash, the root-derived
 * release version, the explicit release tier and the intended tier-appropriate
 * tag. Tier is derived from the root `package.json` version (`beta` for
 * `X.Y.Z-beta.N`, `stable` for `X.Y.Z`) and must agree with `releaseTier` in the
 * approval record; unsupported versions or missing/mismatched tiers fail closed.
 * This gate can therefore open BEFORE the tag exists: tag push is a post-approval
 * maintainer action, and the actual npm publish outcome is post-publish audit
 * evidence, excluded from this gate.
 * On a tag push (`GITHUB_REF`) or in the direct publisher, the tag ref, version
 * and checked-out HEAD must still agree.
 *
 * Default state (`approved: false`) and any unchecked item, missing/duplicate
 * row, non-PASS evidence status, misplaced post-publish/post-approval content,
 * misplaced/duplicated canonical evidence row, approval drift or tag mismatch
 * => exit 1. Baseline evidence rows are required PASS at both tiers; the three
 * external stable-only rows are optional for beta (truthful statuses preserved)
 * and required PASS for stable. Post-publish audit rows are parsed separately
 * and reported without affecting the pre-publish gate or its hash.
 * Offline dry-run, the automated dry-run job and `workflow_dispatch` preview do
 * not open the real publish gate, so they stay usable while the release is
 * unapproved. `--policy-only` evaluates only the tier/checklist/evidence policy
 * for those preview paths and never authorizes a publish on its own.
 *
 * No real credentials, no network calls, no `node` binary.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkGitTagCommit, deriveExpectedVersion } from './verify-publish-config.ts';

export const RELEASE_GUIDE = 'docs/guide/releasing.md';
export const APPROVAL_RECORD = 'docs/guide/release-approval.json';
export const APPROVAL_VERSION = 1;

export type ReleaseTier = 'beta' | 'stable';

/** Canonical pre-publish checklist items (sections 1–2 of the release guide). */
export const PRE_PUBLISH_CHECKLIST_ITEMS = [
  { id: 'naming-identity', anchor: 'Chốt danh tính phân phối' },
  { id: 'npm-scope-claim', anchor: 'Claim npm scope `@doct-velora`' },
  { id: 'trademark-review', anchor: 'Rà soát lại trademark / typosquat' },
  { id: 'beta3-manifest-sync', anchor: 'Đồng bộ **toàn bộ** manifest' },
  { id: 'beta3-changelog-guide', anchor: 'Cập nhật `CHANGELOG.md` và checklist này' },
  { id: 'beta3-technical-gates', anchor: 'Chạy lại các cổng kỹ thuật ở mục 3' },
] as const;

/** Post-approval maintainer actions: must never become checked pre-publish gate items. */
export const POST_APPROVAL_ACTIONS = [
  { id: 'beta3-merge-tag', anchor: 'Sau khi merge (maintainer' },
] as const;

/** Baseline pre-publish evidence rows required PASS at both beta and stable tiers. */
export const BASELINE_EVIDENCE_ROWS = [
  { id: 'example-vite-hmr-bun150', label: '`example-vite-hmr-bun150`' },
  { id: 'pack-dryrun-consumer', label: '`pack-dryrun-consumer`' },
  { id: 'beta-publish-config', label: '`beta-publish-config`' },
  { id: 'publish-yml-remote-ci', label: '`publish.yml` trên GitHub Actions (`ubuntu-latest`)' },
  { id: 'npm-beta-environment', label: 'Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN`' },
] as const;

/** External evidence rows deferred for beta and required PASS for stable. */
export const STABLE_ONLY_EVIDENCE_ROWS = [
  { id: 'external-managed-proxy-sse', label: '`external-managed-proxy-sse`' },
  { id: 'orchestrator-oom-soak', label: '`orchestrator-oom-soak`' },
  { id: 'gate-c-live-ablation', label: '`gate-c-live-ablation`' },
] as const;

/** Canonical pre-publish evidence rows (section 6 of the release guide). */
export const PRE_PUBLISH_EVIDENCE_ROWS = [
  ...BASELINE_EVIDENCE_ROWS,
  ...STABLE_ONLY_EVIDENCE_ROWS,
] as const;

/** Post-publish outcome rows (section 6.1): audit only, excluded from pre-publish gate/hash. */
export const POST_PUBLISH_EVIDENCE_ROWS = [
  { id: 'real-npm-publish', label: 'Publish thực tế lên npm' },
] as const;

export const REQUIRED_CHECKLIST_ITEMS = PRE_PUBLISH_CHECKLIST_ITEMS;
export const REQUIRED_EVIDENCE_ROWS = PRE_PUBLISH_EVIDENCE_ROWS;

const BETA_VERSION = /^\d+\.\d+\.\d+-beta\.\d+$/;
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;
const BETA_TAG = /^v\d+\.\d+\.\d+-beta\.\d+$/;
const STABLE_TAG = /^v\d+\.\d+\.\d+$/;

/** Derive the explicit release tier from root version; unsupported versions fail closed. */
export function deriveReleaseTier(version: string): ReleaseTier | null {
  if (BETA_VERSION.test(version)) return 'beta';
  if (STABLE_VERSION.test(version)) return 'stable';
  return null;
}

/** Stable-only rows are required when tier is stable or unknown (fail-closed strictness). */
export function requiredEvidenceRowsFor(tier: ReleaseTier | null): readonly { id: string; label: string }[] {
  return tier === 'beta' ? BASELINE_EVIDENCE_ROWS : PRE_PUBLISH_EVIDENCE_ROWS;
}

/** Stable-only rows are optional only for an explicitly derived beta tier. */
export function optionalEvidenceRowsFor(tier: ReleaseTier | null): readonly { id: string; label: string }[] {
  return tier === 'beta' ? STABLE_ONLY_EVIDENCE_ROWS : [];
}

export interface ParsedChecklistItem {
  id: string;
  checked: boolean;
  text: string;
}

export interface ParsedEvidenceRow {
  id: string;
  label: string;
  status: string;
  note: string;
}

export interface ParsedChecklist {
  items: ParsedChecklistItem[];
  evidence: ParsedEvidenceRow[];
  postPublishEvidence: ParsedEvidenceRow[];
}

const CHECKBOX_LINE = /^\s*(?:\d+\.\s*)?(?:-\s*)?\[([ xX])\]\s+(.+?)\s*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const GATING_CHECKBOX_SECTION = /^##\s+[12]\.\s+/;
const PRE_PUBLISH_EVIDENCE_SECTION = /^##\s+6\.\s+Các mục bằng chứng trước publish/;
const POST_PUBLISH_SECTION = /^##\s+6\.1\s+/;

type GuideSection = 'gating-checklist' | 'pre-publish-evidence' | 'post-publish-evidence' | 'other';

function normalizeStatus(raw: string): string {
  return raw.replace(/[*`\s]+/g, ' ').trim().toUpperCase();
}

/** Parse gating checkboxes/evidence and post-publish audit rows from their explicit sections. */
export function parseChecklist(source: string): ParsedChecklist {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const items: ParsedChecklistItem[] = [];
  const evidence: ParsedEvidenceRow[] = [];
  const postPublishEvidence: ParsedEvidenceRow[] = [];
  let section: GuideSection = 'other';

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (GATING_CHECKBOX_SECTION.test(line)) section = 'gating-checklist';
      else if (PRE_PUBLISH_EVIDENCE_SECTION.test(line)) section = 'pre-publish-evidence';
      else if (POST_PUBLISH_SECTION.test(line)) section = 'post-publish-evidence';
      else section = 'other';
      continue;
    }

    const checkbox = CHECKBOX_LINE.exec(line);
    if (checkbox) {
      const text = checkbox[2]!;
      const canonical = section === 'gating-checklist'
        ? PRE_PUBLISH_CHECKLIST_ITEMS.find((item) => text.includes(item.anchor))
        : undefined;
      const postApproval = POST_APPROVAL_ACTIONS.find((action) => text.includes(action.anchor));
      items.push({
        id: canonical?.id ?? (postApproval ? `post-approval:${postApproval.id}` : `unexpected:${text}`),
        checked: checkbox[1]!.toLowerCase() === 'x',
        text,
      });
      continue;
    }

    if ((section === 'pre-publish-evidence' || section === 'post-publish-evidence') && line.trimStart().startsWith('|')) {
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.length < 2) continue;
      const [label, status, note = ''] = cells;
      if (!label || /^---+$/.test(label) || label === 'Mục') continue;
      const row: ParsedEvidenceRow = {
        id: `unexpected:${label}`,
        label: label!,
        status: normalizeStatus(status ?? ''),
        note,
      };
      if (section === 'pre-publish-evidence') {
        const pre = PRE_PUBLISH_EVIDENCE_ROWS.find((required) => required.label === label);
        const post = POST_PUBLISH_EVIDENCE_ROWS.find((required) => required.label === label);
        row.id = pre?.id ?? (post ? `post-publish:${post.id}` : row.id);
        evidence.push(row);
      } else {
        const post = POST_PUBLISH_EVIDENCE_ROWS.find((required) => required.label === label);
        const pre = PRE_PUBLISH_EVIDENCE_ROWS.find((required) => required.label === label);
        row.id = post?.id ?? (pre ? `pre-publish:${pre.id}` : row.id);
        postPublishEvidence.push(row);
      }
    }
  }
  return { items, evidence, postPublishEvidence };
}

/** SHA-256 over parsed gating checklist items and pre-publish evidence rows (statuses included). */
export function computeChecklistHash(source: string): string {
  const { items, evidence } = parseChecklist(source);
  return createHash('sha256')
    .update(JSON.stringify({ items, evidence }))
    .digest('hex');
}

export function checkChecklist(
  source: string,
  tier: ReleaseTier | null = null,
): { failures: string[]; checklistSha256: string } {
  const parsed = parseChecklist(source);
  const failures: string[] = [];

  for (const required of PRE_PUBLISH_CHECKLIST_ITEMS) {
    const matches = parsed.items.filter((item) => item.id === required.id);
    if (matches.length === 0) {
      failures.push(`checklist: missing required item ${required.id} (${required.anchor})`);
    } else if (matches.length > 1) {
      failures.push(`checklist: duplicate required item ${required.id} (${matches.length} rows)`);
    } else if (!matches[0]!.checked) {
      failures.push(`checklist: unchecked required item ${required.id} (${required.anchor})`);
    }
  }
  for (const item of parsed.items) {
    if (item.id.startsWith('post-approval:')) {
      failures.push(`checklist: post-approval action ${item.id.slice('post-approval:'.length)} must not be a checked pre-publish gate item`);
    } else if (item.id.startsWith('unexpected:')) {
      failures.push(`checklist: unexpected item "${item.text}"`);
    }
  }

  const requiredRows = requiredEvidenceRowsFor(tier);
  for (const required of requiredRows) {
    const matches = parsed.evidence.filter((row) => row.id === required.id);
    if (matches.length === 0) {
      failures.push(`evidence: missing required row ${required.id} (${required.label})`);
    } else if (matches.length > 1) {
      failures.push(`evidence: duplicate required row ${required.id} (${matches.length} rows)`);
    } else if (matches[0]!.status !== 'PASS') {
      failures.push(`evidence: row ${required.id} status is "${matches[0]!.status || '<empty>'}", expected PASS`);
    }
  }
  // Every canonical pre-publish row (including beta-optional rows) must appear at
  // most once in section 6 and must never be relocated to section 6.1.
  for (const canonical of PRE_PUBLISH_EVIDENCE_ROWS) {
    const inPre = parsed.evidence.filter((row) => row.id === canonical.id);
    if (inPre.length > 1 && !requiredRows.some((row) => row.id === canonical.id)) {
      failures.push(`evidence: duplicate canonical row ${canonical.id} (${inPre.length} rows)`);
    }
    const inPost = parsed.postPublishEvidence.filter((row) => row.id === `pre-publish:${canonical.id}`);
    for (const row of inPost) {
      failures.push(`evidence: pre-publish row ${canonical.id} must stay in the pre-publish evidence section`);
    }
    if (inPost.length > 1) {
      failures.push(`evidence: duplicate canonical row ${canonical.id} (${inPost.length} rows in post-publish section)`);
    }
    if (inPre.length > 0 && inPost.length > 0) {
      failures.push(`evidence: duplicate canonical row ${canonical.id} (${inPre.length + inPost.length} rows across pre-publish and post-publish sections)`);
    }
  }
  for (const row of parsed.evidence) {
    if (row.id.startsWith('post-publish:')) {
      failures.push(`evidence: post-publish row ${row.id.slice('post-publish:'.length)} must stay in the post-publish section (excluded from pre-publish gate)`);
    } else if (row.id.startsWith('unexpected:')) {
      failures.push(`evidence: unexpected row "${row.label}" in pre-publish section`);
    }
  }

  return { failures, checklistSha256: computeChecklistHash(source) };
}

/** Audit-only check for post-publish evidence; never affects the pre-publish gate or hash. */
export function checkPostPublishAudit(source: string): string[] {
  const { postPublishEvidence } = parseChecklist(source);
  const failures: string[] = [];
  for (const required of POST_PUBLISH_EVIDENCE_ROWS) {
    const matches = postPublishEvidence.filter((row) => row.id === required.id);
    if (matches.length === 0) {
      failures.push(`post-publish audit: missing row ${required.id} (${required.label})`);
    } else if (matches.length > 1) {
      failures.push(`post-publish audit: duplicate row ${required.id} (${matches.length} rows)`);
    }
  }
  for (const row of postPublishEvidence) {
    if (row.id.startsWith('pre-publish:')) {
      failures.push(`post-publish audit: pre-publish row ${row.id.slice('pre-publish:'.length)} must stay in the pre-publish evidence section`);
    } else if (row.id.startsWith('unexpected:')) {
      failures.push(`post-publish audit: unexpected row "${row.label}"`);
    }
  }
  return failures;
}

export interface ReleaseApprovalRecord {
  approvalVersion?: unknown;
  approved?: unknown;
  approvedBy?: unknown;
  approvedAt?: unknown;
  releaseTier?: unknown;
  checklistSha256?: unknown;
  releaseVersion?: unknown;
  tag?: unknown;
  [key: string]: unknown;
}

/** Requires an explicit, versioned approval bound to the current checklist hash, version and tag. */
export function checkApproval(
  record: ReleaseApprovalRecord | null,
  checklistSha256: string,
  releaseVersion: string,
  tag: string,
  tier: ReleaseTier | null = null,
): string[] {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return [`approval: ${APPROVAL_RECORD} must contain a JSON object`];
  }
  const failures: string[] = [];
  if (record.approvalVersion !== APPROVAL_VERSION) {
    failures.push(`approval: approvalVersion must be ${APPROVAL_VERSION}, got ${String(record.approvalVersion ?? '<missing>')}`);
  }
  if (record.approved !== true) {
    failures.push('approval: explicit approved:true record is required (default approved:false fails closed)');
  }
  if (typeof record.approvedBy !== 'string' || !record.approvedBy.trim()) {
    failures.push('approval: approvedBy must be a non-empty maintainer identifier');
  }
  if (typeof record.approvedAt !== 'string' || !record.approvedAt.trim() || Number.isNaN(Date.parse(record.approvedAt))) {
    failures.push('approval: approvedAt must be an ISO-8601 timestamp');
  }
  if (tier === null) {
    failures.push(`approval: release tier cannot be derived from "${releaseVersion}" (only X.Y.Z-beta.N and X.Y.Z are supported)`);
  } else if (record.releaseTier !== tier) {
    failures.push(`approval: releaseTier ${String(record.releaseTier ?? '<missing>')} != ${tier ?? '<unsupported>'} (explicit ${tier ?? 'beta/stable'} tier required)`);
  }
  if (typeof record.checklistSha256 !== 'string' || !SHA256_HEX.test(record.checklistSha256)) {
    failures.push('approval: checklistSha256 must be a lowercase 64-char SHA-256 hex digest');
  } else if (record.checklistSha256 !== checklistSha256) {
    failures.push(
      `approval: checklistSha256 ${record.checklistSha256.slice(0, 12)}... != current checklist ${checklistSha256.slice(0, 12)}... (checklist tampered or approval stale)`,
    );
  }
  if (record.releaseVersion !== releaseVersion) {
    failures.push(`approval: releaseVersion ${String(record.releaseVersion ?? '<missing>')} != ${releaseVersion}`);
  }
  const tagPattern = tier === 'stable' ? STABLE_TAG : BETA_TAG;
  if (record.tag !== tag || !tagPattern.test(String(record.tag ?? ''))) {
    failures.push(`approval: tag ${String(record.tag ?? '<missing>')} != ${tag} (${tier === 'stable' ? 'stable' : 'beta'} tag binding required)`);
  }
  return failures;
}

export interface ReadinessOptions {
  root: string;
  tagRef?: string;
  requireTagRef?: boolean;
  resolveGitCommit?: (ref: string) => Promise<string | null>;
  /**
   * Preview-only mode used by the Release Beta dry-run job: evaluate tier,
   * checklist and pre-publish evidence (and report post-publish audit), but do
   * NOT evaluate the per-release approval record or the tag binding. A real
   * release always uses the full fail-closed gate.
   */
  policyOnly?: boolean;
}

export interface ReadinessResult {
  pass: boolean;
  mode: 'full' | 'policy-only';
  releaseVersion: string;
  expectedTag: string;
  releaseTier: ReleaseTier | null;
  requiredEvidenceIds: string[];
  optionalEvidenceIds: string[];
  checklistSha256: string;
  tagRef: string | null;
  checks: {
    tier: 'pass' | 'fail';
    checklist: 'pass' | 'fail';
    evidence: 'pass' | 'fail';
    approval: 'pass' | 'fail' | 'not-applicable';
    tagConsistency: 'pass' | 'fail' | 'not-applicable';
    postPublishAudit: 'pass' | 'fail';
  };
  postPublishAudit: string[];
  failures: string[];
}

/** Fail-closed shared gate used by the tag workflow step and the direct publisher. */
export async function verifyReleaseReadiness(options: ReadinessOptions): Promise<ReadinessResult> {
  const { root, tagRef, requireTagRef = false, policyOnly = false } = options;
  const releaseVersion = deriveExpectedVersion(root);
  const expectedTag = `v${releaseVersion}`;
  const releaseTier = deriveReleaseTier(releaseVersion);
  const tierFailures = releaseTier === null
    ? [`tier: unsupported release version "${releaseVersion}" (only X.Y.Z-beta.N and X.Y.Z are supported)`]
    : [];
  const guide = readFileSync(join(root, RELEASE_GUIDE), 'utf8');
  const { failures: checklistFailures, checklistSha256 } = checkChecklist(guide, releaseTier);
  const postPublishAudit = checkPostPublishAudit(guide);
  const checklistFailuresOnly = checklistFailures.filter((f) => f.startsWith('checklist:'));
  const evidenceFailures = checklistFailures.filter((f) => f.startsWith('evidence:'));

  let combinedApprovalFailures: string[] = [];
  if (!policyOnly) {
    let approvalRecord: ReleaseApprovalRecord | null = null;
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(root, APPROVAL_RECORD), 'utf8'));
      approvalRecord = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as ReleaseApprovalRecord
        : null;
    } catch (error) {
      checklistFailures.push(`approval: cannot read valid JSON from ${APPROVAL_RECORD}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const approvalFailures = approvalRecord
      ? checkApproval(approvalRecord, checklistSha256, releaseVersion, expectedTag, releaseTier)
      : [`approval: ${APPROVAL_RECORD} must contain a JSON object`];
    // Preserve read/parse failure alongside schema failures.
    const parseApprovalFailure = checklistFailures.filter((f) => f.startsWith('approval:'));
    combinedApprovalFailures = [...parseApprovalFailure, ...approvalFailures];
  }

  const failures = [...tierFailures, ...checklistFailuresOnly, ...evidenceFailures, ...combinedApprovalFailures];
  const tagFailures: string[] = [];
  if (!policyOnly && (tagRef !== undefined || requireTagRef)) {
    if (!tagRef || !tagRef.startsWith('refs/tags/v')) {
      tagFailures.push(`tag: real publish requires a tag push ref, got ${tagRef ?? '<missing>'}`);
    } else if (tagRef !== `refs/tags/${expectedTag}`) {
      tagFailures.push(`tag: tag ref ${tagRef} does not match package version refs/tags/${expectedTag}`);
    } else {
      const tagName = expectedTag;
      if (options.resolveGitCommit) {
        const [head, tagCommit] = await Promise.all([
          options.resolveGitCommit('HEAD'),
          options.resolveGitCommit(`refs/tags/${tagName}`),
        ]);
        if (!head) tagFailures.push('tag: cannot resolve HEAD via git rev-parse');
        else if (!tagCommit) tagFailures.push(`tag: git tag ${tagName} does not exist locally`);
        else if (head !== tagCommit) tagFailures.push(`tag: git tag ${tagName} points to ${tagCommit.slice(0, 7)} != HEAD ${head.slice(0, 7)}`);
      } else {
        tagFailures.push(...await checkGitTagCommit(root, tagName).then((f) => f.map((msg) => `tag: ${msg}`)));
      }
    }
    failures.push(...tagFailures);
  }

  return {
    pass: failures.length === 0,
    mode: policyOnly ? 'policy-only' : 'full',
    releaseVersion,
    expectedTag,
    releaseTier,
    requiredEvidenceIds: requiredEvidenceRowsFor(releaseTier).map((row) => row.id),
    optionalEvidenceIds: optionalEvidenceRowsFor(releaseTier).map((row) => row.id),
    checklistSha256,
    tagRef: tagRef ?? null,
    checks: {
      tier: tierFailures.length === 0 ? 'pass' : 'fail',
      checklist: checklistFailuresOnly.length === 0 ? 'pass' : 'fail',
      evidence: evidenceFailures.length === 0 ? 'pass' : 'fail',
      approval: policyOnly ? 'not-applicable' : (combinedApprovalFailures.length === 0 ? 'pass' : 'fail'),
      tagConsistency: policyOnly
        ? 'not-applicable'
        : tagFailures.length > 0
        ? 'fail'
        : (tagRef !== undefined || requireTagRef ? 'pass' : 'not-applicable'),
      postPublishAudit: postPublishAudit.length === 0 ? 'pass' : 'fail',
    },
    postPublishAudit,
    failures,
  };
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dir, '..');
  const argv = process.argv.slice(2);
  const policyOnly = argv.includes('--policy-only');
  let explicitTagRef: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--tag-ref') {
      explicitTagRef = argv[i + 1];
    } else if (arg.startsWith('--tag-ref=')) {
      explicitTagRef = arg.slice('--tag-ref='.length);
    } else if (arg === '--root') {
      // handled below
      i += 1;
    } else if (arg.startsWith('--root=')) {
      // handled below
    }
  }
  let resolvedRoot = root;
  const rootArg = argv.indexOf('--root');
  const rootEq = argv.find((arg) => arg.startsWith('--root='));
  if (rootArg >= 0 && argv[rootArg + 1]) resolvedRoot = resolve(argv[rootArg + 1]!);
  else if (rootEq) resolvedRoot = resolve(rootEq.slice('--root='.length));
  const envTagRef = process.env['GITHUB_REF'];
  const tagRef = explicitTagRef ?? (envTagRef?.startsWith('refs/tags/v') ? envTagRef : undefined);
  const result = await verifyReleaseReadiness({
    root: resolvedRoot,
    tagRef,
    policyOnly,
  });
  console.log(JSON.stringify({
    bunVersion: Bun.version,
    mode: result.mode,
    releaseVersion: result.releaseVersion,
    expectedTag: result.expectedTag,
    releaseTier: result.releaseTier,
    requiredEvidenceIds: result.requiredEvidenceIds,
    optionalEvidenceIds: result.optionalEvidenceIds,
    checklistPath: RELEASE_GUIDE,
    approvalPath: APPROVAL_RECORD,
    approvalVersion: APPROVAL_VERSION,
    checklistSha256: result.checklistSha256,
    tagRef: result.tagRef,
    checks: result.checks,
    postPublishAudit: result.postPublishAudit,
    failures: result.failures,
    pass: result.pass,
  }, null, 2));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
