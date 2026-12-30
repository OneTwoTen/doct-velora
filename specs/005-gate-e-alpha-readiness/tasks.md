---

description: "Actionable, dependency-ordered task list for Gate E — Alpha Readiness & Verification Closure"
---

# Tasks: Gate E — Alpha Readiness & Verification Closure

**Input**: Design documents from `specs/005-gate-e-alpha-readiness/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/gate-e-verification.md](contracts/gate-e-verification.md), [quickstart.md](quickstart.md)

**Tests & 4-Pillar Completeness**: Tests, Documentation, Benchmarks, and Evaluation are **MANDATORY** for every user story (ADR-11, Constitution `v1.1.1` Principle VIII). Never skip or disable tests; label unrun external/credential-gated scenarios explicitly as `NOT RUN` / `INCONCLUSIVE`. **No npm publish** (`private: true` MUST remain set everywhere) and **100% Bun `1.5.0`** (zero `node` invocations, ADR-14).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`)
- All descriptions include exact repository-relative file paths

## Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.1 Principle VIII)*

| Feature Item | (a) Documentation | (b) Tests | (c) Benchmarks + raw capture | (d) Evaluation |
| --- | --- | --- | --- | --- |
| **US1** Dev Server & Docs Preview Closure | `T009` → `docs/research/gate-e/us1-dev-docs.md` | `T005`, `T007` → `scripts/verify-docs-dev.ts` | `T008` → `docs/research/gate-e/raw/us1-dev-docs.json` | `T009` → `docs/research/gate-e/us1-dev-docs.md#evaluation` |
| **US2** External Deployment & Proxy Checklist | `T010`, `T011`, `T015` → `docs/guide/deployment.md`, `docs/research/gate-e/us2-deployment-shutdown.md` | `T012`, `T013` → `scripts/verify-signal-shutdown.ts` | `T014` → `docs/research/gate-e/raw/us2-signal-shutdown.json` (external proxies `NOT RUN`) | `T015` → `docs/research/gate-e/us2-deployment-shutdown.md#evaluation` |
| **US3** Release Packaging Dry-Run Readiness | `T022` → `docs/research/gate-e/us3-packaging.md` | `T016`–`T020` → `scripts/verify-pack-dryrun.ts` | `T021` → `docs/research/gate-e/raw/us3-packaging.json` | `T022` → `docs/research/gate-e/us3-packaging.md#evaluation` |
| **US4** AI-DX Hypothesis Closure | `T027` → `docs/research/gate-e/us4-ablation-closure.md` | `T023`–`T025` → `scripts/verify-ablation-closure.ts` | `T026` → `docs/research/gate-e/raw/us4-ablation-closure.json` (live cells `NOT RUN` / `INCONCLUSIVE`) | `T027` → `docs/research/gate-e/us4-ablation-closure.md#evaluation` |

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create Gate E output directories and capture the exact runtime environment baseline (Principle IV).

- [X] T001 Create output directories `scripts/` and `docs/research/gate-e/raw/` for Gate E verification artifacts
- [X] T002 [P] Capture runtime environment baseline (Bun version, OS/kernel, CPU/RAM, `node: "N/A (100% Bun per ADR-14)"`) in `docs/research/gate-e/raw/env-baseline.json`
- [X] T003 [P] Run baseline regression check (`bun run typecheck && bun run test`) and record exit status and counts for Gate E comparison

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Verify frozen dependencies and create shared Gate E verification helpers before parallel user story work.

- [X] T004 Verify `bun install --frozen-lockfile` succeeds and confirm `private: true` is set across root `package.json` and `packages/{core,renderer-react,transport-elysia,cli}/package.json`

**Checkpoint**: Foundation ready — US1, US2, US3, and US4 can now be implemented in parallel.

---

## Phase 3: User Story 1 — Dev Server, Live Reload & Docs Preview Closure (Priority: P1) 🎯 MVP

**Goal**: Prove `docs:build`, `docs:preview`, and `docs:dev` run cleanly on 100% Bun `1.5.0` with zero broken internal links and zero sentinel-secret leaks.

**Independent Test**: Run `bun run docs:build && bun run scripts/verify-docs-dev.ts` and confirm exit `0`, startup `< 15000 ms`, `brokenInternalLinks: []`, and `secretLeakCount: 0`.

