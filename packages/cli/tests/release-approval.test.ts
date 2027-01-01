import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  APPROVAL_ENV,
  APPROVAL_SOURCE,
  buildReleaseApprovalRecord,
  fetchEnvironmentApproval,
  recordReleaseApproval,
  type EnvironmentApprovalEvidence,
} from '../../../scripts/record-release-approval.ts';
import {
  APPROVAL_RECORD,
  APPROVAL_VERSION,
  computeChecklistHash,
  RELEASE_GUIDE,
} from '../../../scripts/verify-release-readiness.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const BUN = process.execPath;
const GUIDE = readFileSync(join(ROOT, RELEASE_GUIDE), 'utf8');
const SHA256 = computeChecklistHash(GUIDE);
const TOKEN = 'ghp_supersecretapprovaltoken1234567890';
const FIXED_NOW = () => new Date('2027-01-02T03:04:05.000Z');
const REPO = 'doct-velora/doct-velora';
const RUN_ID = '123456789';

function makeResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

/** Cast a lightweight mock to the ambient `typeof fetch` (includes Bun's `preconnect`). */
function asFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return impl as typeof fetch;
}

function makeFetch(body: unknown, status = 200): {
  impl: typeof fetch;
  calls: { url: string; init?: RequestInit }[];
} {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = asFetch(async (input, init) => {
    calls.push({ url: String(input), init });
    return makeResponse(body, status);
  });
  return { impl, calls };
}

function makeTempRoot(version = '0.0.1-beta.4'): string {
  const root = mkdtempSync(join(tmpdir(), 'velora-approval-'));
  mkdirSync(join(root, 'docs', 'guide'), { recursive: true });
  writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'doct-velora', version }, null, 2)}\n`);
  writeFileSync(join(root, RELEASE_GUIDE), GUIDE);
  return root;
}

describe('fetchEnvironmentApproval', () => {
  it('returns the real approved reviewer, comment and run URL for npm-beta', async () => {
    const { impl, calls } = makeFetch([
      {
        environments: [{ id: 1, name: 'other-env' }],
        state: 'approved',
        user: { login: 'wrong-reviewer' },
      },
      {
        environments: [{ id: 2, name: APPROVAL_ENV }],
        state: 'rejected',
        user: { login: 'rejector' },
        comment: 'no',
      },
      {
        environments: [{ id: 2, name: APPROVAL_ENV }],
        state: 'approved',
        user: { login: 'alice-maintainer' },
        comment: 'checked checklist',
      },
    ]);
    const evidence = await fetchEnvironmentApproval({
      repository: REPO,
      runId: RUN_ID,
      token: TOKEN,
      fetchImpl: impl,
      now: FIXED_NOW,
    });
    expect(evidence).toEqual({
      approvedBy: 'alice-maintainer',
      approvedAt: '2027-01-02T03:04:05.000Z',
      environment: APPROVAL_ENV,
      approvalSource: APPROVAL_SOURCE,
      workflowRunId: RUN_ID,
      workflowRunUrl: `https://github.com/${REPO}/actions/runs/${RUN_ID}`,
      comment: 'checked checklist',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.github.com/repos/${REPO}/actions/runs/${RUN_ID}/approvals`);
    expect(calls[0]!.init?.method).toBe('GET');
    expect(calls[0]!.init?.headers).toEqual({
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'doct-velora-release',
    });
  });

  it('throws mentioning npm-beta/approval when no matching approval exists', async () => {
    const { impl } = makeFetch([]);
    await expect(fetchEnvironmentApproval({
      repository: REPO,
      runId: RUN_ID,
      token: TOKEN,
      fetchImpl: impl,
    })).rejects.toThrow(/npm-beta.*approval|approval.*npm-beta/i);

    const pending = makeFetch([
      { environments: [{ name: APPROVAL_ENV }], state: 'pending', user: { login: 'alice' } },
      { environments: [{ name: APPROVAL_ENV }], state: 'rejected', user: { login: 'bob' } },
    ]);
    await expect(fetchEnvironmentApproval({
      repository: REPO,
      runId: RUN_ID,
      token: TOKEN,
      fetchImpl: pending.impl,
    })).rejects.toThrow(/no recorded approval for environment npm-beta/);
  });

  it('throws when the approved entry has no user.login', async () => {
    const { impl } = makeFetch([
      { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: {} },
    ]);
    await expect(fetchEnvironmentApproval({
      repository: REPO,
      runId: RUN_ID,
      token: TOKEN,
      fetchImpl: impl,
    })).rejects.toThrow(/user\.login/);
  });

  it('throws without leaking token on 403, 500 and network errors', async () => {
    for (const status of [403, 500]) {
      const { impl } = makeFetch({ message: `denied for ${TOKEN}` }, status);
      await expect(fetchEnvironmentApproval({
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        fetchImpl: impl,
      })).rejects.toThrow(new RegExp(`HTTP ${status}`));
      try {
        await fetchEnvironmentApproval({
          repository: REPO,
          runId: RUN_ID,
          token: TOKEN,
          fetchImpl: impl,
        });
      } catch (error) {
        expect((error as Error).message).not.toContain(TOKEN);
      }
    }
    const netFail = asFetch(async () => {
      throw new Error(`ECONNRESET ${TOKEN}`);
    });
    try {
      await fetchEnvironmentApproval({
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        fetchImpl: netFail,
      });
      throw new Error('expected rejection');
    } catch (error) {
      expect((error as Error).message).not.toContain(TOKEN);
      expect((error as Error).message).toContain('ECONNRESET');
    }
  });

  it('uses custom apiBase and omits empty comment', async () => {
    const { impl, calls } = makeFetch([
      { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'bob' }, comment: '   ' },
    ]);
    const evidence = await fetchEnvironmentApproval({
      repository: REPO,
      runId: RUN_ID,
      token: TOKEN,
      fetchImpl: impl,
      now: FIXED_NOW,
      apiBase: 'https://api.github.test/',
    });
    expect(calls[0]!.url).toBe(`https://api.github.test/repos/${REPO}/actions/runs/${RUN_ID}/approvals`);
    expect(evidence.comment).toBeUndefined();
    expect(evidence.approvedBy).toBe('bob');
  });
});

