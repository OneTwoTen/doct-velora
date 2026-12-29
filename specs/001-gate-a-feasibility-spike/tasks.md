---

description: "Task list for Gate A — Feasibility Spike"
---

# Tasks: Gate A — Feasibility Spike

**Input**: Design documents from `/specs/001-gate-a-feasibility-spike/`

**Prerequisites**: plan.md (required), spec.md (required for user stories)

**Tests**: Test tasks are included because `spec.md` explicitly requires independently executable verification for all 5 user stories (SC-001) and `AGENTS.md` requires all checks to run unmodified.

**Per-Feature Completeness (ADR-11 / Constitution v1.1.0 Principle VIII, FR-014, SC-008)**: Every user story phase MUST include all four mandatory pillars — (a) detailed Documentation, (b) full Tests, (c) detailed Benchmark run & raw capture (or explicit `NOT RUN`/`N/A` + reason), (d) structured Evaluation (`Pass`/`Adjust`/`Defer`/`Reject`) — before its checkpoint.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- **Spike-only single project**: `spikes/gate-a/server/`, `spikes/gate-a/client/`, `spikes/gate-a/tests/`, `spikes/gate-a/bench/`, `spikes/gate-a/scripts/`
- Evidence: `docs/research/gate-a/`
- **NO `packages/` directory, NO CLI surface, NO reusable framework code** (AGENTS.md, Constitution Principle VII)
- Per-feature docs/evaluation: `docs/research/gate-a/features/`; raw benchmark output: `docs/research/gate-a/raw/`

## Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11)*

| Feature Item | (a) Documentation | (b) Tests | (c) Benchmarks + raw capture | (d) Evaluation |
| --- | --- | --- | --- | --- |
| US1 | T019 `docs/research/gate-a/features/us1-api-csr.md` | T013, T014 | T020 `docs/research/gate-a/raw/us1-api-csr.json` | T021 `us1-api-csr.md#evaluation` |
| US2 | T027 `docs/research/gate-a/features/us2-ssr-hydration.md` | T022, T023 | T028 `docs/research/gate-a/raw/us2-ssr-hydration.json` | T029 `us2-ssr-hydration.md#evaluation` |
| US3 | T033 `docs/research/gate-a/features/us3-ws-backpressure.md` | T030 | T034 `docs/research/gate-a/raw/us3-ws-backpressure.json` | T035 `us3-ws-backpressure.md#evaluation` |
| US4 | T039 `docs/research/gate-a/features/us4-sse-cancellation.md` | T036 | T040 `docs/research/gate-a/raw/us4-sse-cancellation.json` | T041 `us4-sse-cancellation.md#evaluation` |
| US5 | T049 `docs/research/gate-a/features/us5-build-routing-mixed.md` | T042, T043, T052–T053 checks | T050 `docs/research/gate-a/raw/us5-build-routing-mixed.json` | T051 `us5-build-routing-mixed.md#evaluation` |

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Isolated spike project initialization with pinned versions and tool availability check

- [ ] T001 Create spike-only directory tree `spikes/gate-a/{server/services,server/ssr,server/realtime,client/components,tests,bench,scripts}` and `docs/research/gate-a/raw/` per `specs/001-gate-a-feasibility-spike/plan.md`
- [ ] T002 Create `spikes/gate-a/package.json` with `"private": true`, exact pinned versions `bun 1.4.5` (runtime), `elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6`, local `typescript` and `playwright` devDependencies, MIT-compatible licenses only, and scripts `dev`, `build:vite`, `build:bun`, `test`, `test:e2e`, `bench`
- [ ] T003 [P] Create `spikes/gate-a/tsconfig.json` with strict TypeScript and React 19 JSX settings; verify host `bun --version`, `node --version`, `uname -a` and absence of `oha`/`autocannon`/`k6`/global `playwright`/`tsc`, recording results in `docs/research/gate-a/evidence.md`
- [ ] T004 [P] Create `spikes/gate-a/.env.example` with a sentinel server-only key and single-`.env` contract documenting the Bun preload vs Vite `loadEnv()` double-loading pitfall (ADR-02); run `bun install` in `spikes/gate-a/` and record resolved versions
- [ ] T005 [P] Create `spikes/gate-a/.gitignore` excluding `node_modules/`, `dist/`, and `.env` so no secret file is committed

