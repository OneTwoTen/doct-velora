/**
 * Bun-only validator for beta npm publishing enablement (ADR-13 / ADR-14).
 *
 * Verifies:
 *  - version derived from root package.json (no hardcoded version constant)
 *  - package privacy matrix (root + examples private, exactly four framework packages public)
 *  - version alignment, exact internal dependency pins and Git tag match
 *  - topological dependency order of the four framework packages
 *  - .github/workflows/publish.yml guardrails (100% Bun, beta tag, Environment secret,
 *    packaging dry-run + offline Bun dry-run before resumable publish, dispatch dry-run only)
 *  - scripts/publish-beta.ts guardrails (Bun-only, registry 200/404/fail-closed)
 *  - scripts/verify-release-readiness.ts guardrails (pre-publish checklist/evidence/approval
 *    gate, separated post-approval tag action and post-publish audit evidence, tag gate)
 *  - real `bun publish --offline --dry-run` behavior with a placeholder token
 *
 * No real credentials, no network publish, no `node` binary.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface PackageManifest {
  name: string;
  version?: string;
  private?: boolean;
  type?: string;
  main?: string;
  types?: string;
  exports?: Record<string, string | Record<string, unknown>>;
  files?: string[];
  publishConfig?: { access?: string; tag?: string; registry?: string };
  bin?: string | Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: string[];
}

export const FRAMEWORK_PACKAGE_DIRS = [
  'packages/core',
  'packages/renderer-react',
  'packages/transport-elysia',
  'packages/cli',
] as const;

export const FRAMEWORK_PACKAGES = [
  '@doct-velora/core',
  '@doct-velora/renderer-react',
  '@doct-velora/transport-elysia',
  '@doct-velora/cli',
] as const;

export const EXPECTED_ORDER: readonly string[] = FRAMEWORK_PACKAGES;
export const EXPECTED_TAG = 'beta';
export const ENVIRONMENT_NAME = 'npm-beta';
export const PACK_DRYRUN_COMMAND = 'bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json';
export const RESUMABLE_PUBLISHER = 'scripts/publish-beta.ts';
export const RELEASE_READINESS_GATE = 'scripts/verify-release-readiness.ts';
export const RELEASE_GUIDE = 'docs/guide/releasing.md';
export const APPROVAL_RECORD = 'docs/guide/release-approval.json';
export const RELEASE_WORKFLOW = '.github/workflows/release-beta.yml';
export const CONCURRENCY_GROUP = 'npm-release';
export const RELEASE_AUTOMATION_SCRIPTS = [
  'scripts/release-version.ts',
  'scripts/prepare-release.ts',
  'scripts/commit-release.ts',
  'scripts/record-release-approval.ts',
  'scripts/create-github-release.ts',
] as const;

export interface ManifestInputs {
  root: PackageManifest;
  packages: Record<string, PackageManifest>;
  examples: Record<string, PackageManifest>;
  spikes: Record<string, PackageManifest>;
  expectedVersion: string;
  expectedTag: string;
  tagRef?: string;
}

function internalDependencies(manifest: PackageManifest): string[] {
  const deps = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
  };
  return Object.keys(deps)
    .filter((name) => name.startsWith('@doct-velora/'))
    .sort();
}

/** Authoritative version comes from the root package.json, never a hardcoded literal. */
export function deriveExpectedVersion(root: string): string {
  const rootManifest = readManifest(join(root, 'package.json'));
  const version = rootManifest.version;
  if (typeof version !== 'string' || !version.trim()) {
    throw new Error('root package.json must declare a non-empty version');
  }
  return version.trim();
}

/** Deterministic topological order (dependencies before dependents). Throws on cycles/unknown deps. */
export function computePublishOrder(
  manifests: Record<string, PackageManifest>,
): string[] {
  const names = Object.keys(manifests).sort();
  const emitted = new Set<string>();
  const order: string[] = [];
  while (order.length < names.length) {
    const ready = names.filter(
      (name) =>
        !emitted.has(name) &&
        internalDependencies(manifests[name]!).every((dep) => emitted.has(dep)),
    );
    if (ready.length === 0) {
      throw new Error(
        `Cyclic or unresolved internal dependency among: ${names.filter((n) => !emitted.has(n)).join(', ')}`,
      );
    }
    for (const name of ready) {
      emitted.add(name);
      order.push(name);
    }
  }
  return order;
}

export function checkManifests(input: ManifestInputs): string[] {
  const failures: string[] = [];
  const { root, packages, examples, spikes, expectedVersion, expectedTag, tagRef } = input;

  if (root.name !== 'doct-velora') failures.push('root name must be doct-velora');
  if (root.private !== true) failures.push('root doct-velora must remain private: true');
  if (root.version !== expectedVersion) {
    failures.push(`root version ${root.version ?? '<missing>'} != ${expectedVersion}`);
  }
  if (root.workspaces && !root.workspaces.includes('packages/*')) {
    failures.push('root workspaces must include packages/*');
  }

  const actualNames = Object.values(packages).map((p) => p.name).sort();
  if (JSON.stringify(actualNames) !== JSON.stringify([...FRAMEWORK_PACKAGES].sort())) {
    failures.push(`packages/* manifest names ${JSON.stringify(actualNames)} != ${JSON.stringify([...FRAMEWORK_PACKAGES].sort())}`);
  }

  const byName: Record<string, PackageManifest> = {};
  for (const [dir, pkg] of Object.entries(packages)) {
    byName[pkg.name] = pkg;
    if (pkg.private === true) failures.push(`${dir} (${pkg.name}) must not be private`);
    if (pkg.version !== expectedVersion) {
      failures.push(`${dir} version ${pkg.version ?? '<missing>'} != ${expectedVersion}`);
    }
    if (pkg.publishConfig?.access !== 'public') {
      failures.push(`${dir} publishConfig.access must be "public"`);
    }
    if (pkg.publishConfig?.tag !== expectedTag) {
      failures.push(`${dir} publishConfig.tag must be "${expectedTag}"`);
    }
    if (!Array.isArray(pkg.files) || !pkg.files.includes('src')) {
      failures.push(`${dir} must keep an explicit files allowlist including "src"`);
    }
    if (!pkg.main || !pkg.types || !pkg.exports) {
      failures.push(`${dir} must declare main, types and exports`);
    }
  }

  let order: string[];
  try {
    order = computePublishOrder(byName);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    order = [];
  }
  if (JSON.stringify(order) !== JSON.stringify(EXPECTED_ORDER)) {
    failures.push(`dependency order ${JSON.stringify(order)} != ${JSON.stringify(EXPECTED_ORDER)}`);
  }

  // Exact internal version pins across all workspace manifests (no workspace:/file:/^ ranges).
  const allManifests: Array<[string, PackageManifest]> = [
    ['package.json', root],
    ...Object.entries(packages).map(([dir, p]): [string, PackageManifest] => [`packages/${dir}`, p]),
    ...Object.entries(examples).map(([dir, p]): [string, PackageManifest] => [`examples/${dir}`, p]),
  ];
  for (const [label, manifest] of allManifests) {
    const deps = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies };
    for (const [name, spec] of Object.entries(deps)) {
      if (name.startsWith('@doct-velora/') && spec !== expectedVersion) {
        failures.push(`${label} internal dep ${name} must be pinned to ${expectedVersion}, got ${spec}`);
      }
    }
  }

  for (const [dir, pkg] of Object.entries(examples)) {
    if (pkg.private !== true) failures.push(`examples/${dir} (${pkg.name}) must remain private: true`);
  }
  for (const [dir, pkg] of Object.entries(spikes)) {
    if (pkg.private !== true) failures.push(`spikes/${dir} (${pkg.name}) must remain private: true`);
  }

  if (tagRef !== undefined) {
    if (tagRef !== `refs/tags/v${expectedVersion}`) {
      failures.push(`tag ref ${tagRef} does not match package version v${expectedVersion}`);
    }
  }
  if (!expectedVersion.includes(`-${expectedTag}.`)) {
    failures.push(`version ${expectedVersion} is not a "${expectedTag}" prerelease`);
  }

  return failures;
}

