import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deriveExpectedVersion } from '../../../scripts/verify-publish-config.ts';
import {
  APPROVAL_RECORD,
  APPROVAL_VERSION,
  checkApproval,
  computeChecklistHash,
  parseChecklist,
  RELEASE_GUIDE,
  REQUIRED_CHECKLIST_ITEMS,
  REQUIRED_EVIDENCE_ROWS,
  verifyReleaseReadiness,
  type ReleaseApprovalRecord,
} from '../../../scripts/verify-release-readiness.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const EXPECTED_TAG = `v${VERSION}`;
const EXPECTED_TAG_REF = `refs/tags/${EXPECTED_TAG}`;

interface FixtureOptions {
  allChecked?: boolean;
  allPass?: boolean;
  approval?: Partial<ReleaseApprovalRecord> | null;
  version?: string;
  omitItemAnchor?: string;
  omitEvidenceId?: string;
  duplicateEvidenceId?: string;
  nonPassEvidenceId?: string;
}

function makeFixture(options: FixtureOptions = {}): { root: string; guide: string; sha256: string; approval: ReleaseApprovalRecord } {
  const root = mkdtempSync(join(tmpdir(), 'velora-readiness-'));
  let guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');

  if (options.allChecked) {
    guide = guide.replace(/(\d+\.\s*|-\s*)\[ \]/g, '$1[x]');
  }
  if (options.allPass) {
    guide = guide
      .replace(/\*\*PASS\*\*/g, 'PASS')
      .replace(/`NOT RUN` \/ `INCONCLUSIVE`/g, 'PASS')
      .replace(/`NOT RUN`/g, 'PASS')
      .replace(/`UNVERIFIED`/g, 'PASS');
  }
  if (options.omitItemAnchor) {
    const anchor = options.omitItemAnchor;
    guide = guide.split('\n').filter((line) => !line.includes(anchor)).join('\n');
  }
  if (options.omitEvidenceId || options.duplicateEvidenceId || options.nonPassEvidenceId) {
    const lines = guide.split('\n');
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
        edited.push(line.replace(/\|\s*PASS\s*\|/, '| `NOT RUN` |'));
      } else {
        edited.push(line);
      }
    }
    guide = edited.join('\n');
  }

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

describe('release readiness gate', () => {
  it('canonical checklist matches the 7 items and 9 evidence rows of the release guide', () => {
    const guide = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
    const parsed = parseChecklist(guide);
    expect(parsed.items).toHaveLength(REQUIRED_CHECKLIST_ITEMS.length);
    expect(parsed.evidence).toHaveLength(REQUIRED_EVIDENCE_ROWS.length);
    expect(parsed.items.filter((item) => item.checked)).toHaveLength(4);
    expect(parsed.evidence.filter((row) => row.status === 'PASS')).toHaveLength(3);
    expect(computeChecklistHash(guide)).toBe(computeChecklistHash(guide.replace(/\r\n/g, '\n')));
  });

  it('rejects the current checklist and default approved:false record (fail closed)', async () => {
    const result = await verifyReleaseReadiness({ root: ROOT });
    expect(result.pass).toBe(false);
    expect(result.releaseVersion).toBe(VERSION);
    expect(result.expectedTag).toBe(EXPECTED_TAG);
    expect(result.checks).toEqual({
      checklist: 'fail',
      evidence: 'fail',
      approval: 'fail',
      tagConsistency: 'not-applicable',
    });
    expect(result.failures.filter((f) => f.startsWith('checklist: unchecked'))).toHaveLength(3);
    expect(result.failures.filter((f) => f.startsWith('evidence: row') && !f.includes('expected PASS'))).toHaveLength(0);
    expect(result.failures.filter((f) => f.startsWith('evidence:') && f.includes('expected PASS'))).toHaveLength(6);
    expect(result.failures.join('\n')).toContain('default approved:false fails closed');

    const record = JSON.parse(readFileSync(join(ROOT, APPROVAL_RECORD), 'utf8')) as ReleaseApprovalRecord;
    expect(record.approved).toBe(false);
    expect(record.approvalVersion).toBe(APPROVAL_VERSION);
    expect(record.checklistSha256).toBe(result.checklistSha256);
    expect(record.releaseVersion).toBe(VERSION);
    expect(record.tag).toBe(EXPECTED_TAG);
  });

  it('accepts a synthetic fully approved checklist bound by hash, version and tag', async () => {
    const fixture = makeFixture({ allChecked: true, allPass: true });
    try {
      const result = await verifyReleaseReadiness({
        root: fixture.root,
        tagRef: EXPECTED_TAG_REF,
        resolveGitCommit: async () => '1111111111111111111111111111111111111111',
      });
      expect(result.pass).toBe(true);
      expect(result.failures).toEqual([]);
      expect(result.checks).toEqual({
        checklist: 'pass',
        evidence: 'pass',
        approval: 'pass',
        tagConsistency: 'pass',
      });
      expect(result.checklistSha256).toBe(fixture.sha256);
    } finally {
      cleanup(fixture.root);
    }
  });

  it('rejects unchecked items, missing/duplicate canonical rows even with matching approval', async () => {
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

    const missingItem = makeFixture({
      allChecked: true,
      allPass: true,
      omitItemAnchor: 'Rà soát lại trademark / typosquat',
    });
    try {
      const result = await verifyReleaseReadiness({ root: missingItem.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('missing required item trademark-review');
    } finally {
      cleanup(missingItem.root);
    }

    const missingRow = makeFixture({ allChecked: true, allPass: true, omitEvidenceId: 'beta-publish-config' });
    try {
      const result = await verifyReleaseReadiness({ root: missingRow.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('missing required row beta-publish-config');
    } finally {
      cleanup(missingRow.root);
    }

    const duplicateRow = makeFixture({ allChecked: true, allPass: true, duplicateEvidenceId: 'beta-publish-config' });
    try {
      const result = await verifyReleaseReadiness({ root: duplicateRow.root });
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('duplicate required row beta-publish-config');
    } finally {
      cleanup(duplicateRow.root);
    }
  });

  it('rejects non-PASS evidence rows even when statuses are otherwise complete', async () => {
    const fixture = makeFixture({ allChecked: true, allPass: true, nonPassEvidenceId: 'real-npm-publish' });
    try {
      const result = await verifyReleaseReadiness({ root: fixture.root });
      expect(result.pass).toBe(false);
      expect(result.checks.evidence).toBe('fail');
      expect(result.checks.approval).toBe('pass');
      expect(result.failures.join('\n')).toContain('row real-npm-publish status is "NOT RUN", expected PASS');
    } finally {
      cleanup(fixture.root);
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

  it('enforces tag ref, version and HEAD consistency on tag workflows', async () => {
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