**Checkpoint**: Isolated spike scaffold with pinned dependencies installed; no `packages/` or CLI files exist.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core Elysia server, shared fixture/auth-free service boundary, Vite 8 SSR+client pipeline, and graceful shutdown that ALL user stories depend on

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [ ] T006 Create `spikes/gate-a/server/services/items.ts` with deterministic in-memory `API Item` fixture (`id`, `title`, `status` only) and per-test factory to avoid shared mutable global state (Constitution Principle VI)
- [ ] T007 [P] Create `spikes/gate-a/server/app.ts` exporting the Elysia `1.4.34` app instance as the single source of truth for `@elysiajs/eden 1.4.9` `typeof app` inference (no transport abstraction, native Elysia escape hatch only)
- [ ] T008 [P] Create `spikes/gate-a/server/routes.ts` with a static route table for API, `/ssr`, `/csr`, `/ws`, `/sse`, routing-matrix paths, and structured JSON 404 handler; resolved at startup, not per request (Principle V)
- [ ] T009 Create `spikes/gate-a/vite.config.ts` for Vite `8.4.6` dev and prod SSR+client pipeline on Node `v22.23.1` using Environment API (`RunnableDevEnvironment`/`ModuleRunner`), explicitly never invoking `bun --bun vite` (ADR-02)
- [ ] T010 [P] Create `spikes/gate-a/scripts/check-boundary.ts` to mechanically assert that client bundles and SSR HTML contain no server-only env names/values or stack traces (Principle VI)
- [ ] T011 Create `spikes/gate-a/server/index.ts` implementing `SIGTERM`/`SIGINT` graceful shutdown: stop accepting new connections, close/drain HTTP + WebSocket + SSE within declared `10s` timeout, exit code `0` (FR-010)
- [ ] T012 [P] Create `spikes/gate-a/scripts/run-all.sh` with the exact reproducible command sequence (install, checks, tests, E2E, builds, benchmarks) referenced by `docs/research/gate-a/evidence.md`

**Checkpoint**: Foundation ready — user story implementation can now begin in parallel.

---

## Phase 3: User Story 1 - Single-Server JSON API & CSR Route (Priority: P1) 🎯 MVP

**Goal**: One Bun/Elysia process serves a deterministic JSON API and a React 19 client-rendered dashboard fetched through Eden typed inference, with no extra dev proxy.

**Independent Test**: Start `spikes/gate-a/server/index.ts`; `GET /api/health` and `GET /api/items` return JSON with correct status/content-type, unknown API path returns structured 404 JSON, and `GET /csr` mounts the React 19 client bundle with zero console errors while displaying `/api/items` data.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [ ] T013 [P] [US1] Write `bun test` cases for `/api/health`, `/api/items` status/content-type/deterministic shape, and structured 404 JSON in `spikes/gate-a/tests/api.test.ts`
- [ ] T014 [P] [US1] Write Playwright E2E test asserting `GET /csr` React 19 mount with zero console errors and rendered `/api/items` data in `spikes/gate-a/tests/e2e.spec.ts` (US1 section)

### Implementation for User Story 1

- [ ] T015 [P] [US1] Implement `/api/health` and `/api/items` using the `API Item` fixture in `spikes/gate-a/server/app.ts` (deterministic response shapes, FR-002)
- [ ] T016 [US1] Add structured JSON 404 handling for unknown API paths in `spikes/gate-a/server/routes.ts` (acceptance scenario 3)
- [ ] T017 [US1] Create typed Eden client wrapper from `typeof app` in `spikes/gate-a/client/entry-csr.tsx`, asserting no `any` in API call inference
- [ ] T018 [US1] Implement `spikes/gate-a/client/components/ItemsDashboard.tsx` CSR dashboard that fetches `/api/items` and renders `id`, `title`, `status`