/** `bun.lock` must carry the same version for every workspace and internal pin. */
export function checkLockfile(lockSource: string, expectedVersion: string): string[] {
  const failures: string[] = [];
  const workspaceVersions = [...lockSource.matchAll(/^\s*"version"\s*:\s*"([^"]+)"/gm)].map((m) => m[1]!);
  const internalPins = [...lockSource.matchAll(/^\s*"(@doct-velora\/[^"]+)"\s*:\s*"([^"]+)"/gm)]
    .map((m) => ({ name: m[1]!, spec: m[2]! }));
  if (workspaceVersions.length === 0) {
    failures.push('bun.lock has no workspace version entries');
  }
  for (const version of workspaceVersions) {
    if (version !== expectedVersion) {
      failures.push(`bun.lock workspace version ${version} != ${expectedVersion}`);
    }
  }
  for (const pin of internalPins) {
    if (pin.spec !== expectedVersion) {
      failures.push(`bun.lock internal pin ${pin.name} must be ${expectedVersion}, got ${pin.spec}`);
    }
  }
  const expectedInternal = FRAMEWORK_PACKAGES.length;
  if (internalPins.length < expectedInternal) {
    failures.push(`bun.lock must pin all ${expectedInternal} framework packages, found ${internalPins.length}`);
  }
  return failures;
}

/** Static guardrails for the Bun-only resumable publisher script. */
export function checkPublisherScript(source: string): string[] {
  const failures: string[] = [];
  const activeSource = source
    .split('\n')
    .filter((line) => {
      const trimmed = line.trimStart();
      return !trimmed.startsWith('*') && !trimmed.startsWith('/**') && !trimmed.startsWith('//');
    })
    .join('\n');

  // Split literals so static guardrail scanners cannot mistake this validator for a forbidden invocation.
  if (/(?:^|[\s;&|])(?:node|npm)(?:\s|$)/m.test(activeSource)) {
    failures.push('publisher script must not invoke a Node/npm binary');
  }
  if (activeSource.includes('actions/' + 'setup-node')) {
    failures.push('publisher script must not reference the forbidden Node setup action');
  }
  if (!activeSource.includes('https://registry.npmjs.org')) {
    failures.push('publisher must query the public npm registry');
  }
  if (!activeSource.includes('status === 200') || !activeSource.includes('status === 404')) {
    failures.push('publisher must distinguish HTTP 200 (present) from HTTP 404 (missing)');
  }
  if (!activeSource.includes('fail-closed')) {
    failures.push('publisher must fail closed on non-200/404 registry responses');
  }
  if (!activeSource.includes('NPM_CONFIG_TOKEN')) {
    failures.push('publisher must authenticate Bun publish via NPM_CONFIG_TOKEN');
  }
  for (const token of ['process.execPath', '--no-env-file', '--offline', '--dry-run', '--filter', '--tag', 'beta', '--access', 'public']) {
    if (!activeSource.includes(token)) failures.push(`publisher must include ${token}`);
  }
  const orderIndices = FRAMEWORK_PACKAGES.map((name) => activeSource.indexOf(`'${name}'`));
  if (orderIndices.some((i) => i < 0) || orderIndices.some((v, i) => i > 0 && v <= orderIndices[i - 1]!)) {
    failures.push('publisher must declare packages in exact dependency order');
  }
  if (!activeSource.includes("readFileSync(join(root, 'package.json')") && !activeSource.includes('deriveRootVersion')) {
    failures.push('publisher must derive version from root package.json');
  }
  const gateCall = activeSource.indexOf('await deps.gate()');
  const gateReject = activeSource.indexOf('release readiness gate failed (fail closed)');
  const registryCall = activeSource.indexOf('deps.checkVersion(');
  const publishCall = activeSource.indexOf('deps.publishOne(');
  if (
    gateCall < 0 || gateReject <= gateCall ||
    registryCall <= gateReject || publishCall <= gateReject
  ) {
    failures.push('publisher must fail closed on the release readiness gate before registry checks and publishing');
  }
  if (
    !activeSource.includes('verifyReleaseReadiness') ||
    !activeSource.includes('checkReleaseReadinessGate') ||
    !activeSource.includes('requireTagRef: true')
  ) {
    failures.push('publisher guard must use the shared readiness verifier and require a tag push ref');
  }
  for (const token of [
    '--tag-ref',
    'RELEASE_TAG_REF',
    'checkRegistryDistTags',
    'dist-tag guard failed',
    'expectedLatest',
    'getDistTags',
    'DEFAULT_DIST_TAG_RETRY_POLICY',
    'distTagRetry',
  ]) {
    if (!activeSource.includes(token)) failures.push(`publisher must include ${token}`);
  }
  if (!/tag-ref[\s\S]{0,300}RELEASE_TAG_REF[\s\S]{0,300}GITHUB_REF/.test(activeSource)) {
    failures.push('publisher must resolve the tag ref as --tag-ref > RELEASE_TAG_REF > GITHUB_REF');
  }
  return failures;
}

