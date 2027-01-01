import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  choosePreviousTag,
  createGithubRelease,
  type CreateGithubReleaseOptions,
  type CreateGithubReleaseResult,
} from '../../../scripts/create-github-release.ts';
import { FRAMEWORK_PACKAGES } from '../../../scripts/verify-publish-config.ts';

const TOKEN = 'ghp_supersecretreleasetoken1234567890';
const API_BASE = 'https://api.github.test';
const REGISTRY_BASE = 'https://registry.npm.test';

interface Call {
  url: string;
  init?: RequestInit;
  body?: Record<string, unknown>;
}

/** Cast a lightweight mock to the ambient `typeof fetch` (includes Bun's `preconnect`). */
function asFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return impl as typeof fetch;
}

interface FakeGithub {
  githubFetch: typeof fetch;
  calls: Call[];
}

function makeGithub(overrides: {
  existingStatus?: number;
  existing?: Record<string, unknown>;
  notesStatus?: number;
  notesBody?: string;
  createStatus?: number;
  createBody?: unknown;
} = {}): FakeGithub {
  const calls: Call[] = [];
  const githubFetch = asFetch(async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    calls.push({ url, init, body });
    if (url.includes('/generate-notes')) {
      return new Response(
        overrides.notesStatus === undefined
          ? JSON.stringify({ body: overrides.notesBody ?? '## Generated release notes' })
          : (overrides.notesBody ?? 'notes error'),
        { status: overrides.notesStatus ?? 200 },
      );
    }
    if (url.includes('/tags/')) {
      const status = overrides.existingStatus ?? 404;
      return new Response(
        JSON.stringify(overrides.existing ?? { id: 77, html_url: 'https://github.com/org/repo/releases/tag/v0.0.1-beta.5' }),
        { status },
      );
    }
    return new Response(
      JSON.stringify(overrides.createBody ?? { id: 88, html_url: 'https://github.com/org/repo/releases/tag/v0.0.1-beta.5' }),
      { status: overrides.createStatus ?? 201 },
    );
  });
  return { githubFetch, calls };
}

interface FakeRegistry {
  registryFetch: typeof fetch;
  calls: string[];
}

function makeRegistry(overrides: {
  version?: string;
  beta?: string;
  latest?: string;
  omitVersion?: boolean;
  status?: number;
  networkError?: boolean;
  brokenPackage?: string;
} = {}): FakeRegistry {
  const calls: string[] = [];
  const registryFetch = asFetch(async (input) => {
    const url = String(input);
    calls.push(url);
    if (overrides.networkError) throw new Error(`ECONNREFUSED ${TOKEN}`);
    const name = FRAMEWORK_PACKAGES.find((pkg) => url.includes(pkg.replace('/', '%2F')));
    if (overrides.status !== undefined) return new Response('{"error":"registry down"}', { status: overrides.status });
    if (name && name === overrides.brokenPackage) {
      return new Response('{"error":"not found"}', { status: 404 });
    }
    const version = overrides.version ?? '0.0.1-beta.5';
    const beta = overrides.beta === undefined ? version : overrides.beta;
    const latest = overrides.latest === undefined ? '0.0.1-beta.2' : overrides.latest;
    const versions: Record<string, { name: string; version: string }> = {
      '0.0.1-beta.2': { name: name ?? '@doct-velora/core', version: '0.0.1-beta.2' },
    };
    if (!overrides.omitVersion) versions[version] = { name: name ?? '@doct-velora/core', version };
    return new Response(JSON.stringify({
      name,
      versions,
      'dist-tags': { beta, latest },
    }), { status: 200 });
  });
  return { registryFetch, calls };
}

