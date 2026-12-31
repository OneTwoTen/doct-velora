/**
 * Fail-closed release readiness gate for beta publishing (ADR-13 / ADR-14).
 *
 * Reads the canonical release checklist and evidence table in
 * `docs/guide/releasing.md`, computes a SHA-256 over that canonical content,
 * and requires an explicit versioned approval record at
 * `docs/guide/release-approval.json` bound to that exact hash, the root-derived
 * release version and the matching beta tag. On a tag push (`GITHUB_REF`), the
 * tag ref, version and checked-out HEAD must also agree.
 *
 * Default state (`approved: false`) and any unchecked item, missing/duplicate
 * row, non-PASS evidence status, approval drift or tag mismatch => exit 1.
 * Offline dry-run and `workflow_dispatch` do not call this gate, so they stay
 * usable while the release is unapproved.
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

export const REQUIRED_CHECKLIST_ITEMS = [
  { id: 'naming-identity', anchor: 'Chốt danh tính phân phối' },
  { id: 'npm-scope-claim', anchor: 'Claim npm scope `@doct-velora`' },
  { id: 'trademark-review', anchor: 'Rà soát lại trademark / typosquat' },
  { id: 'beta3-manifest-sync', anchor: 'Đồng bộ **toàn bộ** manifest' },
  { id: 'beta3-changelog-guide', anchor: 'Cập nhật `CHANGELOG.md` và checklist này' },
  { id: 'beta3-technical-gates', anchor: 'Chạy lại các cổng kỹ thuật ở mục 3' },
  { id: 'beta3-merge-tag', anchor: 'Sau khi merge (maintainer' },
] as const;

export const REQUIRED_EVIDENCE_ROWS = [
  { id: 'example-vite-hmr-bun150', label: '`example-vite-hmr-bun150`' },
  { id: 'pack-dryrun-consumer', label: '`pack-dryrun-consumer`' },
  { id: 'beta-publish-config', label: '`beta-publish-config`' },
  { id: 'publish-yml-remote-ci', label: '`publish.yml` trên GitHub Actions (`ubuntu-latest`)' },
  { id: 'npm-beta-environment', label: 'Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN`' },
  { id: 'real-npm-publish', label: 'Publish thực tế lên npm' },
  { id: 'external-managed-proxy-sse', label: '`external-managed-proxy-sse`' },
  { id: 'orchestrator-oom-soak', label: '`orchestrator-oom-soak`' },
  { id: 'gate-c-live-ablation', label: '`gate-c-live-ablation`' },
] as const;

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
}

const CHECKBOX_LINE = /^\s*(?:\d+\.\s*)?(?:-\s*)?\[([ xX])\]\s+(.+?)\s*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const BETA_TAG = /^v\d+\.\d+\.\d+-beta\.\d+$/;

function normalizeStatus(raw: string): string {
  return raw.replace(/[*`\s]+/g, ' ').trim().toUpperCase();
}

/** Parse every checkbox item and every evidence table row from the release guide. */
export function parseChecklist(source: string): ParsedChecklist {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const items: ParsedChecklistItem[] = [];
  const evidence: ParsedEvidenceRow[] = [];
  let inEvidenceSection = false;

  for (const line of lines) {
    if (/^##\s+\d+\.\s+Các mục bằng chứng/.test(line)) {
      inEvidenceSection = true;
      continue;
    }
    if (inEvidenceSection && /^##\s+/.test(line)) {
      inEvidenceSection = false;
    }

    const checkbox = CHECKBOX_LINE.exec(line);
    if (checkbox) {
      const text = checkbox[2]!;
      const canonical = REQUIRED_CHECKLIST_ITEMS.find((item) => text.includes(item.anchor));
      items.push({
        id: canonical?.id ?? `unexpected:${text}`,
        checked: checkbox[1]!.toLowerCase() === 'x',
        text,
      });
      continue;
    }

    if (inEvidenceSection && line.trimStart().startsWith('|')) {
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.length < 2) continue;
      const [label, status, note = ''] = cells;
      if (!label || /^---+$/.test(label) || label === 'Mục') continue;
      const canonical = REQUIRED_EVIDENCE_ROWS.find((row) => row.label === label);
      evidence.push({
        id: canonical?.id ?? `unexpected:${label}`,
        label: label!,
        status: normalizeStatus(status ?? ''),
        note,
      });
    }
  }
  return { items, evidence };
}

/** SHA-256 over the parsed canonical checklist items and evidence rows (statuses included). */
export function computeChecklistHash(source: string): string {
  const parsed = parseChecklist(source);
  return createHash('sha256')
    .update(JSON.stringify(parsed))
    .digest('hex');
}