/** Static guardrails for the shared release readiness gate script. */
export function checkReadinessScript(source: string): string[] {
  const failures: string[] = [];
  const activeSource = source
    .split('\n')
    .filter((line) => {
      const trimmed = line.trimStart();
      return !trimmed.startsWith('*') && !trimmed.startsWith('/**') && !trimmed.startsWith('//');
    })
    .join('\n');

  // Match command invocations, not prose inside canonical checklist anchors (e.g. "Claim npm scope").
  if (
    /(?:^|[\s;&|])['"`]?(?:node|npm)['"`]?\s+(?:--[\w-]+|\.?[\w./-]+\.(?:js|ts|mjs|cjs)|publish|install|run|test|ci|exec|pack|add)\b/m.test(activeSource) ||
    activeSource.includes('actions/' + 'setup-node')
  ) {
    failures.push('readiness gate must not invoke a Node/npm binary');
  }
  for (const token of [
    'PRE_PUBLISH_CHECKLIST_ITEMS',
    'PRE_PUBLISH_EVIDENCE_ROWS',
    'POST_APPROVAL_ACTIONS',
    'POST_PUBLISH_EVIDENCE_ROWS',
    'checkPostPublishAudit',
    'computeChecklistHash',
    'approved !== true',
    'checkApproval',
    'checkGitTagCommit',
    'requireTagRef',
    'createHash',
    "'sha256'",
    'policyOnly',
    '--policy-only',
    '--tag-ref',
    'process.exit(1)',
  ]) {
    if (!activeSource.includes(token)) failures.push(`readiness gate must include ${token}`);
  }
  if (!activeSource.includes('PRE_PUBLISH_EVIDENCE_SECTION') || !activeSource.includes('POST_PUBLISH_SECTION')) {
    failures.push('readiness gate must parse pre-publish evidence and post-publish audit sections separately');
  }
  if (!activeSource.includes('JSON.stringify({ items, evidence })')) {
    failures.push('readiness gate hash must cover gating content only (items and pre-publish evidence)');
  }
  if (!activeSource.includes("'docs/guide/releasing.md'") || !activeSource.includes("'docs/guide/release-approval.json'")) {
    failures.push('readiness gate must bind to the canonical guide and approval record paths');
  }
  return failures;
}

/** On a tag push, confirm the tag commit equals the checked-out HEAD. */
export async function checkGitTagCommit(root: string, tagName: string): Promise<string[]> {
  const rev = async (args: string[]): Promise<string | null> => {
    const proc = Bun.spawn(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
    const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return code === 0 ? out.trim() : null;
  };
  const [head, tagCommit] = await Promise.all([
    rev(['rev-parse', 'HEAD']),
    rev(['rev-parse', '--verify', `refs/tags/${tagName}`]),
  ]);
  if (!head) return ['cannot resolve HEAD via git rev-parse'];
  if (!tagCommit) return [`git tag ${tagName} does not exist locally`];
  if (head !== tagCommit) {
    return [`git tag ${tagName} points to ${tagCommit.slice(0, 7)} != HEAD ${head.slice(0, 7)}`];
  }
  return [];
}

function getWorkflowOn(parsed: Record<string, unknown>): Record<string, unknown> {
  // YAML 1.1 parsers can coerce the key `on` to boolean true; Bun.YAML uses string keys.
  return ((parsed['on'] ?? parsed['true']) as Record<string, unknown> | undefined) ?? {};
}

interface WorkflowStep {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
  shell?: string;
  'continue-on-error'?: unknown;
}

interface WorkflowJob {
  name?: string;
  if?: string;
  environment?: unknown;
  permissions?: Record<string, unknown>;
  steps?: WorkflowStep[];
}

function parseWorkflowYaml(source: string, label: string): { parsed?: Record<string, unknown>; failures: string[] } {
  const yaml = (Bun as unknown as { YAML: { parse(text: string): unknown } }).YAML;
  try {
    return { parsed: yaml.parse(source) as Record<string, unknown>, failures: [] };
  } catch (error) {
    return { failures: [`${label} YAML parse failed: ${error instanceof Error ? error.message : String(error)}`] };
  }
}

function activeWorkflowSource(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

function getJobEnvironmentName(job: WorkflowJob): string | undefined {
  const environment = job.environment;
  if (typeof environment === 'string') return environment;
  if (environment && typeof environment === 'object') {
    const name = (environment as Record<string, unknown>).name;
    return typeof name === 'string' ? name : undefined;
  }
  return undefined;
}

function indexedSteps(steps: WorkflowStep[]): Array<{ step: WorkflowStep; index: number }> {
  return steps.map((step, index) => ({ step, index }));
}

function stepsRunning(steps: WorkflowStep[], needle: string): Array<{ step: WorkflowStep; index: number }> {
  return indexedSteps(steps).filter(({ step }) => typeof step.run === 'string' && step.run.includes(needle));
}

function checkJobPermissions(
  job: WorkflowJob,
  expected: Record<string, string>,
  label: string,
  failures: string[],
): void {
  const permissions = job.permissions ?? {};
  for (const [key, value] of Object.entries(expected)) {
    if (permissions[key] !== value) failures.push(`${label} permissions.${key} must be "${value}"`);
  }
  for (const key of Object.keys(permissions)) {
    if (!(key in expected)) failures.push(`${label} permissions must be minimal (unexpected "${key}")`);
  }
}

function checkCommonValidationSteps(
  steps: WorkflowStep[],
  label: string,
  options: { dryRun: boolean; requirePrepare: boolean; requireLintBuild: boolean },
  failures: string[],
): void {
  const { dryRun, requirePrepare, requireLintBuild } = options;
  const setupBun = steps.find((s) => s.uses === 'oven-sh/setup-bun@v2');
  if ((setupBun?.with as Record<string, unknown> | undefined)?.['bun-version'] !== '1.5.0') {
    failures.push(`${label} must pin oven-sh/setup-bun@v2 to Bun 1.5.0`);
  }
  const checkout = steps.find((s) => typeof s.uses === 'string' && s.uses.startsWith('actions/checkout@'));
  if (!checkout) {
    failures.push(`${label} must use actions/checkout`);
  } else {
    if ((checkout.with as Record<string, unknown> | undefined)?.['fetch-depth'] !== 0) {
      failures.push(`${label} checkout must use fetch-depth: 0`);
    }
  }
  for (const [{ step, index }] of indexedSteps(steps).map((entry) => [entry] as const)) {
    if (step.run && /(?:^|[\s;&|])(?:node|npm)(?:\s|$)/m.test(step.run)) {
      failures.push(`${label} step ${index} invokes a forbidden Node/npm binary directly`);
    }
  }
  const installs = stepsRunning(steps, 'bun install --frozen-lockfile --no-env-file');
  if (installs.length < 1) {
    failures.push(`${label} must run a frozen-lockfile install`);
  }
  if (requirePrepare && installs.length < 2) {
    failures.push(`${label} must run frozen-lockfile install before and after the version bump`);
  }
  const prepare = requirePrepare ? stepsRunning(steps, 'scripts/prepare-release.ts') : [];
  if (requirePrepare) {
    if (prepare.length !== 1) {
      failures.push(`${label} must have exactly 1 prepare-release step, got ${prepare.length}`);
    } else {
      const run = prepare[0]!.step.run!;
      if (!run.includes('--apply')) failures.push(`${label} prepare-release step must include --apply`);
      if (dryRun && !run.includes('--dry-run')) failures.push(`${label} prepare-release step must include --dry-run`);
      if (!dryRun && run.includes('--dry-run')) failures.push(`${label} prepare-release step must not be a dry-run`);
    }
  }
  const requiredCommands: Array<[string, string]> = [
    ['bun run typecheck', 'typecheck'],
    ['bun run test', 'test'],
    ...(requireLintBuild
      ? [
          ['bun run lint', 'lint'] as [string, string],
          ['bun run build', 'build'] as [string, string],
        ]
      : []),
  ];
  for (const [needle, message] of requiredCommands) {
    if (stepsRunning(steps, needle).length !== 1) failures.push(`${label} must run ${message} exactly once via "${needle}"`);
  }
  const packDryRuns = stepsRunning(steps, 'scripts/verify-pack-dryrun.ts');
  if (packDryRuns.length !== 1) {
    failures.push(`${label} expected exactly 1 packaging dry-run step, got ${packDryRuns.length}`);
  } else if (!packDryRuns[0]!.step.run!.includes(PACK_DRYRUN_COMMAND)) {
    failures.push(`${label} packaging step must run ${PACK_DRYRUN_COMMAND}`);
  }
  const bunPublishSteps = indexedSteps(steps).filter(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run),
  );
  const dryRuns = bunPublishSteps.filter(({ step }) => step.run!.includes('--dry-run'));
  const directPublishes = bunPublishSteps.filter(({ step }) => !step.run!.includes('--dry-run'));
  if (dryRuns.length !== 1) failures.push(`${label} expected exactly 1 bun publish --dry-run step, got ${dryRuns.length}`);
  if (directPublishes.length !== 0) {
    failures.push(`${label} must never call a direct all-at-once bun publish (use the resumable publisher)`);
  }
  const dry = dryRuns[0]?.step;
  if (dry) {
    for (const flag of [
      '--no-env-file',
      '--offline',
      '--dry-run',
      '--filter "@doct-velora/*"',
      '--tag beta',
      '--access public',
    ]) {
      if (!dry.run!.includes(flag)) failures.push(`${label} dry-run step must include ${flag}`);
    }
    if (String(dry.env?.['NPM_CONFIG_TOKEN'] ?? '') !== 'dry-run-validation-placeholder') {
      failures.push(`${label} dry-run step must use a placeholder token, not secrets.NPM_TOKEN`);
    }
  }
  const prepareIndex = prepare[0]?.index ?? -1;
  const secondInstall = installs.length >= 2 ? installs[installs.length - 1]!.index : -1;
  if (requirePrepare && prepareIndex >= 0 && secondInstall >= 0 && !(prepareIndex < secondInstall)) {
    failures.push(`${label} must re-run frozen install after prepare-release`);
  }
  const packIndex = packDryRuns[0]?.index ?? -1;
  const dryIndex = dryRuns[0]?.index ?? -1;
  if (packIndex >= 0 && dryIndex >= 0 && !(packIndex < dryIndex)) {
    failures.push(`${label} packaging dry-run must precede the offline Bun dry-run`);
  }
  void PACK_DRYRUN_COMMAND;
}

/** Static guardrails for the tag-push publisher workflow (`publish.yml`). */
export function checkPublishWorkflow(source: string): string[] {
  const failures: string[] = [];
  const { parsed, failures: parseFailures } = parseWorkflowYaml(source, 'publish workflow');
  if (!parsed) return parseFailures;
  const activeSource = activeWorkflowSource(source);

  // Split literals so static guardrail scanners cannot mistake this validator for a forbidden invocation.
  if (activeSource.includes('actions/' + 'setup-node')) {
    failures.push('workflow must not use the forbidden Node setup action (ADR-14)');
  }
  const on = getWorkflowOn(parsed);
  if ('workflow_dispatch' in on) {
    failures.push('publish.yml must not expose workflow_dispatch; Release Beta is the manual entry point');
  }
  const push = on.push as Record<string, unknown> | undefined;
  const tagPatterns = ((push?.tags ?? []) as unknown[]).map(String);
  if (!tagPatterns.includes('v*beta*')) failures.push('workflow push.tags must include v*beta*');
  for (const pattern of tagPatterns) {
    if (!pattern.includes('beta')) failures.push(`unsafe non-beta tag trigger: ${pattern}`);
  }

  const permissions = parsed.permissions as Record<string, unknown> | undefined;
  if (permissions?.contents !== 'read') failures.push('workflow permissions.contents must be "read"');
  const concurrency = parsed.concurrency as Record<string, unknown> | undefined;
  if (concurrency?.group !== CONCURRENCY_GROUP) {
    failures.push(`publish workflow concurrency.group must be "${CONCURRENCY_GROUP}"`);
  }
  if (concurrency?.['cancel-in-progress'] !== false) {
    failures.push('publish workflow concurrency.cancel-in-progress must be false');
  }

  const jobs = parsed.jobs as Record<string, WorkflowJob> | undefined;
  const job = jobs?.['publish-beta'];
  if (!job) {
    failures.push('workflow missing publish-beta job');
    return failures;
  }
  if (getJobEnvironmentName(job) !== ENVIRONMENT_NAME) {
    failures.push(`job environment must be "${ENVIRONMENT_NAME}"`);
  }
  const steps = job.steps ?? [];
  checkCommonValidationSteps(
    steps,
    'publish workflow',
    { dryRun: false, requirePrepare: false, requireLintBuild: false },
    failures,
  );

  const realPublishes = stepsRunning(steps, RESUMABLE_PUBLISHER);
  const readinessGates = stepsRunning(steps, RELEASE_READINESS_GATE);
  const postVerifies = stepsRunning(steps, 'scripts/verify-post-publish.ts');
  const packDryRuns = stepsRunning(steps, 'scripts/verify-pack-dryrun.ts');
  const dryRuns = indexedSteps(steps).filter(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run) && step.run.includes('--dry-run'),
  );
  if (realPublishes.length !== 1) {
    failures.push(`expected exactly 1 resumable publish step running ${RESUMABLE_PUBLISHER}, got ${realPublishes.length}`);
  }
  if (readinessGates.length !== 1) {
    failures.push(`expected exactly 1 release readiness gate step running ${RELEASE_READINESS_GATE}, got ${readinessGates.length}`);
  }
  if (postVerifies.length !== 1) failures.push(`expected exactly 1 post-publish verification step, got ${postVerifies.length}`);
  const real = realPublishes[0]?.step;
  if (real) {
    if (String(real.env?.['NPM_CONFIG_TOKEN'] ?? '') !== '${{ secrets.NPM_TOKEN }}') {
      failures.push('real publish step must use secrets.NPM_TOKEN');
    }
    if (!real.run!.includes('--tag-ref')) failures.push('real publish step must pass an explicit --tag-ref');
    if ((real.if ?? '').includes('always()')) failures.push('real publish step must not run on always()');
  }
  const gate = readinessGates[0]?.step;
  if (gate) {
    if (!gate.run!.includes('--tag-ref')) failures.push('release readiness gate must bind the explicit tag ref');
    if ((gate.if ?? '').includes('always()')) failures.push('release readiness gate must not run on always()');
  }
  for (const [index, step] of steps.entries()) {
    if (step !== real && JSON.stringify(step.env ?? {}).includes('secrets.NPM_TOKEN')) {
      failures.push(`step ${index} must not receive secrets.NPM_TOKEN`);
    }
  }
  if (
    packDryRuns.length === 1 && dryRuns.length === 1 && readinessGates.length === 1 &&
    realPublishes.length === 1 && postVerifies.length === 1 &&
    !(packDryRuns[0]!.index < dryRuns[0]!.index && dryRuns[0]!.index < readinessGates[0]!.index &&
      readinessGates[0]!.index < realPublishes[0]!.index && realPublishes[0]!.index < postVerifies[0]!.index)
  ) {
    failures.push('publish workflow must order: packaging dry-run < offline Bun dry-run < readiness gate < real publish < post-publish verification');
  }
  return failures;
}

/** Static guardrails for the manual `Release Beta` workflow (`release-beta.yml`). */
export function checkReleaseWorkflow(source: string): string[] {
  const failures: string[] = [];
  const { parsed, failures: parseFailures } = parseWorkflowYaml(source, 'release workflow');
  if (!parsed) return parseFailures;
  const activeSource = activeWorkflowSource(source);
  if (activeSource.includes('actions/' + 'setup-node')) {
    failures.push('release workflow must not use the forbidden Node setup action (ADR-14)');
  }
  const on = getWorkflowOn(parsed);
  if ('push' in on) failures.push('release workflow must not trigger on push (avoid duplicate publish runs)');
  const dispatch = on['workflow_dispatch'] as Record<string, unknown> | undefined;
  if (!dispatch) {
    failures.push('release workflow must expose workflow_dispatch');
  } else {
    const inputs = (dispatch.inputs ?? {}) as Record<string, Record<string, unknown>>;
    const dryRun = inputs['dry_run'];
    if (!dryRun) {
      failures.push('release workflow must declare the dry_run input');
    } else {
      if (dryRun.type !== 'boolean') failures.push('dry_run input must be boolean');
      if (dryRun.default !== false) failures.push('dry_run input must default to false (real release)');
      if (dryRun.required === true) failures.push('dry_run input must be optional');
    }
  }
  const permissions = parsed.permissions as Record<string, unknown> | undefined;
  if (permissions?.contents !== 'read') failures.push('release workflow permissions.contents must be "read"');
  const concurrency = parsed.concurrency as Record<string, unknown> | undefined;
  if (concurrency?.group !== CONCURRENCY_GROUP) {
    failures.push(`release workflow concurrency.group must be "${CONCURRENCY_GROUP}"`);
  }
  if (concurrency?.['cancel-in-progress'] !== false) {
    failures.push('release workflow concurrency.cancel-in-progress must be false');
  }

  const jobs = parsed.jobs as Record<string, WorkflowJob> | undefined;
  const dryJob = jobs?.['dry-run'];
  const releaseJob = jobs?.['release'];
  if (!dryJob) failures.push('release workflow missing dry-run job');
  if (!releaseJob) failures.push('release workflow missing release job');
  if (!dryJob || !releaseJob) return failures;

  const dryIf = String(dryJob.if ?? '');
  if (!dryIf.includes('inputs.dry_run') || dryIf.includes('!')) {
    failures.push('dry-run job must run only when inputs.dry_run is true');
  }
  const releaseIf = String(releaseJob.if ?? '');
  if (!releaseIf.includes('!inputs.dry_run')) {
    failures.push('release job must run only when inputs.dry_run is false');
  }
  if (getJobEnvironmentName(dryJob) !== undefined) failures.push('dry-run job must not use the npm-beta environment');
  if (getJobEnvironmentName(releaseJob) !== ENVIRONMENT_NAME) {
    failures.push(`release job environment must be "${ENVIRONMENT_NAME}"`);
  }
  checkJobPermissions(dryJob, { contents: 'read' }, 'dry-run job', failures);
  checkJobPermissions(releaseJob, { contents: 'write', actions: 'read' }, 'release job', failures);

  // --- dry-run job -------------------------------------------------------
  const drySteps = dryJob.steps ?? [];
  checkCommonValidationSteps(
    drySteps,
    'release dry-run job',
    { dryRun: true, requirePrepare: true, requireLintBuild: true },
    failures,
  );
  for (const forbidden of [
    RESUMABLE_PUBLISHER,
    'scripts/commit-release.ts',
    'scripts/create-github-release.ts',
    'scripts/record-release-approval.ts',
    'git push',
    'git commit',
  ]) {
    if (drySteps.some((step) => typeof step.run === 'string' && step.run.includes(forbidden))) {
      failures.push(`release dry-run job must not run ${forbidden}`);
    }
  }
  for (const step of drySteps) {
    if (JSON.stringify(step.env ?? {}).includes('secrets.')) {
      failures.push('release dry-run job must not reference secrets');
    }
  }
  const dryPolicy = stepsRunning(drySteps, '--policy-only');
  if (dryPolicy.length !== 1) failures.push('release dry-run job must preview --policy-only readiness exactly once');
  else if (dryPolicy[0]!.step['continue-on-error'] !== true) {
    failures.push('release dry-run policy preview must be informational (continue-on-error: true)');
  }
  const dryPack = stepsRunning(drySteps, 'scripts/verify-pack-dryrun.ts')[0]?.index ?? -1;
  const dryPublish = indexedSteps(drySteps).find(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run) && step.run.includes('--dry-run'))?.index ?? -1;
  const dryPolicyIndex = dryPolicy[0]?.index ?? -1;
  if (dryPack >= 0 && dryPublish >= 0 && dryPolicyIndex >= 0 && !(dryPack < dryPublish && dryPublish < dryPolicyIndex)) {
    failures.push('release dry-run job must order packaging dry-run < offline publish dry-run < readiness preview');
  }

  // --- release job -------------------------------------------------------
  const steps = releaseJob.steps ?? [];
  checkCommonValidationSteps(
    steps,
    'release job',
    { dryRun: false, requirePrepare: true, requireLintBuild: true },
    failures,
  );
  const indexed = indexedSteps(steps);
  const dryRuns = indexed.filter(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run) && step.run.includes('--dry-run'));
  const directPublishes = indexed.filter(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run) && !step.run.includes('--dry-run'));
  if (directPublishes.length !== 0) failures.push('release job must not call a direct real bun publish');

  const record = stepsRunning(steps, 'scripts/record-release-approval.ts');
  const commit = stepsRunning(steps, 'scripts/commit-release.ts');
  const publish = stepsRunning(steps, RESUMABLE_PUBLISHER);
  const postVerify = stepsRunning(steps, 'scripts/verify-post-publish.ts');
  const createRelease = stepsRunning(steps, 'scripts/create-github-release.ts');
  const readiness = stepsRunning(steps, RELEASE_READINESS_GATE);
  const readinessPre = readiness.filter(({ step }) => !step.run!.includes('--tag-ref'));
  const readinessPost = readiness.filter(({ step }) => step.run!.includes('--tag-ref'));
  const packDryRuns = stepsRunning(steps, 'scripts/verify-pack-dryrun.ts');
  const policyOnly = readiness.filter(({ step }) => step.run!.includes('--policy-only'));

  for (const [name, list, expected] of [
    ['record-release-approval', record, 1],
    ['commit-release', commit, 1],
    ['publish-beta', publish, 1],
    ['verify-post-publish', postVerify, 1],
    ['create-github-release', createRelease, 1],
  ] as const) {
    if (list.length !== expected) failures.push(`release job expected exactly ${expected} ${name} step, got ${list.length}`);
  }
  if (readinessPre.length !== 1) failures.push(`release job expected exactly 1 pre-commit readiness gate, got ${readinessPre.length}`);
  if (readinessPost.length !== 1) failures.push(`release job expected exactly 1 tag-bound readiness gate, got ${readinessPost.length}`);
  if (policyOnly.length !== 0) failures.push('release job must run the full readiness gate, never --policy-only');

  const beforeCommitIdentity = indexed.find(({ step }) =>
    typeof step.run === 'string' && step.run.includes('git config user.name') && step.run.includes('git config user.email'));
  if (!beforeCommitIdentity) failures.push('release job must configure a git identity for the release commit');
  const mainGuard = indexed.find(({ step }) =>
    typeof step.run === 'string' && step.run.includes('GITHUB_REF_NAME') && step.run.includes('"main"'));
  if (!mainGuard) failures.push('release job must refuse to release from a branch other than main');

  const recStep = record[0]?.step;
  if (recStep) {
    if (!String(recStep.env?.['GITHUB_TOKEN'] ?? '').match(/^\$\{\{\s*(?:github\.token|secrets\.GITHUB_TOKEN)\s*\}\}$/)) {
      failures.push('record-release-approval step must receive GITHUB_TOKEN');
    }
  }
  const commitStep = commit[0]?.step;
  if (commitStep) {
    for (const token of ['--version', '--tag', '--action', '--branch', 'steps.plan.outputs.version', 'steps.plan.outputs.tag', 'steps.plan.outputs.action']) {
      if (!commitStep.run!.includes(token)) failures.push(`commit-release step must include ${token}`);
    }
    if (commitStep.run!.includes('--dry-run')) failures.push('commit-release step must not be a dry-run');
  }
  const preGate = readinessPre[0]?.step;
  if (preGate && (preGate.run!.includes('--policy-only') || preGate.run!.includes('--tag-ref'))) {
    failures.push('pre-commit readiness gate must run the full gate without --policy-only/--tag-ref');
  }
  const postGate = readinessPost[0]?.step;
  if (postGate) {
    if (!postGate.run!.includes('--tag-ref') || !postGate.run!.includes('steps.plan.outputs.tag')) {
      failures.push('tag-bound readiness gate must pass --tag-ref with the planned tag');
    }
  }
  const publishStep = publish[0]?.step;
  if (publishStep) {
    if (!publishStep.run!.includes('--tag-ref') || !publishStep.run!.includes('steps.plan.outputs.tag')) {
      failures.push('publish step must pass --tag-ref with the planned tag');
    }
    if (String(publishStep.env?.['NPM_CONFIG_TOKEN'] ?? '') !== '${{ secrets.NPM_TOKEN }}') {
      failures.push('real publish step must use secrets.NPM_TOKEN');
    }
    if ((publishStep.if ?? '').includes('always()')) failures.push('real publish step must not run on always()');
  }
  for (const [index, step] of steps.entries()) {
    if (step !== publishStep && JSON.stringify(step.env ?? {}).includes('secrets.NPM_TOKEN')) {
      failures.push(`release step ${index} must not receive secrets.NPM_TOKEN`);
    }
  }
  const createStep = createRelease[0]?.step;
  if (createStep) {
    if (!String(createStep.env?.['GITHUB_TOKEN'] ?? '').match(/^\$\{\{\s*(?:github\.token|secrets\.GITHUB_TOKEN)\s*\}\}$/)) {
      failures.push('create-github-release step must receive GITHUB_TOKEN');
    }
    if ((createStep.if ?? '').includes('always()')) failures.push('GitHub Release must only be created on success');
  }
  for (const [label, entry] of [
    ['record-release-approval', record[0]],
    ['pre-commit readiness gate', { step: preGate, index: readinessPre[0]?.index ?? -1 }],
    ['commit-release', commit[0]],
    ['tag-bound readiness gate', { step: postGate, index: readinessPost[0]?.index ?? -1 }],
    ['publish-beta', publish[0]],
    ['verify-post-publish', postVerify[0]],
    ['create-github-release', createRelease[0]],
  ] as const) {
    if (entry?.step && (entry.step.if ?? '').includes('always()')) {
      failures.push(`${label} must not run on always()`);
    }
  }
  const order: Array<[string, number]> = [
    ['packaging dry-run', packDryRuns[0]?.index ?? -1],
    ['offline Bun dry-run', dryRuns[0]?.index ?? -1],
    ['record approval', record[0]?.index ?? -1],
    ['pre-commit readiness gate', readinessPre[0]?.index ?? -1],
    ['git identity', beforeCommitIdentity?.index ?? -1],
    ['commit and tag', commit[0]?.index ?? -1],
    ['tag-bound readiness gate', readinessPost[0]?.index ?? -1],
    ['publish', publish[0]?.index ?? -1],
    ['post-publish verification', postVerify[0]?.index ?? -1],
    ['GitHub Release', createRelease[0]?.index ?? -1],
  ];
  for (let i = 0; i < order.length; i += 1) {
    if (order[i]![1] < 0) {
      failures.push(`release job missing ordered step: ${order[i]![0]}`);
    } else if (i > 0 && order[i - 1]![1] >= 0 && order[i]![1] <= order[i - 1]![1]) {
      failures.push(`release job must order ${order[i - 1]![0]} before ${order[i]![0]}`);
    }
  }
  if (mainGuard && commit[0] && mainGuard.index > commit[0].index) {
    failures.push('main-branch guard must run before commit/tag/publish');
  }
  return failures;
}

