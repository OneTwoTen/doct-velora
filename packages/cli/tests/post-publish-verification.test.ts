import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  checkPublisherScript,
  checkWorkflow,
  deriveExpectedVersion,
  EXPECTED_ORDER,
} from '../../../scripts/verify-publish-config.ts';
import {
  deriveRootVersion,
  PACKAGE_ORDER,
  runResumablePublish,
  type PublishTarget,
} from '../../../scripts/publish-beta.ts';
import {
  cliSmokeCommand,
  cleanSmokeEnv,
  DEFAULT_RETRY_POLICY,
  parseTarGz,
  redactSecrets,
  REGISTRY_BASE,
  retryFetch,
  runCleanCliSmoke,
  verifyIntegrity,
  verifyPostPublishRelease,
  verifyPublishedTarball,
  verifyRegistryMetadata,
  type CliSmokeResult,
  type PostPublishDeps,
  type PostPublishSummary,
} from '../../../scripts/verify-post-publish.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const VERSION = deriveExpectedVersion(ROOT);
const PREVIOUS_LATEST = VERSION.replace(/-beta\.(\d+)$/, (_, n: string) => `-beta.${Math.max(0, Number(n) - 1)}`);

interface TarInput {
  readonly path: string;
  readonly mode: number;
  readonly content: string;
}

/** Minimal deterministic tar.gz builder for offline registry/tarball fixtures. */
function buildTarGz(entries: readonly TarInput[]): Uint8Array {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512);
    header.write(entry.path.slice(0, 100), 0, 'utf8');
    header.write(`${entry.mode.toString(8).padStart(7, '0')}\0`, 100, 'utf8');
    header.write('0000000\0', 108, 'utf8');
    header.write('0000000\0', 116, 'utf8');
    const content = Buffer.from(entry.content, 'utf8');
    header.write(`${content.byteLength.toString(8).padStart(11, '0')}\0`, 124, 'utf8');
    header.write('00000000000\0', 136, 'utf8');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    blocks.push(header);
    const data = Buffer.alloc(Math.ceil(content.byteLength / 512) * 512);
    content.copy(data);
    blocks.push(data);
  }
  blocks.push(Buffer.alloc(1024));
  return new Uint8Array(gzipSync(Buffer.concat(blocks)));
}

interface PackageFixture {
  readonly name: string;
  readonly version: string;
  readonly packument: Record<string, unknown>;
  readonly versionManifest: Record<string, unknown>;
  readonly tarball: Uint8Array;
  readonly packumentUrl: string;
  readonly versionUrl: string;
  readonly tarballUrl: string;
}

function makeFixture(options: {
  name: string;
  version?: string;
  betaTag?: string | null;
  latestTag?: string | null;
  embeddedVersion?: string;
  cliShebang?: string;
  cliMode?: number;
  privateFlag?: boolean;
  publishTag?: string;
}): PackageFixture {
  const version = options.version ?? VERSION;
  const embeddedVersion = options.embeddedVersion ?? version;
  const manifest: Record<string, unknown> = {
    name: options.name,
    version: embeddedVersion,
    type: 'module',
    main: './src/index.ts',
    bin: options.name === '@doct-velora/cli' ? { 'doct-velora': './src/bin.ts' } : undefined,
    publishConfig: { access: 'public', tag: options.publishTag ?? 'beta' },
    ...(options.privateFlag ? { private: true } : {}),
  };
  const entries: TarInput[] = [
    { path: 'package/package.json', mode: 0o100644, content: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'package/src/index.ts', mode: 0o100644, content: 'export const ok = true;\n' },
  ];
  if (options.name === '@doct-velora/cli') {
    entries.push({
      path: 'package/src/bin.ts',
      mode: options.cliMode ?? 0o100755,
      content: `${options.cliShebang ?? '#!/usr/bin/env bun'}\nimport { main } from './index.ts';\nawait main();\n`,
    });
  }
  const tarball = buildTarGz(entries);
  const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
  const shasum = createHash('sha1').update(tarball).digest('hex');
  const encoded = options.name.replace('/', '%2F');
  const packumentUrl = `${REGISTRY_BASE}/${encoded}`;
  const versionUrl = `${packumentUrl}/${encodeURIComponent(version)}`;
  const tarballUrl = `${packumentUrl}/-/${options.name.split('/')[1]}-${version}.tgz`;
  const versionManifest = {
    name: options.name,
    version,
    dist: { tarball: tarballUrl, integrity, shasum },
  };
  const packument = {
    name: options.name,
    'dist-tags': {
      ...(options.latestTag === undefined || options.latestTag === null
        ? {}
        : { latest: options.latestTag }),
      ...(options.betaTag === null ? {} : { beta: options.betaTag ?? version }),
    },
    versions: { [version]: versionManifest },
  };
  return { name: options.name, version, packument, versionManifest, tarball, packumentUrl, versionUrl, tarballUrl };
}

