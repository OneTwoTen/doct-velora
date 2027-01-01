import { afterEach, describe, expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  allPackagesPublished,
  compareReleaseVersions,
  isAutomatedApprovalRecord,
  parseReleaseVersion,
  planBetaRelease,
  syncReleaseVersion,
  updateChangelog,
} from '../../../scripts/release-version.ts';
import {
  collectBetaPlan,
  prepareRelease,
  writeGithubOutputs,
} from '../../../scripts/prepare-release.ts';
import { deriveExpectedVersion, FRAMEWORK_PACKAGES } from '../../../scripts/verify-publish-config.ts';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const CURRENT_REPO_VERSION = deriveExpectedVersion(REPO_ROOT);
const TEMP_DIRS: string[] = [];

/** Next beta for the current repository version, so these tests pass before and after a release bump. */
function nextRepoBeta(): string {
  const match = /^(\d+\.\d+\.\d+)-beta\.(\d+)$/.exec(CURRENT_REPO_VERSION);
  if (!match) throw new Error(`current repo version ${CURRENT_REPO_VERSION} is not a beta`);
  return `${match[1]}-beta.${Number(match[2]) + 1}`;
}

function tempDir(prefix = 'velora-release-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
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

function validApproval(version = '0.0.1-beta.4'): Record<string, unknown> {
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
    checklistSha256: '6d634302b0608702f7ddbca380d2f682b66922097a1fd3fd5f8f8c81bfd28cc5',
  };
}

function git(args: string[], root: string): string {
  const proc = Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  const stdout = new TextDecoder().decode(proc.stdout);
  const stderr = new TextDecoder().decode(proc.stderr);
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr.trim()}`);
  return stdout.trim();
}

function setupTempGitRepo(version = '0.0.1-beta.4', withApproval = true): string {
  const root = tempDir();
  git(['init', '-b', 'main'], root);
  git(['config', 'user.name', 'Release Test'], root);
  git(['config', 'user.email', 'release@test.local'], root);
  mkdirSync(join(root, 'docs/guide'), { recursive: true });
  writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'doct-velora', version, private: true }, null, 2)}\n`);
  writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## [0.0.1-beta.4] — 2026-12-31\n\nInitial.\n');
  if (withApproval) {
    writeFileSync(join(root, 'docs/guide/release-approval.json'), `${JSON.stringify(validApproval(version), null, 2)}\n`);
  }
  git(['add', '.'], root);
  git(['commit', '-m', 'initial'], root);
  return root;
}

