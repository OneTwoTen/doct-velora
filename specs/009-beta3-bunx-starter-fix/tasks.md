# Tasks: Beta.3 Bunx & Starter Release Fix

**Input**: Design documents from `/specs/009-beta3-bunx-starter-fix/`
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/cli-executable-and-starter-contract.md](contracts/cli-executable-and-starter-contract.md), [quickstart.md](quickstart.md)

**Tests & 4-Pillar Completeness**: Tests, Documentation, Benchmarks, and Evaluation are **MANDATORY** for every user story / feature item (ADR-11, Constitution v1.1.0 Principle VIII). Each user story phase includes all four pillars; no test/check is skipped, disabled, or weakened.

## Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11)*

| Feature Item | (a) Documentation | (b) Tests | (c) Benchmarks + raw capture | (d) Evaluation |
| --- | --- | --- | --- | --- |
| US1 | T014, T016 | T009, T010, T011 | T015 (`N/A` + reason, exact commands) | T017 (`verification.md`, `Pass`) |
| US2 | T023, T024 | T018, T019, T020, T021 | T025 (`N/A` + reason, exact commands) | T026 (`verification.md`, `Pass`) |
| US3 | T030, T031 | T028, T029 | T032 (`N/A` + reason, exact commands) | T033 (`verification.md`, `Pass`) |
| US4 + US5 | T036, T040 | T033, T034, T037, T041 | T038 (`N/A` + reason, exact commands) | T039, T042 (`verification.md`, `Pass` gate / `Defer` actual publish) |

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Verify clean status, fetch `origin`, create feature branch `009-beta3-bunx-starter-fix` from latest `origin/main`, and confirm next feature number `009` in `specs/`
- [X] T002 Consult `.specify/memory/constitution.md` and check `.specify/extensions.yml` hooks for each Spec Kit skill (file absent → hooks skipped silently)
- [X] T003 Align version `0.0.1-beta.3` in root `package.json`, four `packages/*/package.json`, three `examples/*/package.json`, all exact internal `@doct-velora/*` pins, and `bun.lock` via `bun install`
- [X] T004 [P] Update `CHANGELOG.md` and `docs/guide/releasing.md` for `0.0.1-beta.3` without changing private/publish gates, tags, or publishing
- [X] T005 [P] Add `"009-*"` to push branch filters in `.github/workflows/ci.yml`

---

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T006 Create executable Bun-shebang CLI entry `packages/cli/src/bin.ts` (`#!/usr/bin/env bun`, `chmod +x`) delegating to exported `main()` from `packages/cli/src/index.ts`
- [X] T007 Remove `import.meta.main` side-effect block from `packages/cli/src/index.ts` and export `main` for `src/bin.ts`; keep `runCli` and all library exports unchanged
- [X] T008 [P] Point `bin.doct-velora` to `./src/bin.ts` in `packages/cli/package.json`, `./packages/cli/src/bin.ts` in root `package.json`, and update `scripts` / `scripts/verify-pack-dryrun.ts` to use the executable entry

**Checkpoint**: Executable CLI entry exists and all library imports are side-effect-free.

---

## Phase 3: User Story 1 — Published CLI executes through Bunx (Priority: P1) 🎯 MVP

**Goal**: A consumer outside the monorepo installs the packed `@doct-velora/cli` and invokes `doct-velora` via Bunx with deterministic JSON/NDJSON output and documented exit codes.

**Independent Test**: Pack tarballs, install into a temp consumer outside the monorepo, invoke `bunx --bun doct-velora diagnostics --json` (exit `0`, `17` codes), invalid invocation (exit `2`), and import `@doct-velora/cli` with zero stdout/exit side effects.

### Tests for User Story 1 (write FIRST)

- [X] T009 [P] [US1] Add `packages/cli/tests/bin-executable.test.ts` asserting shebang, executable mode, packed tarball mode, `bin` mappings, Bunx + direct installed-bin invocation from temp dir outside monorepo, library import purity, and exit `2` invalid invocation
- [X] T010 [P] [US1] Update `packages/cli/tests/packaging.test.ts` to assert root and CLI `bin` point at the executable Bun entry and that `@doct-velora/*` versions/pins equal root `0.0.1-beta.3`

### Implementation for User Story 1

