# Tasks: Gate C — AI-DX Vertical Slice

**Input**: Design documents from `specs/003-gate-c-ai-dx-slice/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)
**Governance**: Constitution `v1.1.1` (Principles I–VIII; ADR-11 4-pillar completeness, ADR-12 Bun `1.5.x`, ADR-13 100% Bun toolchain).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Maps to user story (`[US1]`–`[US5]`)
- All tasks include exact repository-relative file paths.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create isolated Gate C fixture and research directory structure without touching Gate B fixtures or evidence.

- [x] T001 Create `examples/gate-c-fixture/` scaffold (`package.json`, `app/routes/home.tsx`, `app/routes/about.tsx`, `shared/contracts.ts`, `server/data.ts`, `velora.config.ts`) with zero LLM dependencies
- [x] T002 [P] Create `docs/research/gate-c/raw/` directory and capture environment baseline (`bun --version`, `uname -a`, timestamp) in `docs/research/gate-c/raw/env-baseline.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Extend shared core types and CLI command union so US1–US5 can build cleanly and independently.

- [x] T003 Extend `VeloraErrorCode` and `GenericDiagnostic` in `packages/core/src/errors.ts` with `VELORA_SEO_MISSING`, `VELORA_SCHEMA_INVALID`, `VELORA_BACKPRESSURE_TIMEOUT`, `VELORA_PERF_BUDGET_EXCEEDED`, and `VELORA_CONTEXT_SCOPE_INVALID` (per `data-model.md` §2 `DiagnosticCatalogEntry.code`)
- [x] T004 Extend `CliCommand` union in `packages/core/src/types.ts` to `'check' | 'test' | 'verify' | 'context' | 'diagnostics'` (per `data-model.md` §3 `CliEvent.command`) while keeping Gate B `schemaVersion: 1` reports backward compatible

**Checkpoint**: Foundation ready — US1–US5 can proceed in order (or US1/US2/US3 in parallel).

---

## Phase 3: User Story 1 — Scoped Context Manifest (Priority: P1) 🎯 MVP

**Goal**: Provide a deterministic, cycle-safe scoped context manifest command (`doct-velora context [--scope <path>] [--json]`) that returns only relevant files, roles, boundary flags, and diagnostic codes while rejecting path traversal and excluding `.env`/secrets/lockfiles/build artifacts.

**Independent Test**: `bun test packages/cli/tests/context-manifest.test.ts`

### Tests for User Story 1

- [x] T005 [P] [US1] Write unit + integration + edge-case tests (scoping, byte-determinism, import cycles, path traversal exit `2`, `.env`/secret exclusion, boundary flag attribution, schema compliance against `contracts/context-manifest-v1.schema.json`) in `packages/cli/tests/context-manifest.test.ts`

### Implementation for User Story 1

- [x] T006 [US1] Implement `buildContextManifest` using TypeScript `7.1.2` `typescript/ast/scanner` and SHA-256 `Bun.CryptoHasher` in `packages/core/src/context-manifest.ts` enforcing `data-model.md` §1 (`ContextManifest.schemaVersion`, `status`, `exitCode`, `scope`, `entries`, `boundaryRules`, `relevantDiagnosticCodes`, `boundaryFlags`, `excludedCount`, `digest`, `summary`)
- [x] T007 [US1] Export `buildContextManifest` and types from `packages/core/src/index.ts`
- [x] T008 [US1] Implement `runContext` command handler in `packages/cli/src/commands/context.ts` and wire `context` subcommand + `--scope <path>` flag into `packages/cli/src/index.ts`

### Completeness Deliverables for User Story 1 (MANDATORY — ADR-11)

- [x] T009 [P] [US1] (Documentation) Write architecture/flow, contract, config, limits, and repro steps in `docs/research/gate-c/us1-context-manifest.md`
- [x] T010 [P] [US1] (Benchmarks) Create and run `examples/gate-c-fixture/bench/us1-context.ts` recording manifest latency and scope-reduction ratio vs full scan in `docs/research/gate-c/raw/us1-context.json`
- [x] T011 [P] [US1] (Evaluation) Write trade-offs, criteria check, risks, and verdict in `docs/research/gate-c/us1-context-manifest.md#evaluation`

**Checkpoint**: US1 independently verified — MVP slice complete.

---

## Phase 4: User Story 2 — Complete `VELORA_*` Diagnostics Catalog (Priority: P1)

**Goal**: Provide a single authoritative, machine-readable `VELORA_*` diagnostics catalog (`doct-velora diagnostics [--code <code>] [--json]`) with 100% parity across all emitted codes.

**Independent Test**: `bun test packages/cli/tests/diagnostics-catalog.test.ts`

### Tests for User Story 2

- [x] T012 [P] [US2] Write catalog unit + parity + invalid-code tests (validating `contracts/diagnostics-catalog-v1.schema.json`, non-empty fields, exact parity with `VeloraErrorCode`, unknown `--code` exit `2`) in `packages/cli/tests/diagnostics-catalog.test.ts`

