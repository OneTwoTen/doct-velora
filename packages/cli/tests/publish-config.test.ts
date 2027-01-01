import { describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkDryRunOutput,
  checkGitTagCommit,
  checkLockfile,
  checkManifests,
  checkPublishWorkflow,
  checkPublisherScript,
  checkReadinessScript,
  checkReleaseAutomationScripts,
  checkReleaseWorkflow,
  checkWorkflow,
  computePublishOrder,
  CONCURRENCY_GROUP,
  deriveExpectedVersion,
  EXPECTED_ORDER,
  EXPECTED_TAG,
  PACK_DRYRUN_COMMAND,
  RELEASE_AUTOMATION_SCRIPTS,
  RELEASE_READINESS_GATE,
  RELEASE_WORKFLOW,
  RESUMABLE_PUBLISHER,
  runOfflineDryRun,
  type ManifestInputs,
  type PackageManifest,
} from '../../../scripts/verify-publish-config.ts';
import {
  createFakeBunDryRun,
  DRY_RUN_PLACEHOLDER_TOKEN,
  EXPECTED_DRY_RUN_ARGS,
  withFakeBunExecPath,
} from './fake-bun-dry-run.ts';

const ROOT = resolve(import.meta.dir, '../../..');
const DERIVED_VERSION = deriveExpectedVersion(ROOT);

function readManifest(rel: string): PackageManifest {
  return JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as PackageManifest;
}

function readManifestsIn(rel: string): Record<string, PackageManifest> {
  const result: Record<string, PackageManifest> = {};
  for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
    const path = join(ROOT, rel, entry.name, 'package.json');
    if (entry.isDirectory() && existsSync(path)) {
      result[entry.name] = JSON.parse(readFileSync(path, 'utf8')) as PackageManifest;
    }
  }
  return result;
}

function currentInputs(): ManifestInputs {
  return {
    root: readManifest('package.json'),
    packages: readManifestsIn('packages'),
    examples: readManifestsIn('examples'),
    spikes: readManifestsIn('spikes'),
    expectedVersion: DERIVED_VERSION,
    expectedTag: EXPECTED_TAG,
  };
}

const normalizeLf = (text: string): string => text.replace(/\r\n/g, '\n');
const PUBLISH_WORKFLOW_SOURCE = normalizeLf(readFileSync(join(ROOT, '.github/workflows/publish.yml'), 'utf8'));
const RELEASE_WORKFLOW_SOURCE = normalizeLf(readFileSync(join(ROOT, RELEASE_WORKFLOW), 'utf8'));
const PUBLISHER_SOURCE = normalizeLf(readFileSync(join(ROOT, RESUMABLE_PUBLISHER), 'utf8'));
const READINESS_SOURCE = normalizeLf(readFileSync(join(ROOT, RELEASE_READINESS_GATE), 'utf8'));
const AUTOMATION_SOURCES = Object.fromEntries(
  RELEASE_AUTOMATION_SCRIPTS.map((path) => [path, normalizeLf(readFileSync(join(ROOT, path), 'utf8'))]),
) as Record<(typeof RELEASE_AUTOMATION_SCRIPTS)[number], string>;

