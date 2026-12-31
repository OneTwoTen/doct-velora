# Verification & Evaluation: Beta.3 Bunx & Starter Release Fix

**Date**: `2026-12-31` (Asia/Saigon)
**Environment**: Bun `1.5.0` (`9749a871a`), macOS `27.2.0` Darwin Kernel `27.2.0` arm64 / Apple M4 (`Darwin DoCT-MAC 27.2.0 ... RELEASE_ARM64_T8132 arm64`)
**Branch**: `009-beta3-bunx-starter-fix` (based on `origin/main` `4793c84`, `0.0.1-beta.2`)
**Target version**: `0.0.1-beta.3`
**Toolchain policy**: 100% Bun (ADR-13 / ADR-14); no `node` binary, no `npm` CLI, no `actions/setup-node`.
**External side effects**: none — no npm publish, no GitHub Release/tag creation or mutation, no GitHub Environment/secret access.

## Baseline evidence (before fix, `0.0.1-beta.2`)

Packed current beta.2 tarballs into `/tmp/velora-baseline-pack`, installed into `/tmp/velora-baseline-consumer` outside the monorepo:

- `bun install --no-env-file` → `node_modules/.bin/doct-velora -> ../@doct-velora/cli/src/index.ts` (no Bun shebang, no executable bit).
- `bunx --bun doct-velora diagnostics --json` → exit `1`, empty stdout and stderr.
- `./node_modules/.bin/doct-velora diagnostics --json` → exit `2`, shell errors `import: command not found`, `export: ... not a valid identifier`.
- Control probe (`/tmp/velora-bunx-probe`, `bin: { velora-probe: ./bin/probe.ts }`, `#!/usr/bin/env bun`, `chmod +x`): `bunx --bun velora-probe hello` and `bunx velora-probe hello` → `{"ok":true,"argv":["hello"]}`, exit `0`.
- Current `packages/cli/src/commands/init.ts` generated `package.json` with only `elysia`, `react`, `react-dom` and a `server/index.ts` mounting `new Elysia().get('/api/health', ...)`; `app/routes/*.tsx` were never registered by Velora.

## Exact commands and statuses (after fix)

| # | Command | Exit | Result / raw summary |
| --- | --- | --- | --- |
| 1 | `git status --short --branch && git fetch origin --prune` | `0` | Clean on `t3/review-beta-release-readiness` at stale `ccaee9b`; `origin/main` `4793c84`; branched `009-beta3-bunx-starter-fix` from `origin/main` |
| 2 | `bun install --frozen-lockfile --no-env-file` | `0` | `Checked 184 installs across 274 packages (no changes)` |
| 3 | `bun run scripts/verify-publish-config.ts` | `0` | `expectedVersion: 0.0.1-beta.3`, `tag: beta`, `environment: npm-beta`, `checks: {manifests: pass, workflow: pass, publisher: pass, gitTagCommit: not-applicable, dryRun: pass}`, `failures: []`, `offlineDryRunExit: 0` |
| 4 | `NPM_CONFIG_TOKEN=dry-run-validation-placeholder bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public` | `0` | `+ @doct-velora/{core,renderer-react,transport-elysia,cli}@0.0.1-beta.3 (dry-run)`, `Tag: beta`, `Access: public`; no registry write |
| 5 | `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` | `0` | `pass: true`, `privacyMatrixOk: true`, 4 packages `0.0.1-beta.3`, `forbiddenMatches: [0,0,0,0]`, `consumerCliExit: 0`, `consumerDiagnosticCount: 17`, `packInstallMs: 45.93`, `consumerSmokeMs: 147.11`; `publishAttempted: false` |
| 6 | `bun run typecheck` | `0` | 9 tsconfigs clean |
| 7 | `bun run test` | `0` | `173 pass / 0 fail`, `1369 expect()`, `25` files |
| 8 | `bun test packages/cli/tests/bin-executable.test.ts packages/cli/tests/init-starter-integration.test.ts` | `0` | `4 pass / 0 fail`; packed Bunx + direct bin + import purity + external generated starter HTTP routes |
| 9 | `bun test packages/cli/tests/cli-schema-validation.test.ts` | `0` | `8 pass / 0 fail`, `327 expect()` (Ajv draft 2020-12) |
| 10 | `bun test examples/gate-b-fixture/tests/cli-contract.test.ts examples/gate-b-fixture/tests/runner.test.ts examples/gate-b-fixture/tests/e2e.spec.ts` (after `cd examples/gate-b-fixture && bun run build:vite`) | `0` | `12 pass / 0 fail`, `51 expect()`; Playwright hydration E2E and CLI stdout/stderr contracts green |
| 11 | `(cd examples/gate-b-fixture && bun run doct-velora check --json && bun run doct-velora verify --json)` | `0` | `check`: `pass` (2/2); `verify`: `pass` (4/4) |
| 12 | `(cd examples/sample-app && bun run build:vite && bun test tests/)` | `0` | `14 pass / 0 fail`, `43 expect()` |
| 13 | `bun run docs:build` | `0` | VitePress `1.6.4`, `build complete in 2.28s` |
| 14 | `git diff --check` | `0` | No whitespace errors |

