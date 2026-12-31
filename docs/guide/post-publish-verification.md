# Post-Publish Verification for Beta Releases (`@doct-velora/*`)

> **Scope**: repository-local release engineering only. This document specifies the
> P1 post-publish verification added by `scripts/verify-post-publish.ts`, its exact
> checks and contract, and the boundary between **pre-publish approval gates** and
> **post-publish audit**. No npm publish, tag creation, GitHub Environment change,
> checklist status change, or policy disposition outside this repository is asserted.

## 1. Policy disposition (repository scope)

- **Pre-publish gate is unchanged and fail-closed.** `docs/guide/releasing.md`
  (and, on PR #23, `scripts/verify-release-readiness.ts` +
  `docs/guide/release-approval.json`) remains the sole authorization path:
  6 canonical pre-publish checklist items, 8 canonical pre-publish evidence rows
  and an explicit versioned approval bound to the gating SHA-256, release version
  and intended beta tag. Tag push remains a post-approval maintainer action;
  tag/version/HEAD consistency remains mandatory on the tag workflow and direct
  publisher.
- **Post-publish verification is audit-only and non-gating for approval.**
  `scripts/verify-post-publish.ts` runs **only after** `scripts/publish-beta.ts`
  succeeds (direct invocation or the tag-push publish workflow). It cannot
  satisfy, bypass, or relax any pre-publish item or evidence row, never sets
  `approved: true`, never writes registry state, tags, GitHub Releases, or
  GitHub Environment settings, and does not change `checklistSha256`.
- **Fail-closed outcome.** If registry metadata, `beta` dist-tag, tarball
  integrity/content, or the CLI smoke fails, the verifier returns exit `1` and
  the publish step/job reports the redacted failure so maintainers can audit or
  repair the artifact (the resumable publisher can still be rerun).

## 2. Architecture & exact flow

Run after the four packages resolve in exact dependency order
(`@doct-velora/core` → `@doct-velora/renderer-react` →
`@doct-velora/transport-elysia` → `@doct-velora/cli`):

1. **Registry metadata + `beta` dist-tag** for each package:
   - `GET https://registry.npmjs.org/<name-url-encoded>` → assert `name`,
     `dist-tags.beta === <published-version>` and `versions[version]` exists.
   - `GET https://registry.npmjs.org/<name-url-encoded>/<version>` → assert
     `name`, `version`, `dist.tarball` (https, same registry host), and
     `dist.integrity` or `dist.shasum`.
2. **Bounded retry for npm propagation**: `404` (version not yet propagated),
   `429`, `5xx`, and network errors retry with exponential backoff bounded by
   `maxAttempts = 6`, `baseDelayMs = 500`, `maxDelayMs = 4000`,
   `maxElapsedMs = 30000`; `4xx` client/auth errors fail immediately. Every
   outcome is capped by both attempt count and elapsed budget (fail closed).
3. **Tarball fetch & inspection** for all four packages:
   - `GET dist.tarball` with the same bounded retry and an `8 MiB` size cap;
     verify `sha512`/`sha256`/`sha1` integrity (or `shasum`) against the bytes.
   - Decode `tar.gz` in pure Bun (`node:zlib` + 512-byte tar header reader; no
     external archive binary), assert `package/package.json` `name`/`version`,
     `private !== true`, and `publishConfig.tag === 'beta'` when present.
   - For `@doct-velora/cli`: assert `bin.doct-velora` maps to an entry present
     in the tarball with a Bun shebang (`#!/usr/bin/env bun`) and executable
     file mode.
4. **Exact CLI smoke from a clean temp directory** (after all four tarballs pass):
   ```bash
   bun x --bun @doct-velora/cli@<published-version> diagnostics --json
   ```
   (`bunx --bun @doct-velora/cli@<published-version> diagnostics --json` is the
   equivalent invocation). Fresh `mkdtempSync` cwd `<tmp>/consumer` and fresh
   `BUN_INSTALL_CACHE_DIR` under the same temp root; `process.execPath` is used
   so the pinned Bun `1.5.0` binary runs the smoke. Environment sanitization
   removes `NPM_CONFIG_TOKEN`, `NPM_TOKEN` and `NODE_AUTH_TOKEN`; stdout/stderr
   are capped (`1 MiB`), the child is killed after `60 s`, and the temp root is
   removed in `finally`. Assert exit `0`, JSON `schemaVersion: 1`,
   `command: 'diagnostics'`, `status: 'pass'`, non-empty `entries` and
   `summary.totalCodes === entries.length`.

