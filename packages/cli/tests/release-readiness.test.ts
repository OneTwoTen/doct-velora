import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deriveExpectedVersion } from '../../../scripts/verify-publish-config.ts';
import {
  APPROVAL_RECORD,
  APPROVAL_VERSION,
  BASELINE_EVIDENCE_ROWS,
  checkApproval,
  checkChecklist,
  checkPostPublishAudit,
  computeChecklistHash,
  deriveReleaseTier,
  optionalEvidenceRowsFor,
  parseChecklist,
  POST_PUBLISH_EVIDENCE_ROWS,
  PRE_PUBLISH_EVIDENCE_ROWS,
  RELEASE_GUIDE,
  REQUIRED_CHECKLIST_ITEMS,
  REQUIRED_EVIDENCE_ROWS,
  requiredEvidenceRowsFor,
  STABLE_ONLY_EVIDENCE_ROWS,
  verifyReleaseReadiness,
  type ReleaseApprovalRecord,
} from '../../../scripts/verify-release-readiness.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const EXPECTED_TAG = `v${VERSION}`;
const EXPECTED_TAG_REF = `refs/tags/${EXPECTED_TAG}`;
const PRE_PUBLISH_EVIDENCE_HEADING = '## 6. Các mục bằng chứng trước publish';
const POST_PUBLISH_HEADING = '## 6.1 Bằng chứng sau publish';
const POST_PUBLISH_ROW = '| Publish thực tế lên npm |';

type StableOnlyId = (typeof STABLE_ONLY_EVIDENCE_ROWS)[number]['id'];

interface FixtureOptions {
  allChecked?: boolean;
  allPass?: boolean;
  allBaselinePass?: boolean;
  stableOnlyStatuses?: Partial<Record<StableOnlyId, string>>;
  approval?: Partial<ReleaseApprovalRecord> | null;
  version?: string;
  uncheckItemAnchor?: string;
  omitItemAnchor?: string;
  duplicateItemAnchor?: string;
  omitEvidenceId?: string;
  duplicateEvidenceId?: string;
  duplicateCanonicalId?: string;
  duplicateCanonicalInPostId?: string;
  misplaceCanonicalToPostId?: string;
  addUnexpectedPreRow?: boolean;
  nonPassEvidenceId?: string;
  omitPostPublishEvidence?: boolean;
  misplacePostPublishRow?: boolean;
  misplacePrePublishRow?: boolean;
  addPostApprovalCheckbox?: boolean;
}

function splitGuide(guide: string): { pre: string; post: string } {
  const index = guide.indexOf(POST_PUBLISH_HEADING);
  expect(index).toBeGreaterThan(0);
  return { pre: guide.slice(0, index), post: guide.slice(index) };
}

function evidenceIdForLabel(label: string): string | undefined {
  return PRE_PUBLISH_EVIDENCE_ROWS.find((row) => row.label === label)?.id
    ?? POST_PUBLISH_EVIDENCE_ROWS.find((row) => row.label === label)?.id;
}

function rowForId(pre: string, id: string): string | undefined {
  return pre.split('\n').find((line) => {
    if (!line.trimStart().startsWith('|')) return false;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    return evidenceIdForLabel(cells[0] ?? '') === id;
  });
}

/** Rewrite only status cells inside the canonical §6 evidence table. */
function setPreEvidenceStatuses(pre: string, ids: readonly string[], status: string): string {
  const start = pre.indexOf(PRE_PUBLISH_EVIDENCE_HEADING);
  expect(start).toBeGreaterThan(0);
  const lines = pre.slice(start).split('\n').map((line) => {
    if (!line.trimStart().startsWith('|')) return line;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const id = evidenceIdForLabel(cells[0] ?? '');
    if (!id || !ids.includes(id)) return line;
    cells[1] = status;
    return `| ${cells.join(' | ')} |`;
  });
  return `${pre.slice(0, start)}${lines.join('\n')}`;
}

