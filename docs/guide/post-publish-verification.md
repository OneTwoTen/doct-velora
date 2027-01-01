# Post-Publish Verification for Beta Releases (`@doct-velora/*`)

> **Scope**: repository-local release engineering only. This document specifies the
> P1 post-publish verification added by `scripts/verify-post-publish.ts`, its exact
> checks and contract, the dist-tag guard in `scripts/publish-beta.ts`, and the
> boundary between **pre-publish approval gates** and **post-publish audit**. No
> npm publish, tag creation/move, GitHub Environment change, checklist status
> change, or policy disposition outside this repository is asserted.

## 1. Policy disposition (repository scope)

- **Pre-publish gate is unchanged and fail-closed.** `docs/guide/releasing.md`
  (`scripts/verify-release-readiness.ts` + `docs/guide/release-approval.json`)
  remains the sole authorization path: 6 canonical pre-publish checklist items,
  8 canonical pre-publish evidence rows, and an explicit versioned approval bound
  to the gating SHA-256, release version, tier and intended tag. In the automated
  `Release Beta` flow, `scripts/record-release-approval.ts` writes that record
  only after verifying a real `approved` review for Environment `npm-beta` in the
  **current** workflow run via the GitHub approvals API. On tag pushes, the direct
  publisher and the post-commit gate of `Release Beta`, tag/version/HEAD
  consistency remains mandatory (`--tag-ref` > `RELEASE_TAG_REF` > `GITHUB_REF`;
  branch refs fail closed).
- **Post-publish verification is audit-only and non-gating for approval.**
  `scripts/verify-post-publish.ts` runs **only after** `scripts/publish-beta.ts`
  succeeds (in `Release Beta` job `release`, in `publish.yml` on beta tag push, or
  via direct invocation). It cannot satisfy, bypass, or relax any pre-publish item
  or evidence row, never sets `approved: true`, never writes registry state, tags,
  GitHub Releases, or GitHub Environment settings, and does not change
  `checklistSha256`.
- **Fail-closed outcome.** If registry metadata, `beta`/`latest` dist-tags,
  tarball integrity/content, or the CLI smoke fails, the verifier returns exit
  `1` and the publish step/job reports the redacted failure so maintainers can
  audit or repair the artifact.

## 2. Architecture & exact flow

Run after the four packages resolve in exact dependency order
(`@doct-velora/core` → `@doct-velora/renderer-react` →
`@doct-velora/transport-elysia` → `@doct-velora/cli`):