async function git(cwd: string, args: string[]): Promise<string> {
  const proc = Bun.spawn(['git', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    } as Record<string, string>,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${stderr.trim()}`);
  return stdout.trim();
}

async function makeGitRoot(version = '0.0.1-beta.5', options: {
  tag?: string;
  olderTag?: string;
  extraCommitAfterTag?: boolean;
} = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'velora-gh-release-'));
  await git(root, ['init', '-q']);
  writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'doct-velora', version }, null, 2)}\n`);
  await git(root, ['add', 'package.json']);
  await git(root, ['commit', '-q', '-m', 'initial commit']);
  if (options.olderTag) await git(root, ['tag', options.olderTag]);
  const tag = options.tag === undefined ? `v${version}` : options.tag;
  if (tag) await git(root, ['tag', tag]);
  if (options.extraCommitAfterTag) {
    writeFileSync(join(root, 'README.md'), 'moved on\n');
    await git(root, ['add', 'README.md']);
    await git(root, ['commit', '-q', '-m', 'second commit']);
  }
  return root;
}

function optionsFor(root: string, overrides: Partial<CreateGithubReleaseOptions> = {}): CreateGithubReleaseOptions {
  return {
    root,
    token: TOKEN,
    repository: 'org/repo',
    githubFetch: makeGithub().githubFetch,
    registryFetch: makeRegistry().registryFetch,
    apiBase: API_BASE,
    registryBase: REGISTRY_BASE,
    now: () => new Date('2027-01-02T03:04:05.000Z'),
    ...overrides,
  };
}

describe('choosePreviousTag', () => {
  it('selects the highest version strictly below the current one', () => {
    expect(choosePreviousTag(['v0.0.1-beta.2', 'v0.0.1-beta.4', 'v0.0.1-beta.5', 'v0.0.1-beta.10', 'garbage'], '0.0.1-beta.5'))
      .toBe('v0.0.1-beta.4');
    expect(choosePreviousTag(['v0.0.1-beta.4', 'v0.0.1', 'v1.0.0-beta.1'], '1.0.0'))
      .toBe('v1.0.0-beta.1');
    expect(choosePreviousTag(['v0.0.1-beta.5'], '0.0.1-beta.5')).toBeNull();
  });
});