- [X] T011 [US1] Ensure `packages/cli/src/bin.ts` and `packages/cli/src/index.ts` preserve schema-v1 JSON/NDJSON stdout, stderr human logs, and `0`/`1`/`2` exit codes across all seven commands

### Completeness Deliverables for User Story 1 (ADR-11)

- [X] T012 [P] [US1] (Documentation) Document executable contract, Bunx invocation, and known limits in `specs/009-beta3-bunx-starter-fix/contracts/cli-executable-and-starter-contract.md`, `quickstart.md`, and `docs/guide/releasing.md`
- [X] T013 [P] [US1] (Benchmarks) Record `N/A` with reason (packaging/executability fix, no perf claim) plus exact commands, environment, and statuses in `specs/009-beta3-bunx-starter-fix/verification.md`
- [X] T014 [P] [US1] (Evaluation) Record trade-offs, acceptance check, risks, and `Pass` verdict for US1 in `specs/009-beta3-bunx-starter-fix/verification.md`

**Checkpoint**: US1 independently verified via packed Bunx invocation and library import purity.

---

## Phase 4: User Story 2 — `init` generates a real Velora starter (Priority: P1)

**Goal**: `doct-velora init` generates an installable private Velora app with `/` zero-JS SSR, `/interactive` hydrated SSR, `/api/health`, and Vite client build.

**Independent Test**: Generate starter outside monorepo with packed CLI, install from packed tarballs, run `typecheck`, `build:vite`, `check --json`, start server, and assert HTTP responses for all three routes.

### Tests for User Story 2 (write FIRST)

- [X] T015 [P] [US2] Update `packages/cli/tests/init.test.ts` to assert generated manifest dependencies/scripts, Velora server wiring, typed route exports, client entry, Vite config, and preserved negative cases (missing/non-empty dir, invalid package name)
- [X] T016 [P] [US2] Add `packages/cli/tests/init-starter-integration.test.ts` that packs tarballs, runs the packed CLI binary (`bunx --bun` and direct bin) from a temp dir outside the monorepo, generates a starter, installs it, and asserts `typecheck`, `build:vite`, `check --json`, and live HTTP `/`, `/interactive`, `/api/health`, plus soft-nav `/__velora/data?path=/`

### Implementation for User Story 2

- [X] T017 [US2] Rewrite `buildTemplates()` in `packages/cli/src/commands/init.ts` to generate a self-contained Velora starter: `package.json` with pins derived from CLI package version, `tsconfig.json`, `vite.config.ts`, `server/index.ts`, `app/routes/home.tsx`, `app/routes/interactive.tsx`, `app/client/Counter.tsx`, `app/client/entry.tsx`, `shared/contracts.ts`, `.env.example`, `.gitignore`, `AGENTS.md`, `README.md`, preserving `index` signature 1 and invalid-result contract
- [X] T018 [US2] Ensure generated server calls `loadConfig` + `createRouteRegistryAsync(config, { resolvedAt: 'startup' })`, mounts `createApp({ config, registry }).plugin()`, serves `/api/health` and `/assets/:file`, and handles `SIGTERM`/`SIGINT` shutdown
- [X] T019 [US2] Ensure generated `/` (`hydration: false`) and `/interactive` (`hydration: true`) export typed `config`, `metadata`, `loader`, `Page` and match client hydration markup

### Completeness Deliverables for User Story 2 (ADR-11)

- [X] T020 [P] [US2] (Documentation) Document starter architecture/flow, scripts, config, hydration build prerequisite, and repro steps in `specs/009-beta3-bunx-starter-fix/contracts/cli-executable-and-starter-contract.md`, `quickstart.md`, and generated `README.md`/`AGENTS.md`
- [X] T021 [P] [US2] (Benchmarks) Record `N/A` with reason (correctness/DX fix; no perf claim) plus exact install/typecheck/build/check commands and statuses in `specs/009-beta3-bunx-starter-fix/verification.md`
- [X] T022 [P] [US2] (Evaluation) Record trade-offs, acceptance check, risks/bottlenecks (Vite manifest requirement), and `Pass` verdict for US2 in `specs/009-beta3-bunx-starter-fix/verification.md`

**Checkpoint**: US2 independently verified with packed CLI and live generated app outside monorepo.

---

## Phase 5: User Story 3 — Packed external verification and `0.0.1-beta.3` release alignment (Priority: P2)

