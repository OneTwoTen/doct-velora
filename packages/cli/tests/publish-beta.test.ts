import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkPublisherScript,
  deriveExpectedVersion,
  EXPECTED_ORDER,
} from '../../../scripts/verify-publish-config.ts';
import {
  checkReleaseReadinessGate,
  checkRegistryVersion,
  deriveRootVersion,
  PACKAGE_ORDER,
  REGISTRY_BASE,
  registryVersionUrl,
  runResumablePublish,
  type PublisherDeps,
  type PublishTarget,
  type RegistryCheck,
} from '../../../scripts/publish-beta.ts';
import {
  createFakeBunDryRun,
  DRY_RUN_PLACEHOLDER_TOKEN,
  EXPECTED_DRY_RUN_ARGS,
} from './fake-bun-dry-run.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const TARGETS: PublishTarget[] = PACKAGE_ORDER.map((pkg) => ({ name: pkg.name, version: VERSION }));

function makeDeps(options: {
  gate?: () => { pass: boolean; failures?: string[]; error?: string };
  registry?: (name: string, version: string) => RegistryCheck | Promise<RegistryCheck>;
  publish?: (name: string, version: string) => void | Promise<void>;
} = {}): PublisherDeps & { checks: string[]; published: string[]; events: string[] } {
  const checks: string[] = [];
  const published: string[] = [];
  const events: string[] = [];
  return {
    gate: options.gate ?? (() => ({ pass: true })),
    checks,
    published,
    events,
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
    log: () => {},
  };
}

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
    expect(liveGate.pass).toBe(false);
    expect(liveGate.failures?.join('\n')).toContain('approved:true');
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