async function git(repo: string, args: string[]): Promise<string> {
  const proc = Bun.spawn(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr.trim()}`);
  return stdout.trim();
}

describe('beta publish configuration validator', () => {
  it('derives canonical dependency order from workspace manifests', () => {
    const byName: Record<string, PackageManifest> = {};
    for (const pkg of Object.values(currentInputs().packages)) byName[pkg.name] = pkg;
    expect(computePublishOrder(byName)).toEqual([...EXPECTED_ORDER]);
  });

  it('detects cyclic or unresolved internal dependencies', () => {
    const cyclic: Record<string, PackageManifest> = {
      '@doct-velora/a': { name: '@doct-velora/a', dependencies: { '@doct-velora/b': DERIVED_VERSION } },
      '@doct-velora/b': { name: '@doct-velora/b', dependencies: { '@doct-velora/a': DERIVED_VERSION } },
    };
    expect(() => computePublishOrder(cyclic)).toThrow(/Cyclic or unresolved/);
  });

  it('accepts the current privacy, version, publishConfig and lockfile matrix for the derived beta version', () => {
    expect(DERIVED_VERSION).toMatch(/^\d+\.\d+\.\d+-beta\.\d+$/);
    expect(checkManifests(currentInputs())).toEqual([]);
    expect(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')).toContain(`## [${DERIVED_VERSION}]`);
    const approval = JSON.parse(readFileSync(join(ROOT, 'docs/guide/release-approval.json'), 'utf8')) as {
      releaseVersion?: string;
      tag?: string;
      approvalVersion?: number;
      releaseTier?: string;
    };
    expect(approval.approvalVersion).toBe(1);
    expect(approval.releaseTier).toBe('beta');
    // The tracked approval record may legitimately lag the manifest between a
    // version bump and the Release Beta approval step; it must still be a
    // self-consistent beta binding, and the release workflow regenerates it.
    expect(approval.releaseVersion).toMatch(/^\d+\.\d+\.\d+-beta\.\d+$/);
    expect(approval.tag).toBe(`v${approval.releaseVersion}`);
    const lock = readFileSync(join(ROOT, 'bun.lock'), 'utf8');
    expect(checkLockfile(lock, DERIVED_VERSION)).toEqual([]);
    expect(lock).not.toContain('"0.0.1-beta.3"');
  });

  it('rejects private framework packages, version drift, unpinned deps and unlocked examples', () => {
    const base = currentInputs();
    const nextVersion = `${DERIVED_VERSION}-review`;

    const privateCore: ManifestInputs = structuredClone(base);
    privateCore.packages['core']!.private = true;
    expect(checkManifests(privateCore).join('\n')).toContain('must not be private');

    const wrongVersion: ManifestInputs = structuredClone(base);
    wrongVersion.packages['cli']!.version = nextVersion;
    expect(checkManifests(wrongVersion).join('\n')).toContain(`version ${nextVersion} != ${DERIVED_VERSION}`);

    const badPublishConfig: ManifestInputs = structuredClone(base);
    badPublishConfig.packages['core']!.publishConfig!.tag = 'latest';
    expect(checkManifests(badPublishConfig).join('\n')).toContain('publishConfig.tag must be "beta"');

    const versionRange: ManifestInputs = structuredClone(base);
    versionRange.packages['cli']!.dependencies!['@doct-velora/core'] = `^${DERIVED_VERSION}`;
    expect(checkManifests(versionRange).join('\n')).toContain(`must be pinned to ${DERIVED_VERSION}`);

    const unlockedExample: ManifestInputs = structuredClone(base);
    delete unlockedExample.examples['sample-app']!.private;
    expect(checkManifests(unlockedExample).join('\n')).toContain('must remain private: true');

    const unlockedRoot: ManifestInputs = structuredClone(base);
    delete unlockedRoot.root.private;
    expect(checkManifests(unlockedRoot).join('\n')).toContain('root doct-velora must remain private: true');

    const wrongTag: ManifestInputs = { ...base, tagRef: 'refs/tags/v0.0.1' };
    expect(checkManifests(wrongTag).join('\n')).toContain('does not match package version');

    const matchingTag: ManifestInputs = { ...base, tagRef: `refs/tags/v${DERIVED_VERSION}` };
    expect(checkManifests(matchingTag)).toEqual([]);
  });

  it('checks bun.lock workspace versions and internal pins against the derived version', () => {
    const lock = readFileSync(join(ROOT, 'bun.lock'), 'utf8');
    expect(checkLockfile(lock, DERIVED_VERSION)).toEqual([]);
    expect(checkLockfile(lock.replace('"version": "' + DERIVED_VERSION + '"', '"version": "0.0.0"'), DERIVED_VERSION).join('\n'))
      .toContain('bun.lock workspace version 0.0.0 !=');
    expect(checkLockfile(lock.replace('"@doct-velora/core": "' + DERIVED_VERSION + '"', '"@doct-velora/core": "^0.0.0"'), DERIVED_VERSION).join('\n'))
      .toContain('bun.lock internal pin @doct-velora/core');
    expect(checkLockfile('', DERIVED_VERSION).join('\n')).toContain('bun.lock has no workspace version entries');
  });

  it('derives the expected version from root package.json and validates all pins and tags against it', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'velora-root-version-'));
    try {
      const nextVersion = `${DERIVED_VERSION}-derived`;
      writeFileSync(join(tempRoot, 'package.json'), JSON.stringify({ name: 'doct-velora', version: nextVersion, private: true }));
      expect(deriveExpectedVersion(tempRoot)).toBe(nextVersion);

      const base = currentInputs();
      const failures = checkManifests({ ...base, expectedVersion: nextVersion, tagRef: `refs/tags/v${nextVersion}` });
      expect(failures.join('\n')).toContain(`root version ${DERIVED_VERSION} != ${nextVersion}`);
      expect(failures.join('\n')).toContain(`core version ${DERIVED_VERSION} != ${nextVersion}`);
      expect(failures.join('\n')).toContain(`must be pinned to ${nextVersion}`);
      expect(failures.some((f) => f.includes('does not match package version'))).toBe(false);

      const staleTag = checkManifests({ ...base, expectedVersion: nextVersion, tagRef: `refs/tags/v${DERIVED_VERSION}` });
      expect(staleTag.join('\n')).toContain(`does not match package version v${nextVersion}`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('reports the pre-existing old tag commit mismatch without moving the tag', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'velora-tag-commit-'));
    try {
      await git(repo, ['init', '-q']);
      await git(repo, ['config', 'user.name', 'Velora Test']);
      await git(repo, ['config', 'user.email', 'test@velora.invalid']);
      await git(repo, ['config', 'commit.gpgSign', 'false']);

      writeFileSync(join(repo, 'file.txt'), 'first commit\n');
      await git(repo, ['add', 'file.txt']);
      await git(repo, ['commit', '-q', '-m', 'first']);
      const firstCommit = await git(repo, ['rev-parse', 'HEAD']);
      const oldTag = `v${DERIVED_VERSION}`;
      await git(repo, ['tag', oldTag]);

      writeFileSync(join(repo, 'file.txt'), 'second commit\n');
      await git(repo, ['add', 'file.txt']);
      await git(repo, ['commit', '-q', '-m', 'second']);
      expect(await git(repo, ['rev-parse', 'HEAD'])).not.toBe(firstCommit);

      const failures = await checkGitTagCommit(repo, oldTag);
      expect(failures.join('\n')).toMatch(/!= HEAD/);
      expect(await git(repo, ['rev-parse', `refs/tags/${oldTag}`])).toBe(firstCommit);
      expect((await checkGitTagCommit(repo, `v${DERIVED_VERSION}-not-created`)).join('\n'))
        .toContain('does not exist locally');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('validates the tag-push publish workflow and rejects Node/unsafe tags/tokens/order drift', () => {
    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE)).toEqual([]);
    expect(checkWorkflow(PUBLISH_WORKFLOW_SOURCE)).toEqual([]);

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('uses: oven-sh/setup-bun@v2', 'uses: actions/' + 'setup-node@v4')).join('\n'))
      .toContain('forbidden Node setup action');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace("      - 'v*beta*'", "      - 'v*'")).join('\n'))
      .toContain('unsafe non-beta tag trigger');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('name: npm-beta', 'name: other')).join('\n'))
      .toContain('job environment must be "npm-beta"');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('  push:\n', '  workflow_dispatch:\n  push:\n')).join('\n'))
      .toContain('must not expose workflow_dispatch');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace(`group: ${CONCURRENCY_GROUP}`, 'group: other')).join('\n'))
      .toContain(`concurrency.group must be "${CONCURRENCY_GROUP}"`);

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('--tag beta', '--tag latest')).join('\n'))
      .toContain('must include --tag beta');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('run: bun run typecheck', 'run: nod' + 'e ./scripts/typecheck.js')).join('\n'))
      .toContain('forbidden Node/npm binary');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('--offline --dry-run', '--dry-run')).join('\n'))
      .toContain('dry-run step must include --offline');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('NPM_CONFIG_TOKEN: dry-run-validation-placeholder', 'NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}')).join('\n'))
      .toContain('dry-run step must use a placeholder token');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace(`run: ${PACK_DRYRUN_COMMAND}`, 'run: echo skipped')).join('\n'))
      .toContain('expected exactly 1 packaging dry-run step');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('--out /tmp/velora-pack.json', '--out /tmp/other.json')).join('\n'))
      .toContain('packaging step must run');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace(
      `run: bun run ${RESUMABLE_PUBLISHER} --tag-ref "$GITHUB_REF"`,
      'run: bun publish --no-env-file --filter "@doct-velora/*" --tag beta --access public',
    )).join('\n')).toContain('must never call a direct all-at-once bun publish');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace('NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}', 'NPM_CONFIG_TOKEN: dry-run-validation-placeholder')).join('\n'))
      .toContain('real publish step must use secrets.NPM_TOKEN');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replaceAll('--tag-ref', '--tagx')).join('\n'))
      .toContain('real publish step must pass an explicit --tag-ref');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace(
      `        run: bun run scripts/verify-release-readiness.ts --tag-ref "$GITHUB_REF"\n`,
      '',
    )).join('\n')).toContain('expected exactly 1 release readiness gate step');

    expect(checkPublishWorkflow(PUBLISH_WORKFLOW_SOURCE.replace(
      "      - name: Verify release readiness (checklist evidence, explicit approval, tag/version/HEAD)\n        run: bun run scripts/verify-release-readiness.ts --tag-ref \"$GITHUB_REF\"\n",
      "      - name: Verify release readiness (checklist evidence, explicit approval, tag/version/HEAD)\n        if: always()\n        run: bun run scripts/verify-release-readiness.ts --tag-ref \"$GITHUB_REF\"\n",
    )).join('\n')).toContain('release readiness gate must not run on always()');

    const lines = PUBLISH_WORKFLOW_SOURCE.split('\n');
    const dryStart = lines.findIndex((line) => line.includes('Publish dry-run (all packages'));
    const realStart = lines.findIndex((line) => line.includes('Publish beta packages (resumable'));
    const packStart = lines.findIndex((line) => line.includes('Packaging dry-run and consumer smoke'));
    const swapped = [
      ...lines.slice(0, packStart),
      ...lines.slice(dryStart, realStart),
      ...lines.slice(packStart, dryStart),
      ...lines.slice(realStart),
    ];
    expect(checkPublishWorkflow(swapped.join('\n')).join('\n'))
      .toContain('packaging dry-run must precede the offline Bun dry-run');
  });

  it('validates the Release Beta workflow guardrails, dry-run isolation and fail-closed order', () => {
    expect(checkReleaseWorkflow(RELEASE_WORKFLOW_SOURCE)).toEqual([]);

    const mutated = (from: string, to: string, replaceAll = false): string[] => {
      const source = replaceAll ? RELEASE_WORKFLOW_SOURCE.replaceAll(from, to) : RELEASE_WORKFLOW_SOURCE.replace(from, to);
      expect(source).not.toBe(RELEASE_WORKFLOW_SOURCE);
      return checkReleaseWorkflow(source);
    };

    expect(mutated('        default: false', '        default: true').join('\n'))
      .toContain('dry_run input must default to false');
    expect(mutated('        type: boolean', '        type: string').join('\n'))
      .toContain('dry_run input must be boolean');
    expect(mutated('on:\n  workflow_dispatch:', 'on:\n  push:').join('\n'))
      .toContain('must not trigger on push');
    expect(mutated('on:\n  workflow_dispatch:', 'on:\n  workflow_dispatch:\n  push:').join('\n'))
      .toContain('must not trigger on push');
    expect(mutated('if: ${{ inputs.dry_run }}', 'if: ${{ !inputs.dry_run }}').join('\n'))
      .toContain('dry-run job must run only when inputs.dry_run is true');
    expect(mutated('if: ${{ !inputs.dry_run }}', 'if: ${{ inputs.dry_run }}').join('\n'))
      .toContain('release job must run only when inputs.dry_run is false');
    expect(mutated(`group: ${CONCURRENCY_GROUP}`, 'group: other').join('\n'))
      .toContain(`concurrency.group must be "${CONCURRENCY_GROUP}"`);
    expect(mutated('      contents: write\n      actions: read', '      contents: read\n      actions: read').join('\n'))
      .toContain('release job permissions.contents must be "write"');
    expect(mutated('      contents: write\n      actions: read', '      contents: write\n      actions: read\n      issues: write').join('\n'))
      .toContain('release job permissions must be minimal');
    expect(mutated('    if: ${{ inputs.dry_run }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 25\n    permissions:', '    if: ${{ inputs.dry_run }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 25\n    environment:\n      name: npm-beta\n    permissions:').join('\n'))
      .toContain('dry-run job must not use the npm-beta environment');
    expect(mutated('      - name: Dry-run summary', '      - name: Publish (bad)\n        run: bun run scripts/publish-beta.ts\n\n      - name: Dry-run summary').join('\n'))
      .toContain('release dry-run job must not run scripts/publish-beta.ts');
    expect(mutated('continue-on-error: true', 'continue-on-error: false').join('\n'))
      .toContain('release dry-run policy preview must be informational');
    expect(mutated('scripts/prepare-release.ts --apply --dry-run', 'scripts/prepare-release.ts --apply').join('\n'))
      .toContain('release dry-run job prepare-release step must include --dry-run');
    expect(mutated('scripts/prepare-release.ts --apply\n', 'scripts/prepare-release.ts --apply --dry-run\n').join('\n'))
      .toContain('release job prepare-release step must not be a dry-run');
    expect(mutated('bun run scripts/commit-release.ts', 'bun run scripts/commit-release.ts --dry-run').join('\n'))
      .toContain('commit-release step must not be a dry-run');
    expect(mutated('--tag-ref "refs/tags/${{ steps.plan.outputs.tag }}"', '--tagx "refs/tags/${{ steps.plan.outputs.tag }}"', true).join('\n'))
      .toContain('publish step must pass --tag-ref');
    expect(mutated('NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}', 'NPM_CONFIG_TOKEN: dry-run-validation-placeholder').join('\n'))
      .toContain('real publish step must use secrets.NPM_TOKEN');
    expect(mutated('        run: bun run scripts/publish-beta.ts --tag-ref "refs/tags/${{ steps.plan.outputs.tag }}"\n', '        run: bun publish --no-env-file --tag beta --access public\n').join('\n'))
      .toContain('release job must not call a direct real bun publish');
    expect(mutated('      - name: Create GitHub Pre-release with generated release notes (only after npm verification)\n', '      - name: Create GitHub Pre-release with generated release notes (only after npm verification)\n        if: always()\n').join('\n'))
      .toContain('GitHub Release must only be created on success');
    expect(mutated('run: bun run lint', 'run: echo skipped', true).join('\n'))
      .toContain('must run lint exactly once');
    expect(mutated(
      'run: bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public',
      'run: bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag latest --access public',
    ).join('\n'))
      .toContain('dry-run step must include --tag beta');
    expect(mutated('          if [ "${GITHUB_REF_NAME}" != "main" ]; then', '          if [ "${GITHUB_REF_NAME}" = "nope" ]; then').join('\n'))
      .toContain('refuse to release from a branch other than main');
    expect(mutated('          GITHUB_TOKEN: ${{ github.token }}\n', '', true).join('\n'))
      .toContain('record-release-approval step must receive GITHUB_TOKEN');
    expect(mutated('      - name: Record release approval from GitHub Environment npm-beta', '      - name: Record release approval from GitHub Environment npm-beta\n        if: always()').join('\n'))
      .toContain('record-release-approval must not run on always()');
    expect(mutated('      - name: Verify release readiness (pre-publish gate, approval bound to version/tag/hash)\n        run: bun run scripts/verify-release-readiness.ts\n', '').join('\n'))
      .toContain('expected exactly 1 pre-commit readiness gate');
    expect(mutated('      - name: Verify release readiness against pushed tag and HEAD\n        run: bun run scripts/verify-release-readiness.ts --tag-ref "refs/tags/${{ steps.plan.outputs.tag }}"\n', '').join('\n'))
      .toContain('expected exactly 1 tag-bound readiness gate');
    expect(mutated('run: bun run scripts/verify-post-publish.ts', 'run: echo skipped').join('\n'))
      .toContain('expected exactly 1 verify-post-publish step');
    expect(mutated('run: bun run scripts/create-github-release.ts', 'run: echo skipped').join('\n'))
      .toContain('expected exactly 1 create-github-release step');
    expect(mutated('run: bun run scripts/record-release-approval.ts', 'run: echo skipped').join('\n'))
      .toContain('expected exactly 1 record-release-approval step');
    expect(mutated('actions: read', 'actions: write').join('\n'))
      .toContain('release job permissions.actions must be "read"');
  });

  it('enforces Bun-only, tag-immutability and dist-tag guardrails on automation scripts', () => {
    expect(checkPublisherScript(PUBLISHER_SOURCE)).toEqual([]);
    expect(checkPublisherScript(
      `${PUBLISHER_SOURCE}\n ${'nod'}e publish\n`,
    ).join('\n')).toContain('must not invoke a Node/npm binary');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replace('https://registry.npmjs.org', 'https://example.invalid'),
    ).join('\n')).toContain('must query the public npm registry');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('fail-closed', 'continue-anyway'),
    ).join('\n')).toContain('must fail closed');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replace("'@doct-velora/renderer-react'", "'@doct-velora/cli'"),
    ).join('\n')).toContain('exact dependency order');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('NPM_CONFIG_TOKEN', 'OTHER_TOKEN'),
    ).join('\n')).toContain('NPM_CONFIG_TOKEN');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replace('const gate = await deps.gate();', 'const gate = { pass: true };'),
    ).join('\n')).toContain('must fail closed on the release readiness gate');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replace('requireTagRef: true', 'requireTagRef: false'),
    ).join('\n')).toContain('publisher guard must use the shared readiness verifier');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('--tag-ref', '--tagx'),
    ).join('\n')).toContain('publisher must include --tag-ref');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('RELEASE_TAG_REF', 'OTHER_REF'),
    ).join('\n')).toContain('publisher must include RELEASE_TAG_REF');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('checkRegistryDistTags', 'skipDistTags'),
    ).join('\n')).toContain('publisher must include checkRegistryDistTags');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('dist-tag guard failed', 'continue-anyway'),
    ).join('\n')).toContain('publisher must include dist-tag guard failed');
    expect(checkPublisherScript(
      PUBLISHER_SOURCE.replaceAll('expectedLatest', 'latestIgnored'),
    ).join('\n')).toContain('publisher must include expectedLatest');
  });

  it('enforces fail-closed guardrails on the shared readiness gate script', () => {
    expect(checkReadinessScript(READINESS_SOURCE)).toEqual([]);
    expect(checkReadinessScript(READINESS_SOURCE.replace('approved !== true', 'approved === true')).join('\n'))
      .toContain('must include approved !== true');
    expect(checkReadinessScript(READINESS_SOURCE.replaceAll('computeChecklistHash', 'skipChecklistHash')).join('\n'))
      .toContain('must include computeChecklistHash');
    expect(checkReadinessScript(READINESS_SOURCE.replaceAll('POST_PUBLISH_EVIDENCE_ROWS', 'IGNORED_ROWS')).join('\n'))
      .toContain('must include POST_PUBLISH_EVIDENCE_ROWS');
    expect(checkReadinessScript(READINESS_SOURCE.replaceAll('checkPostPublishAudit', 'skipPostPublishAudit')).join('\n'))
      .toContain('must include checkPostPublishAudit');
    expect(checkReadinessScript(READINESS_SOURCE.replace('JSON.stringify({ items, evidence })', 'JSON.stringify(parsed)')).join('\n'))
      .toContain('hash must cover gating content only');
    expect(checkReadinessScript(READINESS_SOURCE.replaceAll('POST_PUBLISH_SECTION', 'UNUSED_SECTION')).join('\n'))
      .toContain('must parse pre-publish evidence and post-publish audit sections separately');
    expect(checkReadinessScript(READINESS_SOURCE.replace("'docs/guide/release-approval.json'", "'/tmp/other.json'")).join('\n'))
      .toContain('must bind to the canonical guide and approval record paths');
    expect(checkReadinessScript(READINESS_SOURCE.replaceAll('policyOnly', 'previewOnly')).join('\n'))
      .toContain('must include policyOnly');
  });

  it('enforces release automation script guardrails', () => {
    expect(checkReleaseAutomationScripts(AUTOMATION_SOURCES)).toEqual([]);
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/prepare-release.ts': `${AUTOMATION_SOURCES['scripts/prepare-release.ts']}\n  git push origin main\n`,
    }).join('\n')).toContain('release preparation must not perform git push');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/commit-release.ts': AUTOMATION_SOURCES['scripts/commit-release.ts'].replace("['tag', options.tag]", "['tag', '-f', options.tag]"),
    }).join('\n')).toContain('commit/tag helper must create the tag without -f/--force');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/commit-release.ts': AUTOMATION_SOURCES['scripts/commit-release.ts'].replaceAll('refusing to move existing tag', 'moving existing tag'),
    }).join('\n')).toContain('refusing to move existing tag');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/record-release-approval.ts': AUTOMATION_SOURCES['scripts/record-release-approval.ts'].replaceAll('GITHUB_ACTIONS', 'CI_FLAG'),
    }).join('\n')).toContain('must include GITHUB_ACTIONS');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/create-github-release.ts': AUTOMATION_SOURCES['scripts/create-github-release.ts'].replaceAll('generate-notes', 'notes'),
    }).join('\n')).toContain('must include generate-notes');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/create-github-release.ts': AUTOMATION_SOURCES['scripts/create-github-release.ts'].replace(
        "make_latest: isBeta ? 'false' : 'true'",
        "make_latest: 'true'",
      ),
    }).join('\n')).toContain('make_latest false for beta prereleases');
    expect(checkReleaseAutomationScripts({
      ...AUTOMATION_SOURCES,
      'scripts/release-version.ts': AUTOMATION_SOURCES['scripts/release-version.ts'].replaceAll('stableAtMaxBase', 'stableIgnored'),
    }).join('\n')).toContain('distinguish a stable base from beta increments');
  });

  it('parses dry-run output strictly and rejects skips or wrong order', () => {
    const sample = [
      'bun publish v1.5.0 (9749a871a)',
      '',
      '@doct-velora/core',
      'Tag: beta',
      'Access: public',
      '',
      ` + @doct-velora/core@${DERIVED_VERSION} (dry-run)`,
      '@doct-velora/renderer-react',
      'Tag: beta',
      'Access: public',
      '',
      ` + @doct-velora/renderer-react@${DERIVED_VERSION} (dry-run)`,
      '@doct-velora/transport-elysia',
      'Tag: beta',
      'Access: public',
      '',
      ` + @doct-velora/transport-elysia@${DERIVED_VERSION} (dry-run)`,
      '@doct-velora/cli',
      'Tag: beta',
      'Access: public',
      '',
      ` + @doct-velora/cli@${DERIVED_VERSION} (dry-run)`,
    ].join('\n');
    expect(checkDryRunOutput(sample, '', EXPECTED_ORDER, DERIVED_VERSION)).toEqual([]);
    expect(checkDryRunOutput(sample.replace('Tag: beta', 'Tag: latest'), '', EXPECTED_ORDER, DERIVED_VERSION).join('\n'))
      .toContain('"Tag: beta" lines');
    expect(checkDryRunOutput(`skipped @doct-velora/core: private\n${sample}`, '', EXPECTED_ORDER, DERIVED_VERSION).join('\n'))
      .toContain('skipped a package');
    expect(checkDryRunOutput(sample, 'error: missing authentication', EXPECTED_ORDER, DERIVED_VERSION).join('\n'))
      .toContain('wrote to stderr');
  });

  it('runs an offline Bun dry-run in dependency order without publishing', async () => {
    const fake = createFakeBunDryRun();
    try {
      const result = await withFakeBunExecPath(fake.executable, () => runOfflineDryRun(ROOT));
      const invocation = fake.invocation();
      expect(invocation.cwd).toBe(ROOT);
      expect(invocation.token).toBe(DRY_RUN_PLACEHOLDER_TOKEN);
      expect(invocation.args).toEqual([...EXPECTED_DRY_RUN_ARGS]);
      expect(result.exitCode).toBe(0);
      expect(result.stderr).toBe('');
      expect(checkDryRunOutput(result.stdout, result.stderr, EXPECTED_ORDER, DERIVED_VERSION)).toEqual([]);
    } finally {
      fake.cleanup();
    }
  });

  it('accepts already-on-registry skips during resume while still validating version and order', () => {
    const skippedAll = EXPECTED_ORDER.map((name) => `skipped ${name}@${DERIVED_VERSION}: already on the registry`).join('\n');
    expect(checkDryRunOutput(skippedAll, '', EXPECTED_ORDER, DERIVED_VERSION, { allowExisting: true })).toEqual([]);
    expect(checkDryRunOutput(skippedAll, '', EXPECTED_ORDER, DERIVED_VERSION).join('\n'))
      .toContain('skipped a package');

    // Mixed state: core already on registry, the other three still publish.
    const mixed = [
      `skipped ${EXPECTED_ORDER[0]}@${DERIVED_VERSION}: already on the registry`,
      ...EXPECTED_ORDER.slice(1).flatMap((name) => [
        name,
        'Tag: beta',
        'Access: public',
        '',
        ` + ${name}@${DERIVED_VERSION} (dry-run)`,
      ]),
    ].join('\n');
    expect(checkDryRunOutput(mixed, '', EXPECTED_ORDER, DERIVED_VERSION, { allowExisting: true })).toEqual([]);

    const wrongVersion = `skipped ${EXPECTED_ORDER[0]}@9.9.9-beta.1: already on the registry`;
    expect(checkDryRunOutput(wrongVersion, '', EXPECTED_ORDER, DERIVED_VERSION, { allowExisting: true }).join('\n'))
      .toContain('version for');
    const privateSkip = `skipped ${EXPECTED_ORDER[0]}: private`;
    expect(checkDryRunOutput(privateSkip, '', EXPECTED_ORDER, DERIVED_VERSION, { allowExisting: true }).join('\n'))
      .toContain('skipped a package');
  });
});