**Goal**: All release-facing versions are `0.0.1-beta.3`, privacy gates unchanged, and packed CLI + generated starter verified outside monorepo with no publish/tag/Release side effects.

**Independent Test**: Run `bun install --frozen-lockfile`, `scripts/verify-publish-config.ts`, offline publish dry-run, `scripts/verify-pack-dryrun.ts --out <tmp>`, `bun run typecheck`, `bun run test`, packed regression suite, and `git diff --check`; all exit `0`.

### Tests for User Story 3

- [X] T023 [P] [US3] Add release version-alignment assertions to `packages/cli/tests/publish-config.test.ts` / `packages/cli/tests/packaging.test.ts` verifying root-derived `0.0.1-beta.3` consistency across manifests, pins, lockfile, changelog, and release guide
- [X] T024 [P] [US3] Extend `scripts/verify-pack-dryrun.ts` consumer smoke to invoke the packed executable entry and confirm schema-v1 output (`17` diagnostics), privacy matrix, offline operation, and `publishAttempted: false`

### Implementation for User Story 3

- [X] T025 [US3] Confirm no `.specify/extensions.yml` mandatory hook blocks completion and no `docs/research/` or `docs/adr/` file was modified

### Completeness Deliverables for User Story 3 (ADR-11)

- [X] T026 [P] [US3] (Documentation) Update `CHANGELOG.md` and `docs/guide/releasing.md` with `0.0.1-beta.3` fixes, verification commands, known limits, and upgrade notes
- [X] T027 [P] [US3] (Benchmarks) Record `N/A` with reason (release validation; no hot-path change) plus exact release-gate commands, versions, OS/hardware, and statuses in `specs/009-beta3-bunx-starter-fix/verification.md`
- [X] T028 [P] [US3] (Evaluation) Write final `Pass` evaluation, acceptance-criteria audit, risks (unclaimed scope, npm-beta environment settings), and explicit no-publish/no-tag confirmation in `specs/009-beta3-bunx-starter-fix/verification.md`

**Checkpoint**: All release gates green; no publish, tag, or Release created.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T029 [P] Run `bun run typecheck`, `bun run test`, `bun run docs:build`, `bun test packages/cli/tests/cli-schema-validation.test.ts`, and `git diff --check`
- [X] T030 Verify checklist `specs/009-beta3-bunx-starter-fix/checklists/requirements.md` is complete and all tasks in `tasks.md` are marked `[X]`
- [X] T031 Verify ADR-11 four-pillar matrix for US1, US2, US3 in `specs/009-beta3-bunx-starter-fix/verification.md`
- [X] T032 Inspect final diff, commit on `009-beta3-bunx-starter-fix`, push, and open PR to `main` (do not merge)

## Dependencies & Execution Order

- Phase 1 (Setup) → Phase 2 (Foundational) → US1 / US2 / US3 → Phase 6 (Polish)
- US1 and US2 both depend on T006–T008; US3 depends on US1 + US2 for full packed verification.
- Within each story: tests first, then implementation, then Docs/Benchmarks/Evaluation deliverables.

## Phase 7: User Story 4 — Fail-closed release readiness gate (Priority: P1)

**Goal**: `beta.3` cannot publish until all 6 pre-publish checklist items and 8 pre-publish evidence rows are complete and an explicit versioned approval record bound to the gating hash, version and intended tag is recorded; approval can open before the tag exists, while dry-run and `workflow_dispatch` remain usable while unapproved.

**Independent Test**: `bun run scripts/verify-release-readiness.ts` exits `1` on the current guide; synthetic fully approved pre-publish fixture exits `0` before the tag exists; unchecked/missing/duplicate/non-`PASS`/tampered/misplaced-post-publish fixtures exit `1`; failing publisher gate yields zero registry/publish calls; offline dry-run exits `0`.

### Tests for User Story 4 (write FIRST)

- [X] T033 [US4] Add `packages/cli/tests/release-readiness.test.ts` covering current unapproved rejection, synthetic pre-tag approved success, unchecked/missing/duplicate/non-PASS/tampered checklist and approval rejection, post-publish audit isolation, misplaced-row rejection, and tag/version/HEAD consistency
- [X] T034 [US4] Extend `packages/cli/tests/publish-beta.test.ts` so a failing readiness gate causes zero registry checks and zero publish calls, and extend `packages/cli/tests/publish-config.test.ts` for gate presence/condition/order, publisher enforcement and pre/post separation guardrails

