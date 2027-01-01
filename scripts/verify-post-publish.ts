/**
 * Bun-only post-publish verification for Velora beta releases (ADR-13 / ADR-14).
 *
 * Runs only AFTER a successful publish (direct `scripts/publish-beta.ts` run or
 * the tag-push publish workflow). It is an audit check, not a pre-publish
 * approval gate: it never writes registry state, tags, checklist evidence or
 * approval records.
 *
 * Flow (fail closed on the first error):
 *  1. For all four @doct-velora packages in dependency order:
 *     - GET packument, assert `dist-tags.beta === <version>`, `dist-tags.latest !== <version>`
 *       (and optional pre-publish `latest` snapshot unchanged), and version exists
 *     - GET exact version manifest, assert name/version/dist.tarball/integrity
 *     - bounded retry for npm registry propagation (404/429/5xx/network)
 *  2. Fetch each tarball, verify dist integrity, parse tar.gz entries, assert
 *     embedded package.json identity and (for @doct-velora/cli) Bun shebang +
 *     executable bit on the mapped bin entry.
 *  3. Run the exact CLI smoke from a clean temp directory with Bun and the
 *     published version:
 *       bun x --bun @doct-velora/cli@<version> diagnostics --json
 *
 * No foreign runtime, no package-manager CLI outside Bun, no credentials needed,
 * and all reported text is redacted for token environment variables.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const REGISTRY_BASE = 'https://registry.npmjs.org';
export const EXPECTED_TAG = 'beta';
export const EXPECTED_DIAGNOSTICS_COMMAND = 'diagnostics --json';
export const DEFAULT_MAX_TARBALL_BYTES = 8 * 1024 * 1024;
export const DEFAULT_MAX_OUTPUT_BYTES = 1 * 1024 * 1024;
export const DEFAULT_SMOKE_TIMEOUT_MS = 60_000;

export const PACKAGE_ORDER = [
  { name: '@doct-velora/core', dir: 'packages/core' },
  { name: '@doct-velora/renderer-react', dir: 'packages/renderer-react' },
  { name: '@doct-velora/transport-elysia', dir: 'packages/transport-elysia' },
  { name: '@doct-velora/cli', dir: 'packages/cli' },
] as const;

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly maxElapsedMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 6,
  baseDelayMs: 500,
  maxDelayMs: 4_000,
  maxElapsedMs: 30_000,
};

/**
 * npm packument dist-tags can lag behind the version manifest for minutes after
 * `bun publish`. Poll the `beta` dist-tag with this bounded budget before failing
 * closed; HTTP/network retries still use `retryPolicy`/`retryFetch`.
 */
export const DEFAULT_TAG_PROPAGATION_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 24,
  baseDelayMs: 2_000,
  maxDelayMs: 10_000,
  maxElapsedMs: 240_000,
};

const REDACT_ENV_KEYS = [
  'NPM_CONFIG_TOKEN',
  'NPM_TOKEN',
  'NODE_AUTH_TOKEN',
  'npm_config_token',
] as const;
const SECRET_ENV_KEYS = [...REDACT_ENV_KEYS, 'VELORA_ABLATION_API_KEY'] as const;

/** Redact known credential values and token-shaped strings from any reported text. */
export function redactSecrets(text: string, extraSecrets: readonly string[] = []): string {
  let output = text;
  const secrets = [
    ...extraSecrets,
    ...SECRET_ENV_KEYS.map((key) => process.env[key] ?? ''),
  ].filter((value) => typeof value === 'string' && value.trim().length > 0);
  for (const secret of secrets) {
    output = output.split(secret).join('[REDACTED]');
  }
  return output.replace(/npm_[A-Za-z0-9]{20,}/g, '[REDACTED]');
}

/** Sanitized copy of the environment for child processes (zero publish credentials). */
export function cleanSmokeEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !REDACT_ENV_KEYS.includes(key as typeof REDACT_ENV_KEYS[number])) {
      env[key] = value;
    }
  }
  return { ...env, ...extra };
}

