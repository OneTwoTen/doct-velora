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
 * Real publish requires a fail-closed release readiness gate (see
 * scripts/verify-release-readiness.ts) checked before any registry query or
 * publish. Offline `--dry-run` stays allowed while the release is unapproved.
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

export interface PublisherDeps {
  gate: () => Promise<PublisherGateResult> | PublisherGateResult;
  checkVersion: (name: string, version: string) => Promise<RegistryCheck>;
  publishOne: (name: string, version: string) => Promise<void>;
  verifyPostPublish?: (version: string) => Promise<PostPublishSummary | void>;
  secrets?: readonly string[];
  log?: (line: string) => void;
}

export interface PublisherGateResult {
  pass: boolean;
  failures?: string[];
  error?: string;
  checklistSha256?: string;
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
  const version = targets[0]?.version ?? '';
  const summary = (pass: boolean, error?: string): PublishSummary => ({
    bunVersion: Bun.version,
    version,
    registry: REGISTRY_BASE,
    order: targets.map((t) => t.name),
    steps,
    pass,
    ...(postPublish ? { postPublish } : {}),
    ...(error ? { error } : {}),
  });

  // Fail-closed guard runs before any registry query or publish invocation.
  const gate = await deps.gate();
  if (!gate.pass) {
    const error = `release readiness gate failed (fail closed): ${gate.error ?? gate.failures?.join('; ') ?? 'release not approved'}`;
    log(error);
    return summary(false, error);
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
  if (targets.length > 0 && deps.verifyPostPublish) {
    try {
      const result = await deps.verifyPostPublish(version);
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

  const readiness = await checkReleaseReadinessGate(root, process.env['GITHUB_REF']);
  if (!readiness.pass) {
    console.error(`release readiness gate failed (fail closed): ${readiness.failures?.join('; ') ?? 'release not approved'}`);
    process.exit(1);
  }

  const targets: PublishTarget[] = PACKAGE_ORDER.map((pkg) => ({ name: pkg.name, version }));
  const result = await runResumablePublish(targets, {
    gate: () => readiness,
    checkVersion: checkRegistryVersion,
    publishOne: (name) => publishBunPackage(root, name, token),
    verifyPostPublish: (ver) => verifyPostPublishRelease(ver),
    secrets: [token],
    log: (line) => console.log(redactSecrets(line, [token])),
  });
  console.log(redactSecrets(JSON.stringify(result, null, 2), [token]));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