### Implementation for User Story 2

- [x] T013 [US2] Create authoritative `DIAGNOSTIC_CATALOG` (`Readonly<Record<VeloraErrorCode, DiagnosticCatalogEntry>>`) and lookup helpers in `packages/core/src/diagnostics-catalog.ts` enforcing `data-model.md` §2 (`DiagnosticCatalogEntry.code`, `severity`, `category`, `summary`, `cause`, `hint`, `sinceGate`)
- [x] T014 [US2] Export `DIAGNOSTIC_CATALOG`, `listDiagnosticCatalog`, and `getDiagnosticCatalogEntry` from `packages/core/src/index.ts`
- [x] T015 [US2] Implement `runDiagnostics` command handler in `packages/cli/src/commands/diagnostics.ts` and wire `diagnostics` subcommand + `--code <code>` flag into `packages/cli/src/index.ts`

### Completeness Deliverables for User Story 2 (MANDATORY — ADR-11)

- [x] T016 [P] [US2] (Documentation) Write catalog contract, API, limits, and repro steps in `docs/research/gate-c/us2-diagnostics-catalog.md`
- [x] T017 [P] [US2] (Benchmarks) Create and run `examples/gate-c-fixture/bench/us2-diagnostics.ts` recording catalog query latency in `docs/research/gate-c/raw/us2-diagnostics.json`
- [x] T018 [P] [US2] (Evaluation) Write trade-offs, criteria check, risks, and verdict in `docs/research/gate-c/us2-diagnostics-catalog.md#evaluation`

**Checkpoint**: US1 and US2 independently verified.

---

## Phase 5: User Story 3 — Deterministic NDJSON & Agent Workflow (Priority: P2)

**Goal**: Add opt-in `--format ndjson` event streaming for multi-step CLI commands while keeping single-document `schemaVersion: 1` JSON default backward-compatible and syncing `AGENTS.md`.

**Independent Test**: `bun test packages/cli/tests/ndjson-contract.test.ts`

### Tests for User Story 3

- [x] T019 [P] [US3] Write NDJSON contract tests (valid JSON per line, monotonic `seq`, terminal `summary.exitCode` match, mid-run fail event, invalid `--format` exit `2`, Gate B default JSON backward compatibility) against `contracts/cli-ndjson-v1.schema.json` in `packages/cli/tests/ndjson-contract.test.ts`

### Implementation for User Story 3

- [x] T020 [US3] Implement deterministic NDJSON event emitter (`createNdjsonEmitter`, `serializeCliEvent`) in `packages/cli/src/ndjson.ts` enforcing `data-model.md` §3 (`CliEvent.schemaVersion`, `seq`, `command`, `type`, `phase`, `data`, `exitCode`)
- [x] T021 [US3] Wire `--format json|ndjson` flag into `packages/cli/src/index.ts` (preserving single-document JSON default and rejecting unknown format values with exit `2`)
- [x] T022 [US3] Update `AGENTS.md` to document Gate C `context`, `diagnostics`, `--format ndjson`, and exit codes cleanly with zero drift

### Completeness Deliverables for User Story 3 (MANDATORY — ADR-11)

- [x] T023 [P] [US3] (Documentation) Write workflow, NDJSON event contract, and repro steps in `docs/research/gate-c/us3-ndjson-workflow.md`
- [x] T024 [P] [US3] (Benchmarks) Create and run `examples/gate-c-fixture/bench/us3-ndjson.ts` comparing JSON vs NDJSON output size and latency in `docs/research/gate-c/raw/us3-ndjson.json`
- [x] T025 [P] [US3] (Evaluation) Write trade-offs, criteria check, risks, and verdict in `docs/research/gate-c/us3-ndjson-workflow.md#evaluation`

**Checkpoint**: US1, US2, and US3 independently verified.

---

## Phase 6: User Story 4 — Fixed-Harness Agent Repair Loop (T12) (Priority: P2)

**Goal**: Provide a reproducible `T12` harness demonstrating end-to-end localization of a seeded `VELORA_BOUNDARY_VIOLATION` via CLI JSON + context manifest, minimal repair inside an allowed whitelist, and rejection of out-of-scope edits or unresolved violations.

**Independent Test**: `bun test examples/gate-c-fixture/tests/t12-loop.test.ts`

### Tests for User Story 4

- [x] T026 [P] [US4] Write `T12` end-to-end harness tests (initial violation fail `1`, manifest isolation, valid whitelisted fix → exit `0`, out-of-scope edit rejected, unresolved violation rejected) in `examples/gate-c-fixture/tests/t12-loop.test.ts`

### Implementation for User Story 4

- [x] T027 [US4] Implement `runT12Harness` (isolated temp copy, seeded violation, `check` + `context` invocation, whitelist diff check, final verification) in `examples/gate-c-fixture/harness/t12-loop.ts`

