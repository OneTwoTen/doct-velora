import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkPublisherScript,
  deriveExpectedVersion,
  EXPECTED_ORDER,
} from '../../../scripts/verify-publish-config.ts';
import {
  checkReleaseReadinessGate,
  checkRegistryDistTags,
  checkRegistryVersion,
  deriveRootVersion,
  PACKAGE_ORDER,
  REGISTRY_BASE,
  registryVersionUrl,
  resolveReleaseTagRef,
  runResumablePublish,
  type DistTagCheck,
  type PublisherDeps,
  type PublishTarget,
  type RegistryDistTags,
  type RegistryCheck,
} from '../../../scripts/publish-beta.ts';
import {
  createFakeBunDryRun,
  DRY_RUN_PLACEHOLDER_TOKEN,
  EXPECTED_DRY_RUN_ARGS,
} from './fake-bun-dry-run.ts';
import type { PostPublishSummary } from '../../../scripts/verify-post-publish.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const PREVIOUS_LATEST = VERSION.replace(/-beta\.(\d+)$/, (_, n: string) => `-beta.${Math.max(0, Number(n) - 1)}`);
const TARGETS: PublishTarget[] = PACKAGE_ORDER.map((pkg) => ({ name: pkg.name, version: VERSION }));

function makeDeps(options: {
  gate?: () => { pass: boolean; failures?: string[]; error?: string };
  registry?: (name: string, version: string) => RegistryCheck | Promise<RegistryCheck>;
  publish?: (name: string, version: string) => void | Promise<void>;
  getDistTags?: (name: string) => Promise<DistTagCheck>;
  verifyPostPublish?: PublisherDeps['verifyPostPublish'];
} = {}): PublisherDeps & { checks: string[]; published: string[]; events: string[]; distTagCalls: string[] } {
  const checks: string[] = [];
  const published: string[] = [];
  const events: string[] = [];
  const distTagCalls: string[] = [];
  return {
    gate: options.gate ?? (() => ({ pass: true })),
    checks,
    published,
    events,
    distTagCalls,
    checkVersion: async (name, version) => {
      checks.push(`${name}@${version}`);
      events.push(`check:${name}`);
      const result = options.registry ? await options.registry(name, version) : { status: 'missing', httpStatus: 404 } as const;
      return result;
    },
    publishOne: async (name, version) => {
      published.push(`${name}@${version}`);
      events.push(`publish:${name}`);
      if (options.publish) await options.publish(name, version);
    },
    ...(options.getDistTags ? {
      getDistTags: async (name) => {
        distTagCalls.push(name);
        return options.getDistTags!(name);
      },
    } : {}),
    ...(options.verifyPostPublish ? { verifyPostPublish: options.verifyPostPublish } : {}),
    sleep: async () => {},
    distTagRetry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, maxElapsedMs: 1000 },
    log: () => {},
  };
}

/** Dist-tag lookup that serves the snapshot phase first, then the post-publish phase. */
function makeDistTagSource(options: {
  before?: (name: string) => RegistryDistTags;
  after?: (name: string) => RegistryDistTags;
  snapshotError?: (name: string, phase: 'before' | 'after') => string | undefined;
} = {}): {
  onSnapshot: () => (name: string) => Promise<DistTagCheck>;
  onAfter: () => (name: string) => Promise<DistTagCheck>;
  calls: string[];
} {
  const calls: string[] = [];
  const before = options.before ?? (() => ({ latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST }));
  const after = options.after ?? ((_name) => ({ latest: PREVIOUS_LATEST, beta: VERSION }));
  const lookup = (phase: 'before' | 'after') => async (name: string): Promise<DistTagCheck> => {
    calls.push(`${phase}:${name}`);
    const error = options.snapshotError?.(name, phase);
    if (error) return { status: 'error', detail: error };
    return { status: 'ok', tags: phase === 'before' ? before(name) : after(name) };
  };
  return { onSnapshot: () => lookup('before'), onAfter: () => lookup('after'), calls };
}