### Completeness Deliverables for User Story 1 (MANDATORY — ADR-11)

- [ ] T019 [P] [US1] (a) Documentation: write detailed `docs/research/gate-a/features/us1-api-csr.md` covering architecture/flow, `/api/health` + `/api/items` + structured 404 + `/csr` contracts, pinned versions/config, known limits, and exact repro commands
- [ ] T020 [P] [US1] (c) Benchmark: run reproducible HTTP JSON/CSR benchmark (exact versions, HW/OS, command, throughput + p50/p95/p99, memory/CPU) and capture raw output to `docs/research/gate-a/raw/us1-api-csr.json`, compared to the declared baseline (`N/A` + reason before first spike run)
- [ ] T021 [P] [US1] (d) Evaluation: write structured `## Evaluation` in `docs/research/gate-a/features/us1-api-csr.md` with trade-offs, US1 scenarios + SC-001/performance budget check, risks/bottlenecks, evidence paths, and `Pass`/`Adjust`/`Defer`/`Reject` verdict

**Checkpoint**: User Story 1 is fully functional, independently testable, and all 4 ADR-11 pillars are complete (MVP increment).

---

## Phase 4: User Story 2 - React 19 SSR Route with Data & Hydration (Priority: P1)

**Goal**: `/ssr` embeds server-fetched item data once in initial HTML with CSP nonce, XSS-safe serialization, pre-flight status decision, and clean React 19 hydration with zero mismatch warnings.

**Independent Test**: `GET /ssr` returns HTML containing server-rendered item data with correct status, `check-boundary.ts` reports no env/stack leak, and Playwright reports 0 hydration mismatch warnings plus working client-side interaction without full reload.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [ ] T022 [P] [US2] Write `bun test` cases for `/ssr` HTML data embedding (single occurrence), pre-flight 4xx/5xx status lock-in, malformed JSON/timeout error response without stack trace or env leak in `spikes/gate-a/tests/ssr.test.ts`
- [ ] T023 [P] [US2] Write Playwright E2E assertions for zero hydration mismatch warnings, zero duplicate fetches during hydration, and client-side control interaction without full page reload in `spikes/gate-a/tests/e2e.spec.ts` (US2 section)

### Implementation for User Story 2

- [ ] T024 [US2] Implement pre-flight data/status loading via `app.handle(Request)` and React 19 `renderToReadableStream` in `spikes/gate-a/server/ssr/render.tsx` (ADR-04 option 1, R4 mitigation)
- [ ] T025 [US2] Add per-response CSP nonce, HTML escaping, and `<` → `\u003c` JSON script embedding in `spikes/gate-a/server/ssr/render.tsx`; add `spikes/gate-a/server/ssr/error-boundary.tsx` for post-stream error fallback
- [ ] T026 [US2] Implement `spikes/gate-a/client/components/SsrPage.tsx` and `spikes/gate-a/client/entry-ssr-hydrate.tsx` using `hydrateRoot` with dehydrated data and an interactive client-side control

### Completeness Deliverables for User Story 2 (MANDATORY — ADR-11)

- [ ] T027 [P] [US2] (a) Documentation: write detailed `docs/research/gate-a/features/us2-ssr-hydration.md` covering pre-flight status flow, SSR HTML/dehydrated-data contract, CSP nonce/version config, known limits, and exact repro commands
- [ ] T028 [P] [US2] (c) Benchmark: run reproducible SSR render + hydration benchmark (`spikes/gate-a/bench/ssr-ws-p99.ts` SSR branch), capturing raw p50/p95/p99, build/bundle/hydration metrics with versions, HW/OS, commands to `docs/research/gate-a/raw/us2-ssr-hydration.json` vs declared baseline
- [ ] T029 [P] [US2] (d) Evaluation: write structured `## Evaluation` in `docs/research/gate-a/features/us2-ssr-hydration.md` with trade-offs, US2 scenarios + SC-002/SC-008 and budget check, risks/bottlenecks, evidence paths, and `Pass`/`Adjust`/`Defer`/`Reject` verdict

