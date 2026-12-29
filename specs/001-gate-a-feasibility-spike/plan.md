# Implementation Plan: Gate A — Feasibility Spike

**Branch**: `001-gate-a-feasibility-spike` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-gate-a-feasibility-spike/spec.md`

**Note**: This plan is filled in by the `/speckit-plan` command; it governs only the Gate A spike. No framework packages, CLI surface, or reusable abstractions are created in this phase.

## Summary

Gate A proves that a single Bun `1.4.5` process hosting an Elysia `1.4.34` server can serve a typed JSON API (`@elysiajs/eden 1.4.9` inference via `typeof app`), React `19.3.1` SSR and CSR routes bundled through Vite `8.4.6` (Rolldown + Environment API), WebSocket echo/broadcast with a declared slow-consumer backpressure policy, and SSE with client-abort cancellation — plus graceful shutdown and a reproducible mixed-load baseline. All spike code lives in an isolated `spikes/gate-a/` directory; all measurements, build comparisons, routing matrices, and decision evidence are recorded in `docs/research/gate-a/`. The official distribution/package identity is `doct-velora` (ADR-10 Accepted), though Gate A publishes nothing and uses only neutral internal artifacts.

## Technical Context

**Language/Version**: TypeScript (strict) on Bun `1.4.5` (application runtime); Node `v22.23.1` for Vite CLI/build processes (`bun --bun vite` explicitly avoided per ADR-02). Host verified `2026-12-29`: Darwin `DoCT-MAC` 27.2.0, arm64 (Apple M-series T8132).

**Primary Dependencies** (pinned): `bun 1.4.5`, `elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6` (Rolldown + Environment API), `typescript` (pinned via `bun install` resolution and recorded verbatim in `docs/research/gate-a/evidence.md`), `playwright` (E2E, hydration warnings, SEO/HTML assertions). All direct dependencies MUST be MIT-compatible per Constitution Additional Constraints.

**Storage**: None — `/api/items` serves an in-memory deterministic fixture (`id`, `title`, `status` only, per spec Key Entities). No database, no persistent state.

**Testing**: `bun test` for unit/integration (API status/content-type/404, Eden type inference, SSR data embedding and no-leak checks, WS echo/broadcast/backpressure/disconnect, SSE ordering/abort/graceful close, routing matrix, shutdown exit code `0`); `playwright` for browser E2E (CSR mount without console errors, hydration mismatch count `0`, interactive `setState` without full reload, SEO-visible HTML).

**Target Platform**: Local single-machine, single Bun process on macOS arm64 (Darwin 27.2.0); local-only realtime delivery semantics; no multi-node distribution.

**Project Type**: Isolated feasibility spike (`spikes/gate-a/`) — single Elysia server process plus Vite 8 dev/prod SSR+client pipeline, not a framework package.

**Performance Goals**: Establish measured baselines, not optimize: (a) build comparison Vite `8.4.6` `vite build` vs `Bun.build` on the same client entry (wall time, artifact size, SSR compatibility, caveats); (b) mixed-load p95/p99 for HTTP JSON, SSR, WebSocket frames, and SSE events under concurrent load; (c) WS queue/memory bounded under the declared slow-consumer backpressure policy; (d) graceful shutdown within the declared `10s` timeout with exit code `0`. Thresholds are defined before measurement and facts are separated from hypotheses (Principle IV).

**Constraints**:
- **NO `packages/` directory**, NO full framework/CLI surface, NO custom HTTP router, UI engine, bundler, LLM SDK, or distributed queue (AGENTS.md, Constitution Principle VII & MVP Scope Boundaries).
- All spike code confined to `spikes/gate-a/`; evidence confined to `docs/research/gate-a/` (`docs/research/gate-a/evidence.md` plus raw logs).
- Pinned baseline: Bun `1.4.x`, Elysia `1.4.x`, React `19.x`, Vite `8.x`; MIT-compatible dependencies only.
- Server/client boundary mechanically verifiable; no secrets or server-only `process.env` values in client bundles or HTML payloads (Principle VI).
- Vite runs under Node `v22.23.1`, never `bun --bun vite`; single `.env` source to avoid Bun preload double-loading (ADR-02).
- Load generator: `oha`, `autocannon`, and `k6` are **ABSENT** on this host (verified `2026-12-29` via `command -v`), as are global `playwright` and `tsc`. Use a **Bun native harness** under `spikes/gate-a/bench/` (Bun `fetch` + `Bun.serve`/WebSocket clients) as the primary reproducible mixed-load generator, and install `playwright` as a local devDependency for E2E. If an external load tool is later added, record its exact version; otherwise explicitly note `oha/autocannon/k6: NOT RUN (absent on host; Bun native harness used)` in evidence.

**Scale/Scope**: 5 user stories (US1–US5), ~7 routes on one Elysia app, ~3 client entry points, 1 mixed-load harness, 1 evidence record; single process, single machine, no public npm publish.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / Guardrail | Requirement | Gate A Compliance Verification |
| --- | --- | --- |
| **I. Backend-First & Thin Boundary** | Bun/Elysia core defines contracts first; thin typed boundary; native escape hatch; no premature transport abstraction. | Elysia `1.4.34` app in `spikes/gate-a/server/app.ts` is the single source of truth; `@elysiajs/eden 1.4.9` `treat(app)` / `typeof app` consumes it from `spikes/gate-a/client/` and SSR. Shared code limited to serializable item fixture and HTML payload contract. Native `Bun.serve` / `.ws()` escape hatch used directly where needed; no adapter or multi-runtime shim. |
| **II. Realtime-Native** | WS/SSE first-class; local vs distributed semantics explicit; lifecycle, subscription ownership, backpressure, cancellation designed & tested together. | `spikes/gate-a/server/realtime/ws.ts` and `sse.ts` declare **local single-process only** semantics in comments and evidence; WS `backpressureLimit`, `drain`, `ws.pause()`/close policy and mid-broadcast disconnect cleanup tested; SSE `AbortSignal` producer termination and shutdown stream closure tested. No silent distributed promotion. |
| **III. AI-First Developer Experience** | Deterministic machine-readable CLI JSON/NDJSON, scoped context manifest, `AGENTS.md` entry point; no mandatory LLM runtime. | Gate A introduces **no CLI** (explicitly out of scope per spec FR-013, AGENTS.md). `AGENTS.md` is respected as authoritative entry point. No LLM SDK dependency. Deterministic JSON responses (`/api/health`, `/api/items`, structured 404) and deterministic evidence commands preserve machine-readability; full CLI/NDJSON contracts are Gate C. |
| **IV. Evidence-First & Measure Before Optimizing** | Exact versions, hardware/OS, command, workload, raw results; `NOT RUN` for unrun; facts vs hypotheses. | `docs/research/gate-a/evidence.md` records exact versions, `uname -a`, commands, raw stdout/stderr, and explicit `NOT RUN` labels for absent tools (`oha`, `autocannon`, `k6`) or failed experiments. No estimated or fabricated numbers; hypotheses from Phase 0 research are labeled as such until measured. No optimization performed before baseline. |
| **V. Compile-Time-First & Minimal Overhead** | Route scan, context manifest, boundary checks at build/startup; lean hot paths. | Static route table in `spikes/gate-a/server/routes.ts` and static route/UI mapping in `spikes/gate-a/client/router.ts` resolved at startup/build, not per request. No per-request reflection or dynamic middleware chains. Build-time secret/boundary check via `spikes/gate-a/scripts/check-boundary.ts`. |
| **VI. Security, Isolation & Test-First (NON-NEGOTIABLE)** | Mechanically verifiable server/client boundary; no secret leaks; isolated fixtures; never disable/skip/weaken tests. | Fixtures in `spikes/gate-a/server/services/items.ts` are in-memory and isolated per test instance (no shared mutable global state). SSR error responses return defined status with no stack traces or env values. `spikes/gate-a/scripts/check-boundary.ts` asserts client bundle and SSR HTML contain no server-only env names/values. All bun test + Playwright checks run unmodified; failures fixed, never skipped. |
| **VII. Spec-Driven Development via Spec Kit** | Constitution → Specify → Plan → Tasks → Implement → Verify; plan/tasks derived from `.specify/templates/`. | Constitution v1.1.0 (ADR-11) and `spec.md` (amended with FR-014, SC-008); this `plan.md` and `tasks.md` follow `.specify/templates/plan-template.md` and `tasks-template.md` with no leftover placeholders; implementation happens only after tasks are reviewed. |
| **VIII. Per-Feature Completeness (NON-NEGOTIABLE, ADR-11)** | Every feature item US1–US5 delivers detailed Documentation, Tests, Benchmarks (raw + baseline, or `NOT RUN`/`N/A` + reason), and Evaluation (`Pass`/`Adjust`/`Defer`/`Reject`) before Done or Gate exit. | Enforced via the Per-Feature Deliverable Matrix below and dedicated tasks in each US1–US5 phase + Phase 8 of `tasks.md`; all four pillars per story map to exact paths under `docs/research/gate-a/features/` and `spikes/gate-a/{tests,bench}`; no skipped/disabled tests, no fabricated numbers. |
| **AGENTS.md Guardrail: NO `packages/`** | `packages/` is Gate B+. | Confirmed: no `packages/` directory created or referenced for source in this plan. |
| **AGENTS.md Guardrail: NO full framework/CLI surface** | Work limited to spike + evidence. | Confirmed: no CLI, no public API, no reusable framework abstractions, no `packages/`; all code under `spikes/gate-a/`, evidence under `docs/research/gate-a/`. |
| **MVP Scope Boundaries** | Bun 1.4.x / Elysia 1.4.x / React 19.x / Vite 8.x; MIT-compatible; no custom router/UI engine/bundler/LLM SDK/distributed queue. | Exactly the pinned versions above; Elysia routing used as-is with a documented routing matrix (no custom HTTP router); Vite 8 + `Bun.build` compared, no custom bundler; React 19 used as-is, no custom UI engine. |
| **Gate Exit & ADR Deferrals** | Gate A resolves ADR-02, ADR-03, ADR-04, ADR-07 experiments with evidence. | Experiments mapped explicitly in Design Decisions below and in every US3–US5 task; any unrun item recorded as `NOT RUN`, never guessed. |

**Gate Result**: PASS — no violations requiring justification under Constitution v1.1.0. Post-design re-check: PASS (the spike-only layout preserves every guardrail above; see Complexity Tracking).

## Project Structure

### Documentation (this feature)

```text
specs/001-gate-a-feasibility-spike/
├── spec.md              # Feature specification (committed in 06f1757)
├── plan.md              # This file (/speckit-plan command output)
└── tasks.md             # /speckit-tasks command output (generated after plan, uncommitted for review)
```

### Source Code (repository root)

```text
spikes/gate-a/
├── package.json                      # private:true, pinned exact versions, scripts; name: "gate-a-spike" (neutral internal artifact; distribution identity doct-velora per ADR-10)
├── tsconfig.json                     # strict TS, bun/react-jsx settings
├── .env.example                      # single-source .env contract; documents Bun preload vs Vite loadEnv pitfall (ADR-02)
├── vite.config.ts                    # Vite 8.4.6 SSR + client build on Node v22.23.1, Environment API
├── scripts/
│   ├── build-bun.ts                  # Bun.build equivalent of client entry for ADR-02 comparison
│   ├── check-boundary.ts             # build-time secret/server-only leak assertion (Principle VI)
│   └── run-all.sh                    # reproducible command sequence for evidence.md
├── server/
│   ├── index.ts                      # Bun.serve / Elysia listen + SIGTERM/SIGINT graceful shutdown
│   ├── app.ts                        # Elysia 1.4.34 app assembly (typeof app for Eden)
│   ├── routes.ts                     # static route table: API, /ssr, /csr, /ws, /sse, routing matrix, 404
│   ├── services/
│   │   └── items.ts                  # deterministic in-memory API Item fixture (id, title, status)
│   ├── ssr/
│   │   ├── render.tsx                # React 19.3.1 renderToReadableStream + CSP nonce + XSS escaping
│   │   └── error-boundary.tsx        # post-stream error boundary + pre-flight status decision (ADR-04)
│   └── realtime/
│       ├── ws.ts                     # /ws echo/broadcast, backpressureLimit, drain, ws.pause(), local-only
│       └── sse.ts                    # /sse ordered generator, AbortSignal cleanup counter, shutdown close
├── client/
│   ├── entry-csr.tsx                 # React 19 hydrateRoot/createRoot + @elysiajs/eden typed client
│   ├── entry-ssr-hydrate.tsx         # hydrateRoot on embedded dehydrated data, zero mismatch
│   ├── router.ts                     # thin static route/UI mapping PoC (ADR-03)
│   └── components/
│       ├── ItemsDashboard.tsx        # CSR dashboard fetching /api/items via Eden
│       └── SsrPage.tsx               # SSR page with client-side interactive control
├── tests/
│   ├── api.test.ts                   # bun test: /api/health, /api/items, structured 404, Eden inference
│   ├── ssr.test.ts                   # bun test: SSR HTML data embedding, status lock-in, no env/stack leak
│   ├── realtime.test.ts              # bun test: WS echo/broadcast/backpressure/disconnect + SSE abort/cleanup
│   ├── routing-shutdown.test.ts      # bun test: routing matrix + SIGTERM/SIGINT exit 0
│   └── e2e.spec.ts                   # Playwright: CSR mount, hydration warnings=0, interactivity, SEO HTML
├── bench/
│   ├── mixed-load.ts                 # Bun native harness: HTTP JSON + SSR + WS + SSE concurrent mixed load
│   ├── ssr-ws-p99.ts                 # ADR-07/ADR-04: p99 WS/SSE latency under CPU-bound SSR load
│   └── emit-results.ts               # writes raw JSON/text output for docs/research/gate-a/evidence.md
└── dist/                             # build outputs (Vite 8 client/SSR + Bun.build), gitignored locally
docs/research/gate-a/
├── evidence.md                       # exact versions, hardware/OS, commands, raw output, fact vs hypothesis
└── raw/                              # captured raw logs/benchmark outputs referenced by evidence.md
```

**Structure Decision**: Single isolated spike root `spikes/gate-a/` with colocated `server/`, `client/`, `tests/`, `bench/`, and `scripts/`; no `src/`, no `backend/frontend` split, no `packages/`, no CLI. Documentation of all experiments is isolated under `docs/research/gate-a/` per `AGENTS.md`. All measurements reference `spikes/gate-a/` paths and exact commands so any maintainer can reproduce them.

## Per-Feature Deliverable Matrix (ADR-11 / Constitution v1.1.0 Principle VIII)

Every US1–US5 item MUST complete all 4 pillars with exact paths below; benchmark raw captures go to `docs/research/gate-a/raw/` and are referenced from the feature doc and `docs/research/gate-a/evidence.md`. Any unrun/inapplicable benchmark MUST state `NOT RUN` or `N/A` plus a concrete reason in the corresponding feature's benchmark section. Evaluation uses the rubric: trade-offs, acceptance criteria (US scenarios + SC-001–SC-008) & performance budget check, discovered risks/bottlenecks, explicit verdict `Pass` / `Adjust` / `Defer` / `Reject`, and evidence paths.

| Feature Item | (1) Documentation | (2) Tests (write FIRST; no skips) | (3) Benchmarks (scenario, versions, HW/OS, command, raw vs baseline) | (4) Evaluation (rubric + verdict) |
| --- | --- | --- | --- | --- |
| **US1** — Single-Server JSON API & CSR Route | `docs/research/gate-a/features/us1-api-csr.md` (architecture/flow, `/api/health` + `/api/items` + structured 404 + `/csr` contract, `.env`/version config, known limits, repro commands) | `spikes/gate-a/tests/api.test.ts`; `spikes/gate-a/tests/e2e.spec.ts` (US1 section) | `spikes/gate-a/bench/mixed-load.ts` (HTTP JSON branch) + `spikes/gate-a/bench/emit-results.ts` → `docs/research/gate-a/raw/us1-api-csr.json`; baseline: no framework/router overhead reference recorded as `N/A` + reason before first spike run | `docs/research/gate-a/features/us1-api-csr.md#evaluation` (`Pass`/`Adjust`/`Defer`/`Reject` vs US1 scenarios, SC-001, budget & risks) |
| **US2** — React 19 SSR Route with Data & Hydration | `docs/research/gate-a/features/us2-ssr-hydration.md` (pre-flight status lock-in flow, SSR HTML/dehydrated-data contract, CSP nonce/config, known limits, repro commands) | `spikes/gate-a/tests/ssr.test.ts`; `spikes/gate-a/tests/e2e.spec.ts` (US2 hydration/interactivity section) | `spikes/gate-a/bench/ssr-ws-p99.ts` (SSR render latency p50/p95/p99) + `spikes/gate-a/bench/emit-results.ts` → `docs/research/gate-a/raw/us2-ssr-hydration.json`; baseline: Vite `8.4.6` CSR build size/time from US5 | `docs/research/gate-a/features/us2-ssr-hydration.md#evaluation` (R4 status lock-in, hydration warnings = 0, leak check, verdict) |
| **US3** — WebSocket Echo & Broadcast with Backpressure | `docs/research/gate-a/features/us3-ws-backpressure.md` (local-only semantics, subscription registry flow, `/ws` frame contract, `backpressureLimit`/`drain` config, known limits, repro commands) | `spikes/gate-a/tests/realtime.test.ts` (US3 section: echo, broadcast, slow consumer, binary/oversized, disconnect) | `spikes/gate-a/bench/mixed-load.ts` (WS frame branch) + `spikes/gate-a/bench/ssr-ws-p99.ts` → `docs/research/gate-a/raw/us3-ws-backpressure.json`; baseline: unbounded queue absent (policy limit declared before run) | `docs/research/gate-a/features/us3-ws-backpressure.md#evaluation` (backpressure policy trade-offs, SC-003 bounded queue/memory, verdict) |
| **US4** — SSE Stream with Client Abort Cancellation | `docs/research/gate-a/features/us4-sse-cancellation.md` (ordered generator flow, `text/event-stream` contract, `AbortSignal` cleanup config, local-only limits, repro commands) | `spikes/gate-a/tests/realtime.test.ts` (US4 section: framing/ordering, abort cleanup counter, shutdown closure) | `spikes/gate-a/bench/mixed-load.ts` (SSE event branch) → `docs/research/gate-a/raw/us4-sse-cancellation.json`; baseline: producer work without abort labeled `NOT RUN` (unbounded run unsafe) + reason | `docs/research/gate-a/features/us4-sse-cancellation.md#evaluation` (SC-004 exactly-once cleanup, cancellation cost, verdict) |
| **US5** — Tooling & Build Comparison, Routing, Shutdown, Mixed-Load Baseline | `docs/research/gate-a/features/us5-build-routing-mixed.md` (Vite vs Bun.build decision flow, routing precedence matrix, shutdown contract, mixed-load config, known limits, repro commands) | `spikes/gate-a/tests/routing-shutdown.test.ts`; type assertions via local `typescript` (`tsc --noEmit`); `spikes/gate-a/scripts/check-boundary.ts` | `spikes/gate-a/scripts/build-bun.ts` vs `vite build` (wall time median 3, artifact bytes) + `spikes/gate-a/bench/mixed-load.ts` → `docs/research/gate-a/raw/us5-build-routing-mixed.json`; baseline: `vite 8.4.6` build as provisional baseline for `Bun.build`; `oha`/`autocannon`/`k6`: `NOT RUN` (absent on host) | `docs/research/gate-a/features/us5-build-routing-mixed.md#evaluation` (ADR-02/03/04/07 decision inputs, SC-005–SC-007 budget check, verdict) |