function makeFixtures(version = VERSION): PackageFixture[] {
  return PACKAGE_ORDER.map((pkg) => makeFixture({ name: pkg.name, version }));
}

interface FakeRegistry {
  readonly calls: string[];
  readonly fetchImpl: typeof fetch;
}

function makeRegistryFetch(
  fixtures: readonly PackageFixture[],
  before?: (url: string, callIndex: number) => Response | Error | undefined,
): FakeRegistry {
  const calls: string[] = [];
  const byUrl = new Map<string, unknown>();
  for (const fixture of fixtures) {
    byUrl.set(fixture.packumentUrl, fixture.packument);
    byUrl.set(fixture.versionUrl, fixture.versionManifest);
    byUrl.set(fixture.tarballUrl, fixture.tarball);
  }
  const fetchImpl = (async (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    const index = calls.length;
    calls.push(url);
    const override = before?.(url, index);
    if (override instanceof Error) throw override;
    if (override) return override;
    const payload = byUrl.get(url);
    if (payload === undefined) return new Response('not found', { status: 404 });
    return payload instanceof Uint8Array
      ? new Response(payload as unknown as BodyInit, { status: 200 })
      : new Response(JSON.stringify(payload), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

async function captureError(run: () => Promise<unknown>): Promise<Error> {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error('expected a fail-closed error, but the promise resolved');
}

function makeSmokeReport(entries = 17): string {
  return `${JSON.stringify({
    schemaVersion: 1,
    command: 'diagnostics',
    status: 'pass',
    exitCode: 0,
    entries: Array.from({ length: entries }, (_, i) => ({ code: `VELORA_${i}`, severity: 'info' })),
    diagnostics: [],
    summary: { totalCodes: entries, durationMs: 1 },
  })}\n`;
}

interface SmokeCapture {
  readonly argv: string[];
  readonly cwd: string;
  readonly env: Record<string, string>;
}

function makeSmokeSpawn(options: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
} = {}): { spawnImpl: typeof Bun.spawn; holder: { capture: SmokeCapture | null } } {
  const holder: { capture: SmokeCapture | null } = { capture: null };
  const spawnImpl = ((argv: string[], opts: { cwd?: string; env?: Record<string, string> }) => {
    holder.capture = {
      argv: [...argv],
      cwd: opts.cwd ?? '',
      env: { ...(opts.env ?? {}) },
    };
    return {
      stdout: new Response(options.stdout ?? makeSmokeReport()).body,
      stderr: new Response(options.stderr ?? '').body,
      exited: Promise.resolve(options.exitCode ?? 0),
      kill: () => {},
    };
  }) as unknown as typeof Bun.spawn;
  return { spawnImpl, holder };
}

describe('post-publish verification (P1)', () => {
  it('redacts credential values and strips publish tokens from smoke env', () => {
    const secret = 'npm_redacted_secret_token_0123456789abcdef';
    expect(redactSecrets(`error: ${secret}`, [secret])).toBe('error: [REDACTED]');
    expect(redactSecrets('auth npm_abcdefghijklmnopqrstuvwxyz0123456789')).toBe('auth [REDACTED]');

    const previous = process.env['NPM_CONFIG_TOKEN'];
    process.env['NPM_CONFIG_TOKEN'] = secret;
    try {
      expect(redactSecrets(`token=${secret}`)).toBe('token=[REDACTED]');
      expect(cleanSmokeEnv()['NPM_CONFIG_TOKEN']).toBeUndefined();
      expect(cleanSmokeEnv()['NODE_AUTH_TOKEN']).toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env['NPM_CONFIG_TOKEN'];
      else process.env['NPM_CONFIG_TOKEN'] = previous;
    }
  });

  it('retries propagation lag with bounded attempts and delay, and fails closed on budget/client errors', async () => {
    const base = `${REGISTRY_BASE}/@doct-velora%2Fcore`;
    let attempts = 0;
    let sleeps: number[] = [];
    const deps: PostPublishDeps = {
      fetchImpl: (async (input: string | URL | Request) => {
        attempts += 1;
        expect(String(input)).toBe(base);
        return attempts < 3
          ? new Response('not found', { status: 404 })
          : new Response('{"ok":true}', { status: 200 });
      }) as typeof fetch,
      sleep: async (ms) => { sleeps.push(ms); },
      now: () => 0,
      retryPolicy: { maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 250, maxElapsedMs: 1000 },
    };
    const ok = await retryFetch(base, deps);
    expect(ok.status).toBe(200);
    expect(ok.attempts).toBe(3);
    expect(sleeps).toEqual([100, 200]);
    expect(new TextDecoder().decode(ok.bytes)).toBe('{"ok":true}');

    const seen: number[] = [];
    sleeps = [];
    const permanent = await captureError(() => retryFetch(base, {
      ...deps,
      fetchImpl: (async () => {
        seen.push(1);
        return new Response('not found', { status: 404 });
      }) as unknown as typeof fetch,
      retryPolicy: { maxAttempts: 3, baseDelayMs: 50, maxDelayMs: 50, maxElapsedMs: 1000 },
    }));
    expect(permanent).toBeInstanceOf(Error);
    expect(seen).toHaveLength(3);
    expect(permanent.message).toContain('HTTP 404');
    expect(permanent.message).toContain('fail closed');

    const forbidden = await captureError(() => retryFetch(base, {
      ...deps,
      fetchImpl: (async () => new Response('bad token', { status: 401 })) as unknown as typeof fetch,
    }));
    expect(forbidden.message).toContain('HTTP 401');
    expect(sleeps).toHaveLength(2);

    let clock = 0;
    const expired = await captureError(() => retryFetch(base, {
      ...deps,
      now: () => (clock += 50_000),
    }));
    expect(expired.message).toContain('retry budget exhausted');
    expect(DEFAULT_RETRY_POLICY.maxAttempts).toBeGreaterThan(1);
  });

  it('verifies packument beta dist-tag, exact version manifest and tarball host/integrity', async () => {
    const fixture = makeFixture({ name: '@doct-velora/core' });
    const registry = makeRegistryFetch([fixture]);
    const meta = await verifyRegistryMetadata(fixture.name, fixture.version, {
      fetchImpl: registry.fetchImpl,
      sleep: async () => {},
      retryPolicy: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, maxElapsedMs: 100 },
    });
    expect(meta.betaTag).toBe(VERSION);
    expect(meta.latestTag).toBeNull();
    expect(meta.tarball).toBe(fixture.tarballUrl);
    expect(meta.integrity).toContain('sha512-');

    // npm may serve a stale packument (old beta dist-tag) right after publish;
    // poll until the tag matches before failing closed.
    let packumentCalls = 0;
    const baseFetch = registry.fetchImpl;
    const stalePackument = {
      ...fixture.packument,
      'dist-tags': { beta: '0.0.1-beta.2', latest: '0.0.1-beta.2' },
    };
    const flakyFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === fixture.packumentUrl) {
        packumentCalls += 1;
        if (packumentCalls === 1) {
          return new Response(JSON.stringify(stalePackument), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
      }
      return baseFetch(input, init);
    }) as typeof fetch;
    const tagSleeps: number[] = [];
    const propagated = await verifyRegistryMetadata(fixture.name, fixture.version, {
      fetchImpl: flakyFetch,
      sleep: async (ms) => { tagSleeps.push(ms); },
      retryPolicy: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1, maxElapsedMs: 100 },
      tagRetryPolicy: { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 10, maxElapsedMs: 1000 },
    });
    expect(propagated.betaTag).toBe(VERSION);
    expect(packumentCalls).toBe(2);
    expect(tagSleeps).toEqual([10]);

    const inspection = await verifyPublishedTarball(meta, { fetchImpl: registry.fetchImpl });
    expect(inspection.integrityAlgorithm).toBe('sha512');
    expect(inspection.entryCount).toBe(2);
    expect(inspection.cliBin).toBeNull();
    expect(parseTarGz(fixture.tarball).some((e) => e.path === 'package/package.json')).toBe(true);
    expect(verifyIntegrity(fixture.tarball, meta.integrity, meta.shasum)).toBe('sha512');
    expect(() => verifyIntegrity(new Uint8Array([1, 2, 3]), meta.integrity, meta.shasum)).toThrow('integrity mismatch');

    for (const bad of [
      makeFixture({ name: '@doct-velora/core', betaTag: '0.0.1-beta.0' }),
      makeFixture({ name: '@doct-velora/core', betaTag: null }),
    ]) {
      const fetchBad = makeRegistryFetch([bad]);
      await expect(verifyRegistryMetadata(bad.name, bad.version, {
        fetchImpl: fetchBad.fetchImpl,
        sleep: async () => {},
        tagRetryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, maxElapsedMs: 100 },
      }))
        .rejects.toThrow(/beta dist-tag/);
    }

    const wrongIdentity = makeFixture({ name: '@doct-velora/core', embeddedVersion: '0.0.1-beta.9' });
    const wrongRegistry = makeRegistryFetch([wrongIdentity]);
    const wrongMeta = await verifyRegistryMetadata(wrongIdentity.name, wrongIdentity.version, {
      fetchImpl: wrongRegistry.fetchImpl,
    });
    await expect(verifyPublishedTarball(wrongMeta, { fetchImpl: wrongRegistry.fetchImpl }))
      .rejects.toThrow(/tarball identity/);

    const foreignTarball = makeFixture({ name: '@doct-velora/core' });
    const foreignManifest = {
      ...foreignTarball.versionManifest,
      dist: { ...(foreignTarball.versionManifest['dist'] as object), tarball: 'https://evil.invalid/pkg.tgz' },
    };
    const foreignRegistry = makeRegistryFetch([{ ...foreignTarball, versionManifest: foreignManifest }]);
    await expect(verifyRegistryMetadata(foreignTarball.name, foreignTarball.version, {
      fetchImpl: foreignRegistry.fetchImpl,
    })).rejects.toThrow(/dist.tarball host/);
  });

  it('inspects CLI bin shebang and executable bit in the published tarball', async () => {
    const fixture = makeFixture({ name: '@doct-velora/cli' });
    const registry = makeRegistryFetch([fixture]);
    const meta = await verifyRegistryMetadata(fixture.name, fixture.version, {
      fetchImpl: registry.fetchImpl,
    });
    const inspection = await verifyPublishedTarball(meta, { fetchImpl: registry.fetchImpl });
    expect(inspection.cliBin).toEqual({
      path: 'package/src/bin.ts',
      shebang: '#!/usr/bin/env bun',
      executable: true,
    });

    for (const bad of [
      { name: '@doct-velora/cli', cliShebang: '#!/usr/bin/env node', cliMode: 0o100755 },
      { name: '@doct-velora/cli', cliShebang: '#!/usr/bin/env bun', cliMode: 0o100644 },
    ]) {
      const badFixture = makeFixture(bad);
      const badRegistry = makeRegistryFetch([badFixture]);
      const badMeta = await verifyRegistryMetadata(badFixture.name, badFixture.version, {
        fetchImpl: badRegistry.fetchImpl,
      });
      await expect(verifyPublishedTarball(badMeta, { fetchImpl: badRegistry.fetchImpl }))
        .rejects.toThrow(/Bun shebang and executable mode/);
    }
  });

  it('verifies all four packages then runs exact versioned Bun CLI smoke from a clean temp dir', async () => {
    const fixtures = makeFixtures();
    const registry = makeRegistryFetch(fixtures);
    const tempRoot = mkdtempSync(join(tmpdir(), 'velora-post-publish-test-'));
    const { spawnImpl, holder } = makeSmokeSpawn();
    try {
      const summary = await verifyPostPublishRelease(VERSION, {
        fetchImpl: registry.fetchImpl,
        sleep: async () => {},
        retryPolicy: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, maxElapsedMs: 100 },
        tempRoot,
        spawnImpl,
      });
      expect(summary.pass).toBe(true);
      expect(summary.publishAttempted).toBe(false);
      expect(summary.tag).toBe('beta');
      expect(summary.packages.map((p) => p.name)).toEqual([...EXPECTED_ORDER]);
      expect(summary.packages.every((p) => p.betaTag === VERSION && p.integrityAlgorithm === 'sha512')).toBe(true);
      expect(summary.packages.every((p) => p.latestTag === null)).toBe(true);
      expect(summary.packages[3]!.cliBin?.shebang).toBe('#!/usr/bin/env bun');

      const tarballCalls = registry.calls.filter((url) => url.endsWith('.tgz'));
      expect(tarballCalls).toHaveLength(4);
      const smokeStart = registry.calls.findIndex((url) => url === fixtures[3]!.tarballUrl);
      expect(smokeStart).toBeGreaterThan(-1);
      expect(holder.capture).not.toBeNull();
      expect(holder.capture!.argv).toEqual([
        process.execPath, 'x', '--bun', `@doct-velora/cli@${VERSION}`, 'diagnostics', '--json',
      ]);
      expect(cliSmokeCommand(VERSION)).toBe(`bun x --bun @doct-velora/cli@${VERSION} diagnostics --json`);
      expect(holder.capture!.cwd.startsWith(join(tempRoot, 'velora-post-publish-smoke-'))).toBe(true);
      expect(holder.capture!.cwd).not.toBe(ROOT);
      expect(holder.capture!.env['NPM_CONFIG_TOKEN']).toBeUndefined();
      expect(holder.capture!.env['BUN_INSTALL_CACHE_DIR']).toContain('bun-cache');
      expect(summary.cliSmoke?.diagnosticCount).toBe(17);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails closed on bad CLI smoke exit/report and on registry failures without spawning CLI', async () => {
    const fixtures = makeFixtures();
    const tempRoot = mkdtempSync(join(tmpdir(), 'velora-post-publish-fail-'));
    try {
      for (const opts of [
        { exitCode: 1, stdout: '', stderr: 'VELORA_CLI_INVALID_FLAG' },
        { exitCode: 0, stdout: 'not-json\n' },
        { exitCode: 0, stdout: JSON.stringify({ schemaVersion: 2, command: 'diagnostics', status: 'pass', entries: [] }) },
      ]) {
        const registry = makeRegistryFetch(fixtures);
        const { spawnImpl } = makeSmokeSpawn(opts);
        const result = await verifyPostPublishRelease(VERSION, {
          fetchImpl: registry.fetchImpl,
          sleep: async () => {},
          tempRoot,
          spawnImpl,
        });
        expect(result.pass).toBe(false);
        expect(result.cliSmoke?.pass).toBe(false);
        expect(result.failures.length).toBeGreaterThan(0);
      }

      const registry = makeRegistryFetch(fixtures, (url) =>
        url === fixtures[0]!.packumentUrl ? new Response('teapot', { status: 418 }) : undefined);
      let spawned = false;
      const result = await verifyPostPublishRelease(VERSION, {
        fetchImpl: registry.fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl: (() => { spawned = true; throw new Error('should not spawn'); }) as unknown as typeof Bun.spawn,
      });
      expect(result.pass).toBe(false);
      expect(result.packages).toEqual([]);
      expect(result.cliSmoke).toBeNull();
      expect(spawned).toBe(false);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('guards latest dist-tag against beta version and optional expectedLatest drift', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'velora-post-publish-latest-'));
    try {
      const { spawnImpl } = makeSmokeSpawn();
      const unchanged = makeFixtures().map((fixture) => ({
        ...fixture,
        packument: {
          ...fixture.packument,
          'dist-tags': { beta: VERSION, latest: PREVIOUS_LATEST },
        },
      }));
      const okRegistry = makeRegistryFetch(unchanged);
      const ok = await verifyPostPublishRelease(VERSION, {
        fetchImpl: okRegistry.fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl,
        expectedLatest: Object.fromEntries(PACKAGE_ORDER.map((pkg) => [pkg.name, PREVIOUS_LATEST])),
      });
      expect(ok.pass).toBe(true);
      expect(ok.packages.every((p) => p.latestTag === PREVIOUS_LATEST)).toBe(true);

      const polluted = makeFixtures().map((fixture) => ({
        ...fixture,
        packument: {
          ...fixture.packument,
          'dist-tags': { beta: VERSION, latest: VERSION },
        },
      }));
      const pollutedRegistry = makeRegistryFetch(polluted);
      const pollutedResult = await verifyPostPublishRelease(VERSION, {
        fetchImpl: pollutedRegistry.fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl,
      });
      expect(pollutedResult.pass).toBe(false);
      expect(pollutedResult.failures.join('; ')).toContain('latest dist-tag must not point at beta version');

      const driftedRegistry = makeRegistryFetch(unchanged);
      const drifted = await verifyPostPublishRelease(VERSION, {
        fetchImpl: driftedRegistry.fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl,
        expectedLatest: Object.fromEntries(PACKAGE_ORDER.map((pkg) => [pkg.name, '0.0.0-stage'])),
      });
      expect(drifted.pass).toBe(false);
      expect(drifted.failures.join('; ')).toContain('latest dist-tag changed');

      const expectedNull = await verifyPostPublishRelease(VERSION, {
        fetchImpl: makeRegistryFetch(makeFixtures()).fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl,
        expectedLatest: Object.fromEntries(PACKAGE_ORDER.map((pkg) => [pkg.name, null])),
      });
      expect(expectedNull.pass).toBe(true);

      const expectedNonNull = await verifyPostPublishRelease(VERSION, {
        fetchImpl: makeRegistryFetch(makeFixtures()).fetchImpl,
        sleep: async () => {},
        tempRoot,
        spawnImpl,
        expectedLatest: Object.fromEntries(PACKAGE_ORDER.map((pkg) => [pkg.name, PREVIOUS_LATEST])),
      });
      expect(expectedNonNull.pass).toBe(false);
      expect(expectedNonNull.failures.join('; ')).toContain('latest dist-tag changed');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('runs post-publish verification only after successful publish and redacts failures', async () => {
    const targets: PublishTarget[] = PACKAGE_ORDER.map((pkg) => ({ name: pkg.name, version: VERSION }));
    // `gate` is required on PR #23's publisher and ignored on main (optional hook).
    const baseDeps = () => ({
      gate: () => ({ pass: true }),
      checkVersion: async () => ({ status: 'missing', httpStatus: 404 }) as const,
      publishOne: async () => {},
      log: () => {},
    });

    const events: string[] = [];
    let verifiedVersion = '';
    const passing = await runResumablePublish(targets, {
      ...baseDeps(),
      publishOne: async (name) => { events.push(`publish:${name}`); },
      verifyPostPublish: async (version) => {
        events.push('verify');
        verifiedVersion = version;
        return { pass: true } as PostPublishSummary;
      },
    });
    expect(passing.pass).toBe(true);
    expect(verifiedVersion).toBe(VERSION);
    expect(events).toHaveLength(5);
    expect(events[4]).toBe('verify');
    expect(passing.postPublish?.pass).toBe(true);

    const secret = 'npm_publisher_secret_token_0123456789';
    const failing = await runResumablePublish(targets, {
      ...baseDeps(),
      secrets: [secret],
      verifyPostPublish: async () => { throw new Error(`leak ${secret}`); },
    });
    expect(failing.pass).toBe(false);
    expect(failing.error).toContain('post-publish verification failed (fail closed)');
    expect(failing.error).not.toContain(secret);
    expect(failing.error).toContain('[REDACTED]');

    const failedSummary = await runResumablePublish(targets, {
      ...baseDeps(),
      verifyPostPublish: async () => ({ pass: false, failures: ['beta dist-tag mismatch'] } as PostPublishSummary),
    });
    expect(failedSummary.pass).toBe(false);
    expect(failedSummary.error).toContain('beta dist-tag mismatch');
  });

  it('keeps publisher/workflow guardrails green and exposes an offline dry-run', async () => {
    const workflow = await Bun.file(join(ROOT, '.github/workflows/publish.yml')).text();
    const publisher = await Bun.file(join(ROOT, 'scripts/publish-beta.ts')).text();
    expect(checkPublisherScript(publisher)).toEqual([]);
    expect(checkWorkflow(workflow)).toEqual([]);

    const lines = workflow.split('\n');
    const publishStep = lines.findIndex((line) => line.startsWith('      - name: Publish beta packages'));
    const verifyStep = lines.findIndex((line) => line.startsWith('      - name: Verify published beta packages'));
    expect(verifyStep).toBeGreaterThan(publishStep);
    expect(workflow).not.toContain('workflow_dispatch:');
    const publishBlock = lines.slice(publishStep, publishStep + 5).join('\n');
    expect(publishBlock).toContain('--tag-ref "$GITHUB_REF"');
    expect(publishBlock).toContain('NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}');
    expect(lines.slice(verifyStep, verifyStep + 3).join('\n'))
      .toContain('run: bun run scripts/verify-post-publish.ts');

    const proc = Bun.spawn([process.execPath, join(ROOT, 'scripts/verify-post-publish.ts'), '--dry-run'], {
      cwd: ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, NPM_CONFIG_TOKEN: '' },
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const dry = JSON.parse(stdout) as Record<string, unknown>;
    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(dry['pass']).toBe(true);
    expect(dry['publishAttempted']).toBe(false);
    expect(dry['postPublishAudit']).toBe('NOT RUN');
    expect(dry['version']).toBe(VERSION);
    expect(deriveRootVersion(ROOT)).toBe(VERSION);
    expect(String(dry['plannedChecks'])).toContain(cliSmokeCommand(VERSION));
  });
});