**Checkpoint**: User Stories 1 AND 2 work independently with clean hydration and no leaks.

---

## Phase 5: User Story 3 - WebSocket Echo & Broadcast with Backpressure (Priority: P2)

**Goal**: Verify Elysia/Bun `.ws()` echo and broadcast with explicit local-only semantics, declared slow-consumer backpressure policy, and clean disconnect cleanup.

**Independent Test**: Connect two WS clients to `/ws`, verify echo + broadcast with sender metadata, attach a slow consumer, confirm declared backpressure policy applies with 0 uncaught exceptions and bounded queues, and disconnect mid-broadcast to confirm subscription cleanup.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [ ] T030 [P] [US3] Write `bun test` cases for WS echo, broadcast with sender metadata, slow-consumer backpressure (bounded queue/memory, 0 uncaught exceptions), binary/oversized frame rejection, and mid-broadcast disconnect cleanup in `spikes/gate-a/tests/realtime.test.ts` (US3 section)

### Implementation for User Story 3

- [ ] T031 [US3] Implement `/ws` Elysia `.ws()` echo/broadcast with local-only subscription registry in `spikes/gate-a/server/realtime/ws.ts` (FR-005, Principle II)
- [ ] T032 [US3] Implement declared backpressure policy using `backpressureLimit`, `drain`, and `ws.pause()`/close in `spikes/gate-a/server/realtime/ws.ts`; record exact limit and policy in `docs/research/gate-a/evidence.md` (FR-006, ADR-07)

### Completeness Deliverables for User Story 3 (MANDATORY — ADR-11)

- [ ] T033 [P] [US3] (a) Documentation: write detailed `docs/research/gate-a/features/us3-ws-backpressure.md` covering local-only semantics, subscription lifecycle flow, `/ws` frame contract, `backpressureLimit`/`drain`/`ws.pause()` config, known limits, and exact repro commands
- [ ] T034 [P] [US3] (c) Benchmark: run reproducible WS slow-consumer/backpressure benchmark (`spikes/gate-a/bench/mixed-load.ts` WS branch + `spikes/gate-a/bench/ssr-ws-p99.ts`), capturing raw throughput, p50/p95/p99, queue/memory/CPU with versions, HW/OS, commands to `docs/research/gate-a/raw/us3-ws-backpressure.json` vs declared policy baseline
- [ ] T035 [P] [US3] (d) Evaluation: write structured `## Evaluation` in `docs/research/gate-a/features/us3-ws-backpressure.md` with trade-offs, US3 scenarios + SC-003/SC-008 and queue/memory budget check, risks/bottlenecks, evidence paths, and `Pass`/`Adjust`/`Defer`/`Reject` verdict

**Checkpoint**: User Stories 1–3 are independently functional and testable.

---

## Phase 6: User Story 4 - SSE Stream with Client Abort Cancellation (Priority: P2)

**Goal**: `/sse` emits ordered events in valid `text/event-stream` framing and terminates its producer exactly once on client abort or server shutdown.

**Independent Test**: Open `GET /sse`, verify ordered events with initial id/timestamp, abort connection and verify `AbortSignal` fires with cleanup counter incrementing exactly once, then verify all streams close on shutdown.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [ ] T036 [P] [US4] Write `bun test` cases for SSE framing/ordering, client abort producer termination and exactly-once cleanup counter, and shutdown stream closure in `spikes/gate-a/tests/realtime.test.ts` (US4 section)

### Implementation for User Story 4

- [ ] T037 [US4] Implement `/sse` Elysia `sse()` ordered generator with initial event id/timestamp and `AbortSignal` producer loop in `spikes/gate-a/server/realtime/sse.ts` (FR-007)
- [ ] T038 [US4] Wire SSE active-stream registry and per-connection cleanup counter to `SIGTERM`/`SIGINT` shutdown in `spikes/gate-a/server/index.ts` (acceptance scenario 3, SC-004)

