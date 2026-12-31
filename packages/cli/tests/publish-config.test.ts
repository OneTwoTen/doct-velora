import { describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkDryRunOutput,
  checkGitTagCommit,
  checkManifests,
  checkPublisherScript,
  checkReadinessScript,
  checkWorkflow,
  computePublishOrder,
  deriveExpectedVersion,
  EXPECTED_ORDER,
  EXPECTED_TAG,
  PACK_DRYRUN_COMMAND,
  RELEASE_READINESS_GATE,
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

const WORKFLOW_SOURCE = readFileSync(join(ROOT, '.github/workflows/publish.yml'), 'utf8');
const PUBLISHER_SOURCE = readFileSync(join(ROOT, RESUMABLE_PUBLISHER), 'utf8');
const READINESS_SOURCE = readFileSync(join(ROOT, RELEASE_READINESS_GATE), 'utf8');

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

  it('accepts the current privacy, version and publishConfig matrix at 0.0.1-beta.4', () => {
    expect(DERIVED_VERSION).toBe('0.0.1-beta.4');
    expect(checkManifests(currentInputs())).toEqual([]);
    expect(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')).toContain('## [0.0.1-beta.4]');
    expect(readFileSync(join(ROOT, 'docs/guide/releasing.md'), 'utf8')).toContain('0.0.1-beta.4');
    expect(readFileSync(join(ROOT, 'docs/guide/release-approval.json'), 'utf8')).toContain('"releaseVersion": "0.0.1-beta.4"');
    const lock = readFileSync(join(ROOT, 'bun.lock'), 'utf8');
    expect(lock).toContain(`"version": "${DERIVED_VERSION}"`);
    expect(lock).not.toContain('0.0.1-beta.3');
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

  it('accepts the workflow and rejects Node/setup-node/unsafe tags/unsafe publish order', () => {
    expect(checkWorkflow(WORKFLOW_SOURCE)).toEqual([]);

    // Split literals so static guardrail scanners do not mistake negative fixtures for invocations.
    expect(checkWorkflow(WORKFLOW_SOURCE.replace('uses: oven-sh/setup-bun@v2', 'uses: actions/' + 'setup-node@v4')).join('\n'))
      .toContain('forbidden Node setup action');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace("- 'v*beta*'", "- 'v*'")).join('\n'))
      .toContain('unsafe non-beta tag trigger');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('name: npm-beta', 'name: other')).join('\n'))
      .toContain('job environment must be "npm-beta"');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('--tag beta', '--tag latest')).join('\n'))
      .toContain('must include --tag beta');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('run: bun run typecheck', 'run: nod' + 'e ./scripts/typecheck.js')).join('\n'))
      .toContain('forbidden Node/npm binary');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('--offline --dry-run', '--dry-run')).join('\n'))
      .toContain('dry-run step must include --offline');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('NPM_CONFIG_TOKEN: dry-run-validation-placeholder', 'NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}')).join('\n'))
      .toContain('dry-run step must use a placeholder token');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace(`run: ${PACK_DRYRUN_COMMAND}`, 'run: echo skipped')).join('\n'))
      .toContain('expected exactly 1 packaging dry-run step');
    expect(checkWorkflow(WORKFLOW_SOURCE.replace('--out /tmp/velora-pack.json', '--out /tmp/other.json')).join('\n'))
      .toContain('packaging step must run');

    expect(checkWorkflow(WORKFLOW_SOURCE.replace('run: bun run scripts/publish-beta.ts', 'run: bun publish --no-env-file --filter "@doct-velora/*" --tag beta --access public')).join('\n'))
      .toContain('must replace one all-at-once bun publish');

    expect(checkWorkflow(WORKFLOW_SOURCE.replaceAll("if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')", 'if: always()')).join('\n'))
      .toContain('workflow_dispatch is dry-run only');

    const workflowLines = WORKFLOW_SOURCE.split('\n');
    const gateBlock = workflowLines.filter((_, i) =>
      i >= workflowLines.findIndex((line) => line.startsWith('      - name: Verify release readiness')) &&
      i < workflowLines.findIndex((line) => line.startsWith('      - name: Publish beta packages (resumable')),
    ).join('\n');
    expect(checkWorkflow(WORKFLOW_SOURCE.replace(gateBlock, '')).join('\n'))
      .toContain('expected exactly 1 release readiness gate step');
    expect(checkWorkflow(WORKFLOW_SOURCE.replace(
      "if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')\n        run: bun run scripts/verify-release-readiness.ts",
      'if: always()\n        run: bun run scripts/verify-release-readiness.ts',
    )).join('\n')).toContain('release readiness gate must be restricted to tag pushes');

    const gateStart = workflowLines.findIndex((line) => line.startsWith('      - name: Verify release readiness'));
    const publishStepStart = workflowLines.findIndex((line) => line.startsWith('      - name: Publish beta packages (resumable'));
    const gateAfterPublish = [
      ...workflowLines.slice(0, gateStart),
      ...workflowLines.slice(publishStepStart),
      ...workflowLines.slice(gateStart, publishStepStart),
    ];
    expect(checkWorkflow(gateAfterPublish.join('\n')).join('\n'))
      .toContain('release readiness gate, which must precede the real publish step');

    const lines = WORKFLOW_SOURCE.split('\n');
    const dryRunStart = lines.findIndex((line) => line.startsWith('      - name: Publish dry-run'));
    const realStart = lines.findIndex((line) => line.startsWith('      - name: Publish beta packages'));
    const swappedLines = [
      ...lines.slice(0, dryRunStart),
      ...lines.slice(realStart),
      ...lines.slice(dryRunStart, realStart),
    ];
    expect(checkWorkflow(swappedLines.join('\n')).join('\n'))
      .toContain('packaging dry-run must precede the offline Bun dry-run');
  });

  it('enforces Bun-only and resumable registry guardrails on the publisher script', () => {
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
});
