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
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

export function checkWorkflow(source: string): string[] {
  const failures: string[] = [];
  const yaml = (Bun as unknown as { YAML: { parse(text: string): unknown } }).YAML;
  let parsed: Record<string, unknown>;
  try {
    parsed = yaml.parse(source) as Record<string, unknown>;
  } catch (error) {
    return [`workflow YAML parse failed: ${error instanceof Error ? error.message : String(error)}`];
  }

  const activeSource = source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

  // Split literals so static guardrail scanners cannot mistake this validator for a forbidden invocation.
  if (activeSource.includes('actions/' + 'setup-node')) {
    failures.push('workflow must not use the forbidden Node setup action (ADR-14)');
  }
  if (/npm\s+publish\b/.test(activeSource)) {
    failures.push('workflow must not invoke npm publish (ADR-13 / ADR-14)');
  }

  const on = getWorkflowOn(parsed);
  const push = on.push as Record<string, unknown> | undefined;
  const tags = (push?.tags ?? []) as unknown[];
  const tagPatterns = tags.map(String);
  if (!tagPatterns.includes('v*beta*')) failures.push('workflow push.tags must include v*beta*');
  for (const pattern of tagPatterns) {
    if (!pattern.includes('beta')) failures.push(`unsafe non-beta tag trigger: ${pattern}`);
  }
  if (!('workflow_dispatch' in on)) {
    failures.push('workflow must expose workflow_dispatch for manual dry-run');
  }

  const permissions = parsed.permissions as Record<string, unknown> | undefined;
  if (permissions?.contents !== 'read') failures.push('workflow permissions.contents must be "read"');

  const jobs = parsed.jobs as Record<string, Record<string, unknown>> | undefined;
  const job = jobs?.['publish-beta'];
  if (!job) {
    failures.push('workflow missing publish-beta job');
    return failures;
  }
  const environment = job.environment as Record<string, unknown> | string | undefined;
  const envName = typeof environment === 'string' ? environment : environment?.name;
  if (envName !== ENVIRONMENT_NAME) {
    failures.push(`job environment must be "${ENVIRONMENT_NAME}"`);
  }

  const steps = (job.steps ?? []) as WorkflowStep[];
  const setupBun = steps.find((s) => s.uses === 'oven-sh/setup-bun@v2');
  if ((setupBun?.with as Record<string, unknown> | undefined)?.['bun-version'] !== '1.5.0') {
    failures.push('workflow must pin oven-sh/setup-bun@v2 to Bun 1.5.0');
  }

  for (const [index, step] of steps.entries()) {
    if (step.run && /(?:^|[\s;&|])(?:node|npm)(?:\s|$)/m.test(step.run)) {
      failures.push(`step ${index} invokes a forbidden Node/npm binary directly`);
    }
  }

  const indexedSteps = steps.map((step, index) => ({ step, index }));
  const bunPublishSteps = indexedSteps.filter(({ step }) =>
    typeof step.run === 'string' && /\bbun publish\b/.test(step.run),
  );
  const dryRuns = bunPublishSteps.filter(({ step }) => step.run!.includes('--dry-run'));
  const directPublishes = bunPublishSteps.filter(({ step }) => !step.run!.includes('--dry-run'));
  const realPublishes = indexedSteps.filter(({ step }) =>
    typeof step.run === 'string' && step.run.includes(RESUMABLE_PUBLISHER),
  );
  const readinessGates = indexedSteps.filter(({ step }) =>
    typeof step.run === 'string' && step.run.includes(RELEASE_READINESS_GATE),
  );
  const packDryRuns = indexedSteps.filter(({ step }) =>
    typeof step.run === 'string' && step.run.includes('scripts/verify-pack-dryrun.ts'),
  );

  if (dryRuns.length !== 1) failures.push(`expected exactly 1 bun publish --dry-run step, got ${dryRuns.length}`);
  if (directPublishes.length !== 0) {
    failures.push('workflow must replace one all-at-once bun publish with the resumable publisher');
  }
  if (realPublishes.length !== 1) {
    failures.push(`expected exactly 1 resumable publish step running ${RESUMABLE_PUBLISHER}, got ${realPublishes.length}`);
  }
  if (packDryRuns.length !== 1) failures.push(`expected exactly 1 packaging dry-run step, got ${packDryRuns.length}`);
  if (readinessGates.length !== 1) {
    failures.push(`expected exactly 1 release readiness gate step running ${RELEASE_READINESS_GATE}, got ${readinessGates.length}`);
  }
  if (packDryRuns[0] && !packDryRuns[0].step.run!.includes(PACK_DRYRUN_COMMAND)) {
    failures.push(`packaging step must run ${PACK_DRYRUN_COMMAND}`);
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
      if (!dry.run!.includes(flag)) failures.push(`dry-run step must include ${flag}`);
    }
    if (String(dry.env?.['NPM_CONFIG_TOKEN'] ?? '') !== 'dry-run-validation-placeholder') {
      failures.push('dry-run step must use a placeholder token, not secrets.NPM_TOKEN');
    }
  }
  const real = realPublishes[0]?.step;
  if (real && String(real.env?.['NPM_CONFIG_TOKEN'] ?? '') !== '${{ secrets.NPM_TOKEN }}') {
    failures.push('real publish step must use secrets.NPM_TOKEN');
  }
  if (
    packDryRuns.length === 1 && dryRuns.length === 1 && realPublishes.length === 1 &&
    !(packDryRuns[0]!.index < dryRuns[0]!.index && dryRuns[0]!.index < realPublishes[0]!.index)
  ) {
    failures.push('packaging dry-run must precede the offline Bun dry-run, which must precede the real publish step');
  }
  const realIf = real?.if ?? '';
  if (!realIf.includes("github.event_name == 'push'") || !realIf.includes('refs/tags/v')) {
    failures.push('real publish step must be restricted to tag pushes (workflow_dispatch is dry-run only)');
  }
  const gate = readinessGates[0]?.step;
  if (gate) {
    const gateIf = gate.if ?? '';
    if (!gateIf.includes("github.event_name == 'push'") || !gateIf.includes('refs/tags/v')) {
      failures.push('release readiness gate must be restricted to tag pushes (workflow_dispatch stays dry-run only)');
    }
    if (
      dryRuns.length === 1 && realPublishes.length === 1 &&
      !(dryRuns[0]!.index < readinessGates[0]!.index && readinessGates[0]!.index < realPublishes[0]!.index)
    ) {
      failures.push('offline Bun dry-run must precede the release readiness gate, which must precede the real publish step');
    }
  }

  return failures;
}