export function deriveRootVersion(root: string): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown };
  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    throw new Error('root package.json must declare a non-empty version');
  }
  return manifest.version.trim();
}

/** Registry URL encoding matches scripts/publish-beta.ts (`@scope%2Fname`). */
export function encodePackageName(name: string): string {
  return name.replace('/', '%2F');
}

export function registryPackumentUrl(name: string, registryBase = REGISTRY_BASE): string {
  return `${registryBase}/${encodePackageName(name)}`;
}

export function registryVersionUrl(name: string, version: string, registryBase = REGISTRY_BASE): string {
  return `${registryBase}/${encodePackageName(name)}/${encodeURIComponent(version)}`;
}

/** Exact versioned Bunx CLI smoke command (documented as `bunx --bun ...` equivalent). */
export function cliSmokeCommand(version: string): string {
  return `bun x --bun @doct-velora/cli@${version} ${EXPECTED_DIAGNOSTICS_COMMAND}`;
}

export function cliSmokeArgv(version: string): string[] {
  return ['x', '--bun', `@doct-velora/cli@${version}`, 'diagnostics', '--json'];
}

export interface PostPublishDeps {
  readonly fetchImpl?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  readonly retryPolicy?: RetryPolicy;
  readonly registryBase?: string;
  readonly maxTarballBytes?: number;
  readonly maxOutputBytes?: number;
  readonly smokeTimeoutMs?: number;
  readonly tempRoot?: string;
  readonly spawnImpl?: typeof Bun.spawn;
  readonly log?: (line: string) => void;
}

export interface PostPublishVerifyOptions extends PostPublishDeps {
  readonly expectedLatest?: Record<string, string | null>;
  readonly tagRetryPolicy?: RetryPolicy;
}

export interface RegistryMetadata {
  readonly name: string;
  readonly version: string;
  readonly betaTag: string;
  readonly latestTag: string | null;
  readonly tarball: string;
  readonly integrity: string | null;
  readonly shasum: string | null;
  readonly packumentAttempts: number;
  readonly versionAttempts: number;
}

export interface TarEntry {
  readonly path: string;
  readonly mode: number;
  readonly bytes: Uint8Array;
}

export interface CliBinInspection {
  readonly path: string;
  readonly shebang: string;
  readonly executable: boolean;
}

export interface TarballInspection {
  readonly name: string;
  readonly version: string;
  readonly entryCount: number;
  readonly bytes: number;
  readonly integrityAlgorithm: string | null;
  readonly cliBin: CliBinInspection | null;
  readonly attempts: number;
}

export interface CliSmokeResult {
  readonly command: string;
  readonly cwd: string;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly diagnosticCount: number;
  readonly pass: boolean;
  readonly failure?: string;
}

export interface PackagePostPublishResult {
  readonly name: string;
  readonly version: string;
  readonly betaTag: string;
  readonly latestTag: string | null;
  readonly tarball: string;
  readonly integrityAlgorithm: string | null;
  readonly entryCount: number;
  readonly registryAttempts: number;
  readonly tarballAttempts: number;
  readonly cliBin: CliBinInspection | null;
}

export interface PostPublishSummary {
  readonly pass: boolean;
  readonly bunVersion: string;
  readonly version: string;
  readonly registry: string;
  readonly tag: 'beta';
  readonly packages: PackagePostPublishResult[];
  readonly cliSmoke: CliSmokeResult | null;
  readonly failures: string[];
  readonly error?: string;
  readonly publishAttempted: false;
}

export class PostPublishError extends Error {
  readonly attempts: number;
  readonly httpStatus?: number;
  readonly retryable: boolean;