/** Route the first `targets.length` dist-tag calls to the before-snapshot, the rest to after. */
function makePhaseRouter(
  source: ReturnType<typeof makeDistTagSource>,
  targetCount: number,
): (name: string) => Promise<DistTagCheck> {
  let beforeSeen = 0;
  return (name) => {
    const phase = beforeSeen < targetCount ? 'before' : 'after';
    if (phase === 'before') beforeSeen += 1;
    return source[phase === 'before' ? 'onSnapshot' : 'onAfter']()(name);
  };
}

describe('explicit release tag ref resolution', () => {
  const tagRef = `refs/tags/v${VERSION}`;

  it('prefers --tag-ref and --tag-ref=<ref> over env values', () => {
    const env = { RELEASE_TAG_REF: 'refs/tags/v0.0.0-env', GITHUB_REF: 'refs/heads/main' };
    expect(resolveReleaseTagRef(['--tag-ref', tagRef], env)).toBe(tagRef);
    expect(resolveReleaseTagRef(['--dry-run', `--tag-ref=${tagRef}`], env)).toBe(tagRef);
  });

  it('prefers RELEASE_TAG_REF over GITHUB_REF and falls back to GITHUB_REF', () => {
    expect(resolveReleaseTagRef([], { RELEASE_TAG_REF: tagRef, GITHUB_REF: 'refs/heads/main' }))
      .toBe(tagRef);
    expect(resolveReleaseTagRef([], { GITHUB_REF: tagRef })).toBe(tagRef);
  });

  it('returns branch/missing refs unchanged so checkReleaseReadinessGate fails closed', async () => {
    expect(resolveReleaseTagRef([], { GITHUB_REF: 'refs/heads/main' })).toBe('refs/heads/main');
    expect(resolveReleaseTagRef([], {})).toBeUndefined();

    for (const ref of ['refs/heads/main', undefined]) {
      const gate = await checkReleaseReadinessGate(ROOT, ref);
      expect(gate.pass).toBe(false);
      expect(gate.failures?.join('; ')).toContain('real publish requires a tag push ref');
    }
  });
});

