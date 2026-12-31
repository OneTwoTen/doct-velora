# Implementation Plan: Beta.3 Bunx & Starter Release Fix

**Branch**: `009-beta3-bunx-starter-fix` | **Date**: `2026-12-31` | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-beta3-bunx-starter-fix/spec.md`

## Summary

Fix the two blocking beta-release defects and align all release surfaces to `0.0.1-beta.3`:
(1) add a Bun-shebang executable `packages/cli/src/bin.ts` mapped by `bin.doct-velora` and keep `src/index.ts` side-effect-free;
(2) upgrade `doct-velora init` to generate a self-contained Velora starter with pinned framework dependencies, Velora server integration, typed SSR `/` and hydrated `/interactive` routes, Vite client build, `/api/health`, and `/assets/:file`;
(3) add regression coverage exercising the packed CLI binary through Bunx and the generated app from a temp directory outside the monorepo; verify release gates with no npm publish, GitHub Release/tag, or `node`/`npm` invocation.
(4) add a fail-closed shared **pre-publish** release readiness gate binding the canonical gating content hash and an explicit versioned approval record to the release version/intended tag, enforced on tag workflow and directly in the publisher while dry-run stays usable; tag push is a post-approval maintainer action and real npm publish outcome is separate post-publish audit evidence, so approval can open before the tag exists without a temporal deadlock.

## Technical Context

**Language/Version**: TypeScript (strict), Bun `1.5.0` (ADR-12)
**Primary Dependencies**: Elysia `1.4.34`, React `19.3.1`, Vite `8.4.6`, `@vitejs/plugin-react` `6.4.0`, TypeScript `7.1.2`, `@types/bun` `1.5.0`
**Storage**: N/A (filesystem scaffold + local packed tarballs only)
**Testing**: `bun test`, `bun run typecheck`, `scripts/verify-publish-config.ts`, `scripts/verify-pack-dryrun.ts --out <tmp>`, external packed-CLI regression suite
**Release gate**: `scripts/verify-release-readiness.ts` (6 pre-publish items + 8 pre-publish evidence rows, hash over gating content only, separate `checkPostPublishAudit`), `docs/guide/release-approval.json`, conditional `.github/workflows/publish.yml` step, direct `scripts/publish-beta.ts` guard
**Target Platform**: macOS / Linux (Bun 1.5.x, ADR-13/14); no Node.js binary
**Project Type**: CLI + framework packages + generated React SSR starter
**Performance Goals**: N/A — correctness, executability, and release consistency fix; no hot-path change or performance claim (Principle IV)
**Constraints**: 100% Bun toolchain; `private: true` on root/examples/spikes; 4 public beta framework packages; deterministic CLI JSON/NDJSON stdout; no weakening of existing tests; no publish/tag/Release side effects
**Scale/Scope**: 4 framework packages, root manifest, 3 workspace examples, `bun.lock`, `CHANGELOG.md`, `docs/guide/releasing.md`, `docs/guide/release-approval.json`, `scripts/verify-release-readiness.ts`, `specs/009-*`

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 design; no amendment or ADR change required.*

| Principle | Compliance |
| --- | --- |
| I. Backend-First & Thin Boundary | Generated `server/` mounts Elysia + `@doct-velora/transport-elysia`; `app/` only imports types from `@doct-velora/core`; no custom router. |
| II. Realtime-Native | No realtime semantics changed; existing local-only WS/SSE code untouched. |
| III. AI-First DX | CLI JSON/NDJSON/exit codes unchanged; starter includes `AGENTS.md`, `doct-velora context/check` scripts, and zero LLM deps. |
| IV. Evidence-First | Baseline Bunx failure and control probe recorded in `research.md`; all claims backed by exact commands in `verification.md`; benchmarks `N/A` with reason. |
| V. Compile-Time-First | Startup-time `loadConfig` + `createRouteRegistryAsync`; no per-request route discovery. |
| VI. Security & Test-First | Boundary guard stays intact; no secret leaks; no disabled/weakened tests; generated env forbids `VELORA_SERVER_SECRET` in client. |
| VI. Security & Test-First (release gate) | Fail-closed pre-publish checklist/evidence + explicit hash-bound approval gate enforces publish authorization while excluding post-approval tag push and post-publish outcome to avoid deadlock; no bypass via `workflow_dispatch` or dry-run; publisher gate failure causes zero registry/publish calls; tag/HEAD still checked on actual tag workflow/publisher. |
| VII. Spec-Driven | Full Constitution → Specify → Plan → Tasks → Implement chain in `specs/009-*`. |
| VIII. Per-Feature Completeness | Four-pillar matrix below and in spec/tasks/verification for US1–US5; no pillar missing. |

### Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(ADR-11 / Constitution Principle VIII)*

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Bunx executable | `specs/009*/{spec,plan,research,contracts,quickstart,verification}.md`, `docs/guide/releasing.md` | `packages/cli/tests/bin-executable.test.ts`, `packages/cli/tests/packaging.test.ts`, `scripts/verify-pack-dryrun.ts` | `N/A` (packaging/executability fix; no perf claim) | `specs/009*/verification.md` — `Pass` on Bunx exit `0` + import purity |
| US2 Real starter | `specs/009*/{spec,plan,research,contracts,quickstart,verification}.md`, generated `AGENTS.md`/`README.md` | `packages/cli/tests/init.test.ts`, `packages/cli/tests/init-starter-integration.test.ts`, `scripts/verify-pack-dryrun.ts` | `N/A` (correctness/DX fix; commands/status in `verification.md`) | `specs/009*/verification.md` — `Pass` on `/`, `/interactive`, `/api/health`, typecheck, check |
| US3 Packed external verification & beta.3 | `CHANGELOG.md`, `docs/guide/releasing.md`, `specs/009*/verification.md` | `scripts/verify-publish-config.ts`, `bun publish --offline --dry-run`, packed regression suite, `bun run test` | `N/A` (release validation; no hot-path change) | `specs/009*/verification.md` — `Pass` on version alignment, privacy matrix, offline dry-run |
| US4 Pre-publish readiness gate & US5 post-approval/post-publish separation | `docs/guide/releasing.md` §2, §5.1, §6, §6.1, `docs/guide/release-approval.json`, `scripts/verify-release-readiness.ts`, `.github/workflows/publish.yml` | `packages/cli/tests/release-readiness.test.ts`, `publish-beta.test.ts`, `publish-config.test.ts` | `N/A` (fail-closed gate; no hot-path change) | `specs/009*/verification.md` — `Pass` on gate enforcement; `Defer` actual publish until explicit approval |

## Project Structure

### Documentation (this feature)

```text
specs/009-beta3-bunx-starter-fix/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/cli-executable-and-starter-contract.md
├── quickstart.md
├── tasks.md          # generated by /speckit-tasks
├── verification.md   # exact commands, statuses, raw evidence, 4-pillar evaluation
└── checklists/requirements.md
```

### Source Code (repository root)

```text
packages/cli/
├── package.json                 # bin -> ./src/bin.ts, version/pins -> 0.0.1-beta.3
├── src/
│   ├── bin.ts                   # #!/usr/bin/env bun, chmod +x, delegates to main()
│   ├── index.ts                 # library exports only; no import.meta.main block
│   └── commands/init.ts         # real Velora starter templates, version derived from CLI manifest
└── tests/
    ├── bin-executable.test.ts   # shebang/mode/bin mapping/import purity/packed Bunx
    ├── init.test.ts             # deterministic + negative + context/check contract
    ├── init-starter-integration.test.ts  # packed CLI -> generated app -> install/typecheck/build/check/HTTP
    └── release-readiness.test.ts  # current rejection, pre-tag synthetic approval, tamper/unchecked/missing/duplicate/non-PASS/tag, post-publish audit isolation