  constructor(message: string, attempts: number, httpStatus?: number, retryable = false) {
    super(redactSecrets(message));
    this.name = 'PostPublishError';
    this.attempts = attempts;
    this.httpStatus = httpStatus;
    this.retryable = retryable;
  }
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

function isRetryableStatus(status: number): boolean {
  return status === 404 || status === 429 || status >= 500;
}

async function readCapped(stream: ReadableStream<Uint8Array>, cap: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < cap) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      const slice = value.byteLength <= cap - total
        ? value
        : value.subarray(0, cap - total);
      chunks.push(slice);
      total += slice.byteLength;
    }
    if (total >= cap) {
      await reader.cancel().catch(() => {});
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Bounded fetch retry for npm registry propagation lag and transient HTTP errors. */
export async function retryFetch(
  url: string,
  deps: PostPublishDeps = {},
  maxBytes: number = DEFAULT_MAX_TARBALL_BYTES,
): Promise<{ bytes: Uint8Array; attempts: number; status: number }> {
  const policy = { ...DEFAULT_RETRY_POLICY, ...deps.retryPolicy };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
    const elapsed = now() - startedAt;
    if (elapsed >= policy.maxElapsedMs) {
      throw new PostPublishError(
        `retry budget exhausted for ${url} after ${attempt - 1} attempts (${elapsed}ms >= ${policy.maxElapsedMs}ms)`,
        attempt - 1,
        undefined,
        false,
      );
    }
    let response: Response;
    try {
      response = await fetchImpl(url, { method: 'GET', headers: { accept: 'application/json, application/octet-stream' } });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const retryable = attempt < policy.maxAttempts && now() - startedAt < policy.maxElapsedMs;
      if (retryable) {
        const delay = boundedDelay(attempt, policy, startedAt, now);
        if (delay > 0) {
          deps.log?.(`retry ${attempt}/${policy.maxAttempts} for ${url}: ${redactSecrets(detail)} (network error)`);
          await sleep(delay);
          continue;
        }
      }
      throw new PostPublishError(`request failed for ${url}: ${detail}`, attempt, undefined, retryable);
    }

    if (response.status === 200) {
      const declared = Number(response.headers.get('content-length') ?? '0');
      if (declared > maxBytes) {
        throw new PostPublishError(
          `response too large for ${url}: content-length ${declared} > ${maxBytes}`,
          attempt,
          200,
          false,
        );
      }
      const bytes = await readCapped(response.body ?? new Response('').body!, maxBytes);
      if (response.headers.get('content-length') === null && bytes.byteLength >= maxBytes) {
        throw new PostPublishError(`response exceeded ${maxBytes} bytes for ${url}`, attempt, 200, false);
      }
      return { bytes, attempts: attempt, status: 200 };
    }

    const retryable = isRetryableStatus(response.status);
    const errorBody = response.body
      ? new TextDecoder().decode(await readCapped(response.body, 4096))
      : '';
    const detail = redactSecrets(errorBody.trim().slice(0, 300));
    const canRetry = retryable && attempt < policy.maxAttempts && now() - startedAt < policy.maxElapsedMs;
    if (canRetry) {
      const delay = boundedDelay(attempt, policy, startedAt, now);
      if (delay > 0) {
        deps.log?.(`retry ${attempt}/${policy.maxAttempts} for ${url}: HTTP ${response.status}${detail ? ` (${detail})` : ''}`);
        await sleep(delay);
        continue;
      }
    }
    throw new PostPublishError(
      `unexpected HTTP ${response.status} from ${url}${detail ? `: ${detail}` : ''} (fail closed)`,
      attempt,
      response.status,
      canRetry,
    );
  }
  throw new PostPublishError(`retry attempts exhausted for ${url}`, policy.maxAttempts, undefined, false);
}

function boundedDelay(
  attempt: number,
  policy: RetryPolicy,
  startedAt: number,
  now: () => number,
): number {
  const remaining = policy.maxElapsedMs - (now() - startedAt);
  if (remaining <= 0) return 0;
  const backoff = Math.min(policy.baseDelayMs * (2 ** (attempt - 1)), policy.maxDelayMs);
  return Math.max(0, Math.min(backoff, remaining));
}