### Completeness Deliverables for User Story 4 (MANDATORY — ADR-11)

- [ ] T039 [P] [US4] (a) Documentation: write detailed `docs/research/gate-a/features/us4-sse-cancellation.md` covering ordered producer flow, `text/event-stream` framing contract, `AbortSignal`/cleanup-counter config, local-only limits, and exact repro commands
- [ ] T040 [P] [US4] (c) Benchmark: run reproducible SSE event-throughput + abort-cleanup benchmark (`spikes/gate-a/bench/mixed-load.ts` SSE branch), capturing raw event timing, cleanup latency, memory/CPU with versions, HW/OS, commands to `docs/research/gate-a/raw/us4-sse-cancellation.json` vs declared baseline (`NOT RUN` + reason for unbounded no-abort producer)
- [ ] T041 [P] [US4] (d) Evaluation: write structured `## Evaluation` in `docs/research/gate-a/features/us4-sse-cancellation.md` with trade-offs, US4 scenarios + SC-004/SC-008 and budget check, risks/bottlenecks, evidence paths, and `Pass`/`Adjust`/`Defer`/`Reject` verdict

**Checkpoint**: User Stories 1–4 are independently functional and testable.

---

## Phase 7: User Story 5 - Tooling & Build Comparison, Routing, Shutdown, Mixed-Load Baseline (Priority: P2)

**Goal**: Produce reproducible decision evidence for ADR-02 (Vite 8 vs `Bun.build` + `.env` pitfall), ADR-03 (thin file-based vs TanStack Router), ADR-04 (R1 p99 under SSR), ADR-07 (WS backpressure + mixed-load p99), routing matrix, and graceful shutdown.

**Independent Test**: Run documented build commands, routing/shutdown tests, `tsc --noEmit` type assertions, and mixed-load harness; record exact versions, hardware/OS, commands, and raw results in `docs/research/gate-a/` with unrun items labeled `NOT RUN`.

### Tests for User Story 5 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [ ] T042 [P] [US5] Write `bun test` routing-matrix cases (static, dynamic param, nested, SSR, CSR, API, 404 precedence) and SIGTERM/SIGINT shutdown exit-code-`0` test in `spikes/gate-a/tests/routing-shutdown.test.ts`
- [ ] T043 [P] [US5] Write type-level assertions and `tsc --noEmit` check ensuring Eden `typeof app` does not degrade to `any` for params/body/search in `spikes/gate-a/client/router.ts` and `spikes/gate-a/client/entry-csr.tsx` (ADR-03)

### Implementation for User Story 5

- [ ] T044 [US5] Implement thin static route/UI mapping PoC for ADR-03 in `spikes/gate-a/client/router.ts` and document routing precedence matrix without custom HTTP router code (FR-009)
- [ ] T045 [P] [US5] Implement `spikes/gate-a/scripts/build-bun.ts` (`Bun.build` on the same `spikes/gate-a/client/entry-csr.tsx` entry) and compare against `vite build` on wall time, artifact size, SSR compatibility, and caveats for ADR-02 (FR-008)
- [ ] T046 [US5] Run `.env` pitfall experiment (ADR-02) comparing Bun preload vs Vite `loadEnv()` in `spikes/gate-a/scripts/check-boundary.ts` and `spikes/gate-a/scripts/run-all.sh`; confirm `bun --bun vite` is NOT used
- [ ] T047 [P] [US5] Implement Bun native mixed-load harness in `spikes/gate-a/bench/mixed-load.ts` covering HTTP JSON, SSR, WebSocket, and SSE concurrently (substitute for absent `oha`/`autocannon`/`k6`, explicitly noted in evidence)
- [ ] T048 [P] [US5] Implement `spikes/gate-a/bench/ssr-ws-p99.ts` to measure WS/SSE p99 under CPU-bound SSR load and a `spikes/gate-a/bench/emit-results.ts` raw-output writer for `docs/research/gate-a/raw/` (ADR-04 R1, ADR-07)