describe('registry dist-tag snapshot and guard', () => {
  it('maps packument 200/missing latest/404/500/network/malformed strictly', async () => {
    const requested: string[] = [];
    const fakeFetch = (body: string | Error, status = 200) => (async (input: string | URL | Request) => {
      requested.push(String(input));
      if (body instanceof Error) throw body;
      return new Response(body, { status });
    }) as typeof fetch;

    expect(await checkRegistryDistTags('@doct-velora/core', fakeFetch(JSON.stringify({
      'dist-tags': { latest: '0.0.1-beta.2', beta: VERSION },
    })))).toEqual({ status: 'ok', tags: { latest: '0.0.1-beta.2', beta: VERSION } });

    expect(await checkRegistryDistTags('@doct-velora/core', fakeFetch(JSON.stringify({
      'dist-tags': { beta: VERSION },
    })))).toEqual({ status: 'ok', tags: { latest: null, beta: VERSION } });

    expect(await checkRegistryDistTags('@doct-velora/core', fakeFetch('not found', 404)))
      .toEqual({ status: 'ok', tags: { latest: null, beta: null } });

    for (const [body, status] of [['error', 500], ['{bad json', 200]] as const) {
      const result = await checkRegistryDistTags('@doct-velora/core', fakeFetch(body, status));
      expect(result.status).toBe('error');
      if (result.status === 'error') expect(result.detail).toContain('fail closed');
    }
    const network = await checkRegistryDistTags('@doct-velora/core', fakeFetch(new Error('ECONNRESET')));
    expect(network.status).toBe('error');
    if (network.status === 'error') expect(network.detail).toContain('ECONNRESET');

    expect(requested.every((url) => url === `${REGISTRY_BASE}/@doct-velora%2Fcore`)).toBe(true);
  });

  it('snapshots before publish, verifies unchanged latest/beta after, and passes expectedLatest', async () => {
    const tags = makeDistTagSource();
    let receivedContext: { expectedLatest: Record<string, string | null> } | undefined;
    const deps = makeDeps({
      getDistTags: makePhaseRouter(tags, TARGETS.length),
      verifyPostPublish: async (_version, context) => {
        receivedContext = context;
        return { pass: true } as PostPublishSummary;
      },
    });
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(true);
    expect(deps.published).toEqual(TARGETS.map((t) => `${t.name}@${t.version}`));
    expect(deps.distTagCalls.slice(0, 4)).toEqual(TARGETS.map((t) => t.name));
    expect(tags.calls).toEqual([
      ...TARGETS.map((t) => `before:${t.name}`),
      ...TARGETS.map((t) => `after:${t.name}`),
    ]);
    expect(result.distTags?.before['@doct-velora/core']).toEqual({ latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST });
    expect(result.distTags?.after?.['@doct-velora/core']).toEqual({ latest: PREVIOUS_LATEST, beta: VERSION });
    expect(receivedContext?.expectedLatest).toEqual(
      Object.fromEntries(TARGETS.map((t) => [t.name, PREVIOUS_LATEST])),
    );
  });

  it('fails closed when latest becomes the beta version without attempting any restore', async () => {
    const absentBefore = makeDistTagSource({
      before: () => ({ latest: null, beta: null }),
      after: () => ({ latest: VERSION, beta: VERSION }),
    });
    const firstPublish = makeDeps({ getDistTags: makePhaseRouter(absentBefore, TARGETS.length) });
    const firstResult = await runResumablePublish(TARGETS, firstPublish);
    expect(firstResult.pass).toBe(false);
    expect(firstResult.error).toContain('dist-tag guard failed (fail closed)');
    expect(firstResult.error).toContain('latest dist-tag must never point at beta version');
    expect(absentBefore.calls).toEqual([
      ...TARGETS.map((t) => `before:${t.name}`),
      'after:@doct-velora/core',
    ]);

    const tags = makeDistTagSource({
      after: () => ({ latest: VERSION, beta: VERSION }),
    });
    const deps = makeDeps({ getDistTags: makePhaseRouter(tags, TARGETS.length) });
    let verifyCalled = false;
    deps.verifyPostPublish = async () => { verifyCalled = true; };
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(false);
    expect(result.error).toContain('dist-tag guard failed (fail closed)');
    expect(result.error).toContain('latest dist-tag must never point at beta version');
    expect(result.error).toContain(VERSION);
    expect(verifyCalled).toBe(false);
    expect(tags.calls).toEqual([
      ...TARGETS.map((t) => `before:${t.name}`),
      'after:@doct-velora/core',
    ]);
  });

  it('retries while npm packument dist-tags propagate after publish', async () => {
    let calls = 0;
    let afterRound = -1;
    const getDistTags = async (name: string): Promise<DistTagCheck> => {
      calls += 1;
      if (calls <= TARGETS.length) {
        return { status: 'ok', tags: { latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST } };
      }
      if (name === TARGETS[0]!.name) afterRound += 1;
      return afterRound === 0
        ? { status: 'ok', tags: { latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST } }
        : { status: 'ok', tags: { latest: PREVIOUS_LATEST, beta: VERSION } };
    };
    const deps = makeDeps({ getDistTags });
    deps.distTagRetry = { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, maxElapsedMs: 1000 };
    let slept = 0;
    deps.sleep = async () => { slept += 1; };
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(true);
    expect(slept).toBe(1);
    expect(deps.published).toEqual(TARGETS.map((t) => `${t.name}@${t.version}`));
    expect(result.distTags?.after?.['@doct-velora/core']).toEqual({ latest: PREVIOUS_LATEST, beta: VERSION });
  });

  it('fails closed when latest changes to another version or beta dist-tag is wrong', async () => {
    for (const scenario of [
      { after: () => ({ latest: '0.0.1-beta.99', beta: VERSION }), message: 'latest dist-tag changed' },
      { after: () => ({ latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST }), message: 'beta dist-tag' },
    ]) {
      const tags = makeDistTagSource({ after: scenario.after });
      const deps = makeDeps({ getDistTags: makePhaseRouter(tags, TARGETS.length) });
      const result = await runResumablePublish(TARGETS, deps);
      expect(result.pass).toBe(false);
      expect(result.error).toContain('dist-tag guard failed (fail closed)');
      expect(result.error).toContain(scenario.message);
    }
  });

  it('fails closed on a snapshot or post-publish dist-tag read error', async () => {
    const snapshotError = makeDistTagSource({
      snapshotError: (name, phase) => phase === 'before' && name === '@doct-velora/renderer-react'
        ? 'HTTP 500'
        : undefined,
    });
    const first = makeDeps({ getDistTags: snapshotError.onSnapshot() });
    const failedSnapshot = await runResumablePublish(TARGETS, first);
    expect(failedSnapshot.pass).toBe(false);
    expect(failedSnapshot.error).toContain('dist-tag snapshot failed (fail closed)');
    expect(first.published).toEqual([]);
    expect(first.checks).toEqual([]);

    const afterError = makeDistTagSource({
      snapshotError: (name, phase) => phase === 'after' && name === '@doct-velora/cli'
        ? 'ECONNRESET'
        : undefined,
    });
    const second = makeDeps({ getDistTags: makePhaseRouter(afterError, TARGETS.length) });
    const failedAfter = await runResumablePublish(TARGETS, second);
    expect(failedAfter.pass).toBe(false);
    expect(failedAfter.error).toContain('dist-tag guard failed (fail closed)');
    expect(failedAfter.error).toContain('ECONNRESET');
  });

  it('stops on partial publish failure and re-snapshots on resume', async () => {
    const present = new Set<string>();
    let failOnce = true;
    let run = 0;
    let snapshotSeen = 0;
    const calls: string[] = [];
    const getDistTags = async (name: string): Promise<DistTagCheck> => {
      const phase = snapshotSeen < (run + 1) * TARGETS.length ? 'snapshot' : 'after';
      calls.push(`${phase}:${name}`);
      if (phase === 'snapshot') {
        snapshotSeen += 1;
        return { status: 'ok', tags: { latest: PREVIOUS_LATEST, beta: PREVIOUS_LATEST } };
      }
      return { status: 'ok', tags: { latest: PREVIOUS_LATEST, beta: VERSION } };
    };
    const registry = (name: string): RegistryCheck => present.has(name)
      ? { status: 'present', httpStatus: 200 }
      : { status: 'missing', httpStatus: 404 };
    const publish = (name: string) => {
      if (name === '@doct-velora/transport-elysia' && failOnce) {
        failOnce = false;
        throw new Error('simulated 401 unauthorized');
      }
      present.add(name);
    };

    const first = makeDeps({ getDistTags });
    first.checkVersion = async (name, version) => {
      first.checks.push(`${name}@${version}`);
      return registry(name);
    };
    first.publishOne = async (name, version) => {
      first.published.push(`${name}@${version}`);
      publish(name);
    };
    const failed = await runResumablePublish(TARGETS, first);
    expect(failed.pass).toBe(false);
    expect(failed.error).toContain('publish failed for @doct-velora/transport-elysia');
    expect(calls).toEqual(TARGETS.map((t) => `snapshot:${t.name}`));

    const callsBeforeResume = calls.length;
    run = 1;
    const retry = makeDeps({ getDistTags });
    retry.checkVersion = async (name, version) => {
      retry.checks.push(`${name}@${version}`);
      return registry(name);
    };
    retry.publishOne = async (name, version) => {
      retry.published.push(`${name}@${version}`);
      publish(name);
    };
    const resumed = await runResumablePublish(TARGETS, retry);
    expect(resumed.pass).toBe(true);
    expect(resumed.steps.map((s) => s.action)).toEqual(['skip', 'skip', 'published', 'published']);
    expect(calls.slice(callsBeforeResume)).toEqual([
      ...TARGETS.map((t) => `snapshot:${t.name}`),
      ...TARGETS.map((t) => `after:${t.name}`),
    ]);
  });
});