- [X] T005 [US1] Implement `scripts/verify-docs-dev.ts` to run `bun run docs:build`, start/stop `docs:preview` and `docs:dev` via `bun --bun --no-env-file` (no `node`), inject a temporary sentinel env secret to assert non-exposure, and emit `DevDocsSmokeResult` fields (`data-model.md#DevDocsSmokeResult.bunVersion`, `DevDocsSmokeResult.nodeInvoked`, `DevDocsSmokeResult.docsBuildMs`, `DevDocsSmokeResult.docsPreviewStartupMs`, `DevDocsSmokeResult.docsDevStartupMs`, `DevDocsSmokeResult.brokenInternalLinks`, `DevDocsSmokeResult.secretLeakCount`)
- [X] T006 [US1] Add an internal link auditor inside `scripts/verify-docs-dev.ts` scanning `docs/.vitepress/config.mts` sidebar links and Markdown internal links under `docs/guide/`, `docs/adr/`, and `docs/research/` (compensating for `ignoreDeadLinks: true`)
- [X] T007 [US1] Add a clean dev-server error/shutdown check in `scripts/verify-docs-dev.ts` verifying both `docs:preview` and `docs:dev` exit cleanly on `SIGTERM` with zero orphan processes
- [X] T008 [US1] Execute `bun run scripts/verify-docs-dev.ts` and capture raw output in `docs/research/gate-e/raw/us1-dev-docs.json` (plus explicit status for `examples/gate-b-fixture` Vite HMR under Bun `1.5.0`, or `NOT RUN` with concrete reason)
- [X] T009 [US1] Document architecture, commands, known limits, benchmark summary, and explicit `#evaluation` verdict (`Pass` / `Adjust` / `Defer`) in `docs/research/gate-e/us1-dev-docs.md`

**Checkpoint**: US1 complete with all 4 ADR-11 pillars verified independently.

---

## Phase 4: User Story 2 — External Deployment & Proxy Verification Checklist (Priority: P1)

**Goal**: Provide a production operator deployment checklist and prove idempotent multi-signal shutdown drain (`SIGTERM` + `SIGINT`) under active HTTP/SSE/WS load.

**Independent Test**: Run `bun run scripts/verify-signal-shutdown.ts` and confirm exit `0`, HTTP `503` pre-upgrade drain rejection, exact-once cleanup, and exit `< 2000 ms`.