package.json                     # bin -> ./packages/cli/src/bin.ts, version -> 0.0.1-beta.3, doct-velora script
packages/{core,renderer-react,transport-elysia}/package.json
examples/{gate-b-fixture,gate-c-fixture,sample-app}/package.json
bun.lock, CHANGELOG.md, docs/guide/releasing.md
docs/guide/release-approval.json # default approved:false record bound to checklist hash/version/tag
scripts/verify-pack-dryrun.ts    # packed CLI smoke uses src/bin.ts
scripts/verify-release-readiness.ts  # canonical pre-publish gating hash + approval + tag/HEAD; separate post-publish audit
.github/workflows/ci.yml         # add "009-*" push branch filter
.github/workflows/publish.yml    # conditional readiness gate step before real publish
```

**Structure Decision**: Extend the existing workspaces in place; no new package or framework abstraction (Constitution Principle I).

## Implementation Phases

1. **Setup**: branch from latest `origin/main`, verify clean status and no `.specify/extensions.yml` hooks; align manifests/lockfile/changelog/release docs to `0.0.1-beta.3`.
2. **Foundational**: add `src/bin.ts`, remove CLI entry side effects, update `bin` mappings and pack smoke.
3. **US1**: prove packed Bunx executable invocation, library import purity, and contract stability.
4. **US2**: rewrite `init` templates and server/route integration; prove generated app install/typecheck/build/check/HTTP routes.
5. **US3**: external packed-CLI regression suite from temp dir outside monorepo; full release gate verification; ADR-11 evaluation matrix.
6. **US4/US5**: shared fail-closed pre-publish readiness verifier, default unapproved record, post-approval tag push action and post-publish audit section, tag-workflow conditional step and direct publisher guard; validator assertions and negative/positive tests; docs and ADR-11 four-pillar evaluation.

## Complexity Tracking

No constitution violations; no complexity exception required.