function makeFixture(options: FixtureOptions = {}): { root: string; guide: string; sha256: string; approval: ReleaseApprovalRecord } {
  const root = mkdtempSync(join(tmpdir(), 'velora-readiness-'));
  let guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
  let { pre, post } = splitGuide(guide);

  if (options.allChecked) {
    pre = pre.replace(/(\d+\.\s*|-\s*)\[ \]/g, '$1[x]');
  }
  if (options.uncheckItemAnchor) {
    const anchor = options.uncheckItemAnchor;
    const line = pre.split('\n').find((candidate) => candidate.includes(anchor));
    expect(line).toBeDefined();
    pre = pre.replace(line!, line!.replace(/\[x\]/i, '[ ]'));
  }
  if (options.allPass) {
    pre = setPreEvidenceStatuses(pre, PRE_PUBLISH_EVIDENCE_ROWS.map((row) => row.id), 'PASS');
  }
  if (options.allBaselinePass) {
    pre = setPreEvidenceStatuses(pre, BASELINE_EVIDENCE_ROWS.map((row) => row.id), 'PASS');
  }
  if (options.stableOnlyStatuses) {
    for (const [id, status] of Object.entries(options.stableOnlyStatuses)) {
      if (status !== undefined) pre = setPreEvidenceStatuses(pre, [id], status);
    }
  }
  if (options.omitItemAnchor) {
    const anchor = options.omitItemAnchor;
    pre = pre.split('\n').filter((line) => !line.includes(anchor)).join('\n');
  }
  if (options.duplicateItemAnchor) {
    const line = pre.split('\n').find((candidate) => candidate.includes(options.duplicateItemAnchor!));
    expect(line).toBeDefined();
    pre = pre.replace(line!, `${line}\n${line}`);
  }
  if (options.addPostApprovalCheckbox) {
    pre = pre.replace(
      '### Quy tắc chống lặp & hành động sau phê duyệt',
      `- [x] Sau khi merge (maintainer, ngoài phạm vi PR này): push tag mới \`${EXPECTED_TAG}\`\n\n### Hành động sau phê duyệt`,
    );
  }
  if (options.omitEvidenceId || options.duplicateEvidenceId || options.nonPassEvidenceId) {
    const lines = pre.split('\n');
    const targetRow = (line: string): boolean => {
      if (!line.trimStart().startsWith('|')) return false;
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const id = evidenceIdForLabel(cells[0] ?? '');
      if (options.omitEvidenceId) return id === options.omitEvidenceId;
      if (options.duplicateEvidenceId) return id === options.duplicateEvidenceId;
      return id === options.nonPassEvidenceId;
    };
    const edited: string[] = [];
    for (const line of lines) {
      if (options.omitEvidenceId && targetRow(line)) continue;
      if (options.duplicateEvidenceId && targetRow(line)) edited.push(line);
      if (options.nonPassEvidenceId && targetRow(line)) {
        edited.push(line.replace(/\|\s*(?:\*\*)?PASS(?:\*\*)?\s*\|/, '| `NOT RUN` |'));
      } else {
        edited.push(line);
      }
    }
    pre = edited.join('\n');
  }
  if (options.duplicateCanonicalId) {
    const row = rowForId(pre, options.duplicateCanonicalId);
    expect(row).toBeDefined();
    pre = pre.replace(row!, `${row}\n${row}`);
  }
  if (options.duplicateCanonicalInPostId) {
    const row = rowForId(pre, options.duplicateCanonicalInPostId);
    expect(row).toBeDefined();
    post = post.replace('| --- | --- | --- |', `| --- | --- | --- |\n${row}`);
  }
  if (options.misplaceCanonicalToPostId) {
    const row = rowForId(pre, options.misplaceCanonicalToPostId);
    expect(row).toBeDefined();
    pre = pre.split('\n').filter((line) => line !== row).join('\n');
    post = post.replace('| --- | --- | --- |', `| --- | --- | --- |\n${row}`);
  }
  if (options.addUnexpectedPreRow) {
    pre = `${pre.trimEnd()}\n| \`unexpected-external-check\` | \`NOT RUN\` | injected |\n`;
  }
  if (options.misplacePostPublishRow) {
    const postLines = post.split('\n');
    const row = postLines.find((line) => line.startsWith(POST_PUBLISH_ROW));
    expect(row).toBeDefined();
    post = postLines.filter((line) => line !== row).join('\n');
    pre = `${pre.trimEnd()}\n${row}\n\n`;
  }
  if (options.misplacePrePublishRow) {
    const preLines = pre.split('\n');
    const row = preLines.find((line) => line.startsWith('| `beta-publish-config` |'));
    expect(row).toBeDefined();
    pre = preLines.filter((line) => line !== row).join('\n');
    post = post.replace('| --- | --- | --- |', `| --- | --- | --- |\n${row}`);
  }
  if (options.omitPostPublishEvidence) {
    post = post.split('\n').filter((line) => !line.startsWith(POST_PUBLISH_ROW)).join('\n');
  }
  guide = `${pre.trimEnd()}\n\n${post.trimStart()}`;

  mkdirSync(join(root, 'docs/guide'), { recursive: true });
  writeFileSync(join(root, RELEASE_GUIDE), guide);
  const version = options.version ?? VERSION;
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'doct-velora', version, private: true }));

  const approval: ReleaseApprovalRecord = {
    approvalVersion: APPROVAL_VERSION,
    approved: true,
    approvedBy: 'maintainer-reviewer',
    approvedAt: '2026-12-31T10:00:00.000Z',
    releaseTier: deriveReleaseTier(version) ?? 'beta',
    releaseVersion: version,
    tag: `v${version}`,
    checklistSha256: computeChecklistHash(guide),
    ...(options.approval ?? {}),
  };
  if (options.approval !== null) {
    writeFileSync(join(root, APPROVAL_RECORD), JSON.stringify(approval, null, 2));
  }
  return { root, guide, sha256: computeChecklistHash(guide), approval };
}