describe('createGithubRelease (beta)', () => {
  it('verifies npm and creates a prerelease with generated notes and previous tag', async () => {
    const root = await makeGitRoot('0.0.1-beta.5', { olderTag: 'v0.0.1-beta.4' });
    try {
      const head = await git(root, ['rev-parse', 'HEAD']);
      const gh = makeGithub();
      const reg = makeRegistry();
      const logs: string[] = [];
      const result = await createGithubRelease(optionsFor(root, {
        githubFetch: gh.githubFetch,
        registryFetch: reg.registryFetch,
        log: (line) => logs.push(line),
      }));
      expect(result.pass).toBe(true);
      expect(result.action).toBe('created');
      expect(result.releaseTier).toBe('beta');
      expect(result.version).toBe('0.0.1-beta.5');
      expect(result.tag).toBe('v0.0.1-beta.5');
      expect(result.npmVerified).toBe(true);
      expect(result.notesGenerated).toBe(true);
      expect(result.releaseId).toBe(88);
      expect(result.htmlUrl).toContain('/releases/tag/v0.0.1-beta.5');
      expect(result.failures).toEqual([]);
      expect(reg.calls).toHaveLength(FRAMEWORK_PACKAGES.length);
      for (const pkg of FRAMEWORK_PACKAGES) {
        expect(reg.calls).toContain(`${REGISTRY_BASE}/${pkg.replace('/', '%2F')}`);
      }
      const posts = gh.calls.filter((c) => c.init?.method === 'POST');
      expect(posts).toHaveLength(2);
      expect(posts[0]!.url).toBe(`${API_BASE}/repos/org/repo/releases/generate-notes`);
      expect(posts[0]!.body).toEqual({
        tag_name: 'v0.0.1-beta.5',
        target_commitish: head,
        previous_tag_name: 'v0.0.1-beta.4',
      });
      expect(posts[1]!.url).toBe(`${API_BASE}/repos/org/repo/releases`);
      expect(posts[1]!.body).toEqual({
        tag_name: 'v0.0.1-beta.5',
        target_commitish: head,
        name: 'v0.0.1-beta.5',
        body: '## Generated release notes',
        draft: false,
        prerelease: true,
        make_latest: 'false',
      });
      for (const call of gh.calls) {
        expect((call.init?.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);
      }
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(logs.join('\n')).not.toContain(TOKEN);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed with no GitHub calls when version missing, beta tag wrong, or latest points to beta', async () => {
    const cases: { label: string; reg: FakeRegistry }[] = [
      { label: 'missing version', reg: makeRegistry({ omitVersion: true }) },
      { label: 'wrong beta dist-tag', reg: makeRegistry({ beta: '0.0.1-beta.4' }) },
      { label: 'latest === version', reg: makeRegistry({ latest: '0.0.1-beta.5' }) },
      { label: '404', reg: makeRegistry({ status: 404 }) },
      { label: 'network error', reg: makeRegistry({ networkError: true }) },
      { label: 'one package missing', reg: makeRegistry({ brokenPackage: '@doct-velora/cli' }) },
    ];
    for (const testCase of cases) {
      const root = await makeGitRoot();
      try {
        const gh = makeGithub();
        const result = await createGithubRelease(optionsFor(root, {
          githubFetch: gh.githubFetch,
          registryFetch: testCase.reg.registryFetch,
        }));
        expect(result.pass, testCase.label).toBe(false);
        expect(result.action).toBe('failed');
        expect(result.npmVerified).toBe(false);
        expect(result.failures.length).toBeGreaterThan(0);
        expect(gh.calls, testCase.label).toHaveLength(0);
        expect(JSON.stringify(result)).not.toContain(TOKEN);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  it('fails before npm and GitHub calls when tag is missing or not at HEAD', async () => {
    const missingRoot = await makeGitRoot('0.0.1-beta.5', { tag: '' });
    const movedRoot = await makeGitRoot('0.0.1-beta.5', { extraCommitAfterTag: true });
    try {
      for (const root of [missingRoot, movedRoot]) {
        const gh = makeGithub();
        const reg = makeRegistry();
        const result = await createGithubRelease(optionsFor(root, {
          githubFetch: gh.githubFetch,
          registryFetch: reg.registryFetch,
        }));
        expect(result.pass).toBe(false);
        expect(result.failures[0]).toMatch(/git tag/);
        expect(gh.calls).toHaveLength(0);
        expect(reg.calls).toHaveLength(0);
      }
    } finally {
      rmSync(missingRoot, { recursive: true, force: true });
      rmSync(movedRoot, { recursive: true, force: true });
    }
  });

  it('returns exists for a matching non-draft prerelease without POSTs', async () => {
    const root = await makeGitRoot();
    try {
      const gh = makeGithub({
        existingStatus: 200,
        existing: { id: 42, html_url: 'https://github.com/org/repo/releases/tag/v0.0.1-beta.5', draft: false, prerelease: true },
      });
      const result = await createGithubRelease(optionsFor(root, { githubFetch: gh.githubFetch }));
      expect(result.pass).toBe(true);
      expect(result.action).toBe('exists');
      expect(result.releaseId).toBe(42);
      expect(result.notesGenerated).toBe(false);
      expect(result.npmVerified).toBe(true);
      expect(gh.calls).toHaveLength(1);
      expect(gh.calls[0]!.init?.method).toBe('GET');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails when existing release is not a prerelease or is a draft', async () => {
    const root = await makeGitRoot();
    try {
      for (const existing of [
        { draft: false, prerelease: false },
        { draft: true, prerelease: true },
      ]) {
        const gh = makeGithub({ existingStatus: 200, existing: { id: 42, ...existing } });
        const result = await createGithubRelease(optionsFor(root, { githubFetch: gh.githubFetch }));
        expect(result.pass).toBe(false);
        expect(result.action).toBe('failed');
        expect(gh.calls).toHaveLength(1);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not create release when generate-notes fails or returns empty body', async () => {
    const root = await makeGitRoot();
    try {
      for (const notesStatus of [500, 200]) {
        const gh = makeGithub({
          notesStatus,
          notesBody: notesStatus === 200 ? '' : `server error ${TOKEN}`,
        });
        const result = await createGithubRelease(optionsFor(root, { githubFetch: gh.githubFetch }));
        expect(result.pass).toBe(false);
        expect(result.notesGenerated).not.toBe(true);
        expect(JSON.stringify(result)).not.toContain(TOKEN);
        expect(gh.calls.filter((c) => c.url.endsWith('/releases') && c.init?.method === 'POST')).toHaveLength(0);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('createGithubRelease (stable)', () => {
  it('requires latest === version and creates a normal release with make_latest true', async () => {
    const root = await makeGitRoot('1.0.0', { olderTag: 'v0.0.1-beta.4' });
    try {
      const head = await git(root, ['rev-parse', 'HEAD']);
      const gh = makeGithub({ existing: { id: 99, html_url: 'https://github.com/org/repo/releases/tag/v1.0.0' } });
      const reg = makeRegistry({ version: '1.0.0', beta: '0.0.1-beta.4', latest: '1.0.0' });
      const result = await createGithubRelease(optionsFor(root, {
        githubFetch: gh.githubFetch,
        registryFetch: reg.registryFetch,
      }));
      expect(result.pass).toBe(true);
      expect(result.releaseTier).toBe('stable');
      expect(result.action).toBe('created');
      expect(result.notesGenerated).toBe(true);
      const create = gh.calls.find((c) => c.url === `${API_BASE}/repos/org/repo/releases` && c.init?.method === 'POST');
      expect(create?.body).toEqual({
        tag_name: 'v1.0.0',
        target_commitish: head,
        name: 'v1.0.0',
        body: '## Generated release notes',
        draft: false,
        prerelease: false,
        make_latest: 'true',
      });
      expect(reg.calls).toHaveLength(FRAMEWORK_PACKAGES.length);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed for stable when latest !== version without GitHub calls', async () => {
    const root = await makeGitRoot('1.0.0');
    try {
      const gh = makeGithub();
      const reg = makeRegistry({ version: '1.0.0', beta: '0.0.1-beta.4', latest: '0.0.1-beta.2' });
      const result = await createGithubRelease(optionsFor(root, {
        githubFetch: gh.githubFetch,
        registryFetch: reg.registryFetch,
      }));
      expect(result.pass).toBe(false);
      expect(result.npmVerified).toBe(false);
      expect(gh.calls).toHaveLength(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed when the beta dist-tag points at the stable version', async () => {
    const root = await makeGitRoot('1.0.0');
    try {
      const gh = makeGithub();
      const reg = makeRegistry({ version: '1.0.0', beta: '1.0.0', latest: '1.0.0' });
      const result = await createGithubRelease(optionsFor(root, {
        githubFetch: gh.githubFetch,
        registryFetch: reg.registryFetch,
      }));
      expect(result.pass).toBe(false);
      expect(result.failures.join('\n')).toContain('dist-tags.beta must not point to stable 1.0.0');
      expect(gh.calls).toHaveLength(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('createGithubRelease (dryRun)', () => {
  it('validates git and npm and returns would-create with no token or GitHub calls', async () => {
    const root = await makeGitRoot();
    try {
      let githubCalls = 0;
      const githubFetch = asFetch(async () => {
        githubCalls += 1;
        throw new Error('unexpected GitHub call');
      });
      const result = await createGithubRelease(optionsFor(root, {
        token: '',
        githubFetch,
        dryRun: true,
      }));
      expect(result.pass).toBe(true);
      expect(result.action).toBe('would-create');
      expect(result.npmVerified).toBe(true);
      expect(result.failures).toEqual([]);
      expect(githubCalls).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('returns failed in dryRun when npm state is incomplete', async () => {
    const root = await makeGitRoot();
    try {
      const result = await createGithubRelease(optionsFor(root, {
        token: '',
        registryFetch: makeRegistry({ beta: '0.0.1-beta.4' }).registryFetch,
        dryRun: true,
      }));
      expect(result.pass).toBe(false);
      expect(result.action).toBe('failed');
      expect(result.npmVerified).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
