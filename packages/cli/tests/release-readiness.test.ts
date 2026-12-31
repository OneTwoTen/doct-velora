import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deriveExpectedVersion } from '../../../scripts/verify-publish-config.ts';
import {
  APPROVAL_RECORD,
  APPROVAL_VERSION,
  checkApproval,
  checkChecklist,
  checkPostPublishAudit,
  computeChecklistHash,
  parseChecklist,
  RELEASE_GUIDE,
  REQUIRED_CHECKLIST_ITEMS,
  REQUIRED_EVIDENCE_ROWS,
  POST_PUBLISH_EVIDENCE_ROWS,
  verifyReleaseReadiness,
  type ReleaseApprovalRecord,
} from '../../../scripts/verify-release-readiness.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const EXPECTED_TAG = `v${VERSION}`;
const EXPECTED_TAG_REF = `refs/tags/${EXPECTED_TAG}`;
const POST_PUBLISH_HEADING = '## 6.1 Bằng chứng sau publish';
const POST_PUBLISH_ROW = '| Publish thực tế lên npm |';

interface FixtureOptions {
  allChecked?: boolean;
  allPass?: boolean;
  approval?: Partial<ReleaseApprovalRecord> | null;
  version?: string;
  omitItemAnchor?: string;
  duplicateItemAnchor?: string;
  omitEvidenceId?: string;
  duplicateEvidenceId?: string;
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

function makeFixture(options: FixtureOptions = {}): { root: string; guide: string; sha256: string; approval: ReleaseApprovalRecord } {
  const root = mkdtempSync(join(tmpdir(), 'velora-readiness-'));
  let guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
  let { pre, post } = splitGuide(guide);

  if (options.allChecked) {
    pre = pre.replace(/(\d+\.\s*|-\s*)\[ \]/g, '$1[x]');
  }
  if (options.allPass) {
    pre = pre
      .replace(/\*\*PASS\*\*/g, 'PASS')
      .replace(/`NOT RUN` \/ `INCONCLUSIVE`/g, 'PASS')
      .replace(/`NOT RUN`/g, 'PASS')
      .replace(/`UNVERIFIED`/g, 'PASS');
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
      '### Hành động sau phê duyệt',
      '- [x] Sau khi merge (maintainer, ngoài phạm vi PR này): push tag mới `v0.0.1-beta.3`\n\n### Hành động sau phê duyệt',
    );
  }
  if (options.omitEvidenceId || options.duplicateEvidenceId || options.nonPassEvidenceId) {
    const lines = pre.split('\n');
    const targetRow = (line: string): boolean => {
      if (!line.trimStart().startsWith('|')) return false;
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const label = cells[0] ?? '';
      const id = REQUIRED_EVIDENCE_ROWS.find((row) => row.label === label)?.id;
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
    expect(REQUIRED_CHECKLIST_ITEMS.map((item) => item.id)).not.toContain('beta3-merge-tag');
    expect(REQUIRED_EVIDENCE_ROWS.map((row) => row.id)).not.toContain('real-npm-publish');
    expect(parsed.items.filter((item) => item.checked)).toHaveLength(4);
    expect(parsed.evidence.filter((row) => row.status === 'PASS')).toHaveLength(3);
    expect(parsed.postPublishEvidence[0]!.id).toBe('real-npm-publish');
    expect(parsed.postPublishEvidence[0]!.status).toBe('NOT RUN');
    expect(computeChecklistHash(guide)).toBe(computeChecklistHash(guide.replace(/\r\n/g, '\n')));
    expect(checkPostPublishAudit(guide)).toEqual([]);
  });

  it('preserves gating hash behavior: all gating content affects it, post-publish rows do not', () => {
    const guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
    const baseHash = computeChecklistHash(guide);
    expect(baseHash).toBe(checkChecklist(guide).checklistSha256);

    const withoutPostRow = guide.split('\n').filter((line) => !line.startsWith(POST_PUBLISH_ROW)).join('\n');
    const withoutPostSection = splitGuide(guide).pre;
    expect(computeChecklistHash(withoutPostRow)).toBe(baseHash);
    expect(computeChecklistHash(withoutPostSection)).toBe(baseHash);
    expect(checkPostPublishAudit(withoutPostRow).join('\n')).toContain('missing row real-npm-publish');
    expect(checkPostPublishAudit(withoutPostSection).join('\n')).toContain('missing row real-npm-publish');
    expect(checkChecklist(withoutPostSection).failures).toEqual(checkChecklist(guide).failures);

    for (const [label, mutated] of [
      ['item text', guide.replace('Đồng bộ **toàn bộ** manifest', 'Đồng bộ **toàn bộ** manifest (tampered)')],
      ['item checkbox', guide.replace('3. [x] Chạy lại các cổng kỹ thuật', '3. [ ] Chạy lại các cổng kỹ thuật')],
      ['evidence status', guide.replace('| `beta-publish-config` | **PASS** |', '| `beta-publish-config` | `NOT RUN` |')],
      ['evidence note', guide.replace('`docs/research/gate-e/raw/us1-example-hmr.json`', 'tampered note')],
    ] as const) {
      expect(computeChecklistHash(mutated), `hash must change for ${label}`).not.toBe(baseHash);
    }
  });