describe('buildReleaseApprovalRecord', () => {
  const evidence: EnvironmentApprovalEvidence = {
    approvedBy: 'alice-maintainer',
    approvedAt: '2027-01-02T03:04:05.000Z',
    environment: APPROVAL_ENV,
    approvalSource: APPROVAL_SOURCE,
    workflowRunId: RUN_ID,
    workflowRunUrl: `https://github.com/${REPO}/actions/runs/${RUN_ID}`,
    comment: 'looks good',
  };

  it('builds a beta record bound to the checklist hash and version/tag', () => {
    const record = buildReleaseApprovalRecord({
      guideSource: GUIDE,
      version: '0.0.1-beta.4',
      tag: 'v0.0.1-beta.4',
      evidence,
    });
    expect(record).toEqual({
      approvalVersion: APPROVAL_VERSION,
      approved: true,
      approvedBy: 'alice-maintainer',
      approvedAt: '2027-01-02T03:04:05.000Z',
      releaseTier: 'beta',
      releaseVersion: '0.0.1-beta.4',
      tag: 'v0.0.1-beta.4',
      checklistSha256: SHA256,
      approvalSource: APPROVAL_SOURCE,
      environment: APPROVAL_ENV,
      workflowRunId: RUN_ID,
      workflowRunUrl: `https://github.com/${REPO}/actions/runs/${RUN_ID}`,
      approvalComment: 'looks good',
    });
    expect(Object.keys(record)).toEqual([
      'approvalVersion', 'approved', 'approvedBy', 'approvedAt', 'releaseTier',
      'releaseVersion', 'tag', 'checklistSha256', 'approvalSource', 'environment',
      'workflowRunId', 'workflowRunUrl', 'approvalComment',
    ]);
  });

  it('rejects stable versions and mismatched tags', () => {
    expect(() => buildReleaseApprovalRecord({
      guideSource: GUIDE,
      version: '1.0.0',
      tag: 'v1.0.0',
      evidence,
    })).toThrow(/beta/);
    expect(() => buildReleaseApprovalRecord({
      guideSource: GUIDE,
      version: '0.0.1-beta.4',
      tag: 'v0.0.1-beta.5',
      evidence,
    })).toThrow(/tag/);
  });
});

