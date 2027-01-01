/**
 * Bun-only resumable beta publisher (ADR-13 / ADR-14).
 *
 * Publishes the four framework packages sequentially in dependency order:
 *   @doct-velora/core -> @doct-velora/renderer-react ->
 *   @doct-velora/transport-elysia -> @doct-velora/cli
 *
 * Before each package, queries the public npm registry for the exact
 * `name@version`. 200 = already published (skip), 404 = publish only that one
 * package with `bun publish --filter <name>`, any other HTTP status or network
 * error = fail closed. A failed publish stops immediately; rerunning the
 * script skips versions that are already present and continues.
 *
 * A fail-closed dist-tag snapshot/guard surrounds publishing: it never changes
 * the `latest` dist-tag (which Bun sets on a package's first publish), and
 * requires `beta` to point at the released version afterwards.
 *
 * Real publish requires a fail-closed release readiness gate (see
 * scripts/verify-release-readiness.ts) checked before any registry query or
 * publish. The tag ref is resolved from `--tag-ref <ref>` / `--tag-ref=<ref>`,
 * then `RELEASE_TAG_REF`, then `GITHUB_REF`; a branch ref fails the gate closed.
 * Offline `--dry-run` stays allowed while the release is unapproved.
 *
 * No Node.js binary, no non-Bun package-manager CLI, no real credentials in dry-run mode.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyReleaseReadiness } from './verify-release-readiness.ts';

export const REGISTRY_BASE = 'https://registry.npmjs.org';
export const EXPECTED_TAG = 'beta';
export const PLACEHOLDER_TOKEN = 'dry-run-validation-placeholder';
import { redactSecrets, verifyPostPublishRelease, type PostPublishSummary } from './verify-post-publish.ts';

export const PACKAGE_ORDER = [
  { name: '@doct-velora/core', dir: 'packages/core' },
  { name: '@doct-velora/renderer-react', dir: 'packages/renderer-react' },
  { name: '@doct-velora/transport-elysia', dir: 'packages/transport-elysia' },
  { name: '@doct-velora/cli', dir: 'packages/cli' },
] as const;

export interface PublishTarget {
  name: string;
  version: string;
}

export type RegistryCheck =
  | { status: 'present'; httpStatus: 200 }
  | { status: 'missing'; httpStatus: 404 }
  | { status: 'error'; httpStatus?: number; detail: string };

export interface RegistryDistTags {
  latest: string | null;
  beta: string | null;
}

export type DistTagCheck =
  | { status: 'ok'; tags: RegistryDistTags }
  | { status: 'error'; detail: string };

export interface DistTagRetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  maxElapsedMs: number;
}

/**
 * npm packument `dist-tags` can lag behind the version manifest right after a
 * publish. Poll long enough to absorb normal registry propagation while still
 * failing closed if `beta` never converges (4 minutes worst case).
 */
export const DEFAULT_DIST_TAG_RETRY_POLICY: DistTagRetryPolicy = {
  maxAttempts: 24,
  baseDelayMs: 2_000,
  maxDelayMs: 10_000,
  maxElapsedMs: 240_000,
};

export interface PublisherDeps {
  gate: () => Promise<PublisherGateResult> | PublisherGateResult;
  checkVersion: (name: string, version: string) => Promise<RegistryCheck>;
  publishOne: (name: string, version: string) => Promise<void>;
  getDistTags?: (name: string) => Promise<DistTagCheck>;
  sleep?: (ms: number) => Promise<void>;
  distTagRetry?: DistTagRetryPolicy;
  verifyPostPublish?: (
    version: string,
    context?: { expectedLatest: Record<string, string | null> },
  ) => Promise<PostPublishSummary | void>;
  secrets?: readonly string[];
  log?: (line: string) => void;
}

export interface PublisherGateResult {
  pass: boolean;
  failures?: string[];
  error?: string;
  checklistSha256?: string;
}

/** Resolve explicit tag ref: CLI arg > RELEASE_TAG_REF > GITHUB_REF; non-tag values stay visible so the gate fails closed. */
export function resolveReleaseTagRef(
  argv: readonly string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tag-ref') {
      const value = argv[i + 1];
      return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    }
    if (arg !== undefined && arg.startsWith('--tag-ref=')) {
      const value = arg.slice('--tag-ref='.length).trim();
      return value || undefined;
    }
  }
  const explicit = env['RELEASE_TAG_REF'];
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const githubRef = env['GITHUB_REF'];
  return typeof githubRef === 'string' && githubRef.trim() ? githubRef.trim() : undefined;
}