/** Backwards-compatible alias for the tag-push publish workflow validator. */
export function checkWorkflow(source: string): string[] {
  return checkPublishWorkflow(source);
}

/**
 * Static guardrails for the automated beta release scripts. These checks are
 * intentionally source-level so a future refactor cannot silently drop the
 * tag-immutability, approval-source, generated-notes or dist-tag protections.
 */
export function checkReleaseAutomationScripts(sources: Record<string, string>): string[] {
  const failures: string[] = [];
  const active = (path: string): string => {
    const source = sources[path];
    if (source === undefined) {
      failures.push(`missing release automation script ${path}`);
      return '';
    }
    return source
      .split('\n')
      .filter((line) => {
        const trimmed = line.trimStart();
        return !trimmed.startsWith('*') && !trimmed.startsWith('/**') && !trimmed.startsWith('//');
      })
      .join('\n');
  };
  const require = (path: string, tokens: readonly string[], message: string): string => {
    const source = active(path);
    for (const token of tokens) {
      if (!source.includes(token)) failures.push(`${message}: ${path} must include ${token}`);
    }
    return source;
  };

  const versionSource = require('scripts/release-version.ts', [
    'planBetaRelease',
    'isAutomatedApprovalRecord',
    'approvalSource',
    "'github-environment'",
    'checklistSha256',
    'syncReleaseVersion',
    'bun.lock',
    'updateChangelog',
    'releaseExists',
  ], 'version planner');
  if (!versionSource.includes('stableAtMaxBase')) {
    failures.push('version planner must distinguish a stable base from beta increments');
  }

  require('scripts/prepare-release.ts', [
    'collectBetaPlan',
    'planBetaRelease',
    'fail-closed',
    'registry',
    'replace',
    'GITHUB_RUN_ATTEMPT',
    'GITHUB_OUTPUT',
    'releases/tags',
    'releaseExists',
  ], 'release preparation');
  const prepareSource = active('scripts/prepare-release.ts');
  if (!/fail-closed/i.test(prepareSource)) {
    failures.push('release preparation must fail closed on registry errors');
  }
  for (const forbidden of ['scripts/publish-beta.ts', 'bun publish', 'git push', 'git commit', 'git tag']) {
    if (prepareSource.includes(forbidden)) {
      failures.push(`release preparation must not perform ${forbidden}`);
    }
  }

  const commitSource = require('scripts/commit-release.ts', [
    'isAutomatedApprovalRecord',
    'refusing to move existing tag',
    'ALLOWED_PATH_PATTERNS',
    'isAllowedReleasePath',
    'computeChecklistHash',
    'checklistSha256 does not match',
    'git',
    'push',
    'refs/tags/',
    'HEAD:refs/heads/',
  ], 'commit/tag helper');
  if (/\btag\s+['"]?-f|\btag\s+['"]?--force|--force\b|force-push/.test(commitSource.replace(/refusing to move existing tag/g, ''))) {
    // Error strings are allowed to mention force-push; actual force flags are not.
    if (/['"]--force['"]|['"]-f['"]|\btag\s+['"]?-f/.test(commitSource)) {
      failures.push('commit/tag helper must never force-push or move tags');
    }
  }
  if (!commitSource.includes("['tag', options.tag]") && !commitSource.includes("'tag', options.tag")) {
    failures.push('commit/tag helper must create the tag without -f/--force');
  }
  if (!/push[\s\S]{0,120}refs\/tags\//.test(commitSource)) {
    failures.push('commit/tag helper must push the tag ref explicitly');
  }

  const approvalSource = require('scripts/record-release-approval.ts', [
    'approvals',
    'GITHUB_ACTIONS',
    'github-environment',
    'computeChecklistHash',
    "approved: true",
    'approvalVersion',
    'workflowRunId',
    'fetchEnvironmentApproval',
  ], 'release approval recorder');
  if (!/refus\w* to fabricate approval|fabricate approval/i.test(approvalSource)) {
    failures.push('release approval recorder must refuse to fabricate approval outside GitHub Actions');
  }
  if (/--approved-by|--approvedBy|--approver/.test(approvalSource)) {
    failures.push('release approval recorder must not accept an approver identity from CLI arguments');
  }
  if (!/user\.login|user\?\.\[?'login'\]?/.test(approvalSource) && !approvalSource.includes("['login']")) {
    failures.push('release approval recorder must derive approvedBy from the GitHub approval user login');
  }

  const releaseSource = require('scripts/create-github-release.ts', [
    'generate-notes',
    'releases',
    'prerelease',
    'make_latest',
    'dist-tags',
    'latest',
    'refusing to overwrite',
    'expected non-draft prerelease',
  ], 'GitHub release creator');
  if (/['"]--force['"]|method:\s*['"]DELETE['"]/.test(releaseSource)) {
    failures.push('GitHub release creator must never force or delete releases');
  }
  if (!releaseSource.includes("make_latest: isBeta ? 'false' : 'true'")) {
    failures.push('GitHub release creator must set make_latest false for beta prereleases');
  }

  return failures;
}

export interface DryRunOutputOptions {
  /**
   * Accept `skipped <name>@<version>: already on the registry` lines (resume or
   * re-run after a partial/all-published release). Private packages and any
   * other skip reason still fail; versions and dependency order remain checked.
   */
  allowExisting?: boolean;
}

export function checkDryRunOutput(
  stdout: string,
  stderr: string,
  expectedOrder: readonly string[],
  expectedVersion: string,
  options: DryRunOutputOptions = {},
): string[] {
  const failures: string[] = [];
  if (stderr.trim()) failures.push(`dry-run wrote to stderr: ${stderr.trim()}`);
  const lines = stdout.split('\n').map((line) => line.trim());
  const entries: Array<{ name: string; version: string; kind: 'publish' | 'skip' }> = [];
  const unexpectedSkips: string[] = [];
  for (const line of lines) {
    const publishMatch = /^\+ (\S+)@(\S+) \(dry-run\)$/.exec(line);
    if (publishMatch) {
      entries.push({ name: publishMatch[1]!, version: publishMatch[2]!, kind: 'publish' });
      continue;
    }
    const skipMatch = /^skipped (\S+)@(\S+): already on the registry$/.exec(line);
    if (skipMatch) {
      if (options.allowExisting) {
        entries.push({ name: skipMatch[1]!, version: skipMatch[2]!, kind: 'skip' });
      } else {
        unexpectedSkips.push(line);
      }
      continue;
    }
    if (line.startsWith('skipped ')) unexpectedSkips.push(line);
  }
  const names = entries.map((entry) => entry.name);
  if (JSON.stringify(names) !== JSON.stringify([...expectedOrder])) {
    failures.push(`dry-run publish order ${JSON.stringify(names)} != ${JSON.stringify([...expectedOrder])}`);
  }
  for (const entry of entries) {
    if (entry.version !== expectedVersion) {
      failures.push(`dry-run version for ${entry.name} is ${entry.version}, expected ${expectedVersion}`);
    }
  }
  if (unexpectedSkips.length > 0) {
    failures.push('dry-run skipped a package (private flag still set or version already on registry)');
  }
  const publishCount = entries.filter((entry) => entry.kind === 'publish').length;
  const tagCount = lines.filter((line) => line === 'Tag: beta').length;
  const accessCount = lines.filter((line) => line === 'Access: public').length;
  if (tagCount !== publishCount) {
    failures.push(`expected ${publishCount} "Tag: beta" lines, got ${tagCount}`);
  }
  if (accessCount !== publishCount) {
    failures.push(`expected ${publishCount} "Access: public" lines, got ${accessCount}`);
  }
  return failures;
}

export interface DryRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Offline `bun publish --dry-run` with a placeholder token: zero real auth, zero registry writes. */
export async function runOfflineDryRun(root: string): Promise<DryRunResult> {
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
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        NPM_CONFIG_TOKEN: 'dry-run-validation-placeholder',
      },
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

function readManifest(path: string): PackageManifest {
  return JSON.parse(readFileSync(path, 'utf8')) as PackageManifest;
}

function readManifestsIn(dir: string): Record<string, PackageManifest> {
  const result: Record<string, PackageManifest> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const manifestPath = join(dir, entry.name, 'package.json');
    if (entry.isDirectory() && existsSync(manifestPath)) {
      result[entry.name] = readManifest(join(dir, entry.name, 'package.json'));
    }
  }
  return result;
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dir, '..');
  const failures: string[] = [];
  const expectedVersion = deriveExpectedVersion(root);
  const tagRef = process.env['GITHUB_REF'];

  const manifests = checkManifests({
    root: readManifest(join(root, 'package.json')),
    packages: readManifestsIn(join(root, 'packages')),
    examples: readManifestsIn(join(root, 'examples')),
    spikes: readManifestsIn(join(root, 'spikes')),
    expectedVersion,
    expectedTag: EXPECTED_TAG,
    tagRef: tagRef?.startsWith('refs/tags/v') ? tagRef : undefined,
  });
  failures.push(...manifests.map((f) => `manifest: ${f}`));

  const lockFailures = checkLockfile(
    readFileSync(join(root, 'bun.lock'), 'utf8'),
    expectedVersion,
  );
  failures.push(...lockFailures.map((f) => `lockfile: ${f}`));

  const workflowFailures = checkPublishWorkflow(
    readFileSync(join(root, '.github/workflows/publish.yml'), 'utf8'),
  );
  failures.push(...workflowFailures.map((f) => `publish workflow: ${f}`));

  const releaseWorkflowFailures = checkReleaseWorkflow(
    readFileSync(join(root, RELEASE_WORKFLOW), 'utf8'),
  );
  failures.push(...releaseWorkflowFailures.map((f) => `release workflow: ${f}`));

  const publisherFailures = checkPublisherScript(
    readFileSync(join(root, RESUMABLE_PUBLISHER), 'utf8'),
  );
  failures.push(...publisherFailures.map((f) => `publisher: ${f}`));

  const readinessFailures = checkReadinessScript(
    readFileSync(join(root, RELEASE_READINESS_GATE), 'utf8'),
  );
  failures.push(...readinessFailures.map((f) => `readiness gate: ${f}`));

  const automationFailures = checkReleaseAutomationScripts(
    Object.fromEntries(
      RELEASE_AUTOMATION_SCRIPTS.map((path) => [path, readFileSync(join(root, path), 'utf8')]),
    ),
  );
  failures.push(...automationFailures.map((f) => `release automation: ${f}`));

  const tagName = tagRef?.startsWith('refs/tags/v') ? tagRef.slice('refs/tags/'.length) : undefined;
  const tagCommitFailures = tagName ? await checkGitTagCommit(root, tagName) : [];
  failures.push(...tagCommitFailures.map((f) => `git tag: ${f}`));

  const dryRun = await runOfflineDryRun(root);
  if (dryRun.exitCode !== 0) {
    failures.push(`dry-run: bun publish --dry-run exited ${dryRun.exitCode}: ${dryRun.stderr.trim()}`);
  }
  // A resume/re-run may legitimately see already-published packages skipped by
  // Bun; still validate version and dependency order for every package.
  const dryRunOutputFailures = checkDryRunOutput(
    dryRun.stdout,
    dryRun.stderr,
    EXPECTED_ORDER,
    expectedVersion,
    { allowExisting: true },
  );
  failures.push(
    ...dryRunOutputFailures.map((f) => `dry-run: ${f}`),
  );

  const result = {
    bunVersion: Bun.version,
    expectedVersion,
    tag: EXPECTED_TAG,
    environment: ENVIRONMENT_NAME,
    dependencyOrder: [...EXPECTED_ORDER],
    offlineDryRunExit: dryRun.exitCode,
    tagRef: tagRef ?? null,
    checks: {
      manifests: manifests.length === 0 ? 'pass' : 'fail',
      lockfile: lockFailures.length === 0 ? 'pass' : 'fail',
      publishWorkflow: workflowFailures.length === 0 ? 'pass' : 'fail',
      releaseWorkflow: releaseWorkflowFailures.length === 0 ? 'pass' : 'fail',
      publisher: publisherFailures.length === 0 ? 'pass' : 'fail',
      readinessGate: readinessFailures.length === 0 ? 'pass' : 'fail',
      releaseAutomation: automationFailures.length === 0 ? 'pass' : 'fail',
      gitTagCommit: tagName ? (tagCommitFailures.length === 0 ? 'pass' : 'fail') : 'not-applicable',
      dryRun: dryRun.exitCode === 0 && dryRunOutputFailures.length === 0
        ? 'pass'
        : 'fail',
    },
    failures,
    pass: failures.length === 0,
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exit(1);
}

if (import.meta.main) {
  await main();
}