describe('resumable beta publisher', () => {
  it('enforces the direct readiness gate before any registry or publish call', async () => {
    const deps = makeDeps({
      gate: () => ({ pass: false, failures: ['approval: explicit approved:true record is required'] }),
    });
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(false);
    expect(result.error).toContain('release readiness gate failed (fail closed)');
    expect(result.error).toContain('approved:true');
    expect(result.steps).toEqual([]);
    expect(deps.checks).toEqual([]);
    expect(deps.published).toEqual([]);
    expect(deps.events).toEqual([]);

    const liveGate = await checkReleaseReadinessGate(ROOT, `refs/tags/v${VERSION}`);
    const approval = JSON.parse(readFileSync(join(ROOT, 'docs/guide/release-approval.json'), 'utf8')) as {
      approved?: unknown;
      releaseVersion?: unknown;
    };
    if (approval.approved === true && approval.releaseVersion === VERSION) {
      // Current release is approved; the live gate may pass (or fail only on
      // policy evidence), never on the approval binding itself.
      expect(liveGate.failures?.join('\n') ?? '').not.toContain('approved:true');
      expect(liveGate.failures?.join('\n') ?? '').not.toContain('releaseVersion');
    } else if (approval.approved === true) {
      // In-progress bump: the committed approval belongs to the previous beta.
      expect(liveGate.pass).toBe(false);
      expect(liveGate.failures?.join('\n') ?? '').toContain('releaseVersion');
    } else {
      expect(liveGate.pass).toBe(false);
      expect(liveGate.failures?.join('\n') ?? '').toContain('approved:true');
    }
  });

  it('derives version from root package.json and builds exact registry URLs', () => {
    expect(deriveRootVersion(ROOT)).toBe(VERSION);
    expect(registryVersionUrl('@doct-velora/core', VERSION))
      .toBe(`${REGISTRY_BASE}/@doct-velora%2Fcore/${VERSION}`);

    const tempRoot = mkdtempSync(join(tmpdir(), 'velora-publish-version-'));
    try {
      writeFileSync(join(tempRoot, 'package.json'), JSON.stringify({ version: `${VERSION}-next` }));
      expect(deriveRootVersion(tempRoot)).toBe(`${VERSION}-next`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('maps registry 200/404/other/network results strictly', async () => {
    const requested: string[] = [];
    const fakeFetch = (status: number | 'throw') => (async (input: string | URL | Request) => {
      requested.push(String(input));
      if (status === 'throw') throw new Error('ECONNRESET');
      return new Response('', { status });
    }) as typeof fetch;

    expect(await checkRegistryVersion('@doct-velora/core', VERSION, fakeFetch(200)))
      .toEqual({ status: 'present', httpStatus: 200 });
    expect(await checkRegistryVersion('@doct-velora/core', VERSION, fakeFetch(404)))
      .toEqual({ status: 'missing', httpStatus: 404 });
    expect(await checkRegistryVersion('@doct-velora/core', VERSION, fakeFetch(500)))
      .toEqual({ status: 'error', httpStatus: 500, detail: expect.stringContaining('fail closed') });
    expect(await checkRegistryVersion('@doct-velora/core', VERSION, fakeFetch('throw')))
      .toEqual({ status: 'error', detail: expect.stringContaining('ECONNRESET') });
    expect(requested.every((url) => url === `${REGISTRY_BASE}/@doct-velora%2Fcore/${VERSION}`)).toBe(true);
  });

  it('publishes missing versions sequentially in exact dependency order', async () => {
    const deps = makeDeps();
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(true);
    expect(result.order).toEqual([...EXPECTED_ORDER]);
    expect(deps.events).toEqual([
      'check:@doct-velora/core', 'publish:@doct-velora/core',
      'check:@doct-velora/renderer-react', 'publish:@doct-velora/renderer-react',
      'check:@doct-velora/transport-elysia', 'publish:@doct-velora/transport-elysia',
      'check:@doct-velora/cli', 'publish:@doct-velora/cli',
    ]);
    expect(deps.published).toEqual(TARGETS.map((t) => `${t.name}@${t.version}`));
  });

  it('skips every already-published version without invoking publish', async () => {
    const deps = makeDeps({ registry: () => ({ status: 'present', httpStatus: 200 }) });
    const result = await runResumablePublish(TARGETS, deps);
    expect(result.pass).toBe(true);
    expect(result.steps.every((s) => s.action === 'skip')).toBe(true);
    expect(deps.published).toEqual([]);
    expect(deps.checks.length).toBe(4);
  });

  it('fails closed for non-200/404 HTTP errors and network failures before publishing', async () => {
    for (const check of [
      { status: 'error', httpStatus: 500, detail: 'unexpected HTTP 500 from registry' } as const,
      { status: 'error', httpStatus: 403, detail: 'unexpected HTTP 403 from registry' } as const,
      { status: 'error', detail: 'registry request failed: ECONNRESET' } as const,
    ]) {
      const deps = makeDeps({ registry: () => check });
      const result = await runResumablePublish(TARGETS, deps);
      expect(result.pass).toBe(false);
      expect(result.error).toContain('fail-closed registry check');
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]!.action).toBe('error');
      expect(deps.published).toEqual([]);
      expect(deps.checks).toEqual([`${TARGETS[0]!.name}@${VERSION}`]);
    }
  });

  it('stops on a failed publish and resumes cleanly after the version appears', async () => {
    const present = new Set<string>();
    let failOnce = true;
    const deps = makeDeps({
      registry: (name) => present.has(name)
        ? { status: 'present', httpStatus: 200 }
        : { status: 'missing', httpStatus: 404 },
      publish: (name) => {
        if (name === '@doct-velora/transport-elysia' && failOnce) {
          failOnce = false;
          throw new Error('simulated 401 unauthorized');
        }
        present.add(name);
      },
    });

    const first = await runResumablePublish(TARGETS, deps);
    expect(first.pass).toBe(false);
    expect(first.error).toContain('publish failed for @doct-velora/transport-elysia');
    expect(first.error).toContain('rerun to skip already-published versions and continue');
    expect(deps.published).toEqual([
      `@doct-velora/core@${VERSION}`,
      `@doct-velora/renderer-react@${VERSION}`,
      `@doct-velora/transport-elysia@${VERSION}`,
    ]);

    const retryDeps = makeDeps({
      registry: (name) => present.has(name)
        ? { status: 'present', httpStatus: 200 }
        : { status: 'missing', httpStatus: 404 },
      publish: (name) => { present.add(name); },
    });
    const retry = await runResumablePublish(TARGETS, retryDeps);
    expect(retry.pass).toBe(true);
    expect(retry.steps.map((s) => s.action)).toEqual(['skip', 'skip', 'published', 'published']);
    expect(retryDeps.published).toEqual([
      `@doct-velora/transport-elysia@${VERSION}`,
      `@doct-velora/cli@${VERSION}`,
    ]);
  });

  it('keeps Bun-only script guardrails and runs offline dry-run with no real token', async () => {
    expect(checkPublisherScript(
      await Bun.file(join(ROOT, 'scripts/publish-beta.ts')).text(),
    )).toEqual([]);

    const fake = createFakeBunDryRun();
    try {
      const proc = Bun.spawn(
        [process.execPath, '--preload', fake.preload, join(ROOT, 'scripts/publish-beta.ts'), '--dry-run'],
        {
          cwd: ROOT,
          stdout: 'pipe',
          stderr: 'pipe',
          env: { ...process.env, NPM_CONFIG_TOKEN: '' },
        },
      );
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      const invocation = fake.invocation();
      expect(invocation.cwd).toBe(ROOT);
      expect(invocation.token).toBe(DRY_RUN_PLACEHOLDER_TOKEN);
      expect(invocation.args).toEqual([...EXPECTED_DRY_RUN_ARGS]);
      expect(exitCode).toBe(0);
      expect(stderr).toBe('');
      for (const name of EXPECTED_ORDER) expect(stdout).toContain(` + ${name}@${VERSION} (dry-run)`);
    } finally {
      fake.cleanup();
    }
  });
});