All log lines and JSON summary fields pass through `redactSecrets()`, which
removes known token env values, explicit publisher secrets and `npm_*` token
patterns before printing.

## 3. Contract & configuration

| Surface | Contract |
| --- | --- |
| `bun run scripts/verify-post-publish.ts` | Derives version from root `package.json`, runs §2, exit `0` pass / `1` fail closed; JSON summary on stdout, redacted progress on stdout. |
| `bun run scripts/verify-post-publish.ts --dry-run` | Offline planning only (no registry/tarball/smoke calls), `pass: true`, `postPublishAudit: "NOT RUN"`, `publishAttempted: false`, exit `0`. |
| `scripts/publish-beta.ts` | Optional `verifyPostPublish` dep invoked once after all packages resolve; failures set `pass: false` with `postPublish` details and fail closed. Main entry injects `verifyPostPublishRelease` and redacts `NPM_CONFIG_TOKEN` in all output. |
| `.github/workflows/publish.yml` | Post-publish step `bun run scripts/verify-post-publish.ts`, conditioned on `github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')`, placed immediately after the resumable publish step; no secrets passed to it. |
| Exported API | `verifyPostPublishRelease`, `verifyRegistryMetadata`, `verifyPublishedTarball`, `runCleanCliSmoke`, `retryFetch`, `verifyIntegrity`, `parseTarGz`, `redactSecrets`, `cleanSmokeEnv`, `cliSmokeCommand`, `cliSmokeArgv`, `DEFAULT_RETRY_POLICY`. Injectable `fetchImpl`, `sleep`, `now`, `spawnImpl`, `tempRoot`, `retryPolicy`, `registryBase` for deterministic offline tests. |

**Known limits**: public registry + HTTPS tarball host only; registry propagation
beyond the bounded retry window fails closed (rerun after the publish settles);
no provenance assertion (Bun `1.5.0` `bun publish` does not emit provenance);
Bun `1.5.0` may add `latest` alongside `beta` on a package's first publish
(documented in `docs/guide/releasing.md`); the smoke asserts the schema-v1
diagnostics contract rather than benchmarking CLI latency.

## 4. Evidence status & gate clarification

### Evidence-backed (local, reproducible)