### Completeness Deliverables for User Story 5 (MANDATORY — ADR-11)

- [ ] T049 [P] [US5] (a) Documentation: write detailed `docs/research/gate-a/features/us5-build-routing-mixed.md` covering Vite vs `Bun.build` decision flow, routing precedence matrix, shutdown contract, mixed-load workload config, pinned versions, known limits, and exact repro commands
- [ ] T050 [P] [US5] (c) Benchmark: run detailed build comparison (Vite `8.4.6` vs `Bun.build`, median 3 runs, wall time + artifact bytes) and mixed-load harness, comparing against declared baseline (`vite build` as provisional baseline; `oha`/`autocannon`/`k6`: `NOT RUN` + reason) and capturing raw output to `docs/research/gate-a/raw/us5-build-routing-mixed.json`
- [ ] T051 [P] [US5] (d) Evaluation: write structured `## Evaluation` in `docs/research/gate-a/features/us5-build-routing-mixed.md` with trade-offs, ADR-02/03/04/07 decision inputs, US5 scenarios + SC-005–SC-008 and budget check, risks/bottlenecks, evidence paths, and `Pass`/`Adjust`/`Defer`/`Reject` verdict

**Checkpoint**: All 5 user stories are independently functional, measured, and evidenced.

---

## Phase 8: Verification, Evidence Recording & Gate A Exit Checklist

**Purpose**: Full reproducibility record, constitution re-check, and Gate A exit decision

- [ ] T052 Run all `bun test` suites in `spikes/gate-a/tests/` and all Playwright E2E specs; record exact commands and exit statuses, fixing any defect rather than skipping checks (Constitution Principle VI)
- [ ] T053 [P] Run `spikes/gate-a/scripts/check-boundary.ts`, `tsc --noEmit`, `vite build`, and `bun run spikes/gate-a/scripts/build-bun.ts`; capture raw stdout/stderr to `docs/research/gate-a/raw/`
- [ ] T054 [P] Write `docs/research/gate-a/evidence.md` with exact Bun/Elysia/Eden/React/Vite/TypeScript/Playwright versions, hardware/OS (`uname -a`), all commands, workloads, raw outputs, explicit `NOT RUN` labels for absent external load tools (`oha`, `autocannon`, `k6`) or unmeasured metrics, and clear facts-vs-hypotheses separation (FR-012, SC-006, SC-007)
- [ ] T055 Record ADR-02 / ADR-03 / ADR-04 / ADR-07 decision inputs in `docs/research/gate-a/evidence.md` with source links and measured outcomes; note distribution identity `doct-velora` (ADR-10 Accepted) with zero public publish
- [ ] T056 [P] (a) Documentation — cross-feature rollup: verify `docs/research/gate-a/features/us1-api-csr.md` through `us5-build-routing-mixed.md` each contain architecture/flow, contract/API, config, known limits, and repro commands (FR-014)
- [ ] T057 [P] (b) Tests — cross-feature rollup: confirm every test suite from US1–US5 ran with 0 skipped/disabled checks and record exact commands + exit statuses in `docs/research/gate-a/evidence.md` (FR-014, SC-008)
- [ ] T058 [P] (c) Benchmarks — cross-feature rollup: confirm raw captures `docs/research/gate-a/raw/us1-api-csr.json` through `us5-build-routing-mixed.json` contain scenario, exact versions, HW/OS, commands, raw metrics vs baseline, or explicit `NOT RUN`/`N/A` + reason (FR-014, Principle IV)
- [ ] T059 [P] (d) Evaluation — cross-feature rollup: confirm `## Evaluation` in all 5 feature docs records trade-offs, acceptance criteria & performance budget check, risks/bottlenecks, and `Pass`/`Adjust`/`Defer`/`Reject` verdict with evidence paths (FR-014, SC-008)
- [ ] T060 Verify Gate A Exit Checklist against `spec.md` SC-001–SC-008 and Constitution v1.1.0 Principles I–VIII (ADR-11) + AGENTS.md guardrails (no `packages/`, no CLI, no custom router/UI engine/bundler/LLM SDK/distributed queue, no secret leaks, 0 hydration mismatches, graceful shutdown exit `0` within `10s`, 4-pillar completeness for every US1–US5 item)