  it('rejects the current unapproved/incomplete release without invoking tag or publish outcomes', async () => {
    const result = await verifyReleaseReadiness({ root: ROOT });
    expect(result.pass).toBe(false);
    expect(result.releaseVersion).toBe(VERSION);
    expect(result.expectedTag).toBe(EXPECTED_TAG);
    expect(result.checks).toEqual({
      checklist: 'fail',
      evidence: 'fail',
      approval: 'fail',
      tagConsistency: 'not-applicable',
      postPublishAudit: 'pass',
    });
    expect(result.postPublishAudit).toEqual([]);
    expect(result.failures.filter((f) => f.startsWith('checklist: unchecked'))).toHaveLength(2);
    expect(result.failures.filter((f) => f.startsWith('evidence:') && f.includes('expected PASS'))).toHaveLength(5);
    expect(result.failures.join('\n')).toContain('default approved:false fails closed');
    expect(result.failures.join('\n')).not.toContain('beta3-merge-tag');
    expect(result.failures.join('\n')).not.toContain('real-npm-publish');

    const record = JSON.parse(readFileSync(join(ROOT, APPROVAL_RECORD), 'utf8')) as ReleaseApprovalRecord;
    expect(record.approved).toBe(false);
    expect(record.approvalVersion).toBe(APPROVAL_VERSION);
    expect(record.checklistSha256).toBe(result.checklistSha256);
    expect(record.releaseVersion).toBe(VERSION);
    expect(record.tag).toBe(EXPECTED_TAG);
  });

  it('accepts a synthetic fully approved pre-publish fixture BEFORE the release tag exists', async () => {
    const fixture = makeFixture({ allChecked: true, allPass: true });
    try {
      const result = await verifyReleaseReadiness({ root: fixture.root });
      expect(result.pass).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.postPublishAudit).toEqual([]);
      expect(result.tagRef).toBeNull();
      expect(result.checks).toEqual({
        checklist: 'pass',
        evidence: 'pass',
        approval: 'pass',
        tagConsistency: 'not-applicable',
        postPublishAudit: 'pass',
      });
      expect(result.checklistSha256).toBe(fixture.sha256);
      expect(parseChecklist(fixture.guide).postPublishEvidence[0]!.status).toBe('NOT RUN');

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

  it('rejects unchecked, missing or duplicate canonical items and evidence even with matching approval', async () => {
    const unchecked = makeFixture({ allChecked: true, allPass: true });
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
      const fixture = makeFixture({ allChecked: true, allPass: true, ...options });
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

  it('rejects non-PASS pre-publish evidence rows while ignoring post-publish NOT RUN', async () => {
    const fixture = makeFixture({ allChecked: true, allPass: true, nonPassEvidenceId: 'npm-beta-environment' });
    try {
      const result = await verifyReleaseReadiness({ root: fixture.root });
      expect(result.pass).toBe(false);
      expect(result.checks.evidence).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('row npm-beta-environment status is "NOT RUN", expected PASS');
    } finally {
      cleanup(fixture.root);
    }
  });

  it('blocks post-approval tag checkboxes and post-publish rows from entering the pre-publish parser', async () => {
    const checkbox = makeFixture({ allChecked: true, allPass: true, addPostApprovalCheckbox: true });
    try {
      const result = await verifyReleaseReadiness({ root: checkbox.root });
      expect(result.pass).toBe(false);
      expect(result.checks.checklist).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('post-approval action beta3-merge-tag');
    } finally {
      cleanup(checkbox.root);
    }

    const misplacedPost = makeFixture({ allChecked: true, allPass: true, misplacePostPublishRow: true });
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

    const misplacedPre = makeFixture({ allChecked: true, allPass: true, misplacePrePublishRow: true });
    try {
      const result = await verifyReleaseReadiness({ root: misplacedPre.root });
      expect(result.pass).toBe(false);
      expect(result.checks.checklist).toBe('pass');
      expect(result.checks.evidence).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('missing required row beta-publish-config');
      expect(result.checks.postPublishAudit).toBe('fail');
      expect(result.postPublishAudit.join('\n')).toContain('pre-publish row beta-publish-config');
    } finally {
      cleanup(misplacedPre.root);
    }
  });

  it('treats deleted post-publish rows as post-publish audit only, never a gate or hash failure', async () => {
    for (const options of [{ omitPostPublishEvidence: true }]) {
      const fixture = makeFixture({ allChecked: true, allPass: true, ...options });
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
    }
  });

  it('rejects tampered checklist content or tampered/stale approval bindings', async () => {
    const tamperedGuide = makeFixture({ allChecked: true, allPass: true });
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
      const fixture = makeFixture({ allChecked: true, allPass: true, approval: overrides });
      try {
        const result = await verifyReleaseReadiness({ root: fixture.root });
        expect(result.pass).toBe(false);
        expect(result.checks.approval).toBe('fail');
        expect(result.failures.join('\n')).toContain(expected);
      } finally {
        cleanup(fixture.root);
      }
    }

    expect(checkApproval(null, 'a'.repeat(64), VERSION, EXPECTED_TAG).join('\n'))
      .toContain('must contain a JSON object');
  });

  it('enforces tag ref, version and HEAD consistency on tag workflows and direct publisher', async () => {
    const fixture = makeFixture({ allChecked: true, allPass: true });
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