| Gate / check | Evidence | Status |
| --- | --- | --- |
| Focused offline unit/integration suite | `bun test packages/cli/tests/post-publish-verification.test.ts` — 8 pass / 0 fail: redaction, bounded retry, beta dist-tag/version manifest, tarball integrity + identity, CLI shebang/mode, full 4-package flow + exact smoke argv/cwd/env, fail-closed smoke and registry failures, publisher hook and dry-run | **PASS** |
| Publisher/workflow guardrails unchanged | `checkPublisherScript` + `checkWorkflow` assertions in `packages/cli/tests/post-publish-verification.test.ts`, `packages/cli/tests/publish-beta.test.ts`, `packages/cli/tests/publish-config.test.ts` (Bun-only, registry 200/404/fail-closed, tag-push conditions, step order); `scripts/verify-post-publish.ts --dry-run` | **PASS** (static/config checks) |
| Live read-only registry metadata + beta dist-tag + tarball inspection | `bun run scripts/verify-post-publish.ts` against `https://registry.npmjs.org` for published `0.0.1-beta.2`: all 4 packuments returned `dist-tags.beta = 0.0.1-beta.2` with version manifests + sha512; 3/4 tarballs integrity-verified and decoded; `@doct-velora/cli` failed closed with `@doct-velora/cli bin entry package/src/index.ts requires a Bun shebang and executable mode` (the known beta.2 defect fixed on PR #23) | **PASS** for registry/tarball path; **expected fail-closed** on beta.2 CLI artifact |
| Exact CLI smoke command syntax | `runCleanCliSmoke('0.0.1-beta.2')` ran `bun x --bun @doct-velora/cli@0.0.1-beta.2 diagnostics --json` from a clean temp dir with sanitized env; Bun resolved the versioned package and the broken beta.2 binary exited `1` (no token leakage, temp dir removed) | **PASS** (command resolution); **expected fail** on beta.2 binary |
| PR #23 integration compatibility | Temporary clone at `1aed2db` with `git apply --3way` of tracked changes + 3 new files: clean 3-way merge, `37 pass / 0 fail` across `post-publish-verification`, `publish-beta`, `publish-config`, `release-readiness` tests, `bun run typecheck` exit `0`, `bun run scripts/verify-publish-config.ts` `pass: true` (`expectedVersion: 0.0.1-beta.3`, `readinessGate: pass`), readiness gate still fails closed (`exit 1`), `git diff --check` exit `0` | **PASS** (no conflict, no gate weakening) |

### `NOT RUN` / external prerequisites (not invented as complete)

| Gate / check | Status | Reason / owner |
| --- | --- | --- |
| Actual npm publish + post-publish verification of `0.0.1-beta.3` on GitHub Actions `ubuntu-latest` | **NOT RUN** | No publish, tag, Release or credential change in this workspace; PR #23 target version `0.0.1-beta.3` is not published. |
| Passing clean-temp CLI smoke of the fixed `@doct-velora/cli` binary from the published tarball | **NOT RUN** | Requires the released beta.3 artifact; beta.2's broken bin fails closed (above). Synthetic tarball + spawn contract is covered by focused tests. |
| Bounded retry against real npm propagation lag | **NOT RUN** (live) | Synthetic 404/429/5xx/network/budget cases covered offline; no real publish to induce propagation delay. |
| Pre-publish readiness gate on PR #23 (`scripts/verify-release-readiness.ts`) | **FAIL CLOSED** (current) | 2 unchecked pre-publish items (`npm-scope-claim`, `trademark-review`), 5 non-`PASS` pre-publish evidence rows, default `approved: false`; no checklist or approval file was modified. |
| Pre-publish checklist on this `0.0.1-beta.2` checkout (`docs/guide/releasing.md`) | **FAIL CLOSED** (current) | 3 unchecked items (scope claim, trademark review, post-merge tag push) and 6 non-`PASS` evidence rows; no approval record. Additionally, `0.0.1-beta.2` is already on npm, so `bun publish --offline --dry-run` reports `skipped ... already on the registry` (exit `0`); this pre-existing condition does not affect PR #23's unpublished `0.0.1-beta.3`. |
| Environment `npm-beta` required reviewers + `NPM_TOKEN`, scope `@doct-velora` claim, trademark/typosquat review | **UNVERIFIED / NOT RUN** | GitHub Environment settings and external registry/legal actions are outside repository tooling; explicitly not claimed. |
| `publish.yml` on remote CI, `external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation` | **NOT RUN** | Require remote CI, staging cluster and pinned live-model credentials respectively; unchanged from `docs/guide/releasing.md`. |

### Per-feature completeness (ADR-11 / Constitution Principle VIII)

| Pillar | Status & evidence |
| --- | --- |
| **Documentation** | This document (architecture, contract, config, limits, repro commands, gate map), `scripts/verify-post-publish.ts` header, `docs/guide/releasing.md` (unchanged pre-publish authority). |
| **Tests** | `packages/cli/tests/post-publish-verification.test.ts` (8 pass / 0 fail, 89 expectations); existing `publish-beta.test.ts` / `publish-config.test.ts` guardrails preserved. |
| **Benchmarks** | `N/A` — release audit with no request/event hot-path change and no performance claim (Principle IV); exact commands, Bun `1.5.0`, macOS `27.2.0` arm64 and statuses recorded above. |
| **Evaluation** | **Pass (implementation & local evidence)** / **Defer (actual beta.3 publish & post-publish audit)**: bounded retry and integrity-checked tarballs catch registry propagation and artifact defects before declaring a release verified; secrets are redacted and Bun-only constraints preserved. Pre-publish approval gates remain untouched and external prerequisites remain `NOT RUN` / `UNVERIFIED`. |

## 5. Reproducible commands

```bash
# Offline planning (no network, no credentials, no publish)
bun run scripts/verify-post-publish.ts --dry-run

# Focused acceptance tests (no network)
bun test packages/cli/tests/post-publish-verification.test.ts

# Guardrail checks
bun test packages/cli/tests/publish-beta.test.ts packages/cli/tests/publish-config.test.ts
bun run scripts/verify-publish-config.ts
git diff --check
```

On PR #23 (`0.0.1-beta.3`), add a cross-reference from §6.1 (`docs/guide/releasing.md`)
to this document when integrating; do **not** edit the canonical gating items or
evidence rows, which would invalidate `docs/guide/release-approval.json`'s
`checklistSha256`.