- [X] T010 [P] [US2] Author operator deployment & proxy verification checklist in `docs/guide/deployment.md` covering streaming headers (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`), drain sequence & `stopGracePeriod`, JIT warmup probes, `ADR-07` process-isolation revisit triggers, and `NOT RUN` table for external managed proxies/orchestrators per `contracts/gate-e-verification.md` §3
- [X] T011 [P] [US2] Register `/guide/deployment` in the `/guide/` sidebar inside `docs/.vitepress/config.mts`
- [X] T012 [US2] Implement `scripts/verify-signal-shutdown.ts` spawning a local Velora realtime fixture subprocess, opening concurrent HTTP/SSE/WS traffic, sending `SIGTERM` immediately followed by `SIGINT`, and asserting idempotent drain, HTTP `503` pre-upgrade rejection, exact-once cleanup, and bounded exit (`< 2000 ms`)
- [X] T013 [US2] Confirm existing `packages/transport-elysia/tests/realtime-shutdown.test.ts` remains passing with zero skipped assertions
- [X] T014 [US2] Execute `bun run scripts/verify-signal-shutdown.ts` and record raw drain latency and cleanup counts in `docs/research/gate-e/raw/us2-signal-shutdown.json` (external managed proxy & `k8s`/`systemd` orchestrator soak explicitly marked `NOT RUN` with reason)
- [X] T015 [US2] Document flow, commands, `NOT RUN` boundaries, benchmark results, and explicit `#evaluation` verdict in `docs/research/gate-e/us2-deployment-shutdown.md`

**Checkpoint**: US2 complete with all 4 ADR-11 pillars verified independently.

---

## Phase 5: User Story 3 — Release Packaging & Distribution Dry-Run Readiness (Priority: P2)

**Goal**: Add explicit `"files"` allowlists to all 4 packages (keeping `"private": true`), pack local tarballs, audit licenses/SBOM, and verify an isolated external consumer install with zero registry publish calls.

**Independent Test**: Run `bun run scripts/verify-pack-dryrun.ts` and confirm exit `0`, `private: true` on all packages, `forbiddenMatches: []`, MIT-compatible licenses only, and passing consumer `tsc --noEmit` + `doct-velora verify --json`.

- [X] T016 [P] [US3] Add explicit `"files"` allowlist (`["src", "README.md", "LICENSE"]` or matching repo contents) while preserving `"private": true` in `packages/core/package.json`
- [X] T017 [P] [US3] Add explicit `"files"` allowlist while preserving `"private": true` in `packages/renderer-react/package.json`
- [X] T018 [P] [US3] Add explicit `"files"` allowlist while preserving `"private": true` in `packages/transport-elysia/package.json`
- [X] T019 [P] [US3] Add explicit `"files"` allowlist while preserving `"private": true` in `packages/cli/package.json`
- [X] T020 [US3] Implement `scripts/verify-pack-dryrun.ts` to pack all 4 `@doct-velora/*` packages into a temp directory (`bun pm pack`, zero publish), enforce `AlphaPackageAudit` constraints (`data-model.md#AlphaPackageAudit.name`, `AlphaPackageAudit.version`, `AlphaPackageAudit.private`, `AlphaPackageAudit.tarballPath`, `AlphaPackageAudit.tarballBytes`, `AlphaPackageAudit.includedFiles`, `AlphaPackageAudit.forbiddenMatches`, `AlphaPackageAudit.licenseCheck`), install local tarballs into an isolated temp consumer directory, and verify runtime imports, `tsc --noEmit`, and `doct-velora verify --json` (exit `0`)
- [X] T021 [US3] Execute `bun run scripts/verify-pack-dryrun.ts` and capture archive byte sizes, file lists, and pack/install/check timings in `docs/research/gate-e/raw/us3-packaging.json`
- [X] T022 [US3] Document packaging allowlist, no-publish guardrail, ADR-10 pre-publish admin checklist, benchmark results, and explicit `#evaluation` verdict in `docs/research/gate-e/us3-packaging.md`

**Checkpoint**: US3 complete with all 4 ADR-11 pillars verified independently and zero publish side effects.

---

## Phase 6: User Story 4 — AI-DX Hypothesis Closure & Honest Reporting (Priority: P2)

**Goal**: Validate the Gate C ablation harness offline with zero LLM SDK runtime deps and emit an honest `VerificationClosureItem` rollup marking live comparative cells `NOT RUN` / `INCONCLUSIVE` when credentials are absent.

**Independent Test**: Run `bun run scripts/verify-ablation-closure.ts` and confirm exit `0` with deterministic offline validation and explicit `NOT RUN` / `INCONCLUSIVE` reporting.

- [X] T023 [US4] Implement `scripts/verify-ablation-closure.ts` verifying `examples/gate-c-fixture/harness/ablation-manifest.json`, zero LLM SDK deps in root & `packages/*/package.json`, and emitting `VerificationClosureItem` records (`data-model.md#VerificationClosureItem.id`, `VerificationClosureItem.sourceGate`, `VerificationClosureItem.status`, `VerificationClosureItem.evidencePath`, `VerificationClosureItem.reason`, `VerificationClosureItem.command`)
- [X] T024 [US4] Run `bun test examples/gate-c-fixture/tests/ablation-scorer.test.ts` to confirm scorer determinism with zero skipped tests
- [X] T025 [US4] Verify `scripts/verify-ablation-closure.ts` exits `0` when live LLM credentials are absent and never fabricates comparative metrics
- [X] T026 [US4] Execute `bun run scripts/verify-ablation-closure.ts` and capture raw rollup in `docs/research/gate-e/raw/us4-ablation-closure.json`
- [X] T027 [US4] Document credential-gated execution protocol, `INCONCLUSIVE` boundary, and explicit `#evaluation` verdict in `docs/research/gate-e/us4-ablation-closure.md`

**Checkpoint**: US4 complete with all 4 ADR-11 pillars verified independently.

---

## Phase 7: Polish, Gate E Exit Report & Cross-Cutting Verification

**Purpose**: Consolidate Gate E evidence, ensure zero unverified regressions, and sync roadmap/exit status.

- [X] T028 Write consolidated Gate E exit report in `docs/research/gate-e/evidence.md` following `GateEReport` state transition rules (`data-model.md#4-gateereport-state-transitions`), including the full US1–US4 4-pillar completeness matrix and complete `NOT RUN` closure table carried from Gates A–D
- [X] T029 Run full regression check: `bun run typecheck && bun run test && bun run docs:build` (exit `0`, zero skipped tests, zero `node` calls)
- [X] T030 Confirm via `git diff` that root and all `packages/*/package.json` retain `"private": true` and zero secrets/tarballs/scratch files were committed into the repository
- [X] T031 Update `docs/research/06-poc-roadmap-and-recommendation.md` Gate E row and `docs/.vitepress/config.mts` research sidebar with the final Gate E evidence links and verdict

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)** → **Phase 2 (Foundational)** → **Phases 3–6 (US1, US2, US3, US4 in parallel)** → **Phase 7 (Exit Report & Verification)**.
- **Note**: Because T011 edits `docs/.vitepress/config.mts` to add `/guide/deployment`, running US1's `T008` (`docs:build` + link audit) after T011 ensures the new deployment guide link is also verified.

### Parallel Opportunities

- Setup: `T002` and `T003` run in parallel.
- US2 docs: `T010` and `T011` can run in parallel with `T012`.
- US3 allowlists: `T016`, `T017`, `T018`, `T019` touch 4 independent `package.json` files and run in parallel.
- Stories `US1`, `US2`, `US3`, and `US4` have disjoint script and evidence paths and can proceed independently once Phase 2 passes.

### Suggested MVP Scope

- **MVP Increment**: Complete **Phase 1 + Phase 2 + Phase 3 (US1)** first to close the most visible ADR-14 gap (`docs:dev` / `docs:preview` / internal links on Bun `1.5.0`), then deliver **US2**, **US3**, and **US4** incrementally before Gate E exit (`Phase 7`).