**Evaluation Rubric (shared across US1–US5)**: each `## Evaluation` section MUST state (a) trade-offs considered and why the chosen approach won, (b) explicit pass/fail against every US acceptance scenario and relevant SC-001–SC-008 plus performance budget, (c) risks/bottlenecks observed with evidence paths, and (d) one verdict: `Pass` / `Adjust` / `Defer` / `Reject`, with `NOT RUN` / `N/A` items listed and justified.

## Design Decisions & Spike Experiments

### 1. Deferred ADR-02 — Vite `8.4.6` vs `Bun.build` + `.env` pitfall test (US5)

- **Control fixture**: same `spikes/gate-a/client/entry-csr.tsx` entry built twice: `node_modules/.bin/vite build` (Node `v22.23.1`, Vite `8.4.6` Rolldown + Environment API) and `bun run spikes/gate-a/scripts/build-bun.ts` (`Bun.build`, Bun `1.4.5`).
- **Measured fields**: wall-clock build time (median of 3 runs), artifact byte size, SSR compatibility (`renderToReadableStream` + `hydrateRoot` against built assets), observed caveats. Raw outputs go to `docs/research/gate-a/raw/`.
- **`.env` pitfall test**: with `spikes/gate-a/.env.example` defining a sentinel key, compare `process.env` under `bun run` (preload) vs Vite `loadEnv()` to verify the documented double-loading caveat (ADR-02) and confirm that `bun --bun vite` is NOT used; enforce single `.env` source via `spikes/gate-a/scripts/check-boundary.ts`.
- **Decision input**: keep Vite `8.4.6` provisional unless `Bun.build` wins measurably **and** satisfies SSR/Environment API/manifest requirements; any reversal requires a new ADR.

