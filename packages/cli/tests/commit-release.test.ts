import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitRelease, isAllowedReleasePath, parsePorcelainPaths } from '../../../scripts/commit-release.ts';
import { computeChecklistHash } from '../../../scripts/verify-release-readiness.ts';

const TEMP_DIRS: string[] = [];
const GUIDE = '# Release checklist fixture\n\n## 1. Checklist\n\n- [x] Fixture item\n';
const GUIDE_HASH = computeChecklistHash(GUIDE);

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'velora-commit-'));
  TEMP_DIRS.push(dir);
  return dir;
}

afterEach(() => {
  while (TEMP_DIRS.length > 0) {
    try {
      rmSync(TEMP_DIRS.pop()!, { recursive: true, force: true });
    } catch {
      // Windows can transiently lock a temp git dir; leave it for OS cleanup.
    }
  }
});

function git(args: string[], root: string): string {
  const proc = Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  const stdout = new TextDecoder().decode(proc.stdout);
  const stderr = new TextDecoder().decode(proc.stderr);
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr.trim()}`);
  return stdout.trim();
}

function approval(version = '0.0.1-beta.5'): Record<string, unknown> {
  return {
    approvalVersion: 1,
    approved: true,
    approvedBy: 'maintainer',
    approvedAt: '2026-12-31T10:00:00.000Z',
    approvalSource: 'github-environment',
    environment: 'npm-beta',
    releaseTier: 'beta',
    releaseVersion: version,
    tag: `v${version}`,
    checklistSha256: GUIDE_HASH,
  };
}

function setupRepo(withApproval = true): { root: string; initialCommit: string } {
  const root = tempDir();
  git(['init', '-b', 'main'], root);
  git(['config', 'user.name', 'Release Test'], root);
  git(['config', 'user.email', 'release@test.local'], root);
  mkdirSync(join(root, 'docs/guide'), { recursive: true });
  mkdirSync(join(root, 'packages/core'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{\n  "name": "doct-velora",\n  "version": "0.0.1-beta.5"\n}\n');
  writeFileSync(join(root, 'packages/core/package.json'), '{\n  "name": "@doct-velora/core",\n  "version": "0.0.1-beta.5"\n}\n');
  writeFileSync(join(root, 'bun.lock'), '{\n  "version": "0.0.1-beta.5"\n}\n');
  writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## [0.0.1-beta.5] — 2026-12-31\n\nBeta.\n');
  writeFileSync(join(root, 'docs/guide/releasing.md'), GUIDE);
  if (withApproval) {
    writeFileSync(join(root, 'docs/guide/release-approval.json'), `${JSON.stringify(approval(), null, 2)}\n`);
  }
  git(['add', '.'], root);
  git(['commit', '-m', 'prepare 0.0.1-beta.5'], root);
  return { root, initialCommit: git(['rev-parse', 'HEAD'], root) };
}

function bumpFiles(root: string): void {
  writeFileSync(join(root, 'package.json'), '{\n  "name": "doct-velora",\n  "version": "0.0.1-beta.5",\n  "private": true\n}\n');
  writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## [0.0.1-beta.5] — 2026-12-31\n\nBeta 5.\n');
}

function setupBareRemote(): string {
  const remote = tempDir();
  git(['init', '--bare', '-b', 'main'], remote);
  return remote;
}

describe('allowlist helpers', () => {
  test('allows only release paths', () => {
    for (const p of ['package.json', 'bun.lock', 'CHANGELOG.md', 'docs/guide/release-approval.json', 'packages/core/package.json', 'examples/sample-app/package.json', 'spikes/gate-a/package.json']) {
      expect(isAllowedReleasePath(p)).toBe(true);
    }
    for (const p of ['src/index.ts', 'packages/core/src/index.ts', 'scripts/evil.ts', 'docs/guide/releasing.md', 'docs/guide/other.md', 'notes.txt', '../escape']) {
      expect(isAllowedReleasePath(p)).toBe(false);
    }
    expect(parsePorcelainPaths(' M package.json\0R  packages/core/package.json\0old.json\0')).toEqual([
      'package.json', 'packages/core/package.json',
    ]);
    expect(parsePorcelainPaths(' M package.json\nR  old.md -> docs/guide/releasing.md\n')).toEqual([
      'package.json', 'docs/guide/releasing.md',
    ]);
  });
});

describe('commitRelease', () => {
  test('bump commits allowlisted files, creates lightweight tag and pushes to bare remote', async () => {
    const { root, initialCommit } = setupRepo();
    const remote = setupBareRemote();
    git(['remote', 'add', 'origin', remote], root);
    // Modify an allowlisted file to produce a working-tree diff.
    bumpFiles(root);
    writeFileSync(join(root, 'packages/core/package.json'), '{\n  "name": "@doct-velora/core",\n  "version": "0.0.1-beta.5",\n  "private": false\n}\n');

    const result = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump',
      branch: 'main', push: true,
    });
    expect(result.committed).toBe(true);
    expect(result.tagged).toBe(true);
    expect(result.pushed).toBe(true);
    expect(result.commit).not.toBe(initialCommit);
    expect(git(['log', '-1', '--format=%s'], root)).toBe('chore(release): 0.0.1-beta.5');
    expect(git(['tag', '-l'], root)).toBe('v0.0.1-beta.5');
    expect(git(['cat-file', '-t', 'refs/tags/v0.0.1-beta.5'], root)).toBe('commit');
    expect(git(['rev-parse', 'refs/heads/main'], remote)).toBe(result.commit);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], remote)).toBe(result.commit);
  });

  test('bump commits unstaged tracked package.json plus changelog/approval and tags', async () => {
    const { root, initialCommit } = setupRepo();
    // Modify tracked package.json without staging it (leading-space porcelain record).
    writeFileSync(join(root, 'package.json'), '{\n  "name": "doct-velora",\n  "version": "0.0.1-beta.5",\n  "private": true,\n  "type": "module"\n}\n');
    writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## [0.0.1-beta.5] — 2026-12-31\n\nBeta 5 unstaged.\n');
    const result = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    });
    expect(result.committed).toBe(true);
    expect(result.tagged).toBe(true);
    expect(result.commit).not.toBe(initialCommit);
    expect(git(['show', '--name-only', '--format=', 'HEAD'], root).split('\n').filter(Boolean).sort()).toEqual([
      'CHANGELOG.md', 'package.json',
    ]);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], root)).toBe(result.commit);
  });

  test('rename into disallowed path is rejected by allowlist', async () => {
    const { root } = setupRepo();
    mkdirSync(join(root, 'scripts'), { recursive: true });
    git(['mv', 'packages/core/package.json', 'scripts/evil.md'], root);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    })).rejects.toThrow(/outside release allowlist: scripts\/evil\.md/);
    expect(git(['tag', '-l'], root)).toBe('');
  });

  test('refuses to commit when the approval checklist hash is stale', async () => {
    const { root } = setupRepo();
    bumpFiles(root);
    writeFileSync(join(root, 'docs/guide/releasing.md'), `${GUIDE}- [x] Edited after approval\n`);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    })).rejects.toThrow(/checklistSha256 does not match/);
    expect(git(['tag', '-l'], root)).toBe('');
    expect(git(['log', '-1', '--format=%s'], root)).toBe('prepare 0.0.1-beta.5');
  });

  test('resume with existing tag at HEAD does not move tag or commit', async () => {
    const { root, initialCommit } = setupRepo();
    git(['tag', 'v0.0.1-beta.5'], root);
    const result = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'resume', push: false,
    });
    expect(result.committed).toBe(false);
    expect(result.tagged).toBe(true);
    expect(result.commit).toBe(initialCommit);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], root)).toBe(initialCommit);
    expect(git(['status', '--porcelain'], root)).toBe('');
  });

  test('existing tag at different commit throws and tag stays unchanged', async () => {
    const { root } = setupRepo();
    git(['tag', 'v0.0.1-beta.5'], root);
    writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## [0.0.1-beta.5] — 2026-12-31\n\nUpdated.\n');
    git(['add', 'CHANGELOG.md'], root);
    git(['commit', '-m', 'later commit'], root);
    const head = git(['rev-parse', 'HEAD'], root);
    const oldTag = git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], root);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'resume', push: false,
    })).rejects.toThrow(/refusing to move existing tag/);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], root)).toBe(oldTag);
    expect(git(['rev-parse', 'HEAD'], root)).toBe(head);
  });

  test('bump with existing tag throws', async () => {
    const { root } = setupRepo();
    git(['tag', 'v0.0.1-beta.5'], root);
    bumpFiles(root);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    })).rejects.toThrow(/already exists/);
  });

  test('rejects unexpected file in working tree', async () => {
    const { root } = setupRepo();
    bumpFiles(root);
    mkdirSync(join(root, 'tmp'), { recursive: true });
    writeFileSync(join(root, 'tmp/scratch.txt'), 'not allowed');
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    })).rejects.toThrow(/outside release allowlist/);
    expect(git(['tag', '-l'], root)).toBe('');
  });

  test('requires approval record unless dryRun', async () => {
    const { root } = setupRepo(false);
    bumpFiles(root);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    })).rejects.toThrow(/approval record/);
    const dry = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', dryRun: true,
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.committed).toBe(false);
    expect(dry.tagged).toBe(false);
    expect(dry.pushed).toBe(false);
    expect(git(['status', '--porcelain'], root)).not.toBe('');
    expect(git(['tag', '-l'], root)).toBe('');
  });

  test('resume with tag missing creates tag at HEAD without commit', async () => {
    const { root, initialCommit } = setupRepo();
    const result = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'resume', push: false,
    });
    expect(result.committed).toBe(false);
    expect(result.tagged).toBe(true);
    expect(result.commit).toBe(initialCommit);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.5'], root)).toBe(initialCommit);
  });

  test('resume with dirty tree throws', async () => {
    const { root } = setupRepo();
    writeFileSync(join(root, 'package.json'), readFileSync(join(root, 'package.json'), 'utf8') + '\n');
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'resume', push: false,
    })).rejects.toThrow(/clean working tree/);
  });

  test('--no-push keeps commit and tag local; old tags remain untouched', async () => {
    const { root, initialCommit } = setupRepo();
    git(['tag', 'v0.0.1-beta.4'], root);
    bumpFiles(root);
    const result = await commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.5', action: 'bump', push: false,
    });
    expect(result.pushed).toBe(false);
    expect(git(['rev-parse', 'refs/tags/v0.0.1-beta.4'], root)).toBe(initialCommit);
    expect(git(['tag', '-l'], root).split('\n').sort()).toEqual(['v0.0.1-beta.4', 'v0.0.1-beta.5']);
  });

  test('validates version and tag arguments', async () => {
    const { root } = setupRepo();
    await expect(commitRelease({
      root, version: '0.0.1', tag: 'v0.0.1', action: 'bump',
    })).rejects.toThrow(/beta version/);
    await expect(commitRelease({
      root, version: '0.0.1-beta.5', tag: 'v0.0.1-beta.4', action: 'bump',
    })).rejects.toThrow(/must equal/);
  });
});