export function checkChecklist(source: string): { failures: string[]; checklistSha256: string } {
  const parsed = parseChecklist(source);
  const failures: string[] = [];

  for (const required of REQUIRED_CHECKLIST_ITEMS) {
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
    if (item.id.startsWith('unexpected:') && !item.checked) {
      failures.push(`checklist: unexpected unchecked item "${item.text}"`);
    }
  }

  for (const required of REQUIRED_EVIDENCE_ROWS) {
    const matches = parsed.evidence.filter((row) => row.id === required.id);
    if (matches.length === 0) {
      failures.push(`evidence: missing required row ${required.id} (${required.label})`);
    } else if (matches.length > 1) {
      failures.push(`evidence: duplicate required row ${required.id} (${matches.length} rows)`);
    } else if (matches[0]!.status !== 'PASS') {
      failures.push(`evidence: row ${required.id} status is "${matches[0]!.status || '<empty>'}", expected PASS`);
    }
  }

  return { failures, checklistSha256: computeChecklistHash(source) };
}

export interface ReleaseApprovalRecord {
  approvalVersion?: unknown;
  approved?: unknown;
  approvedBy?: unknown;
  approvedAt?: unknown;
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
  if (record.tag !== tag || !BETA_TAG.test(String(record.tag ?? ''))) {
    failures.push(`approval: tag ${String(record.tag ?? '<missing>')} != ${tag} (beta tag binding required)`);
  }
  return failures;
}

export interface ReadinessOptions {
  root: string;
  tagRef?: string;
  requireTagRef?: boolean;
  resolveGitCommit?: (ref: string) => Promise<string | null>;
}

export interface ReadinessResult {
  pass: boolean;
  releaseVersion: string;
  expectedTag: string;
  checklistSha256: string;
  tagRef: string | null;
  checks: {
    checklist: 'pass' | 'fail';
    evidence: 'pass' | 'fail';
    approval: 'pass' | 'fail';
    tagConsistency: 'pass' | 'fail' | 'not-applicable';
  };
  failures: string[];
}

/** Fail-closed shared gate used by the tag workflow step and the direct publisher. */
export async function verifyReleaseReadiness(options: ReadinessOptions): Promise<ReadinessResult> {
  const { root, tagRef, requireTagRef = false } = options;
  const releaseVersion = deriveExpectedVersion(root);
  const expectedTag = `v${releaseVersion}`;
  const guide = readFileSync(join(root, RELEASE_GUIDE), 'utf8');
  const { failures: checklistFailures, checklistSha256 } = checkChecklist(guide);
  const checklistFailuresOnly = checklistFailures.filter((f) => f.startsWith('checklist:'));
  const evidenceFailures = checklistFailures.filter((f) => f.startsWith('evidence:'));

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
    ? checkApproval(approvalRecord, checklistSha256, releaseVersion, expectedTag)
    : [`approval: ${APPROVAL_RECORD} must contain a JSON object`];
  // Preserve read/parse failure alongside schema failures.
  const parseApprovalFailure = checklistFailures.filter((f) => f.startsWith('approval:'));
  const combinedApprovalFailures = [...parseApprovalFailure, ...approvalFailures];

  const failures = [...checklistFailuresOnly, ...evidenceFailures, ...combinedApprovalFailures];
  const tagFailures: string[] = [];
  if (tagRef !== undefined || requireTagRef) {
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
    releaseVersion,
    expectedTag,
    checklistSha256,
    tagRef: tagRef ?? null,
    checks: {
      checklist: checklistFailuresOnly.length === 0 ? 'pass' : 'fail',
      evidence: evidenceFailures.length === 0 ? 'pass' : 'fail',
      approval: combinedApprovalFailures.length === 0 ? 'pass' : 'fail',
      tagConsistency: tagFailures.length > 0
        ? 'fail'
        : (tagRef !== undefined || requireTagRef ? 'pass' : 'not-applicable'),
    },
    failures,
  };
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dir, '..');
  const tagRef = process.env['GITHUB_REF'];
  const result = await verifyReleaseReadiness({
    root,
    tagRef: tagRef?.startsWith('refs/tags/v') ? tagRef : undefined,
  });
  console.log(JSON.stringify({
    bunVersion: Bun.version,
    releaseVersion: result.releaseVersion,
    expectedTag: result.expectedTag,
    checklistPath: RELEASE_GUIDE,
    approvalPath: APPROVAL_RECORD,
    approvalVersion: APPROVAL_VERSION,
    checklistSha256: result.checklistSha256,
    tagRef: result.tagRef,
    checks: result.checks,
    failures: result.failures,
    pass: result.pass,
  }, null, 2));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