function fakeFetch(packuments: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const name = url.split('/').slice(-1)[0] ?? '';
    if (Object.hasOwn(packuments, name)) {
      const body = packuments[name];
      if (body instanceof Error) throw body;
      if (typeof body === 'number') return new Response('error', { status: body });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
}

describe('parseReleaseVersion / compareReleaseVersions', () => {
  test('accepts exact beta and stable only', () => {
    expect(parseReleaseVersion('0.0.1-beta.4')).toEqual({
      raw: '0.0.1-beta.4', base: '0.0.1', major: 0, minor: 0, patch: 1, beta: 4, tier: 'beta',
    });
    expect(parseReleaseVersion('1.2.3')).toEqual({
      raw: '1.2.3', base: '1.2.3', major: 1, minor: 2, patch: 3, beta: null, tier: 'stable',
    });
    for (const bad of ['0.0.0-stage', '0.0.1-rc.1', 'v0.0.1-beta.4', '0.0.1-beta', '0.0.1-beta.04', ' 0.0.1 ', '0.0.1-beta.4.1', '']) {
      expect(parseReleaseVersion(bad)).toBeNull();
    }
  });

  test('orders base numerically and stable > beta at same base', () => {
    const p = (s: string) => parseReleaseVersion(s)!;
    expect(compareReleaseVersions(p('0.0.1-beta.10'), p('0.0.1-beta.2'))).toBeGreaterThan(0);
    expect(compareReleaseVersions(p('0.0.1'), p('0.0.1-beta.99'))).toBeGreaterThan(0);
    expect(compareReleaseVersions(p('0.0.10-beta.1'), p('0.0.2-beta.9'))).toBeGreaterThan(0);
    expect(compareReleaseVersions(p('0.0.1-beta.2'), p('0.0.1-beta.2'))).toBe(0);
  });
});

describe('isAutomatedApprovalRecord / allPackagesPublished', () => {
  test('requires every automated approval field', () => {
    expect(isAutomatedApprovalRecord(validApproval('0.0.1-beta.4'), '0.0.1-beta.4')).toBe(true);
    const base = validApproval();
    for (const key of Object.keys(base)) {
      const mutated = { ...base, [key]: undefined };
      expect(isAutomatedApprovalRecord(mutated, '0.0.1-beta.4')).toBe(false);
    }
    expect(isAutomatedApprovalRecord({ ...base, approved: false }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, approvalSource: 'manual' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, environment: 'other' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, releaseTier: 'stable' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, approvedAt: 'not-a-date' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, approvedBy: '   ' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord({ ...base, checklistSha256: 'ABC' }, '0.0.1-beta.4')).toBe(false);
    expect(isAutomatedApprovalRecord(base, '0.0.1-beta.5')).toBe(false);
    expect(isAutomatedApprovalRecord(null, '0.0.1-beta.4')).toBe(false);
  });

  test('allPackagesPublished checks all four framework packages', () => {
    const all = Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.2', '0.0.1-beta.4']]));
    expect(allPackagesPublished(all, '0.0.1-beta.4')).toBe(true);
    delete all[FRAMEWORK_PACKAGES[3]!];
    expect(allPackagesPublished(all, '0.0.1-beta.4')).toBe(false);
  });
});

describe('planBetaRelease', () => {
  const baseInput = {
    currentVersion: '0.0.1-beta.4',
    manifestVersions: ['0.0.1-beta.4'],
    tagVersions: ['0.0.1-beta.1', '0.0.1-beta.2', '0.0.1-beta.3', '0.0.1-beta.4'],
    publishedVersions: Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.0-stage', '0.0.1-beta.2']])),
  };

  test('bumps beta.4 -> beta.5 using tags, manifests and npm', () => {
    const plan = planBetaRelease(baseInput);
    expect(plan.action).toBe('bump');
    expect(plan.nextVersion).toBe('0.0.1-beta.5');
    expect(plan.tag).toBe('v0.0.1-beta.5');
    expect(plan.base).toBe('0.0.1');
    expect(plan.betaNumber).toBe(5);
    expect(plan.sources.ignoredVersions).toEqual(['0.0.0-stage']);
    expect(plan.sources.tagVersions).toEqual([...baseInput.tagVersions]);
    expect(plan.sources.manifestVersions).toEqual(['0.0.1-beta.4']);
  });

  test('stable current version advances patch and starts beta.1', () => {
    const plan = planBetaRelease({ ...baseInput, currentVersion: '0.0.1', manifestVersions: ['0.0.1'] });
    expect(plan.action).toBe('bump');
    expect(plan.nextVersion).toBe('0.0.2-beta.1');
    expect(plan.base).toBe('0.0.2');
  });

  test('higher base tag advances beta at that base', () => {
    const plan = planBetaRelease({ ...baseInput, tagVersions: [...baseInput.tagVersions, '0.0.2-beta.1'] });
    expect(plan.nextVersion).toBe('0.0.2-beta.2');
  });

  test('throws on invalid currentVersion; upper tags advance past claimed betas', () => {
    expect(() => planBetaRelease({ ...baseInput, currentVersion: '0.0.0-stage' })).toThrow(/invalid currentVersion/);
    // Candidate is always maxBeta+1, so claimed lower/higher betas advance safely.
    expect(planBetaRelease({
      currentVersion: '0.0.1-beta.4',
      manifestVersions: ['0.0.1-beta.4', '0.0.1-beta.11'],
      tagVersions: ['0.0.1-beta.4', '0.0.1-beta.6', '0.0.1-beta.12'],
      publishedVersions: Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.5']])),
    }).nextVersion).toBe('0.0.1-beta.13');
    expect(planBetaRelease({ ...baseInput, manifestVersions: ['0.0.1-beta.5'] }).nextVersion).toBe('0.0.1-beta.6');
  });

  test('resumes partially published beta with valid approval record', () => {
    const plan = planBetaRelease({
      ...baseInput,
      approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
    });
    expect(plan.action).toBe('resume');
    expect(plan.nextVersion).toBe('0.0.1-beta.4');
    expect(plan.resume).toEqual({ tagExists: true, tagAtHead: true, allPublished: false, approvedRecordMatches: true });
    expect(plan.reason).toContain('partially-published');
  });

  test('resumes on attempt>1 retry even when all packages are published', () => {
    const published = Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.4']]));
    const plan = planBetaRelease({
      ...baseInput,
      publishedVersions: published,
      approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
      runAttempt: 2,
    });
    expect(plan.action).toBe('resume');
    expect(plan.nextVersion).toBe('0.0.1-beta.4');
    expect(plan.reason).toContain('retry');
  });

  test('all published with attempt 1 bumps; invalid/legacy approval or tag at other commit bumps', () => {
    const published = Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.4']]));
    expect(planBetaRelease({
      ...baseInput, publishedVersions: published, approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'abc123' }, headCommit: 'abc123',
    }).nextVersion).toBe('0.0.1-beta.5');

    expect(planBetaRelease({
      ...baseInput, approvalRecord: { approved: false, releaseVersion: '0.0.1-beta.4' },
      tagCommits: { 'v0.0.1-beta.4': 'abc123' }, headCommit: 'abc123',
    }).action).toBe('bump');

    expect(planBetaRelease({
      ...baseInput, approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'other' }, headCommit: 'abc123',
    }).action).toBe('bump');
  });

  test('fresh run resumes a fully published beta while its GitHub Release is still missing', () => {
    const published = Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.4']]));
    const common = {
      ...baseInput,
      publishedVersions: published,
      approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
    };
    const missing = planBetaRelease({ ...common, releaseExists: false });
    expect(missing.action).toBe('resume');
    expect(missing.nextVersion).toBe('0.0.1-beta.4');
    expect(missing.reason).toContain('missing GitHub Release');

    // Once the Release exists the same fresh run advances to the next beta.
    const complete = planBetaRelease({ ...common, releaseExists: true });
    expect(complete.action).toBe('bump');
    expect(complete.nextVersion).toBe('0.0.1-beta.5');

    // Unknown Release state (local/offline) keeps the conservative bump.
    expect(planBetaRelease(common).action).toBe('bump');
  });

  test('resumes partial publish with invalid approval, and fail-closes on stale tag when release is missing', () => {
    const partialPublished = Object.fromEntries(FRAMEWORK_PACKAGES.map((name, index) => [
      name,
      index === 0 ? ['0.0.1-beta.4'] : ['0.0.1-beta.2'],
    ]));
    const partial = planBetaRelease({
      ...baseInput,
      publishedVersions: partialPublished,
      approvalRecord: { approved: false, releaseVersion: '0.0.1-beta.4' },
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
      releaseExists: true,
    });
    expect(partial.action).toBe('resume');
    expect(partial.nextVersion).toBe('0.0.1-beta.4');
    expect(partial.resume?.approvedRecordMatches).toBe(false);

    const allPublished = Object.fromEntries(FRAMEWORK_PACKAGES.map((n) => [n, ['0.0.1-beta.4']]));
    const missingRelease = planBetaRelease({
      ...baseInput,
      publishedVersions: allPublished,
      approvalRecord: { approved: false, releaseVersion: '0.0.1-beta.4' },
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
      releaseExists: false,
    });
    expect(missingRelease.action).toBe('resume');
    expect(missingRelease.reason).toContain('missing GitHub Release');

    expect(() => planBetaRelease({
      ...baseInput,
      publishedVersions: allPublished,
      approvalRecord: validApproval(),
      tagCommits: { 'v0.0.1-beta.4': 'other' },
      headCommit: 'abc123',
      releaseExists: false,
    })).toThrow(/fail-closed: cannot resume beta 0\.0\.1-beta\.4 with missing GitHub Release/);
  });

  test('invalid approval with no published package and tag at HEAD still bumps', () => {
    const plan = planBetaRelease({
      ...baseInput,
      approvalRecord: { approved: false, releaseVersion: '0.0.1-beta.4' },
      tagCommits: { 'v0.0.1-beta.4': 'abc123' },
      headCommit: 'abc123',
    });
    expect(plan.action).toBe('bump');
    expect(plan.nextVersion).toBe('0.0.1-beta.5');
  });
});