describe('recordReleaseApproval', () => {
  it('writes a genuine approval record and reuses it unchanged after re-verifying approval', async () => {
    const root = makeTempRoot();
    try {
      const approvals = [{
        environments: [{ name: APPROVAL_ENV }],
        state: 'approved',
        user: { login: 'carol' },
      }];
      let calls = 0;
      const impl = asFetch(async () => {
        calls += 1;
        return makeResponse(approvals);
      });
      const first = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: impl,
        now: FIXED_NOW,
      });
      expect(first.status).toBe('written');
      expect(first.record.approved).toBe(true);
      expect(first.record.approvedBy).toBe('carol');
      expect(first.record.approvedAt).toBe('2027-01-02T03:04:05.000Z');
      expect(first.record.checklistSha256).toBe(SHA256);
      const written = readFileSync(first.path, 'utf8');
      expect(written.endsWith('\n')).toBe(true);
      expect(JSON.parse(written)).toEqual(first.record);

      const second = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: impl,
        now: FIXED_NOW,
      });
      expect(second.status).toBe('reused');
      expect(calls).toBe(2);
      expect(second.record).toEqual(first.record);
      expect(second.evidence?.approvedBy).toBe('carol');
      expect(readFileSync(first.path, 'utf8')).toBe(written);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reuses the committed record unchanged on a fresh resume run after verifying that run approval', async () => {
    const root = makeTempRoot();
    try {
      const { impl: firstFetch } = makeFetch([
        { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'carol' } },
      ]);
      const first = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: firstFetch,
        now: FIXED_NOW,
      });
      const before = readFileSync(first.path, 'utf8');
      expect(first.record.workflowRunId).toBe(RUN_ID);

      const resumeRunId = '987654321';
      const { impl: resumeFetch, calls } = makeFetch([
        { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'dave' } },
      ]);
      const resumed = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: resumeRunId,
        token: TOKEN,
        githubActions: true,
        fetchImpl: resumeFetch,
        now: () => new Date('2027-01-03T00:00:00.000Z'),
      });
      expect(calls).toHaveLength(1);
      expect(resumed.status).toBe('reused');
      expect(resumed.evidence?.approvedBy).toBe('dave');
      // The file must stay byte-identical so the release commit and its tag do not move.
      expect(resumed.record).toEqual(first.record);
      expect(resumed.record.workflowRunId).toBe(RUN_ID);
      expect(readFileSync(first.path, 'utf8')).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed on empty current-run approvals even when an existing valid record is present', async () => {
    const root = makeTempRoot();
    try {
      const { impl: approveFetch } = makeFetch([
        { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'carol' } },
      ]);
      const first = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: approveFetch,
        now: FIXED_NOW,
      });
      const before = readFileSync(first.path, 'utf8');

      const { impl: emptyFetch, calls } = makeFetch([]);
      await expect(recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: emptyFetch,
        now: FIXED_NOW,
      })).rejects.toThrow(/no recorded approval for environment npm-beta/);
      expect(calls).toHaveLength(1);
      expect(readFileSync(first.path, 'utf8')).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('overwrites a legacy approved:false record with real approval', async () => {
    const root = makeTempRoot();
    try {
      writeFileSync(join(root, APPROVAL_RECORD), `${JSON.stringify({
        approvalVersion: APPROVAL_VERSION,
        approved: false,
        approvedBy: null,
        approvedAt: null,
        releaseTier: 'beta',
        releaseVersion: '0.0.1-beta.4',
        tag: 'v0.0.1-beta.4',
        checklistSha256: SHA256,
      }, null, 2)}\n`);
      const { impl } = makeFetch([
        { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'dave' } },
      ]);
      const result = await recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: true,
        fetchImpl: impl,
        now: FIXED_NOW,
      });
      expect(result.status).toBe('written');
      expect(result.record.approved).toBe(true);
      expect(result.record.approvedBy).toBe('dave');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses to fabricate approval outside GitHub Actions and does not write', async () => {
    const root = makeTempRoot();
    try {
      const { impl } = makeFetch([
        { environments: [{ name: APPROVAL_ENV }], state: 'approved', user: { login: 'eve' } },
      ]);
      await expect(recordReleaseApproval({
        root,
        repository: REPO,
        runId: RUN_ID,
        token: TOKEN,
        githubActions: false,
        fetchImpl: impl,
      })).rejects.toThrow(/refusing to fabricate approval/);
      expect(existsSync(join(root, APPROVAL_RECORD))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('CLI fails closed when GITHUB_ACTIONS is unset, leaving approval file unchanged', async () => {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !['GITHUB_ACTIONS', 'GITHUB_TOKEN', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID'].includes(key)) {
        env[key] = value;
      }
    }
    const before = readFileSync(join(ROOT, APPROVAL_RECORD), 'utf8');
    const proc = Bun.spawn([BUN, 'run', 'scripts/record-release-approval.ts'], {
      cwd: ROOT,
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    expect(exitCode).not.toBe(0);
    expect(`${stdout}${stderr}`).toContain('refusing to fabricate approval');
    expect(`${stdout}${stderr}`).not.toContain(TOKEN);
    expect(readFileSync(join(ROOT, APPROVAL_RECORD), 'utf8')).toBe(before);
  });
});