/** Direct publisher guard: requires approved checklist evidence and tag/version/HEAD agreement. */
export async function checkReleaseReadinessGate(
  root: string,
  tagRef?: string,
): Promise<PublisherGateResult> {
  const result = await verifyReleaseReadiness({ root, tagRef, requireTagRef: true });
  return {
    pass: result.pass,
    failures: result.failures,
    checklistSha256: result.checklistSha256,
  };
}

export interface PublishStepResult {
  name: string;
  version: string;
  action: 'skip' | 'published' | 'error';
  detail?: string;
}

export interface PublishSummary {
  bunVersion: string;
  version: string;
  registry: string;
  order: string[];
  steps: PublishStepResult[];
  pass: boolean;
  postPublish?: PostPublishSummary | null;
  distTags?: {
    before: Record<string, RegistryDistTags>;
    after?: Record<string, RegistryDistTags>;
  };
  error?: string;
}

/** Derive the authoritative release version from the root manifest (no hardcoded version). */
export function deriveRootVersion(root: string): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown };
  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    throw new Error('root package.json must declare a non-empty version');
  }
  return manifest.version.trim();
}

export function registryVersionUrl(name: string, version: string): string {
  return `${REGISTRY_BASE}/${name.replace('/', '%2F')}/${encodeURIComponent(version)}`;
}