describe('syncReleaseVersion / updateChangelog', () => {
  function copyRepoFixture(): string {
    const root = tempDir();
    copyFileSync(join(REPO_ROOT, 'package.json'), join(root, 'package.json'));
    copyFileSync(join(REPO_ROOT, 'bun.lock'), join(root, 'bun.lock'));
    copyFileSync(join(REPO_ROOT, 'CHANGELOG.md'), join(root, 'CHANGELOG.md'));
    for (const group of ['packages', 'examples', 'spikes']) {
      const src = join(REPO_ROOT, group);
      for (const entry of readdirSync(src, { withFileTypes: true })) {
        const manifest = join(src, entry.name, 'package.json');
        if (entry.isDirectory() && existsSync(manifest)) {
          mkdirSync(join(root, group, entry.name), { recursive: true });
          copyFileSync(manifest, join(root, group, entry.name, 'package.json'));
        }
      }
    }
    return root;
  }

  test('syncs actual repo manifests, pins, lock and preserves formatting', () => {
    const root = copyRepoFixture();
    const previous = CURRENT_REPO_VERSION;
    const next = nextRepoBeta();
    const rootBefore = readFileSync(join(root, 'package.json'), 'utf8');
    const cliBefore = readFileSync(join(root, 'packages/cli/package.json'), 'utf8');
    expect(cliBefore).toContain('"files": ["src", "README.md", "LICENSE"]');

    const result = syncReleaseVersion({ root, nextVersion: next });
    expect(result.previousVersion).toBe(previous);
    expect(result.nextVersion).toBe(next);
    expect(result.changedFiles.some((f) => f === 'bun.lock')).toBe(true);
    expect(result.changedFiles.length).toBe(result.changedFiles.filter((f) => f.endsWith('package.json') || f === 'bun.lock').length);

    const rootAfter = readFileSync(join(root, 'package.json'), 'utf8');
    expect(rootAfter.replaceAll(next, previous)).toBe(rootBefore);
    const cliAfter = readFileSync(join(root, 'packages/cli/package.json'), 'utf8');
    expect(cliAfter).toContain('"files": ["src", "README.md", "LICENSE"]');
    expect(cliAfter.replaceAll(next, previous)).toBe(cliBefore);

    const lockAfter = readFileSync(join(root, 'bun.lock'), 'utf8');
    expect(lockAfter).not.toContain(`"${previous}"`);
    expect(lockAfter.split(`"${next}"`).length - 1).toBe(18);
    const lock = JSON.parse(lockAfter.replace(/,\s*([}\]])/g, '$1')) as {
      workspaces: Record<string, { version?: string; dependencies?: Record<string, string> }>;
    };
    for (const [ws, data] of Object.entries(lock.workspaces)) {
      if (ws === '') continue;
      if (data.version) expect(data.version).toBe(next);
      for (const [name, spec] of Object.entries(data.dependencies ?? {})) {
        if (name.startsWith('@doct-velora/')) expect(spec).toBe(next);
      }
    }
    // All manifest versions and internal pins aligned.
    for (const rel of result.changedFiles.filter((f) => f.endsWith('package.json'))) {
      const m = JSON.parse(readFileSync(join(root, rel), 'utf8')) as {
        version?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      if (m.version) expect(m.version).toBe(next);
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies'] as const) {
        for (const [name, spec] of Object.entries(m[field] ?? {})) {
          if (name.startsWith('@doct-velora/')) expect(spec).toBe(next);
        }
      }
    }

    // Idempotent re-run.
    const again = syncReleaseVersion({ root, nextVersion: next });
    expect(again.changedFiles).toEqual([]);
  });

  test('rejects unrelated manifest version and non-beta nextVersion', () => {
    const root = copyRepoFixture();
    const next = nextRepoBeta();
    // First sync to the next beta so the fixture lock no longer contains the previous version.
    syncReleaseVersion({ root, nextVersion: next });
    expect(() => syncReleaseVersion({ root, nextVersion: '0.0.2' })).toThrow(/beta version/);
    const examples = join(root, 'examples/sample-app/package.json');
    writeFileSync(examples, readFileSync(examples, 'utf8').replace(`"${next}"`, '"9.9.9-beta.1"'));
    const afterNext = next.replace(/-beta\.(\d+)$/, (_, n: string) => `-beta.${Number(n) + 1}`);
    expect(() => syncReleaseVersion({ root, nextVersion: afterNext })).toThrow(/version/);
  });

  test('changelog inserts before first heading and is idempotent', () => {
    const root = copyRepoFixture();
    const before = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
    const next = nextRepoBeta();
    const first = updateChangelog(root, next, { date: '2026-12-31', summary: ['Custom summary'] });
    expect(first).toEqual({ changed: true, path: 'CHANGELOG.md' });
    const after = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
    const firstExisting = before.match(/^## \[[^\n]+/m)?.[0];
    expect(firstExisting).toBeDefined();
    expect(after).toContain(`## [${next}] — 2026-12-31`);
    expect(after.indexOf(`## [${next}]`)).toBeLessThan(after.indexOf(firstExisting!));
    expect(after).toContain('`Release Beta`');
    expect(after).toContain('- Custom summary');
    expect(after.slice(after.indexOf(firstExisting!))).toBe(before.slice(before.indexOf(firstExisting!)));
    expect(updateChangelog(root, next)).toEqual({ changed: false, path: 'CHANGELOG.md' });
  });
});