Notes on prerequisite order: `examples/gate-b-fixture` and `examples/sample-app` tests require `bun run build:vite` first to create `dist/client/.vite/manifest.json` for `hydration: true` routes (documented in `examples/gate-b-fixture/scripts/run-all.sh` and `examples/sample-app/README.md`). Running their tests without that build yields the pre-existing `Vite client manifest missing` error; no test was skipped, disabled, or weakened. `scripts/verify-init-scaffold.ts` was **NOT RUN** because it overwrites protected historical evidence `docs/research/gate-f/raw/us1-init-scaffold.json`; scaffold determinism and speed are instead covered by `packages/cli/tests/init.test.ts`.

## US1 — Bunx executable: 4 pillars (ADR-11 / Constitution VIII)

- **Documentation**: `contracts/cli-executable-and-starter-contract.md` §CLI executable contract, `quickstart.md` §2, `CHANGELOG.md` `0.0.1-beta.3`, `docs/guide/releasing.md` §2–3, `research.md` R1.
- **Tests**: `packages/cli/tests/bin-executable.test.ts` (shebang, executable mode preserved by `bun pm pack`, `bin` mappings, library `main`/`types`/`exports` unchanged, Bunx `bun x --bun doct-velora diagnostics --json` exit `0` with `17` codes, direct `./node_modules/.bin/doct-velora`, invalid command exit `2`, NDJSON `--format ndjson`, library import purity with zero stdout/stderr/exit), `packages/cli/tests/packaging.test.ts`, `packages/cli/tests/cli-schema-validation.test.ts` (8/8), `scripts/verify-pack-dryrun.ts` (Bunx consumer smoke). All from `/tmp/velora-beta3-packed-*` outside the monorepo.
- **Benchmarks**: `N/A` — packaging/executability fix with no request/event hot-path change and no performance target; commands and statuses recorded above (Principle IV).
- **Evaluation**: **Pass**. Trade-off: a dedicated `src/bin.ts` adds one thin file instead of compiling/shipping a bundled JS binary, preserving the repo's TypeScript-source package policy and `files` allowlist. Acceptance criteria: packed Bunx exit `0`, schema-v1 catalog `17` codes, invalid exit `2`, import side effects zero — all verified. Risks: Bunx requires Bun `1.5.x` shebang resolution (`#!/usr/bin/env bun`) and `chmod +x` before `bun pm pack`; regression test asserts both. No performance claim made.

## US2 — Real Velora starter: 4 pillars (ADR-11 / Constitution VIII)