/** Exact name/version registry query: 200 present, 404 missing, anything else fails closed. */
export async function checkRegistryVersion(
  name: string,
  version: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RegistryCheck> {
  const url = registryVersionUrl(name, version);
  let response: Response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' } });
  } catch (error) {
    return {
      status: 'error',
      detail: `registry request failed for ${url}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (response.status === 200) return { status: 'present', httpStatus: 200 };
  if (response.status === 404) return { status: 'missing', httpStatus: 404 };
  return {
    status: 'error',
    httpStatus: response.status,
    detail: `unexpected HTTP ${response.status} from ${url} (fail closed)`,
  };
}

/** Read npm dist-tags from the package packument for the fail-closed `latest` guard. */
export async function checkRegistryDistTags(
  name: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DistTagCheck> {
  const url = registryPackumentUrl(name);
  let response: Response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' } });
  } catch (error) {
    return {
      status: 'error',
      detail: `dist-tag request failed for ${url}: ${error instanceof Error ? error.message : String(error)} (fail closed)`,
    };
  }
  if (response.status === 404) {
    return { status: 'ok', tags: { latest: null, beta: null } };
  }
  if (response.status !== 200) {
    return {
      status: 'error',
      detail: `unexpected HTTP ${response.status} from ${url} (fail closed)`,
    };
  }
  try {
    const packument = JSON.parse(await response.text()) as unknown;
    if (packument === null || typeof packument !== 'object' || Array.isArray(packument)) {
      throw new Error('expected a JSON object');
    }
    const rawTags = (packument as Record<string, unknown>)['dist-tags'];
    const tags = rawTags !== null && typeof rawTags === 'object' && !Array.isArray(rawTags)
      ? (rawTags as Record<string, unknown>)
      : {};
    return {
      status: 'ok',
      tags: {
        latest: typeof tags['latest'] === 'string' ? tags['latest'] : null,
        beta: typeof tags['beta'] === 'string' ? tags['beta'] : null,
      },
    };
  } catch (error) {
    return {
      status: 'error',
      detail: `invalid packument JSON from ${url}: ${error instanceof Error ? error.message : String(error)} (fail closed)`,
    };
  }
}

export function registryPackumentUrl(name: string): string {
  return `${REGISTRY_BASE}/${name.replace('/', '%2F')}`;
}

function redact(secret: string, text: string): string {
  return secret ? text.split(secret).join('[REDACTED]') : text;
}

/** Publish exactly one package with Bun; never invokes a foreign runtime or package-manager CLI. */
export async function publishBunPackage(root: string, name: string, token: string): Promise<void> {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('NPM_CONFIG_TOKEN is required for the real publish step');
  }
  const proc = Bun.spawn(
    [
      process.execPath,
      'publish',
      '--no-env-file',
      '--filter',
      name,
      '--tag',
      EXPECTED_TAG,
      '--access',
      'public',
    ],
    {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, NPM_CONFIG_TOKEN: token },
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    const output = redact(token, stderr.trim() || stdout.trim() || `exit ${exitCode}`);
    throw new Error(`bun publish --filter ${name} exited ${exitCode}: ${output}`);
  }
}

/** Resumable sequential publisher: stop on first error; a rerun skips published versions. */
export async function runResumablePublish(
  targets: readonly PublishTarget[],
  deps: PublisherDeps,
): Promise<PublishSummary> {
  const log = deps.log ?? (() => {});
  const steps: PublishStepResult[] = [];
  let postPublish: PostPublishSummary | null = null;
  let distTagSnapshot: PublishSummary['distTags'] | undefined;
  const version = targets[0]?.version ?? '';
  const summary = (pass: boolean, error?: string): PublishSummary => ({
    bunVersion: Bun.version,
    version,
    registry: REGISTRY_BASE,
    order: targets.map((t) => t.name),
    steps,
    pass,
    ...(postPublish ? { postPublish } : {}),
    ...(distTagSnapshot ? { distTags: distTagSnapshot } : {}),
    ...(error ? { error } : {}),
  });

  // Fail-closed guard runs before any registry query or publish invocation.
  const gate = await deps.gate();
  if (!gate.pass) {
    const error = `release readiness gate failed (fail closed): ${gate.error ?? gate.failures?.join('; ') ?? 'release not approved'}`;
    log(error);
    return summary(false, error);
  }

  const expectedLatest: Record<string, string | null> = {};
  if (deps.getDistTags) {
    const before: Record<string, RegistryDistTags> = {};
    for (const target of targets) {
      const check = await deps.getDistTags(target.name);
      if (check.status !== 'ok') {
        const error = `dist-tag snapshot failed (fail closed) for ${target.name}: ${check.detail}`;
        steps.push({ name: target.name, version: target.version, action: 'error', detail: error });
        log(error);
        return summary(false, error);
      }
      before[target.name] = check.tags;
      expectedLatest[target.name] = check.tags.latest;
    }
    distTagSnapshot = { before };
  }

  for (const target of targets) {
    const check = await deps.checkVersion(target.name, target.version);
    if (check.status === 'present') {
      steps.push({ name: target.name, version: target.version, action: 'skip' });
      log(`skip ${target.name}@${target.version} (already present on registry)`);
      continue;
    }
    if (check.status === 'error') {
      const error = `fail-closed registry check for ${target.name}@${target.version}: ${check.detail}`;
      steps.push({ name: target.name, version: target.version, action: 'error', detail: error });
      log(error);
      return summary(false, error);
    }
    try {
      await deps.publishOne(target.name, target.version);
      steps.push({ name: target.name, version: target.version, action: 'published' });
      log(`published ${target.name}@${target.version}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const message = `publish failed for ${target.name}@${target.version}: ${detail}; rerun to skip already-published versions and continue`;
      steps.push({ name: target.name, version: target.version, action: 'error', detail: message });
      log(message);
      return summary(false, message);
    }
  }
  log(`all ${targets.length} packages resolved (published or already present)`);
  if (deps.getDistTags && distTagSnapshot) {
    const policy = deps.distTagRetry ?? DEFAULT_DIST_TAG_RETRY_POLICY;
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
    const startedAt = Date.now();
    let delay = policy.baseDelayMs;
    let after: Record<string, RegistryDistTags> | undefined;
    let lastError = 'dist-tag guard failed (fail closed): dist-tag propagation retry budget exhausted';

    for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
      const current: Record<string, RegistryDistTags> = {};
      let betaMismatch: string | undefined;
      let hardError: string | undefined;
      for (const target of targets) {
        const check = await deps.getDistTags(target.name);
        if (check.status !== 'ok') {
          hardError = `dist-tag guard failed (fail closed): could not re-read ${target.name}: ${check.detail}`;
          break;
        }
        current[target.name] = check.tags;
        if (check.tags.beta !== version) {
          betaMismatch = `dist-tag guard failed (fail closed): ${target.name} beta dist-tag ${check.tags.beta ?? '<missing>'} != ${version}`;
          break;
        }
        const expected = expectedLatest[target.name] ?? null;
        const actualLatest = check.tags.latest ?? null;
        if (actualLatest === version) {
          hardError = `dist-tag guard failed (fail closed): ${target.name} latest dist-tag must never point at beta version ${version}`;
          break;
        }
        if (actualLatest !== expected) {
          hardError = `dist-tag guard failed (fail closed): ${target.name} latest dist-tag changed from ${expected ?? '<missing>'} to ${actualLatest ?? '<missing>'}`;
          break;
        }
      }
      if (hardError) {
        log(hardError);
        return summary(false, hardError);
      }
      if (betaMismatch) {
        lastError = betaMismatch;
        const elapsed = Date.now() - startedAt;
        if (attempt < policy.maxAttempts && elapsed + delay <= policy.maxElapsedMs) {
          log(`dist-tag propagation pending (${betaMismatch}); retrying in ${delay}ms (attempt ${attempt}/${policy.maxAttempts})`);
          await sleep(delay);
          delay = Math.min(delay * 2, policy.maxDelayMs);
          continue;
        }
        log(betaMismatch);
        return summary(false, betaMismatch);
      }
      after = current;
      break;
    }
    if (!after) {
      log(lastError);
      return summary(false, lastError);
    }
    distTagSnapshot = { ...distTagSnapshot, after };
  }
  if (targets.length > 0 && deps.verifyPostPublish) {
    try {
      const result = await deps.verifyPostPublish(
        version,
        deps.getDistTags ? { expectedLatest } : undefined,
      );
      if (result && typeof result === 'object' && 'pass' in result) {
        postPublish = result as PostPublishSummary;
      }
      if (postPublish && !postPublish.pass) {
        const error = redactSecrets(
          `post-publish verification failed (fail closed): ${postPublish.error ?? postPublish.failures.join('; ')}`,
          deps.secrets,
        );
        log(error);
        return summary(false, error);
      }
    } catch (error) {
      const detail = redactSecrets(error instanceof Error ? error.message : String(error), deps.secrets);
      const message = `post-publish verification failed (fail closed): ${detail}`;
      log(message);
      return summary(false, message);
    }
  }
  return summary(true);
}