function parseJsonObject(bytes: Uint8Array, label: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('expected a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new PostPublishError(
      `invalid JSON from ${label}: ${error instanceof Error ? error.message : String(error)}`,
      1,
      undefined,
      false,
    );
  }
}

/** Verify packument + exact version manifest + `dist-tags.beta` for one package. */
export async function verifyRegistryMetadata(
  name: string,
  version: string,
  deps: PostPublishVerifyOptions = {},
): Promise<RegistryMetadata> {
  const registryBase = deps.registryBase ?? REGISTRY_BASE;
  const expectedHost = new URL(registryBase).host;
  const packumentUrl = registryPackumentUrl(name, registryBase);
  const versionUrl = registryVersionUrl(name, version, registryBase);

  const tagPolicy = deps.tagRetryPolicy ?? DEFAULT_TAG_PROPAGATION_RETRY_POLICY;
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const tagStartedAt = now();
  let tagDelay = tagPolicy.baseDelayMs;
  let packumentResponse: Awaited<ReturnType<typeof retryFetch>> | undefined;
  let packument: Record<string, unknown> | undefined;
  let betaTag: unknown;
  let latestTag: string | null = null;
  let packumentAttempts = 0;
  for (let tagAttempt = 1; tagAttempt <= tagPolicy.maxAttempts; tagAttempt += 1) {
    packumentResponse = await retryFetch(packumentUrl, deps, DEFAULT_MAX_TARBALL_BYTES);
    packumentAttempts += packumentResponse.attempts;
    packument = parseJsonObject(packumentResponse.bytes, packumentUrl);
    if (packument['name'] !== name) {
      throw new PostPublishError(`packument name ${String(packument['name'])} != ${name}`, packumentResponse.attempts);
    }
    const distTags = packument['dist-tags'];
    const tagsRecord = distTags !== null && typeof distTags === 'object'
      ? (distTags as Record<string, unknown>)
      : {};
    betaTag = tagsRecord['beta'];
    const rawLatest = tagsRecord['latest'];
    latestTag = typeof rawLatest === 'string' ? rawLatest : null;
    if (betaTag === version) break;
    if (tagAttempt < tagPolicy.maxAttempts && now() - tagStartedAt + tagDelay <= tagPolicy.maxElapsedMs) {
      deps.log?.(`${name} beta dist-tag still ${String(betaTag ?? '<missing>')}; waiting ${tagDelay}ms for npm propagation (attempt ${tagAttempt}/${tagPolicy.maxAttempts})`);
      await sleep(tagDelay);
      tagDelay = Math.min(tagDelay * 2, tagPolicy.maxDelayMs);
      continue;
    }
    throw new PostPublishError(
      `${name} beta dist-tag ${String(betaTag ?? '<missing>')} != ${version} (fail closed)`,
      packumentAttempts,
    );
  }
  if (!packument || !packumentResponse) {
    throw new PostPublishError(`${name} packument could not be verified (fail closed)`, packumentAttempts);
  }
  if (betaTag !== version) {
    throw new PostPublishError(
      `${name} beta dist-tag ${String(betaTag ?? '<missing>')} != ${version} (fail closed)`,
      packumentAttempts,
    );
  }
  if (latestTag === version) {
    throw new PostPublishError(
      `${name} latest dist-tag must not point at beta version ${version} (fail closed)`,
      packumentAttempts,
    );
  }
  if (deps.expectedLatest && Object.prototype.hasOwnProperty.call(deps.expectedLatest, name)) {
    const expectedLatest = deps.expectedLatest[name] ?? null;
    if (latestTag !== expectedLatest) {
      throw new PostPublishError(
        `${name} latest dist-tag changed from ${expectedLatest ?? '<missing>'} to ${latestTag ?? '<missing>'} (fail closed)`,
        packumentAttempts,
      );
    }
  }
  const versions = packument['versions'];
  if (versions === null || typeof versions !== 'object' || !(version in (versions as object))) {
    throw new PostPublishError(`${name} packument has no version ${version}`, packumentAttempts);
  }

  const versionResponse = await retryFetch(versionUrl, deps, DEFAULT_MAX_TARBALL_BYTES);
  const manifest = parseJsonObject(versionResponse.bytes, versionUrl);
  if (manifest['name'] !== name || manifest['version'] !== version) {
    throw new PostPublishError(
      `version manifest identity ${String(manifest['name'])}@${String(manifest['version'])} != ${name}@${version}`,
      versionResponse.attempts,
    );
  }
  const dist = manifest['dist'];
  if (dist === null || typeof dist !== 'object') {
    throw new PostPublishError(`${name}@${version} has no dist metadata`, versionResponse.attempts);
  }
  const distRecord = dist as Record<string, unknown>;
  const tarball = distRecord['tarball'];
  if (typeof tarball !== 'string' || !/^https:\/\//.test(tarball)) {
    throw new PostPublishError(`${name}@${version} has no https dist.tarball`, versionResponse.attempts);
  }
  let tarballHost: string;
  try {
    tarballHost = new URL(tarball).host;
  } catch {
    throw new PostPublishError(`${name}@${version} has an invalid dist.tarball URL`, versionResponse.attempts);
  }
  if (tarballHost !== expectedHost) {
    throw new PostPublishError(
      `${name}@${version} dist.tarball host ${tarballHost} != expected ${expectedHost} (fail closed)`,
      versionResponse.attempts,
    );
  }
  const integrity = typeof distRecord['integrity'] === 'string' ? distRecord['integrity'] : null;
  const shasum = typeof distRecord['shasum'] === 'string' ? distRecord['shasum'] : null;
  if (!integrity && !shasum) {
    throw new PostPublishError(`${name}@${version} dist metadata has no integrity or shasum`, versionResponse.attempts);
  }
  return {
    name,
    version,
    betaTag,
    latestTag,
    tarball,
    integrity,
    shasum,
    packumentAttempts,
    versionAttempts: versionResponse.attempts,
  };
}