- **Documentation**: `contracts/cli-executable-and-starter-contract.md` §Generated starter HTTP contract, `quickstart.md` §3, `data-model.md`, generated `README.md` and `AGENTS.md` (architecture, scripts, hydration build prerequisite, guardrails, known limits).
- **Tests**: `packages/cli/tests/init.test.ts` (4/4: determinism, private/zero LLM deps, exact framework pins, server/route/client/Vite wiring, negative cases `exit 2`, `context` + `check`), `packages/cli/tests/init-starter-integration.test.ts` (packed CLI Bunx `init` → 13 expected files → exact pin assertions → `bun install` → `typecheck` → `check` before build → `build:vite` → `check` → `context` → live server on ephemeral port → `/api/health` JSON, `/` zero-JS SSR HTML with `<title>`/`<h1>` and no `<script>`, `/interactive` hydration boundary + `#velora-data` + `/assets/*.js` fetched `200`, `/__velora/data?path=/` soft-nav JSON, `SIGTERM` graceful exit `0`).
- **Benchmarks**: `N/A` — correctness/DX fix with no hot-path change; full integration completed in `~2s` as observed test duration, not reported as a performance benchmark or baseline comparison (Principle IV).
- **Evaluation**: **Pass**. Trade-off: generated `/interactive` keeps `hydration: true` (matching `examples/sample-app`) and therefore requires `bun run build:vite` before serving; `/` and `/api/health` work immediately. Acceptance criteria: installable, typecheck, `check` zero diagnostics, all three routes SSR/serve through Velora, negative `init` contracts preserved — all verified from packed tarballs outside the monorepo. Risks/bottlenecks: missing client manifest causes an explicit error on `/interactive` until `build:vite` runs; documented and asserted. Typecheck requires `allowImportingTsExtensions: true` because `@doct-velora/*` ship `.ts`-extension internal imports; included in generated `tsconfig.json`.

## US3 — Packed external verification & `0.0.1-beta.3`: 4 pillars (ADR-11 / Constitution VIII)

- **Documentation**: `CHANGELOG.md` `0.0.1-beta.3`, `docs/guide/releasing.md` (updated status, checklist, gate table, 4-pillar summary), this `verification.md`.
- **Tests**: commands `#2`–`#14` above, notably `scripts/verify-publish-config.ts`, offline `bun publish --dry-run`, `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json`, `packages/cli/tests/publish-config.test.ts`, `packages/cli/tests/publish-beta.test.ts`, `packages/cli/tests/bin-executable.test.ts`, `packages/cli/tests/init-starter-integration.test.ts`. All regression tests exercise the packed executable (not `bun src/index.ts`) from temp dirs outside the monorepo.
- **Benchmarks**: `N/A` — release validation and version alignment, no hot-path change or performance claim (Principle IV).
- **Evaluation**: **Pass** (release preparation) / **Defer** (actual publish, intentionally out of scope). Trade-offs: versions derived from root `package.json` and from installed CLI `package.json` for generated starters avoid future hardcode drift; privacy matrix and beta publish workflow guardrails preserved. Acceptance criteria: consistent `0.0.1-beta.3` across root, 4 framework packages, 3 examples, `bun.lock`, `CHANGELOG.md`, `docs/guide/releasing.md`; `private: true` on root/examples/spikes; no publish/tag/Release; 100% Bun — all verified. Remaining external risks (unchanged from beta.2): npm scope `@doct-velora` unclaimed, `npm-beta` required reviewers/`NPM_TOKEN` unverified, pre-existing `v0.0.1-beta.1` at `60a835f` and `v0.0.1-beta.2` tags untouched, first publish auto-adds `latest`, no provenance, remote CI `NOT RUN` locally.

## Constitution compliance summary

Principles I, III, IV, V, VI, VII, VIII verified as mapped in `plan.md`; Principles II (realtime semantics) untouched. No constitution amendment, no ADR change, no `docs/research/` or `docs/adr/` modification. No test or check disabled, skipped, or weakened.