1. **Pre/post dist-tag snapshot in `scripts/publish-beta.ts`**:
   - Before publishing, `GET https://registry.npmjs.org/<name-url-encoded>` for
     all four packages records `dist-tags.latest` and `dist-tags.beta`; any
     non-200/404 response or invalid packument fails closed before any publish.
   - Exact version check per package: `GET /<name-url-encoded>/<version>` →
     `200` = `skip`, `404` = `bun publish --no-env-file --filter <name> --tag beta
     --access public` only for that package, any other HTTP status or network
     error = fail closed immediately.
   - After all four packages resolve, re-read packuments and require
     `dist-tags.beta === <version>`, `dist-tags.latest` **unchanged** from the
     pre-publish snapshot, and `dist-tags.latest !== <version>`. Bun `1.5.0`
     adds `latest` alongside `beta` on a package's first publish
     ([Bun docs](https://bun.com/docs/pm/cli/publish)); our automation never
     modifies `latest` and guards that a new beta never becomes `latest`.
     Because npm packuments can serve a stale `dist-tags.beta` for minutes right
     after publish, the `beta` check retries with bounded backoff
     (`DEFAULT_DIST_TAG_RETRY_POLICY`: 24 attempts, 2 s → 10 s, max 240 s).
     `latest === version` or a published `latest` change fails immediately with
     no retry and no dist-tag rewrite.

2. **Registry metadata + dist-tag verification** for each package in
   `scripts/verify-post-publish.ts`:
   - `GET https://registry.npmjs.org/@scope%2Fname` → assert `name`,
     `dist-tags.beta === <published-version>`,
     `dist-tags.latest !== <published-version>` (and optional pre-publish
     `expectedLatest` snapshot unchanged), and `versions[version]` exists. A
     stale `beta` tag is polled with `tagRetryPolicy`
     (`DEFAULT_TAG_PROPAGATION_RETRY_POLICY`, same 240 s budget); `latest`
     violations fail immediately.
   - `GET https://registry.npmjs.org/@scope%2Fname/<version>` → assert
     `name`, `version`, `dist.tarball` (https, same registry host), and
     `dist.integrity` or `dist.shasum`.
3. **Bounded retry for npm propagation**: `404` (version not yet propagated),
   `429`, `5xx`, and network errors retry with exponential backoff bounded by
   `maxAttempts = 6`, `baseDelayMs = 500`, `maxDelayMs = 4000`,
   `maxElapsedMs = 30000`; `4xx` client/auth errors fail immediately. Every
   outcome is capped by both attempt count and elapsed budget (fail closed).
4. **Tarball fetch & inspection** for all four packages:
   - `GET dist.tarball` with the same bounded retry and an `8 MiB` size cap;
     verify `sha512`/`sha256`/`sha1` integrity (or `shasum`) against the bytes.
   - Decode `tar.gz` in pure Bun (`node:zlib` + 512-byte tar header reader; no
     external archive binary), assert `package/package.json` `name`/`version`,
     `private !== true`, and `publishConfig.tag === 'beta'` when present.
   - For `@doct-velora/cli`: assert `bin.doct-velora` maps to an entry present
     in the tarball with a Bun shebang (`#!/usr/bin/env bun`) and executable
     file mode.
5. **Exact CLI smoke from a clean temp directory** (after all four tarballs pass):
   ```bash
   bun x --bun @doct-velora/cli@<published-version> diagnostics --json
   ```
   (`bunx --bun @doct-velora/cli@<published-version> diagnostics --json` is the
   equivalent invocation). Fresh `mkdtempSync` cwd `<tmp>/consumer` and fresh
   `BUN_INSTALL_CACHE_DIR` under the same temp root; `process.execPath` is used
   so the pinned Bun `1.5.0` binary runs the smoke. Environment sanitization
   removes `NPM_CONFIG_TOKEN`, `NPM_TOKEN`, `NODE_AUTH_TOKEN` (and lowercase
   `npm_config_token`); stdout/stderr are capped (`1 MiB`), the child is killed
   after `60 s`, and the temp root is removed in `finally`. Assert exit `0`,
   JSON `schemaVersion: 1`, `command: 'diagnostics'`, `status: 'pass'`,
   non-empty `entries` and `summary.totalCodes === entries.length`.
6. **GitHub Release creation gate** (`scripts/create-github-release.ts`):
   invoked in `Release Beta` only after publish + `verify-post-publish.ts`. It
   **re-verifies all four packages on npm** and their dist-tags (`beta ===
   version`, `latest !== version` for beta; `latest === version` for stable)
   and requires the tag to point at `HEAD` before calling GitHub's
   generate-notes + create Release endpoint (`prerelease: true`,
   `make_latest: 'false'`, `draft: false`; idempotent if an existing non-draft
   release of the expected kind is present).

All log lines and JSON summary fields pass through `redactSecrets()`, which
removes known token env values, explicit publisher secrets and `npm_*` token
patterns before printing.

## 3. Contract & configuration

| Surface | Contract |
| --- | --- |
| `bun run scripts/verify-post-publish.ts` | Derives version from root `package.json`, runs §2 items 2–5, exit `0` pass / `1` fail closed; JSON summary on stdout, redacted progress on stdout. |
| `bun run scripts/verify-post-publish.ts --dry-run` | Offline planning only (no registry/tarball/smoke calls), `pass: true`, `postPublishAudit: "NOT RUN"`, `publishAttempted: false`, exit `0`. |
| `scripts/publish-beta.ts` | Resumable publisher; injects `verifyPostPublishRelease(version, { expectedLatest })` once all packages resolve, and enforces the pre/post `latest` + `beta` dist-tag guard; failures set `pass: false` and fail closed. Requires a real tag ref (`--tag-ref`) on real publish and runs the readiness gate before any registry query. |
| `.github/workflows/release-beta.yml` | Job `release`: `scripts/publish-beta.ts --tag-ref "refs/tags/<tag>"` with `NPM_CONFIG_TOKEN` from Environment secret `npm-beta` / `NPM_TOKEN`, then `scripts/verify-post-publish.ts`, then `scripts/create-github-release.ts` (`GITHUB_TOKEN`). Job `dry-run` publishes nothing. |
| `.github/workflows/publish.yml` | Tag-push publisher only (`push.tags: ['v*beta*']`, Environment `npm-beta`, concurrency `npm-release`, `contents: read`). No `workflow_dispatch` (manual entry point is `Release Beta`) and no `if:` bypasses: every run is already a tag push, and readiness/publish/post-publish run in order. |
| Exported API | `verifyPostPublishRelease`, `verifyRegistryMetadata`, `verifyPublishedTarball`, `runCleanCliSmoke`, `retryFetch`, `verifyIntegrity`, `parseTarGz`, `redactSecrets`, `cleanSmokeEnv`, `cliSmokeCommand`, `cliSmokeArgv`, `DEFAULT_RETRY_POLICY`. Injectable `fetchImpl`, `sleep`, `now`, `spawnImpl`, `tempRoot`, `retryPolicy`, `registryBase` for deterministic offline tests. |

**Known limits**: public registry + HTTPS tarball host only; registry propagation
beyond the bounded retry window fails closed (rerun after the publish settles);
no provenance assertion (Bun `1.5.0` `bun publish` cannot generate provenance
statements; npm Trusted Publishing/OIDC is not implemented by `bun publish`, so
the workflow uses Environment secret `NPM_TOKEN` → `NPM_CONFIG_TOKEN` only on
the publish step); Bun `1.5.0` may add `latest` alongside `beta` on a package's
first publish (guarded, never rewritten by our automation); the smoke asserts
the schema-v1 diagnostics contract rather than benchmarking CLI latency.

## 4. Current state, evidence status & gate clarification

### Registry state observed (`2027-01-01`)

| Item | Observed fact |
| --- | --- |
| Scope `@doct-velora` | Claimed: all four packages exist publicly; unscoped `doct-velora` is `404`. |
| Published versions | `0.0.0-stage`, `0.0.1-beta.2` and `0.0.1-beta.5` for all four packages; dist-tags `{ "latest": "0.0.1-beta.2", "beta": "0.0.1-beta.5" }` for all four packages. |
| `0.0.1-beta.3` / `0.0.1-beta.4` | Never published to npm, despite existing git tags and GitHub Releases `v0.0.1-beta.1`..`beta.4` (beta.4 Release published `2027-01-01T08:23:44Z` with GitHub-generated notes). Those Releases were created outside the workflow / before npm publish completed; they are misleading artifacts and are not deleted or modified here. |
| Run `53112671348` (`Publish Beta to npm` on `v0.0.1-beta.4`, `2027-01-01T08:23:45Z`) | Failed at "Verify release readiness" after install/validate/typecheck/tests/pack/dry-run succeeded; publish and post-publish skipped. Run `52947502937` on `v0.0.1-beta.3` also failed; `workflow_dispatch` dry-run `53112453638` succeeded under the old dry-run-only dispatch behavior. |
| Run `53137373641` (`Release Beta` on `main`, `2027-01-01T12:18:27Z`) | Bumped to `0.0.1-beta.5`, recorded real Environment approval, committed/tagged `e8b584a`/`v0.0.1-beta.5`, and published all four packages. The publish step then failed in the post-publish dist-tag guard because npm packuments still returned the stale `beta = 0.0.1-beta.2` immediately after publish; `latest` stayed `0.0.1-beta.2`. `verify-post-publish` and GitHub Release steps were skipped. |
| Recovery run `53138538582` (`Release Beta` on `main`, `2027-01-01T12:29:15Z`) | Resumed `0.0.1-beta.5` correctly (tag at `HEAD`, valid approval, Release missing), but failed at `verify-publish-config` because `bun publish --offline --dry-run` printed `skipped ... already on the registry` for all published packages while the validator expected four `+ ... (dry-run)` entries. |
| Recovery of `0.0.1-beta.5` | `bun run scripts/verify-post-publish.ts` against the real published artifacts passed (4 packuments, beta dist-tag, tarballs/integrity, clean-temp `bun x --bun @doct-velora/cli@0.0.1-beta.5 diagnostics --json` exit 0, 17 diagnostics). `scripts/create-github-release.ts` then created GitHub Pre-release `v0.0.1-beta.5` with generated notes (`make_latest: 'false'`, `prerelease: true`). Both historical failed runs stay in Actions history. |
| Root cause (beta.4 history) | Fail-closed gate: `npm-scope-claim` and `trademark-review` unchecked, `publish.yml` remote evidence `NOT RUN`, `npm-beta-environment` `UNVERIFIED`, `approved: false`, `approvedBy: null`, `approvedAt: null`. The `checklistSha256` in `release-approval.json` at `c480660` **matched** the guide (`6d634302b0608702f7ddbca380d2f682b66922097a1fd3fd5f8f8c81bfd28cc5`), so the hash was not the failure. `0.0.1-beta.5` is now published. |

### Bằng chứng lịch sử từ P1 verification (không chạy lại trong đợt audit này)

| Gate / check | Evidence | Status |
| --- | --- | --- |
| Focused offline unit/integration suite | `bun test packages/cli/tests/post-publish-verification.test.ts` — tại P1: 8 pass / 0 fail (redaction, bounded retry, beta dist-tag/version manifest, tarball integrity + identity, CLI shebang/mode, full 4-package flow + exact smoke argv/cwd/env, fail-closed smoke and registry failures, publisher hook and dry-run); đợt audit này bổ sung test `latest` guard (`expectedLatest` drift, `latest === version`, absent/null) | **PASS** (P1) + **PASS** (guard `latest`, xem báo cáo bàn giao) |
| Publisher/workflow guardrails | `checkPublisherScript` + `checkWorkflow` assertions in `post-publish-verification.test.ts`, `publish-beta.test.ts`, `publish-config.test.ts`; `scripts/verify-post-publish.ts --dry-run` | **PASS** (static/config checks) |
| Live read-only registry metadata + beta dist-tag + tarball inspection | `bun run scripts/verify-post-publish.ts` against `https://registry.npmjs.org` for published `0.0.1-beta.2`: all 4 packuments returned `dist-tags.beta = 0.0.1-beta.2` with version manifests + sha512; 3/4 tarballs integrity-verified and decoded; `@doct-velora/cli` failed closed with `bin entry package/src/index.ts requires a Bun shebang and executable mode` (the known beta.2 defect fixed in later PRs) | **PASS** for registry/tarball path; **expected fail-closed** on beta.2 CLI artifact |
| Exact CLI smoke command syntax | `runCleanCliSmoke('0.0.1-beta.2')` ran `bun x --bun @doct-velora/cli@0.0.1-beta.2 diagnostics --json` from a clean temp dir with sanitized env; Bun resolved the versioned package and the broken beta.2 binary exited `1` (no token leakage, temp dir removed) | **PASS** (command resolution); **expected fail** on beta.2 binary |

### `NOT RUN` / external prerequisites (not invented as complete)

| Gate / check | Status | Reason / owner |
| --- | --- | --- |
| Actual npm publish of a new beta | **PASS (0.0.1-beta.5)** | Run `53137373641` published `@doct-velora/core`, `renderer-react`, `transport-elysia`, `cli` at `0.0.1-beta.5`; `dist-tags.beta = 0.0.1-beta.5`, `latest` unchanged at `0.0.1-beta.2`. |
| Passing clean-temp CLI smoke of the current `@doct-velora/cli` binary from a published tarball | **PASS (0.0.1-beta.5)** | `verify-post-publish.ts` against live registry: CLI bin shebang/executable, sha512 tarball integrity, `bun x --bun @doct-velora/cli@0.0.1-beta.5 diagnostics --json` exit 0 (17 diagnostics). |
| Bounded retry against real npm propagation lag | **PASS (reproduced & fixed)** | The beta.5 publish step hit real packument lag (`beta` still `0.0.1-beta.2`); code now polls bounded `dist-tags.beta` in guard and post-publish verification. Unit tests cover stale-then-fresh propagation. |
| `Release Beta` dry-run on remote CI | **PASS** | Run [`53125890018`](https://github.com/OneTwoTen/doct-velora/actions/runs/53125890018) on `main` (`workflow_dispatch`, `dry_run=true`, `ubuntu-latest`) succeeded: prepare/bump preview, `verify-publish-config`, lint, typecheck, full tests, docs build, Bun pack and offline publish dry-run. |
| `Release Beta` release path on remote CI | **PARTIAL / RECOVERED** | Run `53137373641`: approval + commit/tag + npm publish PASS; dist-tag guard failed (propagation) before post-publish/Release. Recovery run `53138538582` failed at the dry-run skip-existing validator; Pre-release created via `create-github-release.ts` after live post-publish verification PASS. Retry fixes are applied for beta.6+. |
| Environment `npm-beta` protection + `NPM_TOKEN` secret | **PASS (configuration)** | Verified via GitHub API `2027-01-01`: `required_reviewers` = `OneTwoTen` (`prevent_self_review: false`), deployment branch policy `main`, Environment secret `NPM_TOKEN` present (name only; value never read). Token publish permission is proven only by the first real publish (fail-closed if invalid). |
| 2FA + trademark/typosquat review | **Owner 2FA confirmation pending; registry/GitHub review completed** | 2FA cannot be verified from repo tooling. Typo-squat check `2027-01-01`: `doctvelora`/`doct_velora`/`doct-velora-core` are 404, only `OneTwoTen/doct-velora` GitHub repo matches; `velora` and `@velora-dex/sdk` are distinct existing packages. Final owner confirmation is the Environment `npm-beta` approval on the first release. |
| `external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation` | **NOT RUN** | Stable-only rows, optional/truthful at beta tier; require staging cluster and pinned live-model credentials respectively. |

### Retry semantics

If a step fails **after** the release commit/tag was pushed, use **Actions →
failed run → Re-run failed jobs** (`GITHUB_RUN_ATTEMPT > 1`): `prepare-release.ts`
resumes the same version (tag absent or at `HEAD` plus valid automated approval
for that version and current run), `publish-beta.ts` skips exact versions already
present on npm (`200`) and continues from the interrupted package, and the tag is
**never moved or deleted**. A **new** Run workflow also resumes the same version
when only some of the four packages were published, **or** when all four are on
npm but the GitHub Release for the tag does not exist yet (checked through the
GitHub Releases API). Only when all four packages are published **and** the
Release already exists does a new Run workflow plan the next beta. If failure
occurs **before** the commit/tag push, no remote state changed and the next run
computes the next beta number. A `200` from the registry check never republishes;
any HTTP status other than `200`/`404` fails closed. On a resume, `bun publish
--offline --dry-run` legitimately prints `skipped <pkg>@<version>: already on the
registry` for packages already published; `verify-publish-config` accepts those
skips only with the exact expected version and order (private/wrong-version skips
still fail). The post-publish dist-tag guard/verification poll stale `beta` tags
for up to 240 s (bounded), so normal registry propagation lag does not fail the
release; `latest` violations still fail immediately.

### Per-feature completeness (ADR-11 / Constitution Principle VIII)

| Pillar | Status & evidence |
| --- | --- |
| **Documentation** | This document (architecture, contract, config, limits, repro commands, gate map, current registry state), `scripts/verify-post-publish.ts` header, `docs/guide/releasing.md` (pre-publish authority). |
| **Tests** | `packages/cli/tests/post-publish-verification.test.ts` (bổ sung guard `latest`; kết quả chạy thực tế ghi trong báo cáo bàn giao); `publish-beta.test.ts` / `publish-config.test.ts` guardrails preserved. |
| **Benchmarks** | `N/A` — release audit with no request/event hot-path change and no performance claim (Principle IV); exact commands, Bun `1.5.0` and statuses recorded above. |
| **Evaluation** | **Pass (implementation, local evidence, remote dry-run & beta.5 publish)**: bounded retry, integrity-checked tarballs and pre/post `latest`+`beta` dist-tag guards catch registry propagation and artifact defects before declaring a release verified; secrets are redacted and Bun-only constraints preserved. Pre-publish approval gates remain untouched. Beta.5 exposed two real operational gaps (packument propagation lag and skip-existing dry-run output) which are now fixed and covered by tests; the original release run stays failed in history and the Pre-release was completed through the verified recovery script. Beta.6+ will exercise the fixed path end-to-end. |

## 5. Reproducible commands

```bash
# Offline planning (no network, no credentials, no publish)
bun run scripts/verify-post-publish.ts --dry-run

# Focused acceptance tests (no network)
bun test packages/cli/tests/post-publish-verification.test.ts

# Guardrail checks
bun test packages/cli/tests/publish-beta.test.ts packages/cli/tests/publish-config.test.ts
bun run scripts/verify-publish-config.ts
bun run scripts/verify-release-readiness.ts --policy-only
git diff --check
```

Cross-reference: canonical gating items and evidence rows live in
[releasing.md](./releasing.md) sections 1–2, 6 and 6.1; do **not** edit those
canonical anchors without letting the next `Release Beta` run regenerate
`docs/guide/release-approval.json`'s `checklistSha256` (the workflow does this
automatically after explicit Environment approval; manual edits to the approval
record are never required for a release).