### 2. Deferred ADR-03 — Thin file-based vs TanStack Router `1.172.1`/Start `1.170.3` (US5)

- **PoC**: `spikes/gate-a/client/router.ts` implements static assembly route/UI mapping for static, dynamic param, nested, SSR, CSR, API, and 404 paths (routing matrix in `docs/research/gate-a/evidence.md`), without replacing Elysia's HTTP router.
- **Verification**: `tsc --noEmit` (via local `typescript` devDependency, not global `tsc`), type-level assertions on params/body/search, `tsc` check that Eden `typeof app` does not degrade to `any`, `ssr: true/false` per-route behavior, and Vite manifest inspection for lock-in (Risk R7). Optional comparison notes for TanStack Router `1.172.1` + Start `1.170.3` and React Router `8.5.5` are recorded as hypotheses unless a PoC is actually run; unrun comparisons are labeled `NOT RUN`.
- **Acceptance criteria from ADR-03**: no `any` in route contracts, full Eden `typeof app` inference, no manifest lock-in beyond ADR-02, glue code below agreed threshold.

### 3. Deferred ADR-04 — React 19 `renderToReadableStream` status/errors/hydration/CSP/XSS (US2, US5)

- **Pre-flight status decision**: validate route and load critical `API Item` data via Elysia `app.handle(Request)` before opening the stream so 4xx/5xx status codes are locked correctly before the first byte (status lock-in mitigation, R4).
- **Error matrix**: (a) validation failure → correct 4xx before stream; (b) SSR data timeout / malformed JSON → defined 5xx without stack trace or server env leak; (c) Suspense resolving early and late → hydration with 0 mismatch warnings; (d) mid-stream error → `spikes/gate-a/server/ssr/error-boundary.tsx` fallback + telemetry, documented as post-stream fallback.
- **Security**: CSP nonce generated per response in `spikes/gate-a/server/ssr/render.tsx`, serialized item strings HTML-escaped / JSON embedded with `<` escaped (`\u003c`) to prevent `</script>` XSS; `check-boundary.ts` asserts no server-only env values in HTML or client bundle.
- **R1 measurement**: `spikes/gate-a/bench/ssr-ws-p99.ts` measures WS/SSE p99 under concurrent CPU-bound SSR render (also serves ADR-07).