### Implementation for User Story 4

- [X] T035 [US4] Implement fail-closed pre-publish `scripts/verify-release-readiness.ts` (6 items / 8 evidence rows, hash over gating content only, separate `checkPostPublishAudit`) and default `docs/guide/release-approval.json` (`approvalVersion: 1`, `approved: false`, bound to current gating SHA-256, `0.0.1-beta.3`, `v0.0.1-beta.3`) without marking unrun external prerequisites PASS
- [X] T035a [US4] Add conditional tag-push readiness step before publish in `.github/workflows/publish.yml` and direct `checkReleaseReadinessGate` guard in `scripts/publish-beta.ts` (before registry checks/publishing; `--dry-run` allowed)
- [X] T035b [US4] Update `scripts/verify-publish-config.ts` to assert workflow gate presence/order, publisher gate enforcement and readiness script guardrails

### Completeness Deliverables for User Story 4 (ADR-11)

- [X] T036 [P] [US4] (Documentation) Explain pre-publish gate, approval schema, expected fail-closed result and maintainer procedure in `docs/guide/releasing.md` §5.1 and extend `specs/009-beta3-bunx-starter-fix/{spec,plan,tasks,verification}.md`
- [X] T037 [P] [US4] (Tests) Run focused tests, `bun run typecheck`, `bun run test`, `scripts/verify-publish-config.ts`, `scripts/verify-release-readiness.ts`, offline dry-run and `git diff --check`; record exact statuses in `verification.md`
- [X] T038 [P] [US4] (Benchmarks) Record `N/A` with reason (fail-closed gate; no hot-path change) plus exact commands, versions, environment and statuses in `specs/009-beta3-bunx-starter-fix/verification.md`
- [X] T039 [P] [US4] (Evaluation) Record `Pass` on gate enforcement and `Defer` on actual publish until explicit approval, including remaining risks, in `specs/009-beta3-bunx-starter-fix/verification.md`

**Checkpoint**: Pre-publish gate fail-closed on the current release, green on synthetic approval before the tag exists, offline dry-run usable; no tag, publish or GitHub Environment change.

## Phase 8: User Story 5 — Post-approval tag push & post-publish audit separation (Priority: P1)

**Goal**: Eliminate the temporal deadlock by moving tag push to an explicit post-approval maintainer action and actual npm publish result to a dedicated post-publish audit section excluded from the pre-publish gate and its hash.

**Independent Test**: Deleting `## 6.1` or its publish row leaves `pass` and `checklistSha256` unchanged while `postPublishAudit` reports the deletion; moving the post-publish row into the pre-publish evidence table or turning tag push into a checked precondition fails the gate even with matching approval.

- [X] T040 [US5] Move tag push in `docs/guide/releasing.md` §2 to explicit post-approval prose (no checkbox) and move `Publish thực tế lên npm` to §6.1 post-publish audit; update `docs/guide/release-approval.json` checklist hash while keeping `approved: false`
- [X] T041 [US5] Extend `packages/cli/tests/release-readiness.test.ts` and `packages/cli/tests/publish-config.test.ts` to prove post-publish rows cannot enter the pre-publish parser, deletion affects only post-publish audit, hash covers all gating content, and tag validation remains mandatory on tag workflow/direct publisher
- [X] T042 [P] [US5] (Documentation + Tests + Benchmarks `N/A` + Evaluation) Update `docs/guide/releasing.md` §5.1/§8 and `specs/009-beta3-bunx-starter-fix/{spec,plan,tasks,verification}.md` with exact gate counts, hash, synthetic pre-tag approval result and `Pass`/`Defer` evaluation

**Checkpoint**: Gate can open before the tag exists without weakening any real external prerequisite; tag/workflow/direct-publisher tag validation remains mandatory.

## Parallel Opportunities

- T004, T005 can run in parallel; T009, T010 can run in parallel; T012–T014 can run in parallel; T015, T016 can run in parallel; T020–T022 can run in parallel; T026–T028 can run in parallel.

## Implementation Strategy

MVP first: finish Foundational + US1 (Bunx executable), validate independently; then US2 (real starter), validate packed generated app; then US3 (release gates + external evidence). No performance optimization is attempted (no hot-path change, Principle IV).