describe('collectBetaPlan / prepareRelease / writeGithubOutputs', () => {
  test('collects tags, HEAD, npm packuments and approval from temp git repo', async () => {
    const root = setupTempGitRepo('0.0.1-beta.4', false);
    git(['tag', 'v0.0.1-beta.1'], root);
    git(['tag', 'v0.0.1-beta.2'], root);
    const fetchImpl = fakeFetch({
      '@doct-velora%2Fcore': { versions: { '0.0.0-stage': {}, '0.0.1-beta.2': {} }, 'dist-tags': { beta: '0.0.1-beta.2' } },
    });
    const { plan, currentVersion } = await collectBetaPlan(root, { fetchImpl, registryBase: 'https://example.invalid' });
    expect(currentVersion).toBe('0.0.1-beta.4');
    expect(plan.action).toBe('bump');
    expect(plan.nextVersion).toBe('0.0.1-beta.5');
    expect(plan.sources.tagVersions).toEqual(['0.0.1-beta.1', '0.0.1-beta.2']);
    expect(plan.sources.publishedVersions['@doct-velora/core']).toContain('0.0.0-stage');
    expect(plan.sources.ignoredVersions).toContain('0.0.0-stage');
  });

  test('fails closed on 500 and network errors', async () => {
    const root = setupTempGitRepo('0.0.1-beta.4', false);
    await expect(collectBetaPlan(root, {
      fetchImpl: fakeFetch({ '@doct-velora%2Fcore': 500 }),
      registryBase: 'https://example.invalid',
    })).rejects.toThrow(/fail-closed/);
    await expect(collectBetaPlan(root, {
      fetchImpl: fakeFetch({ '@doct-velora%2Fcore': new Error('offline') }),
      registryBase: 'https://example.invalid',
    })).rejects.toThrow(/fail-closed/);
  });

  test('collectBetaPlan consults GitHub Release existence for an already-published beta', async () => {
    const root = setupTempGitRepo('0.0.1-beta.4', true);
    git(['tag', 'v0.0.1-beta.4'], root);
    const fetchImpl = fakeFetch(Object.fromEntries(FRAMEWORK_PACKAGES.map((name) => [
      name.replace('/', '%2F'),
      {
        versions: { '0.0.1-beta.4': {} },
        'dist-tags': { beta: '0.0.1-beta.4', latest: '0.0.1-beta.2' },
      },
    ])));
    const missing = await collectBetaPlan(root, {
      fetchImpl,
      registryBase: 'https://example.invalid',
      checkReleaseExists: async () => false,
    });
    expect(missing.plan.action).toBe('resume');
    expect(missing.plan.nextVersion).toBe('0.0.1-beta.4');
    expect(missing.plan.reason).toContain('missing GitHub Release');

    // Release existence is queried even without a valid approval record:
    // all packages already published + missing GitHub Release must still resume.
    rmSync(join(root, 'docs/guide/release-approval.json'));
    let releaseChecks = 0;
    const missingWithoutApproval = await collectBetaPlan(root, {
      fetchImpl,
      registryBase: 'https://example.invalid',
      checkReleaseExists: async () => {
        releaseChecks += 1;
        return false;
      },
    });
    expect(releaseChecks).toBe(1);
    expect(missingWithoutApproval.plan.action).toBe('resume');
    expect(missingWithoutApproval.plan.nextVersion).toBe('0.0.1-beta.4');

    const complete = await collectBetaPlan(root, {
      fetchImpl,
      registryBase: 'https://example.invalid',
      checkReleaseExists: async () => true,
    });
    expect(complete.plan.action).toBe('bump');
    expect(complete.plan.nextVersion).toBe('0.0.1-beta.5');
  });

  test('dry-run does not write; --apply syncs manifests and writes GITHUB_OUTPUT', async () => {
    const root = setupTempGitRepo('0.0.1-beta.4', false);
    // Use currentVersion 0.0.1-beta.4, tags beta.1..4, no published versions -> beta.5.
    for (const n of ['3', '4']) git(['tag', `v0.0.1-beta.${n}`], root);
    const fetchImpl = fakeFetch({});
    const outFile = join(tempDir(), 'github_output.txt');
    const dry = await prepareRelease(root, { fetchImpl, registryBase: 'https://example.invalid', outputFile: outFile });
    expect(dry.dryRun).toBe(true);
    expect(dry.applied).toBe(false);
    expect(dry.nextVersion).toBe('0.0.1-beta.5');
    expect(dry.changedFiles).toEqual([]);
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toContain('"0.0.1-beta.4"');
    expect(readFileSync(outFile, 'utf8')).toContain('version=0.0.1-beta.5\n');

    const applied = await prepareRelease(root, { apply: true, fetchImpl, registryBase: 'https://example.invalid' });
    expect(applied.applied).toBe(true);
    expect(applied.changedFiles).toContain('package.json');
    expect(applied.changedFiles).toContain('CHANGELOG.md');
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toContain('"0.0.1-beta.5"');
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).toContain('## [0.0.1-beta.5]');
  });

  test('writeGithubOutputs rejects multiline values', () => {
    const outFile = join(tempDir(), 'outputs.txt');
    expect(() => writeGithubOutputs(outFile, {
      version: '0.0.1-beta.5\nextra=1', tag: 'v', action: 'bump', previous_version: 'v', dry_run: 'true',
    })).toThrow(/single-line/);
  });
});