function cleanup(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

describe('release readiness gate (pre-publish)', () => {
  it('parses 6 pre-publish items, 8 pre-publish evidence rows and 1 post-publish audit row', () => {
    const guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
    const parsed = parseChecklist(guide);
    expect(parsed.items).toHaveLength(REQUIRED_CHECKLIST_ITEMS.length);
    expect(parsed.evidence).toHaveLength(REQUIRED_EVIDENCE_ROWS.length);
    expect(parsed.postPublishEvidence).toHaveLength(POST_PUBLISH_EVIDENCE_ROWS.length);
    expect(BASELINE_EVIDENCE_ROWS.map((row) => row.id)).toEqual([
      'example-vite-hmr-bun150',
      'pack-dryrun-consumer',
      'beta-publish-config',
      'publish-yml-remote-ci',
      'npm-beta-environment',
    ]);
    expect(STABLE_ONLY_EVIDENCE_ROWS.map((row) => row.id)).toEqual([
      'external-managed-proxy-sse',
      'orchestrator-oom-soak',
      'gate-c-live-ablation',
    ]);
    expect(REQUIRED_CHECKLIST_ITEMS.map((item) => item.id)).not.toContain('beta3-merge-tag');
    expect(REQUIRED_EVIDENCE_ROWS.map((row) => row.id)).not.toContain('real-npm-publish');
    expect(parsed.postPublishEvidence[0]!.id).toBe('real-npm-publish');
    expect(computeChecklistHash(guide)).toBe(computeChecklistHash(guide.replace(/\r\n/g, '\n')));
    expect(checkPostPublishAudit(guide)).toEqual([]);
  });

  it('derives explicit beta/stable tiers and rejects unsupported versions', () => {
    expect(deriveReleaseTier(VERSION)).toBe('beta');
    expect(deriveReleaseTier('1.0.0')).toBe('stable');
    expect(deriveReleaseTier('0.0.1')).toBe('stable');
    expect(deriveReleaseTier('0.0.1-rc.1')).toBeNull();
    expect(deriveReleaseTier('0.0.1-alpha.1')).toBeNull();
    expect(deriveReleaseTier('not-a-version')).toBeNull();
    expect(requiredEvidenceRowsFor('beta').map((row) => row.id)).toEqual(BASELINE_EVIDENCE_ROWS.map((row) => row.id));
    expect(optionalEvidenceRowsFor('beta').map((row) => row.id)).toEqual(STABLE_ONLY_EVIDENCE_ROWS.map((row) => row.id));
    expect(requiredEvidenceRowsFor('stable')).toHaveLength(8);
    expect(optionalEvidenceRowsFor('stable')).toEqual([]);
    expect(requiredEvidenceRowsFor(null)).toHaveLength(8);
    expect(optionalEvidenceRowsFor(null)).toEqual([]);
  });

  it('preserves gating hash behavior: all gating content affects it, post-publish rows do not', () => {
    const guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
    const baseHash = computeChecklistHash(guide);
    expect(baseHash).toBe(checkChecklist(guide, 'beta').checklistSha256);

    const withoutPostRow = guide.split('\n').filter((line) => !line.startsWith(POST_PUBLISH_ROW)).join('\n');
    const withoutPostSection = splitGuide(guide).pre;
    expect(computeChecklistHash(withoutPostRow)).toBe(baseHash);
    expect(computeChecklistHash(withoutPostSection)).toBe(baseHash);
    expect(checkPostPublishAudit(withoutPostRow).join('\n')).toContain('missing row real-npm-publish');
    expect(checkPostPublishAudit(withoutPostSection).join('\n')).toContain('missing row real-npm-publish');
    expect(checkChecklist(withoutPostSection, 'beta').failures).toEqual(checkChecklist(guide, 'beta').failures);

    // Toggle the stable-only status so the hash mutation stays meaningful even
    // after the repository later completes stable-only evidence.
    const stableRow = /^\| `orchestrator-oom-soak` \| ([^|]+) \|/m.exec(guide);
    expect(stableRow).not.toBeNull();
    const stableStatus = stableRow![1]!.trim();
    const toggledStableStatus = stableStatus === '**PASS**' ? '`NOT RUN`' : '**PASS**';
    const mutatedStableStatus = guide.replace(stableRow![0], `| \`orchestrator-oom-soak\` | ${toggledStableStatus} |`);

    for (const [label, mutated] of [
      ['item text', guide.replace('Đồng bộ **toàn bộ** manifest', 'Đồng bộ **toàn bộ** manifest (tampered)')],
      ['item checkbox', guide.replace('3. [x] Chạy lại các cổng kỹ thuật', '3. [ ] Chạy lại các cổng kỹ thuật')],
      ['evidence status', guide.replace('| `beta-publish-config` | **PASS** |', '| `beta-publish-config` | `NOT RUN` |')],
      ['stable-only status', mutatedStableStatus],
      ['evidence note', guide.replace('`docs/research/gate-e/raw/us1-example-hmr.json`', 'tampered note')],
    ] as const) {
      expect(computeChecklistHash(mutated), `hash must change for ${label}`).not.toBe(baseHash);
    }
  });

  it('evaluates the real repository readiness state consistently without hardcoding snapshot statuses', async () => {
    const result = await verifyReleaseReadiness({ root: ROOT });
    const guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
    const policyFailures = checkChecklist(guide, 'beta').failures;
    expect(result.mode).toBe('full');
    expect(result.releaseTier).toBe('beta');
    expect(result.releaseVersion).toBe(VERSION);
    expect(result.expectedTag).toBe(EXPECTED_TAG);
    expect(result.requiredEvidenceIds).toEqual(BASELINE_EVIDENCE_ROWS.map((row) => row.id));
    expect(result.optionalEvidenceIds).toEqual(STABLE_ONLY_EVIDENCE_ROWS.map((row) => row.id));
    expect(result.checklistSha256).toBe(computeChecklistHash(guide));
    expect(result.checks.tier).toBe('pass');
    expect(result.checks.checklist).toBe(policyFailures.some((f) => f.startsWith('checklist:')) ? 'fail' : 'pass');
    expect(result.checks.evidence).toBe(policyFailures.some((f) => f.startsWith('evidence:')) ? 'fail' : 'pass');
    expect(result.failures.join('\n')).not.toContain('beta3-merge-tag');
    expect(result.failures.join('\n')).not.toContain('real-npm-publish');

    const record = JSON.parse(readFileSync(join(ROOT, APPROVAL_RECORD), 'utf8')) as ReleaseApprovalRecord;
    expect(record.approvalVersion).toBe(APPROVAL_VERSION);
    expect(record.releaseTier).toBe('beta');
    if (record.approved === true && record.releaseVersion === VERSION) {
      // Approved record for the current manifest version: bound to version, tag
      // and checklist hash.
      expect(record.releaseVersion).toBe(VERSION);
      expect(record.tag).toBe(EXPECTED_TAG);
      expect(record.checklistSha256).toBe(result.checklistSha256);
      expect(checkApproval(record, result.checklistSha256, VERSION, EXPECTED_TAG, 'beta')).toEqual([]);
      expect(result.checks.approval).toBe('pass');
      expect(result.postPublishAudit).toEqual([]);
    } else if (record.approved === true) {
      // In-progress release: the workspace has been bumped to the next beta while
      // the committed approval still belongs to the previous release. The full
      // gate must fail closed until the new Environment approval regenerates it.
      expect(result.pass).toBe(false);
      expect(result.checks.approval).toBe('fail');
      expect(result.failures.join('\n')).toContain('releaseVersion');
    } else {
      expect(result.pass).toBe(false);
      expect(result.checks.approval).toBe('fail');
      expect(result.failures.join('\n')).toContain('approved:true');
    }
  });

  it('policy-only preview checks tier/checklist/evidence but never approves a release or requires tag/approval', async () => {
    const incomplete = makeFixture({
      allChecked: true,
      allBaselinePass: true,
      uncheckItemAnchor: 'Rà soát lại trademark / typosquat',
      nonPassEvidenceId: 'publish-yml-remote-ci',
      approval: null,
    });
    try {
      const current = await verifyReleaseReadiness({ root: incomplete.root, policyOnly: true });
      expect(current.mode).toBe('policy-only');
      expect(current.pass).toBe(false);
      expect(current.checks).toEqual({
        tier: 'pass',
        checklist: 'fail',
        evidence: 'fail',
        approval: 'not-applicable',
        tagConsistency: 'not-applicable',
        postPublishAudit: 'pass',
      });
      expect(current.failures.join('\n')).toContain('unchecked required item trademark-review');
      expect(current.failures.join('\n')).toContain('row publish-yml-remote-ci status');
      expect(current.failures.join('\n')).not.toContain('approval:');
      expect(current.failures.join('\n')).not.toContain('tag:');
    } finally {
      cleanup(incomplete.root);
    }

    const fixture = makeFixture({ allChecked: true, allBaselinePass: true, approval: null });
    try {
      const preview = await verifyReleaseReadiness({
        root: fixture.root,
        policyOnly: true,
        tagRef: EXPECTED_TAG_REF,
        requireTagRef: true,
      });
      expect(preview.pass).toBe(true);
      expect(preview.mode).toBe('policy-only');
      expect(preview.checks.approval).toBe('not-applicable');
      expect(preview.checks.tagConsistency).toBe('not-applicable');
      expect(preview.failures).toEqual([]);

      // The same fixture must still fail the full fail-closed gate without approval.
      const full = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        requireTagRef: true,
      });
      expect(full.pass).toBe(false);
      expect(full.mode).toBe('full');
      expect(full.checks.approval).toBe('fail');
      expect(full.checks.tagConsistency).toBe('fail');
    } finally {
      cleanup(fixture.root);
    }
  });

  it('exposes the policy preview through the CLI without authorizing a real release', async () => {
    const fixture = makeFixture({ allChecked: true, allBaselinePass: true, approval: null });
    try {
      const script = join(ROOT, 'scripts/verify-release-readiness.ts');
      const run = async (args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
        const proc = Bun.spawn([process.execPath, script, ...args], {
          cwd: ROOT,
          stdout: 'pipe',
          stderr: 'pipe',
          env: { ...process.env },
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]);
        return { exitCode, stdout, stderr };
      };
      const preview = await run(['--policy-only', '--root', fixture.root]);
      expect(preview.exitCode).toBe(0);
      expect(preview.stderr).toBe('');
      const parsedPreview = JSON.parse(preview.stdout) as { mode: string; pass: boolean; checks: Record<string, string> };
      expect(parsedPreview.mode).toBe('policy-only');
      expect(parsedPreview.pass).toBe(true);
      expect(parsedPreview.checks['approval']).toBe('not-applicable');

      const full = await run(['--root', fixture.root]);
      expect(full.exitCode).toBe(1);
      const parsedFull = JSON.parse(full.stdout) as { mode: string; pass: boolean; failures: string[] };
      expect(parsedFull.mode).toBe('full');
      expect(parsedFull.pass).toBe(false);
      expect(parsedFull.failures.join('\n')).toContain('approval:');
    } finally {
      cleanup(fixture.root);
    }
  });

  it('accepts a synthetic fully approved beta fixture BEFORE the release tag exists with stable-only rows unrun', async () => {
    const fixture = makeFixture({
      allChecked: true,
      allBaselinePass: true,
      stableOnlyStatuses: {
        'external-managed-proxy-sse': '`NOT RUN`',
        'orchestrator-oom-soak': '`NOT RUN`',
        'gate-c-live-ablation': '`NOT RUN` / `INCONCLUSIVE`',
      },
    });
    try {
      const truth = parseChecklist(fixture.guide);
      for (const row of STABLE_ONLY_EVIDENCE_ROWS) {
        expect(truth.evidence.find((item) => item.id === row.id)?.status).not.toBe('PASS');
      }
      const result = await verifyReleaseReadiness({ root: fixture.root });
      expect(result.pass).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.releaseTier).toBe('beta');
      expect(result.postPublishAudit).toEqual([]);
      expect(result.tagRef).toBeNull();
      expect(result.checks).toEqual({
        tier: 'pass',
        checklist: 'pass',
        evidence: 'pass',
        approval: 'pass',
        tagConsistency: 'not-applicable',
        postPublishAudit: 'pass',
      });
      expect(result.checklistSha256).toBe(fixture.sha256);
      expect(parseChecklist(fixture.guide).postPublishEvidence[0]!.id).toBe('real-npm-publish');

      // Editing a stable-only status still changes the hash and invalidates approval.
      const tampered = fixture.guide.replace(
        '| `orchestrator-oom-soak` | `NOT RUN` |',
        '| `orchestrator-oom-soak` | **PASS** |',
      );
      expect(computeChecklistHash(tampered)).not.toBe(fixture.sha256);

      // The tag still does not exist; tag validation only activates on tag workflow/publisher.
      const head = '1111111111111111111111111111111111111111';
      const tagCheck = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        resolveGitCommit: async (ref) => ref === 'HEAD' ? head : null,
      });
      expect(tagCheck.pass).toBe(false);
      expect(tagCheck.checks.tagConsistency).toBe('fail');
      expect(tagCheck.failures.join('\n')).toContain(`git tag ${EXPECTED_TAG} does not exist locally`);
      expect(tagCheck.checks.checklist).toBe('pass');
      expect(tagCheck.checks.evidence).toBe('pass');
      expect(tagCheck.checks.approval).toBe('pass');
    } finally {
      cleanup(fixture.root);
    }
  });

  it('rejects every non-PASS baseline evidence row and checklist blocker at beta tier', async () => {
    for (const id of BASELINE_EVIDENCE_ROWS.map((row) => row.id)) {
      const fixture = makeFixture({ allChecked: true, allBaselinePass: true, nonPassEvidenceId: id });
      try {
        const result = await verifyReleaseReadiness({ root: fixture.root });
        expect(result.pass, `beta must fail when ${id} is NOT RUN`).toBe(false);
        expect(result.checks.evidence).toBe('fail');
        expect(result.checks.approval).toBe('pass');
        expect(result.failures.join('\n')).toContain(`row ${id} status is "NOT RUN", expected PASS`);
      } finally {
        cleanup(fixture.root);
      }
    }

    const unchecked = makeFixture({ allChecked: true, allBaselinePass: true });
    try {
      writeFileSync(
        join(unchecked.root, RELEASE_GUIDE),
        readFileSync(join(unchecked.root, RELEASE_GUIDE), 'utf8').replace('- [x] Claim npm scope', '- [ ] Claim npm scope'),
      );
      writeFileSync(join(unchecked.root, APPROVAL_RECORD), JSON.stringify({
        ...unchecked.approval,
        checklistSha256: computeChecklistHash(readFileSync(join(unchecked.root, RELEASE_GUIDE), 'utf8')),
      }));
      const result = await verifyReleaseReadiness({ root: unchecked.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('unchecked required item npm-scope-claim');
      expect(result.checks.approval).toBe('pass');
    } finally {
      cleanup(unchecked.root);
    }

    for (const [options, expected] of [
      [{ omitItemAnchor: 'Rà soát lại trademark / typosquat' }, 'missing required item trademark-review'],
      [{ duplicateItemAnchor: 'Chốt danh tính phân phối' }, 'duplicate required item naming-identity'],
      [{ omitEvidenceId: 'beta-publish-config' }, 'missing required row beta-publish-config'],
      [{ duplicateEvidenceId: 'beta-publish-config' }, 'duplicate required row beta-publish-config'],
    ] as const) {
      const fixture = makeFixture({ allChecked: true, allBaselinePass: true, ...options });
      try {
        const result = await verifyReleaseReadiness({ root: fixture.root });
        expect(result.pass).toBe(false);
        expect(result.checks.approval).toBe('pass');
        expect(result.failures.join('\n')).toContain(expected);
      } finally {
        cleanup(fixture.root);
      }
    }
  });

  it('requires all three stable-only evidence rows PASS at stable tier', async () => {
    const stableFixture = makeFixture({
      allChecked: true,
      allPass: true,
      version: '1.0.0',
    });
    try {
      const result = await verifyReleaseReadiness({ root: stableFixture.root });
      expect(result.pass).toBe(true);
      expect(result.releaseTier).toBe('stable');
      expect(result.requiredEvidenceIds).toHaveLength(8);
      expect(result.optionalEvidenceIds).toEqual([]);
      expect(result.checks.tier).toBe('pass');
    } finally {
      cleanup(stableFixture.root);
    }

    for (const row of STABLE_ONLY_EVIDENCE_ROWS) {
      for (const status of ['`NOT RUN`', '`UNVERIFIED`', '`NOT RUN` / `INCONCLUSIVE`']) {
        const fixture = makeFixture({
          allChecked: true,
          allPass: true,
          version: '1.0.0',
          stableOnlyStatuses: { [row.id]: status },
        });
        try {
          const result = await verifyReleaseReadiness({ root: fixture.root });
          expect(result.pass, `stable must fail when ${row.id} is ${status}`).toBe(false);
          expect(result.checks.tier).toBe('pass');
          expect(result.checks.evidence).toBe('fail');
          expect(result.checks.approval).toBe('pass');
          expect(result.failures.join('\n')).toContain(`row ${row.id} status is`);
          expect(result.failures.join('\n')).toContain('expected PASS');
        } finally {
          cleanup(fixture.root);
        }
      }
    }
  });

  it('fails closed on missing, mismatched or unsupported release tiers and tier tag binding', async () => {
    const cases: Array<{ label: string; options: FixtureOptions; expected: string }> = [
      { label: 'missing approval tier', options: { allChecked: true, allBaselinePass: true, approval: { releaseTier: undefined } }, expected: 'releaseTier <missing> != beta' },
      { label: 'stable approval on beta version', options: { allChecked: true, allBaselinePass: true, approval: { releaseTier: 'stable' } }, expected: 'releaseTier stable != beta' },
      { label: 'beta approval on stable version', options: { allChecked: true, allPass: true, version: '1.0.0', approval: { releaseTier: 'beta' } }, expected: 'releaseTier beta != stable' },
      { label: 'unknown tier string', options: { allChecked: true, allBaselinePass: true, approval: { releaseTier: 'canary' } }, expected: 'releaseTier canary != beta' },
      { label: 'beta tag on stable version', options: { allChecked: true, allPass: true, version: '1.0.0', approval: { tag: 'v0.0.1-beta.3' } }, expected: 'stable tag binding required' },
      { label: 'stable tag on beta version', options: { allChecked: true, allBaselinePass: true, approval: { tag: 'v1.0.0' } }, expected: 'beta tag binding required' },
      { label: 'unsupported prerelease version', options: { allChecked: true, allPass: true, version: '0.0.1-rc.1', approval: { tag: 'v0.0.1-rc.1', releaseTier: null } }, expected: 'tier: unsupported release version "0.0.1-rc.1"' },
    ];
    for (const { label, options, expected } of cases) {
      const fixture = makeFixture(options);
      try {
        const result = await verifyReleaseReadiness({ root: fixture.root });
        expect(result.pass, label).toBe(false);
        expect(result.failures.join('\n'), label).toContain(expected);
        if (label === 'unsupported prerelease version') {
          expect(result.releaseTier).toBeNull();
          expect(result.checks.tier).toBe('fail');
          expect(result.requiredEvidenceIds).toHaveLength(8);
        }
      } finally {
        cleanup(fixture.root);
      }
    }
  });

  it('blocks post-approval tag checkboxes and post-publish rows from entering the pre-publish parser', async () => {
    const checkbox = makeFixture({ allChecked: true, allBaselinePass: true, addPostApprovalCheckbox: true });
    try {
      const result = await verifyReleaseReadiness({ root: checkbox.root });
      expect(result.pass).toBe(false);
      expect(result.checks.checklist).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('post-approval action beta3-merge-tag');
    } finally {
      cleanup(checkbox.root);
    }

    const misplacedPost = makeFixture({ allChecked: true, allBaselinePass: true, misplacePostPublishRow: true });
    try {
      const result = await verifyReleaseReadiness({ root: misplacedPost.root });
      expect(result.pass).toBe(false);
      expect(result.checks.evidence).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('post-publish row real-npm-publish must stay in the post-publish section');
      expect(result.postPublishAudit.join('\n')).toContain('missing row real-npm-publish');
    } finally {
      cleanup(misplacedPost.root);
    }

    const misplacedPre = makeFixture({ allChecked: true, allBaselinePass: true, misplacePrePublishRow: true });
    try {
      const result = await verifyReleaseReadiness({ root: misplacedPre.root });
      expect(result.pass).toBe(false);
      expect(result.checks.checklist).toBe('pass');
      expect(result.checks.evidence).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('missing required row beta-publish-config');
      expect(result.failures.join('\n')).toContain('pre-publish row beta-publish-config must stay in the pre-publish evidence section');
      expect(result.checks.postPublishAudit).toBe('fail');
      expect(result.postPublishAudit.join('\n')).toContain('pre-publish row beta-publish-config');
    } finally {
      cleanup(misplacedPre.root);
    }
  });

  it('prevents tier bypass by moving, duplicating or injecting canonical evidence rows', async () => {
    for (const row of STABLE_ONLY_EVIDENCE_ROWS) {
      // Stable tier: moving a required stable-only row to §6.1 removes it from §6.
      const stableMoved = makeFixture({
        allChecked: true, allPass: true, version: '1.0.0', misplaceCanonicalToPostId: row.id,
      });
      try {
        const result = await verifyReleaseReadiness({ root: stableMoved.root });
        expect(result.pass, `stable must reject moving ${row.id}`).toBe(false);
        expect(result.checks.evidence).toBe('fail');
        expect(result.checks.approval).toBe('pass');
        expect(result.failures.join('\n')).toContain(`missing required row ${row.id}`);
        expect(result.failures.join('\n')).toContain(`pre-publish row ${row.id} must stay in the pre-publish evidence section`);
      } finally {
        cleanup(stableMoved.root);
      }

      // Beta tier: canonical layout still cannot be relocated or duplicated.
      const betaMoved = makeFixture({ allChecked: true, allBaselinePass: true, misplaceCanonicalToPostId: row.id });
      try {
        const result = await verifyReleaseReadiness({ root: betaMoved.root });
        expect(result.pass, `beta must reject moving ${row.id}`).toBe(false);
        expect(result.checks.evidence).toBe('fail');
        expect(result.failures.join('\n')).toContain(`pre-publish row ${row.id} must stay in the pre-publish evidence section`);
      } finally {
        cleanup(betaMoved.root);
      }

      const betaDuplicated = makeFixture({ allChecked: true, allBaselinePass: true, duplicateCanonicalId: row.id });
      try {
        const result = await verifyReleaseReadiness({ root: betaDuplicated.root });
        expect(result.pass, `beta must reject duplicating ${row.id}`).toBe(false);
        expect(result.checks.evidence).toBe('fail');
        expect(result.failures.join('\n')).toContain(`duplicate canonical row ${row.id}`);
      } finally {
        cleanup(betaDuplicated.root);
      }
    }

    const duplicateInPost = makeFixture({
      allChecked: true, allBaselinePass: true, duplicateCanonicalInPostId: 'external-managed-proxy-sse',
    });
    try {
      const result = await verifyReleaseReadiness({ root: duplicateInPost.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('duplicate canonical row external-managed-proxy-sse');
    } finally {
      cleanup(duplicateInPost.root);
    }

    const unexpected = makeFixture({ allChecked: true, allBaselinePass: true, addUnexpectedPreRow: true });
    try {
      const result = await verifyReleaseReadiness({ root: unexpected.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('unexpected row "`unexpected-external-check`" in pre-publish section');
    } finally {
      cleanup(unexpected.root);
    }
  });

  it('treats deleted post-publish rows as post-publish audit only, never a gate or hash failure', async () => {
    const fixture = makeFixture({ allChecked: true, allBaselinePass: true, omitPostPublishEvidence: true });
    try {
      const result = await verifyReleaseReadiness({ root: fixture.root });
      expect(result.pass).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.checklistSha256).toBe(fixture.sha256);
      expect(result.checks.postPublishAudit).toBe('fail');
      expect(result.postPublishAudit.join('\n')).toContain('missing row real-npm-publish');
    } finally {
      cleanup(fixture.root);
    }
  });

  it('rejects tampered checklist content or tampered/stale approval bindings', async () => {
    const tamperedGuide = makeFixture({ allChecked: true, allBaselinePass: true });
    try {
      writeFileSync(
        join(tamperedGuide.root, RELEASE_GUIDE),
        readFileSync(join(tamperedGuide.root, RELEASE_GUIDE), 'utf8').replace(
          'Đồng bộ **toàn bộ** manifest',
          'Đồng bộ **toàn bộ** manifest (tampered)',
        ),
      );
      const result = await verifyReleaseReadiness({ root: tamperedGuide.root });
      expect(result.pass).toBe(false);
      expect(result.checks.checklist).toBe('pass');
      expect(result.checks.evidence).toBe('pass');
      expect(result.checks.approval).toBe('fail');
      expect(result.failures.join('\n')).toContain('checklist tampered or approval stale');
    } finally {
      cleanup(tamperedGuide.root);
    }

    const badApprovals: Array<{ label: string; overrides: Partial<ReleaseApprovalRecord>; expected: string }> = [
      { label: 'not approved', overrides: { approved: false }, expected: 'approved:true record is required' },
      { label: 'wrong hash', overrides: { checklistSha256: '0'.repeat(64) }, expected: 'checklistSha256' },
      { label: 'wrong version', overrides: { releaseVersion: '0.0.1-beta.2' }, expected: 'releaseVersion' },
      { label: 'wrong tag', overrides: { tag: 'v0.0.1-beta.2' }, expected: 'beta tag binding required' },
      { label: 'wrong approvalVersion', overrides: { approvalVersion: 2 }, expected: 'approvalVersion must be 1' },
      { label: 'missing approver', overrides: { approvedBy: '' }, expected: 'approvedBy' },
      { label: 'invalid timestamp', overrides: { approvedAt: 'not-a-date' }, expected: 'approvedAt' },
    ];
    for (const { overrides, expected } of badApprovals) {
      const fixture = makeFixture({ allChecked: true, allBaselinePass: true, approval: overrides });
      try {
        const result = await verifyReleaseReadiness({ root: fixture.root });
        expect(result.pass).toBe(false);
        expect(result.checks.approval).toBe('fail');
        expect(result.failures.join('\n')).toContain(expected);
      } finally {
        cleanup(fixture.root);
      }
    }

    expect(checkApproval(null, 'a'.repeat(64), VERSION, EXPECTED_TAG, 'beta').join('\n'))
      .toContain('must contain a JSON object');
  });

  it('enforces tag ref, version and HEAD consistency on tag workflows and direct publisher', async () => {
    const fixture = makeFixture({ allChecked: true, allBaselinePass: true });
    try {
      const head = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const resolveGitCommit = async (ref: string): Promise<string | null> =>
        ref === 'HEAD' ? head : ref === `refs/tags/${EXPECTED_TAG}` ? head : null;

      const staleTag = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: 'refs/tags/v0.0.1-beta.2',
        resolveGitCommit,
      });
      expect(staleTag.pass).toBe(false);
      expect(staleTag.checks.tagConsistency).toBe('fail');
      expect(staleTag.failures.join('\n')).toContain('does not match package version');

      const headMismatch = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        resolveGitCommit: async (ref) => ref === 'HEAD' ? head : 'ffffffffffffffffffffffffffffffffffffffff',
      });
      expect(headMismatch.pass).toBe(false);
      expect(headMismatch.failures.join('\n')).toContain('!= HEAD');

      const missingTag = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        resolveGitCommit: async (ref) => ref === 'HEAD' ? head : null,
      });
      expect(missingTag.pass).toBe(false);
      expect(missingTag.failures.join('\n')).toContain('does not exist locally');

      const noTagForPublisher = await verifyReleaseReadiness({
        root: fixture.root,
        requireTagRef: true,
        resolveGitCommit,
      });
      expect(noTagForPublisher.pass).toBe(false);
      expect(noTagForPublisher.failures.join('\n')).toContain('requires a tag push ref');

      const matching = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        resolveGitCommit,
      });
      expect(matching.pass).toBe(true);
      expect(matching.checks.tagConsistency).toBe('pass');
    } finally {
      cleanup(fixture.root);
    }
  });
});