async function runOfflineDryRun(root: string): Promise<number> {
  const proc = Bun.spawn(
    [
      process.execPath,
      'publish',
      '--no-env-file',
      '--offline',
      '--dry-run',
      '--filter',
      '@doct-velora/*',
      '--tag',
      EXPECTED_TAG,
      '--access',
      'public',
    ],
    {
      cwd: root,
      stdout: 'inherit',
      stderr: 'inherit',
      env: { ...process.env, NPM_CONFIG_TOKEN: PLACEHOLDER_TOKEN },
    },
  );
  return proc.exited;
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dir, '..');
  const version = deriveRootVersion(root);
  if (process.argv.includes('--dry-run')) {
    const exitCode = await runOfflineDryRun(root);
    if (exitCode !== 0) process.exit(exitCode);
    return;
  }

  const token = process.env['NPM_CONFIG_TOKEN'] ?? '';
  if (!token.trim()) {
    console.error('NPM_CONFIG_TOKEN is required; publish via the npm-beta GitHub Environment.');
    process.exit(1);
  }

  const tagRef = resolveReleaseTagRef(process.argv.slice(2), process.env);
  const readiness = await checkReleaseReadinessGate(root, tagRef);
  if (!readiness.pass) {
    console.error(`release readiness gate failed (fail closed): ${readiness.failures?.join('; ') ?? 'release not approved'}`);
    process.exit(1);
  }

  const targets: PublishTarget[] = PACKAGE_ORDER.map((pkg) => ({ name: pkg.name, version }));
  const result = await runResumablePublish(targets, {
    gate: () => readiness,
    checkVersion: checkRegistryVersion,
    publishOne: (name) => publishBunPackage(root, name, token),
    getDistTags: checkRegistryDistTags,
    verifyPostPublish: (ver, context) => verifyPostPublishRelease(ver, context),
    secrets: [token],
    log: (line) => console.log(redactSecrets(line, [token])),
  });
  console.log(redactSecrets(JSON.stringify(result, null, 2), [token]));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