### Completeness Deliverables for User Story 4 (MANDATORY — ADR-11)

- [x] T028 [P] [US4] (Documentation) Write `T12` harness flow, acceptance rules, and repro steps in `docs/research/gate-c/us4-t12-loop.md`
- [x] T029 [P] [US4] (Benchmarks) Record `N/A` rationale (functional correctness & diff-scope gate) in `docs/research/gate-c/us4-t12-loop.md`
- [x] T030 [P] [US4] (Evaluation) Write trade-offs, criteria check, risks, and verdict in `docs/research/gate-c/us4-t12-loop.md#evaluation`

**Checkpoint**: US4 (`T12`) independently verified.

---

## Phase 7: User Story 5 — Controlled Ablation Harness (`A1`–`A4` × `P1`–`P6`) (Priority: P3)

**Goal**: Deliver the declarative ablation manifest, independent acceptance/diff/tamper/variance scorer, and honest `NOT RUN` / `INCONCLUSIVE` reporting for live LLM cells when credentials are absent.

**Independent Test**: `bun test examples/gate-c-fixture/tests/ablation-scorer.test.ts`

### Tests for User Story 5

- [x] T031 [P] [US5] Write scorer unit tests (manifest completeness `A1`–`A4` × `P1`–`P6`, variance p50/p95/mean/stddev/CV math, unrelated edit counting, protected-file tamper guard, `NOT RUN`/`INCONCLUSIVE` status reporting) in `examples/gate-c-fixture/tests/ablation-scorer.test.ts`

### Implementation for User Story 5

- [x] T032 [P] [US5] Create declarative experiment manifest (`A1`–`A4` × `P1`–`P6`, fixed prompt templates, budgets, whitelists, `liveStatus: "NOT RUN"`) in `examples/gate-c-fixture/harness/ablation-manifest.json`
- [x] T033 [US5] Implement pure independent scorer (`scoreAblationTrace`, `aggregateAblationCell`, `buildAblationReport`) in `examples/gate-c-fixture/harness/ablation-scorer.ts` enforcing `data-model.md` §4

### Completeness Deliverables for User Story 5 (MANDATORY — ADR-11)

- [x] T034 [P] [US5] (Documentation) Write ablation protocol, controls, `NOT RUN` policy, and repro steps in `docs/research/gate-c/us5-ablation.md`
- [x] T035 [P] [US5] (Benchmarks) Export declarative live-run status snapshot in `docs/research/gate-c/raw/us5-ablation-plan.json` explicitly labeling all live LLM cells `STATUS: NOT RUN`
- [x] T036 [P] [US5] (Evaluation) Write trade-offs, honest `INCONCLUSIVE` live-comparison statement, risks, and verdict in `docs/research/gate-c/us5-ablation.md#evaluation`

---

## Phase 8: Polish & Cross-Cutting Verification

**Purpose**: Full regression, typecheck, and Gate C exit evidence report with 4-pillar matrix.

- [x] T037 Run full test regression across `packages/core/tests`, `packages/cli/tests`, `packages/transport-elysia/tests`, `packages/renderer-react/tests`, `examples/gate-b-fixture/tests`, and `examples/gate-c-fixture/tests` (0 fail, 0 skipped)
- [x] T038 Run `bunx tsc --noEmit` across the workspace to verify strict TypeScript `7.1.2` compilation
- [x] T039 Write `docs/research/gate-c/evidence.md` aggregating environment baseline, test counts, benchmark summary, `NOT RUN` inventory (live LLM ablations), and the US1–US5 4-pillar `FeatureCompletenessRecord` matrix
- [x] T040 Verify zero LLM SDK/runtime dependencies in workspace `package.json` files and zero regressions in `examples/gate-b-fixture/`

---

## Dependencies & Execution Order

- **Phase 1 (Setup)** → **Phase 2 (Foundational)** → **Phases 3–7 (US1–US5)** → **Phase 8 (Polish)**.
- US1, US2, US3 can proceed cleanly after Phase 2.
- US4 (`T12`) depends on US1 (`context`) and Gate B `check`.
- US5 (`ablation-scorer`) depends only on Phase 2 and can run independently.

## Parallel Opportunities

- Setup tasks `T001` and `T002` in parallel.
- After Phase 2: US1 (`context-manifest`), US2 (`diagnostics-catalog`), US3 (`ndjson`), and US5 (`ablation-manifest`) touch distinct files.
- Within every story, Documentation / Benchmarks / Evaluation deliverables (`[P]`) can run in parallel once implementation is verified.

## Summary

- **Total tasks**: 40 (`T001`–`T040`)
- **Per story**: Setup (2), Foundational (2), US1 (7), US2 (7), US3 (7), US4 (5), US5 (6), Polish (4)
- **MVP scope**: Phase 1 + Phase 2 + Phase 3 (US1 — Scoped Context Manifest)