export function checkDryRunOutput(
  stdout: string,
  stderr: string,
  expectedOrder: readonly string[],
  expectedVersion: string,
): string[] {
  const failures: string[] = [];
  if (stderr.trim()) failures.push(`dry-run wrote to stderr: ${stderr.trim()}`);
  const lines = stdout.split('\n').map((line) => line.trim());
  const published = lines
    .map((line) => /^\+ (\S+)@(\S+) \(dry-run\)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ name: m[1]!, version: m[2]! }));
  const names = published.map((p) => p.name);
  if (JSON.stringify(names) !== JSON.stringify([...expectedOrder])) {
    failures.push(`dry-run publish order ${JSON.stringify(names)} != ${JSON.stringify([...expectedOrder])}`);
  }
  for (const entry of published) {
    if (entry.version !== expectedVersion) {
      failures.push(`dry-run version for ${entry.name} is ${entry.version}, expected ${expectedVersion}`);
    }
  }
  if (lines.some((line) => line.startsWith('skipped '))) {
    failures.push('dry-run skipped a package (private flag still set or version already on registry)');
  }
  const tagCount = lines.filter((line) => line === 'Tag: beta').length;
  const accessCount = lines.filter((line) => line === 'Access: public').length;
  if (tagCount !== expectedOrder.length) {
    failures.push(`expected ${expectedOrder.length} "Tag: beta" lines, got ${tagCount}`);
  }
  if (accessCount !== expectedOrder.length) {
    failures.push(`expected ${expectedOrder.length} "Access: public" lines, got ${accessCount}`);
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

  const workflowFailures = checkWorkflow(
    readFileSync(join(root, '.github/workflows/publish.yml'), 'utf8'),
  );
  failures.push(...workflowFailures.map((f) => `workflow: ${f}`));

  const publisherFailures = checkPublisherScript(
    readFileSync(join(root, RESUMABLE_PUBLISHER), 'utf8'),
  );
  failures.push(...publisherFailures.map((f) => `publisher: ${f}`));

  const readinessFailures = checkReadinessScript(
    readFileSync(join(root, RELEASE_READINESS_GATE), 'utf8'),
  );
  failures.push(...readinessFailures.map((f) => `readiness gate: ${f}`));

  const tagName = tagRef?.startsWith('refs/tags/v') ? tagRef.slice('refs/tags/'.length) : undefined;
  const tagCommitFailures = tagName ? await checkGitTagCommit(root, tagName) : [];
  failures.push(...tagCommitFailures.map((f) => `git tag: ${f}`));

  const dryRun = await runOfflineDryRun(root);
  if (dryRun.exitCode !== 0) {
    failures.push(`dry-run: bun publish --dry-run exited ${dryRun.exitCode}: ${dryRun.stderr.trim()}`);
  }
  failures.push(
    ...checkDryRunOutput(dryRun.stdout, dryRun.stderr, EXPECTED_ORDER, expectedVersion).map(
      (f) => `dry-run: ${f}`,
    ),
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
      workflow: workflowFailures.length === 0 ? 'pass' : 'fail',
      publisher: publisherFailures.length === 0 ? 'pass' : 'fail',
      readinessGate: readinessFailures.length === 0 ? 'pass' : 'fail',
      gitTagCommit: tagName ? (tagCommitFailures.length === 0 ? 'pass' : 'fail') : 'not-applicable',
      dryRun: dryRun.exitCode === 0 && checkDryRunOutput(dryRun.stdout, dryRun.stderr, EXPECTED_ORDER, expectedVersion).length === 0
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