**Checkpoint**: Gate A evidence complete; proceed to Gate B only after all acceptance criteria are verified and recorded.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3–7)**: All depend on Foundational phase completion
  - US1 → US2 share the Elysia app and client entry; US3–US5 can proceed in parallel with US2 once Phase 2 is complete
  - US5 depends on US1–US4 endpoints existing for routing matrix, mixed-load, and shutdown verification, though its harness/build scripts can be authored in parallel
- **Verification & Evidence (Phase 8)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Foundational (Phase 2) - No dependencies on other stories
- **User Story 2 (P2)**: Can start after Foundational (Phase 2) - Uses `/api/items` from US1 for SSR data embedding; independently testable via fixture
- **User Story 3 (P2)**: Can start after Foundational (Phase 2) - No dependencies on US1/US2
- **User Story 4 (P2)**: Can start after Foundational (Phase 2) - Integrates with shutdown in T011; independently testable
- **User Story 5 (P2)**: Depends on US1–US4 endpoints for routing matrix and mixed-load baseline; build/type PoCs (T043, T045) can run in parallel

### Within Each User Story

- Tests MUST be written and FAIL before implementation
- All 4 ADR-11 pillars (Documentation, Tests, Benchmarks, Evaluation) MUST complete before a story's checkpoint
- Models/fixtures before services
- Services before endpoints
- Core implementation before integration
- Story complete before moving to next priority

### Parallel Opportunities

- All Setup tasks marked [P] can run in parallel
- All Foundational tasks marked [P] can run in parallel (within Phase 2)
- Once Foundational phase completes, US3 and US4 can run fully in parallel with US2
- Tests marked [P] within each story can be written in parallel
- Benchmark harnesses T047 and T048 can be authored in parallel

---

## Parallel Example: User Story 1

```bash
# Launch all tests for User Story 1 together (written FIRST, must FAIL):
Task: "Write bun test cases for /api/health, /api/items, structured 404 in spikes/gate-a/tests/api.test.ts"
Task: "Write Playwright E2E test for /csr mount in spikes/gate-a/tests/e2e.spec.ts"

# Launch independent implementation files together:
Task: "Implement /api/health and /api/items in spikes/gate-a/server/app.ts"
Task: "Implement typed Eden client wrapper in spikes/gate-a/client/entry-csr.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL - blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Test User Story 1 independently
5. Record partial evidence in `docs/research/gate-a/evidence.md`

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add User Story 1 → Test independently → MVP proof
3. Add User Story 2 → Test SSR/hydration independently
4. Add User Story 3 → Test WS backpressure independently
5. Add User Story 4 → Test SSE abort independently
6. Add User Story 5 → Measure build/routing/shutdown/mixed-load decision inputs
7. Complete Phase 8 → Evidence + Gate A Exit Checklist

### Parallel Team Strategy

With multiple developers:

1. Team completes Setup + Foundational together
2. Once Foundational is done:
   - Developer A: User Stories 1 + 2 (API, CSR, SSR/hydration)
   - Developer B: User Stories 3 + 4 (WS backpressure, SSE abort)
   - Developer C: User Story 5 harnesses and build comparison scripts (after endpoints land)
3. Stories integrate under the single `spikes/gate-a/server/app.ts` without cross-story coupling

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story must be independently completable and testable
- Verify tests fail before implementing
- Commit after each task or logical group (do NOT commit `plan.md`/`tasks.md` until reviewed)
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence
- `oha`/`autocannon`/`k6`/global `playwright`/`tsc` are absent on host; Bun native harness + local devDependencies are used, and any unrun tool/metric is recorded as `NOT RUN`