### 4. Deferred ADR-07 — WS backpressure + local-only semantics + mixed-load p99 baseline (US3, US4, US5)

- **Backpressure policy (local single-process only)**: configure Elysia/Bun `.ws()` with `backpressureLimit`, handle `drain`, and apply `ws.pause()`/drop-or-close when a slow consumer's buffered bytes exceed the declared limit; document chosen policy and exact limit in `docs/research/gate-a/evidence.md`. Verify 0 uncaught exceptions and bounded queue/memory under a bounded burst from `spikes/gate-a/tests/realtime.test.ts` and `spikes/gate-a/bench/mixed-load.ts`.
- **Lifecycle & cancellation**: room/channel subscription map cleaned on close; SSE `AbortSignal` increments per-connection cleanup counter exactly once; shutdown closes all active WS/SSE deterministically.
- **Baseline**: `spikes/gate-a/bench/mixed-load.ts` (Bun native harness, since `oha`/`autocannon`/`k6` are absent on host) drives HTTP JSON + SSR + WS + SSE concurrently; records exact Bun/Elysia/React/Vite versions, hardware/OS (`uname -a`), workload parameters, p50/p95/p99, and raw output. Any metric not measured is explicitly `NOT RUN`.

### 5. Distribution identity (ADR-10 Accepted)

- Official distribution name `doct-velora` (scoped `@doct-velora/*` in Gate B+) is recorded as the authoritative identity in this plan and `docs/research/gate-a/evidence.md`. Gate A artifacts remain private, unpublished, and neutrally named (`spikes/gate-a/package.json` with `"private": true`); no npm publish occurs in Gate A.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| None | All Principles I–VIII (Constitution v1.1.0, ADR-11) and AGENTS.md guardrails pass with the isolated `spikes/gate-a/` layout. | N/A — no violation or justification required. |