/** Verify npm dist integrity (sha512/sha256/sha1) against the fetched tarball bytes. */
export function verifyIntegrity(
  bytes: Uint8Array,
  integrity: string | null,
  shasum: string | null,
): string {
  const allowed = new Set(['sha512', 'sha256', 'sha1']);
  if (integrity) {
    for (const token of integrity.trim().split(/\s+/)) {
      const sep = token.indexOf('-');
      if (sep < 0) continue;
      const algorithm = token.slice(0, sep);
      const expected = token.slice(sep + 1);
      if (!allowed.has(algorithm) || !expected) continue;
      const actual = createHash(algorithm).update(bytes).digest('base64');
      if (actual === expected) return algorithm;
    }
    throw new PostPublishError('tarball integrity mismatch (fail closed)', 1);
  }
  if (shasum && /^[0-9a-fA-F]{40}$/.test(shasum)) {
    const actual = createHash('sha1').update(bytes).digest('hex');
    if (actual.toLowerCase() === shasum.toLowerCase()) return 'sha1';
    throw new PostPublishError('tarball shasum mismatch (fail closed)', 1);
  }
  throw new PostPublishError('tarball has no verifiable integrity metadata (fail closed)', 1);
}

function parseOctal(field: string): number {
  const value = field.replace(/\0.*$/, '').trim();
  if (!value) return 0;
  const parsed = Number.parseInt(value, 8);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Minimal deterministic tar.gz entry reader (no external archive binary). */
export function parseTarGz(archive: Uint8Array): TarEntry[] {
  let tar: Buffer;
  try {
    tar = gunzipSync(archive);
  } catch (error) {
    throw new PostPublishError(`tarball gzip decode failed: ${error instanceof Error ? error.message : String(error)}`, 1);
  }
  const entries: TarEntry[] = [];
  let offset = 0;
  const text = new TextDecoder();
  while (offset + 512 <= tar.byteLength) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const rawName = text.decode(header.subarray(0, 100)).replace(/\0.*$/, '');
    const prefix = text.decode(header.subarray(345, 500)).replace(/\0.*$/, '');
    const path = prefix ? `${prefix}/${rawName}` : rawName;
    const mode = parseOctal(text.decode(header.subarray(100, 108)));
    const size = parseOctal(text.decode(header.subarray(124, 136)));
    const typeflag = String.fromCharCode(header[156] ?? 0);
    offset += 512;
    if (size < 0 || offset + size > tar.byteLength) {
      throw new PostPublishError(`truncated tar entry ${path}`, 1);
    }
    if (typeflag === '0' || typeflag === '\0') {
      entries.push({ path, mode, bytes: tar.subarray(offset, offset + size) });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return entries;
}

/** Fetch tarball, verify integrity, and inspect embedded package.json + CLI bin. */
export async function verifyPublishedTarball(
  meta: RegistryMetadata,
  deps: PostPublishDeps = {},
): Promise<TarballInspection> {
  const maxBytes = deps.maxTarballBytes ?? DEFAULT_MAX_TARBALL_BYTES;
  const response = await retryFetch(meta.tarball, deps, maxBytes);
  const integrityAlgorithm = verifyIntegrity(response.bytes, meta.integrity, meta.shasum);
  const entries = parseTarGz(response.bytes);
  const manifestEntry = entries.find((entry) =>
    entry.path === 'package/package.json' || entry.path === 'package.json',
  );
  if (!manifestEntry) {
    throw new PostPublishError(`${meta.name}@${meta.version} tarball has no package/package.json`, response.attempts);
  }
  let embedded: Record<string, unknown>;
  try {
    embedded = JSON.parse(new TextDecoder().decode(manifestEntry.bytes)) as Record<string, unknown>;
  } catch {
    throw new PostPublishError(`${meta.name}@${meta.version} tarball package.json is invalid`, response.attempts);
  }
  if (embedded['name'] !== meta.name || embedded['version'] !== meta.version) {
    throw new PostPublishError(
      `${meta.name}@${meta.version} tarball identity ${String(embedded['name'])}@${String(embedded['version'])} mismatch`,
      response.attempts,
    );
  }
  if (embedded['private'] === true) {
    throw new PostPublishError(`${meta.name}@${meta.version} tarball is marked private`, response.attempts);
  }
  const publishConfig = embedded['publishConfig'];
  if (publishConfig !== null && typeof publishConfig === 'object') {
    const tag = (publishConfig as Record<string, unknown>)['tag'];
    if (tag !== undefined && tag !== EXPECTED_TAG) {
      throw new PostPublishError(`${meta.name}@${meta.version} publishConfig.tag ${String(tag)} != beta`, response.attempts);
    }
  }

  let cliBin: CliBinInspection | null = null;
  if (meta.name === '@doct-velora/cli') {
    const bin = embedded['bin'];
    const binTarget = typeof bin === 'string'
      ? bin
      : bin !== null && typeof bin === 'object'
        ? (bin as Record<string, unknown>)['doct-velora']
        : undefined;
    if (typeof binTarget !== 'string' || !binTarget.trim()) {
      throw new PostPublishError('@doct-velora/cli tarball has no bin.doct-velora mapping', response.attempts);
    }
    const normalized = binTarget.replace(/^\.\//, '').replace(/^\/+/, '');
    const entryPath = normalized.startsWith('package/') ? normalized : `package/${normalized}`;
    const binEntry = entries.find((entry) => entry.path === entryPath);
    if (!binEntry) {
      throw new PostPublishError(`@doct-velora/cli bin entry ${entryPath} missing from tarball`, response.attempts);
    }
    const firstLine = new TextDecoder().decode(binEntry.bytes).split('\n', 1)[0] ?? '';
    const shebangOk = /^#!\s*\S*(?:^|[/\s])bun(?:\s|$)/.test(firstLine);
    const executable = (binEntry.mode & 0o111) !== 0;
    if (!shebangOk || !executable) {
      throw new PostPublishError(
        `@doct-velora/cli bin entry ${entryPath} requires a Bun shebang and executable mode`,
        response.attempts,
      );
    }
    cliBin = { path: entryPath, shebang: firstLine, executable };
  }

  return {
    name: meta.name,
    version: meta.version,
    entryCount: entries.length,
    bytes: response.bytes.byteLength,
    integrityAlgorithm,
    cliBin,
    attempts: response.attempts,
  };
}

function boundedChildOutput(stream: unknown, cap: number): Promise<string> {
  if (!(stream instanceof ReadableStream)) return Promise.resolve('');
  return readCapped(stream as ReadableStream<Uint8Array>, cap)
    .then((bytes) => new TextDecoder().decode(bytes));
}

/** Run the exact versioned CLI smoke in a clean temp directory, using Bun only. */
export async function runCleanCliSmoke(
  version: string,
  deps: PostPublishDeps = {},
): Promise<CliSmokeResult> {
  const tempRoot = deps.tempRoot ?? tmpdir();
  const tempDir = mkdtempSync(join(tempRoot, 'velora-post-publish-smoke-'));
  const cleanCwd = join(tempDir, 'consumer');
  const cacheDir = join(tempDir, 'bun-cache');
  mkdirSync(cleanCwd);
  mkdirSync(cacheDir);

  const extraEnv: Record<string, string> = { BUN_INSTALL_CACHE_DIR: cacheDir };
  if (deps.registryBase && deps.registryBase !== REGISTRY_BASE) {
    extraEnv['npm_config_registry'] = deps.registryBase;
  }
  const env = cleanSmokeEnv(extraEnv);
  const argv = [process.execPath, ...cliSmokeArgv(version)];
  const command = cliSmokeCommand(version);
  const timeoutMs = deps.smokeTimeoutMs ?? DEFAULT_SMOKE_TIMEOUT_MS;
  const maxOutputBytes = deps.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const spawnImpl = deps.spawnImpl ?? Bun.spawn;

  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = spawnImpl(argv, {
      cwd: cleanCwd,
      stdout: 'pipe',
      stderr: 'pipe',
      env,
    });
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    throw new PostPublishError(
      `CLI smoke spawn failed: ${error instanceof Error ? error.message : String(error)}`,
      1,
      undefined,
      false,
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    timer = setTimeout(() => proc.kill(), timeoutMs);
    const [stdoutBytes, stderrBytes, exitCode] = await Promise.all([
      boundedChildOutput(proc.stdout, maxOutputBytes),
      boundedChildOutput(proc.stderr, maxOutputBytes),
      proc.exited,
    ]);
    const stdout = redactSecrets(stdoutBytes);
    const stderr = redactSecrets(stderrBytes);
    const base: Omit<CliSmokeResult, 'pass' | 'diagnosticCount' | 'failure'> = {
      command,
      cwd: cleanCwd,
      exitCode,
      stdout,
      stderr,
    };
    if (exitCode !== 0) {
      return {
        ...base,
        diagnosticCount: 0,
        pass: false,
        failure: `CLI smoke exited ${exitCode}: ${stderr.trim() || stdout.trim() || 'no output'}`,
      };
    }
    let report: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(stdout);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('expected a JSON object');
      }
      report = parsed as Record<string, unknown>;
    } catch (error) {
      return {
        ...base,
        diagnosticCount: 0,
        pass: false,
        failure: `CLI smoke stdout is not schema-v1 JSON: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const entries = report['entries'];
    const summary = report['summary'];
    const diagnosticCount = Array.isArray(entries) ? entries.length : 0;
    const totalCodes = summary !== null && typeof summary === 'object'
      ? (summary as Record<string, unknown>)['totalCodes']
      : undefined;
    if (
      report['schemaVersion'] !== 1 ||
      report['command'] !== 'diagnostics' ||
      report['status'] !== 'pass' ||
      !Array.isArray(entries) ||
      diagnosticCount === 0 ||
      totalCodes !== diagnosticCount
    ) {
      return {
        ...base,
        diagnosticCount,
        pass: false,
        failure: 'CLI smoke returned an unexpected schema-v1 diagnostics report',
      };
    }
    return { ...base, diagnosticCount, pass: true };
  } finally {
    if (timer) clearTimeout(timer);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

/** Full post-publish verification for all four packages plus the versioned CLI smoke. */
export async function verifyPostPublishRelease(
  version: string,
  options: PostPublishVerifyOptions | PostPublishDeps = {},
): Promise<PostPublishSummary> {
  const deps: PostPublishVerifyOptions = options;
  const registry = deps.registryBase ?? REGISTRY_BASE;
  const packages: PackagePostPublishResult[] = [];
  const failures: string[] = [];
  let cliSmoke: CliSmokeResult | null = null;

  const summary = (pass: boolean, error?: string): PostPublishSummary => ({
    pass,
    bunVersion: Bun.version,
    version,
    registry,
    tag: EXPECTED_TAG,
    packages,
    cliSmoke,
    failures,
    ...(error ? { error } : {}),
    publishAttempted: false,
  });

  try {
    for (const pkg of PACKAGE_ORDER) {
      deps.log?.(`verify registry metadata for ${pkg.name}@${version}`);
      const meta = await verifyRegistryMetadata(pkg.name, version, deps);
      deps.log?.(`verify tarball for ${pkg.name}@${version}`);
      const tarball = await verifyPublishedTarball(meta, deps);
      packages.push({
        name: pkg.name,
        version,
        betaTag: meta.betaTag,
        latestTag: meta.latestTag,
        tarball: meta.tarball,
        integrityAlgorithm: tarball.integrityAlgorithm,
        entryCount: tarball.entryCount,
        registryAttempts: meta.packumentAttempts + meta.versionAttempts,
        tarballAttempts: tarball.attempts,
        cliBin: tarball.cliBin,
      });
    }
    deps.log?.(`run clean Bun CLI smoke: ${cliSmokeCommand(version)}`);
    cliSmoke = await runCleanCliSmoke(version, deps);
    if (!cliSmoke.pass) {
      failures.push(cliSmoke.failure ?? 'CLI smoke failed');
      return summary(false, failures.join('; '));
    }
    deps.log?.('post-publish verification passed');
    return summary(true);
  } catch (error) {
    const detail = redactSecrets(error instanceof Error ? error.message : String(error));
    failures.push(detail);
    return summary(false, detail);
  }
}

function dryRunSummary(version: string): Record<string, unknown> {
  return {
    mode: 'dry-run',
    pass: true,
    bunVersion: Bun.version,
    version,
    registry: REGISTRY_BASE,
    tag: EXPECTED_TAG,
    plannedChecks: [
      ...PACKAGE_ORDER.map((pkg) => `registry metadata + beta/unchanged latest dist-tags + tarball: ${pkg.name}@${version}`),
      `clean temp Bun CLI smoke: ${cliSmokeCommand(version)}`,
    ],
    publishAttempted: false,
    postPublishAudit: 'NOT RUN',
  };
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dir, '..');
  const version = deriveRootVersion(root);
  if (process.argv.includes('--dry-run')) {
    console.log(JSON.stringify(dryRunSummary(version), null, 2));
    return;
  }
  const result = await verifyPostPublishRelease(version, { log: (line) => console.log(redactSecrets(line)) });
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
