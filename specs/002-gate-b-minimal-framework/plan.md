# Implementation Plan: Gate B — Minimal Framework

**Branch**: `002-gate-b-minimal-framework` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-gate-b-minimal-framework/spec.md`

**Note**: This plan is filled in by the `/speckit-plan` command; it governs only Gate B. Design artifacts are cross-referenced in [research.md](./research.md), [data-model.md](./data-model.md), [quickstart.md](./quickstart.md), and [contracts/](./contracts/) (`[cli-json-v1.schema.json](./contracts/cli-json-v1.schema.json)`, `[public-api.md](./contracts/public-api.md)`, `[route-module.md](./contracts/route-module.md)`, `[boundary-guard.md](./contracts/boundary-guard.md)`). `tasks.md` is generated later by `/speckit-tasks`.

## Summary

Gate B turns the Gate A feasibility findings into the first publishable, minimal backend-first framework under the ADR-10 Accepted identity `doct-velora` / `@doct-velora/*`: four thin packages — `@doct-velora/core` (config, deterministic route registry, boundary guard, structured error/diagnostic types), `@doct-velora/transport-elysia` (minimal app entry, Elysia plugin with a documented native escape hatch, auth/policy integration, end-to-end typed API via Eden), `@doct-velora/renderer-react` (React 19 streaming SSR, SEO metadata in initial HTML, **0B framework JS** default with opt-in CSR shell, Vite 8 Environment API integration), and `@doct-velora/cli` (bin `doct-velora` with `check`, `test`, `verify` emitting `schemaVersion: 1` JSON on stdout) — plus one isolated app fixture `examples/gate-b-fixture/` exercising T1–T8, R1–R5, and the deferred ADR-08/ADR-07 PoCs. All reproducible evidence, per-feature documentation, raw measurements, and SBOM live in `docs/research/gate-b/`. No custom HTTP router, UI engine, bundler, LLM SDK, distributed queue, or database/ORM is introduced; `spikes/gate-a/` remains untouched as historical Gate A evidence.

## Technical Context

**Language/Version**: TypeScript `7.1.2` (strict, Apache-2.0; nâng từ `5.9.3` của Gate A, đã smoke-test `bunx -p typescript@7.1.2 tsc --noEmit -p spikes/gate-a/tsconfig.json` → exit 0, 0 diagnostics) on Bun `1.5.0` (application **và** Vite CLI/build host per ADR-13, `bun --bun --no-env-file`; Constitution `v1.1.1`). Verified host: Darwin `DoCT-MAC` 27.2.0, arm64 (`T8132`).

**Primary Dependencies** (exact versions verified in Gate A; TypeScript nâng lên `7.1.2` cho Gate B): `elysia 1.4.34` (MIT), `@elysiajs/eden 1.4.9` (MIT), `react 19.3.1` (MIT), `react-dom 19.3.1` (MIT), `vite 8.4.6` (MIT, Rolldown + Environment API), `@vitejs/plugin-react 6.4.0` (MIT), `typescript 7.1.2` (Apache-2.0), `@types/react 19.3.4`, `@types/react-dom 19.3.0`, `@types/bun 1.5.0`, `playwright 1.66.1` (Apache-2.0, E2E tooling). All direct dependencies MUST be MIT-compatible (Constitution Additional Constraints); Playwright's Apache-2.0 is recorded explicitly in the SBOM. Packages are pinned exactly in a frozen lockfile (`bun.lock`).

**Storage**: None — single-process local runtime with deterministic in-memory fixtures (route modules, items, auth/policy principals). No database, ORM, persistent state, or distributed queue.

**Testing**: `bun test` for unit/integration suites T1 (registry), T2 (boundary), T3 (CLI JSON contract), T4 (typed API + auth/policy via `app.handle()`), T5 (loader errors + SSR stream status lock-in), T6 (real server, 0B framework JS, CLI runner); `playwright 1.66.1` with Chromium (`v1260`) for T7 (SEO crawlability with JS disabled, 0B JS network trace) and T8 (opt-in hydration CSR shell, 0 mismatch warnings, 0 console errors). Zero skipped, disabled, or weakened tests/checks (Constitution Principle VI).

**Target Platform**: Local single-machine, single Bun `1.5.0` process on macOS arm64 (Darwin 27.2.0), loopback HTTP; local-only semantics throughout. 100% Bun toolchain (ADR-13): Vite 8 build hosted by Bun with `--no-env-file`; `Bun.build` recorded as control experiment.

**Project Type**: Multi-package framework monorepo (`packages/*` under `@doct-velora/*`, bin `doct-velora`) plus one isolated validation fixture app (`examples/gate-b-fixture/`) and research/evidence tree (`docs/research/gate-b/`).

**Performance Goals**: Framework overhead `<= 5%` vs bare Elysia `1.4.34` / bare React `19.3.1` baselines at p50/p95/p99 across measured T6 workloads with at least 5 runs plus warm-up; **0B framework JS** on `hydration: false` routes in both HTML asset references and browser network trace; 0 hydration mismatch warnings and 0 console errors on `hydration: true` routes; `<= 5%` overhead interpreted with exact versions, hardware/OS, commands, workload, and raw numbers (Constitution Principle IV, SC-007). Every benchmark records facts; anything unrun or inapplicable is labeled `NOT RUN` / `N/A` with a concrete reason.

**Constraints**:
- Entry condition: Gate A **PASS** (`docs/research/gate-a/evidence.md`, re-verified on Bun `1.5.0`); ADR-10, ADR-11, ADR-12 **Accepted**; Constitution `v1.1.1`.
- `packages/` is unlocked at Gate B (AGENTS.md "Current Phase" will be updated from Gate A to Gate B when implementation starts); `spikes/gate-a/` stays intact as historical evidence.
- MVP hard bounds: Bun `1.5.x`, Elysia `1.4.x`, React `19.x`, Vite `8.x`; NO custom HTTP router, UI engine, bundler, LLM SDK, distributed queue, or database/ORM; MIT-compatible direct dependencies only.
- Elysia owns HTTP dispatch and type inference (`treaty<App>` / `typeof app`); framework plugin + documented escape hatch for native Elysia plugins and `Bun.serve` hooks.
- Static `app/` → `server/` boundary guard (direct + transitive) integrated into `check` and `build`; `VELORA_BOUNDARY_VIOLATION` exits `1`; 0 secret leaks in client bundles or SSR HTML (Principle VI).
- Deterministic CLI contract: `stdout` contains exactly one `schemaVersion: 1` JSON document with `command`, `status`, `exitCode`, `diagnostics`, `summary`; human logs on `stderr` only; exit codes `0`/`1`/`2` (ADR-09).
- Per-Feature Completeness (ADR-11 / Principle VIII): every US1–US6 item delivers Documentation + Tests + Benchmarks + Evaluation before Done or Gate exit.
- No public npm publish before ADR-10 administrative scope-claim steps complete.

**Scale/Scope**: 4 framework packages + 1 fixture app; 6 user stories (US1–US6), 8 verification suites (T1–T8), 5 benchmark scenarios (R1–R5), 1 SBOM/license audit, 1 build comparison (Vite 8 default vs `Bun.build` control), and 1 evidence report with per-feature docs and raw outputs.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / Guardrail | Requirement | Gate B Compliance Verification |
| --- | --- | --- |
| **Entry: Gate A PASS** | Previous Gate's acceptance criteria verified and recorded before Gate B starts | `docs/research/gate-a/evidence.md`: **PASS**, T001–T060, 23/23 `bun test`, 3/3 Playwright E2E, 0 boundary leaks, re-verified on Bun `1.5.0` per ADR-12. |
| **Entry: ADR-10 / ADR-11 / ADR-12 Accepted** | Naming, 4-pillar completeness, runtime bound ratified | ADR-10 (`doct-velora` / `@doct-velora/*`), ADR-11 (Principle VIII), ADR-12 (Bun `1.5.0`, Constitution `v1.1.1`) all **Accepted** `2026-12-29`. |
| **I. Backend-First & Thin Boundary** | Bun `1.5.x` + Elysia `1.4.x` core; typed thin boundary; documented native escape hatch; no premature transport abstraction | `@doct-velora/transport-elysia` wraps Elysia `1.4.34` plugin and Eden `1.4.9` `typeof app`; escape hatch documented in [contracts/public-api.md](./contracts/public-api.md); no adapter layer or multi-runtime shim. |
| **II. Realtime-Native** | WS/SSE first-class; local vs distributed explicit; lifecycle/backpressure/cancellation designed together | Gate B stays local single-process with no distributed promotion; inherited Gate A realtime evidence (`docs/research/gate-a/evidence.md` §4) informs ADR-07 evaluation criteria recorded in `docs/research/gate-b/us6-packaging.md`; realtime hardening is Gate D (spec Out of Scope). |
| **III. AI-First Developer Experience** | Deterministic machine-readable CLI JSON, `AGENTS.md` entry point, no mandatory LLM runtime | `@doct-velora/cli` implements `check`/`test`/`verify --json` per [contracts/cli-json-v1.schema.json](./contracts/cli-json-v1.schema.json) and ADR-09; `AGENTS.md` remains authoritative; no LLM SDK dependency. |
| **IV. Evidence-First & Measure Before Optimizing** | Exact versions, HW/OS, commands, raw results; `NOT RUN` labels; facts vs hypotheses | `docs/research/gate-b/evidence.md` and `docs/research/gate-b/raw/*.json` capture all R1–R5 measurements with Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, `uname -a`, commands, and raw output; unrun items explicitly labeled. |
| **V. Compile-Time-First & Minimal Overhead** | Route scan and boundary checks at build/startup, lean hot paths | Deterministic route registry resolved at build/startup ([contracts/route-module.md](./contracts/route-module.md)); boundary guard runs in `check`/`build` ([contracts/boundary-guard.md](./contracts/boundary-guard.md)); no per-request scanning. |
| **VI. Security, Isolation & Test-First (NON-NEGOTIABLE)** | Mechanically verifiable boundary; no secret leaks; isolated fixtures; never skip/disable/weaken tests | T2 direct/transitive `app/` → `server/` detection, `VELORA_BOUNDARY_VIOLATION` exit `1`, secret scans on client artifacts; isolated fixtures in `examples/gate-b-fixture/`; 0 skipped tests. |
| **VII. Spec-Driven Development via Spec Kit** | Constitution → Specify → Plan → Tasks → Implement → Verify | Constitution `v1.1.1`; `spec.md` → this `plan.md` (derived from `.specify/templates/plan-template.md`) → `tasks.md` by `/speckit-tasks` → implement & verify. |
| **VIII. Per-Feature Completeness (NON-NEGOTIABLE, ADR-11)** | All 4 pillars for US1–US6 before Done or Gate exit | Enforced by the Per-Feature Completeness Matrix below with concrete paths in `docs/research/gate-b/`, `examples/gate-b-fixture/tests/`, `packages/*/tests/`, `examples/gate-b-fixture/bench/`, and `docs/research/gate-b/raw/`. |
| **AGENTS.md Guardrail: `packages/` unlocked at Gate B** | `packages/` may be created only in Gate B+; AGENTS.md "Current Phase" updated to Gate B when implementation starts | Four thin packages under `packages/` are planned here; `AGENTS.md` "Current Phase" will be updated from Gate A to Gate B at the start of `/speckit-implement`; `spikes/gate-a/` preserved unchanged. |
| **MVP Scope Boundaries & License** | Bun `1.5.x`, Elysia `1.4.x`, React `19.x`, Vite `8.x`; MIT-compatible; no custom router/UI engine/bundler/LLM SDK/distributed queue/DB | All pinned exact versions above; Elysia owns routing, Vite 8 + `Bun.build` used as-is, React 19 used as-is; SBOM/license audit in `docs/research/gate-b/sbom.json` records Playwright `1.66.1` Apache-2.0 explicitly. |

**Pre-design Gate Result**: **PASS** — Gate A PASS, ADR-10/11/12 Accepted, Constitution `v1.1.1` satisfied, no violations.

**Post-design Gate Result**: **PASS** — the 4-package + isolated fixture layout preserves every guardrail above; no violations or exceptions required (see Complexity Tracking).

### Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.1 Principle VIII)*

Map EVERY user story / feature item to concrete deliverable paths before implementation;
a story is not Done and no Gate passes until all four columns are filled with real
evidence (or an explicit `NOT RUN` / `N/A` with reason for benchmarks):

| Feature Item | Documentation | Tests | Benchmarks (scenario, versions, HW/OS, command, raw vs baseline) | Evaluation (trade-offs, criteria/budget, risks, verdict) |
| --- | --- | --- | --- | --- |
| US1 | `docs/research/gate-b/us1-app-entry.md` (+ [contracts/public-api.md](./contracts/public-api.md)) | `packages/transport-elysia/tests/app-entry.test.ts`, `examples/gate-b-fixture/tests/api.test.ts` (T4), `examples/gate-b-fixture/tests/e2e.spec.ts` (T6) | `examples/gate-b-fixture/bench/us1-api.ts` + `docs/research/gate-b/raw/us1-api.json`: p50/p95/p99 vs bare Elysia `1.4.34`, Bun `1.5.0`, `uname -a`, exact command | `docs/research/gate-b/us1-app-entry.md#evaluation`: trade-offs, `<= 5%` budget, risks, `Pass`/`Adjust`/`Defer`/`Reject` |
| US2 | `docs/research/gate-b/us2-route-registry.md` (+ [contracts/route-module.md](./contracts/route-module.md), [data-model.md](./data-model.md)) | `packages/core/tests/registry.test.ts` (T1), `examples/gate-b-fixture/tests/loader-errors.test.ts` (T5) | `examples/gate-b-fixture/bench/us2-registry.ts` + `docs/research/gate-b/raw/us2-registry.json`: registry build/startup cost vs baseline, or `N/A` with reason | `docs/research/gate-b/us2-route-registry.md#evaluation`: trade-offs, validation coverage & budget, risks, explicit verdict |
| US3 | `docs/research/gate-b/us3-rendering.md` (+ [contracts/public-api.md](./contracts/public-api.md)) | `packages/renderer-react/tests/ssr.test.ts` (T5), `examples/gate-b-fixture/tests/e2e.spec.ts` (T6/T7/T8: 0B JS, SEO with JS disabled, hydration) | `examples/gate-b-fixture/bench/us3-rendering.ts` + `docs/research/gate-b/raw/us3-rendering.json`: TTFB, stream time, framework JS bytes, hydration metrics vs bare React `19.3.1` | `docs/research/gate-b/us3-rendering.md#evaluation`: trade-offs, 0B/0-mismatch/`<= 5%` budget, risks, explicit verdict |
| US4 | `docs/research/gate-b/us4-boundary.md` (+ [contracts/boundary-guard.md](./contracts/boundary-guard.md)) | `packages/core/tests/boundary.test.ts` (T2), `packages/cli/tests/check-build-secrets.test.ts` (T2 secret scans on `check`/`build` outputs) | `examples/gate-b-fixture/bench/us4-boundary.ts` + `docs/research/gate-b/raw/us4-boundary.json`: scan duration on fixture tree vs baseline, or `N/A` with reason | `docs/research/gate-b/us4-boundary.md#evaluation`: trade-offs, 0-leak & exit-`1` budget, risks, explicit verdict |
| US5 | `docs/research/gate-b/us5-cli-contract.md` (+ [contracts/cli-json-v1.schema.json](./contracts/cli-json-v1.schema.json)) | `packages/cli/tests/cli-contract.test.ts` (T3, T6 runner): schema compliance, invalid flags, stdout pollution | `examples/gate-b-fixture/bench/us5-cli.ts` + `docs/research/gate-b/raw/us5-cli.json`: CLI invocation latency & report size vs baseline, or `N/A` with reason | `docs/research/gate-b/us5-cli-contract.md#evaluation`: trade-offs, 100% schema v1 & exit-code budget, risks, explicit verdict |
| US6 | `docs/research/gate-b/us6-packaging.md`, `docs/research/gate-b/evidence.md`, `docs/research/gate-b/sbom.json` | `packages/cli/tests/packaging.test.ts` + frozen-lockfile install, build, license/SBOM audit, benchmark harness checks (T6) | `examples/gate-b-fixture/bench/us6-build-overhead.ts` + `docs/research/gate-b/raw/us6-build-overhead.json`: Vite 8 `8.4.6` vs `Bun.build` comparison and overhead `<= 5%` vs bare Elysia/React, exact versions/HW/OS/commands | `docs/research/gate-b/us6-packaging.md#evaluation`: trade-offs, packaging & budget check, ADR-08/ADR-07 criteria & pivot signals, explicit verdict |

## Project Structure

### Documentation (this feature)

```text
specs/002-gate-b-minimal-framework/
├── spec.md              # Feature specification (what & why, US1–US6, SC-001–SC-012)
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
│   ├── cli-json-v1.schema.json
│   ├── public-api.md
│   ├── route-module.md
│   └── boundary-guard.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
packages/
├── core/                                 # @doct-velora/core
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── config.ts                     # declared config loading & validation
│   │   ├── route-registry.ts             # deterministic build/startup route registry (config, loader, metadata, Page)
│   │   ├── boundary-guard.ts             # static app/ → server/ direct & transitive guard + secret scan
│   │   └── errors.ts                     # structured VELORA_* error & diagnostic types
│   └── tests/
│       ├── registry.test.ts              # T1
│       └── boundary.test.ts              # T2
├── transport-elysia/                     # @doct-velora/transport-elysia
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── app.ts                        # minimal app entry → Elysia plugin (typeof app for Eden)
│   │   ├── plugin.ts                     # framework Elysia plugin, native escape hatch (Elysia plugins / Bun.serve)
│   │   ├── auth-policy.ts                # auth/policy integration (401/403 structured errors)
│   │   └── client.ts                     # typed API surface via @elysiajs/eden
│   └── tests/
│       └── app-entry.test.ts             # US1
├── renderer-react/                       # @doct-velora/renderer-react
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── ssr.tsx                       # React 19 renderToReadableStream, pre-stream status lock-in
│   │   ├── seo.ts                        # <title>, <meta description>, canonical in initial HTML
│   │   ├── csr-shell.tsx                 # 0B framework JS default + opt-in hydration shell
│   │   └── vite-environment.ts           # Vite 8 Environment API integration
│   └── tests/
│       └── ssr.test.ts                   # T5
└── cli/                                  # @doct-velora/cli / bin doct-velora
    ├── package.json
    ├── tsconfig.json
    ├── src/
    │   ├── index.ts                      # bin doct-velora entry
    │   ├── commands/
    │   │   ├── check.ts                  # boundary + secret + config checks
    │   │   ├── test.ts                   # T1–T8 suite runner
    │   │   └── verify.ts                 # build + audit + benchmark verification
    │   └── report.ts                     # schemaVersion 1 JSON on stdout, human logs on stderr, exit 0/1/2
    └── tests/
        ├── cli-contract.test.ts          # T3, T6 runner
        ├── check-build-secrets.test.ts   # T2
        └── packaging.test.ts             # US6
examples/gate-b-fixture/                  # isolated Gate B fixture app
├── package.json                          # private:true, frozen-lockfile exact pins
├── tsconfig.json
├── vite.config.ts                        # Vite 8.4.6 on Bun 1.5.0 with --no-env-file (Environment API, ADR-13)
├── app/                                  # client-boundary routes, Page components, shared contracts
├── server/                               # auth/policy plugins, loader services, app assembly
├── shared/                               # serializable contracts only (no server-only imports)
├── tests/
│   ├── registry.test.ts                  # T1 fixture validation
│   ├── boundary.test.ts                  # T2 violation fixtures
│   ├── cli-contract.test.ts              # T3
│   ├── api.test.ts                       # T4 API + auth/policy
│   ├── loader-errors.test.ts             # T5 loader throw/timeout + SSR stream
│   ├── e2e.spec.ts                       # T6/T7/T8 Playwright E2E
│   └── runner.test.ts                    # T6 --json runner
├── bench/
│   ├── us1-api.ts                        # R1
│   ├── us2-registry.ts                   # R2
│   ├── us3-rendering.ts                  # R3
│   ├── us4-boundary.ts                   # R4
│   ├── us5-cli.ts                        # R5 CLI
│   ├── us6-build-overhead.ts             # R5 build comparison + overhead vs bare baseline
│   └── adr-poc.ts                        # ADR-08 (AST vs runtime manifest) / ADR-07 PoC harness
└── scripts/
    ├── build-bun.ts                      # Bun.build control experiment
    ├── sbom-audit.ts                     # license/SBOM audit → docs/research/gate-b/sbom.json
    └── run-all.sh                        # end-to-end reproducible verification sequence
docs/research/gate-b/
├── evidence.md                           # Gate B evidence & exit report (facts vs hypotheses, NOT RUN inventory)
├── sbom.json                             # exact versions + licenses (Playwright Apache-2.0 explicit)
├── us1-app-entry.md                      # US1 docs + ## Evaluation
├── us2-route-registry.md                 # US2 docs + ## Evaluation
├── us3-rendering.md                      # US3 docs + ## Evaluation
├── us4-boundary.md                       # US4 docs + ## Evaluation
├── us5-cli-contract.md                   # US5 docs + ## Evaluation
├── us6-packaging.md                      # US6 docs + ADR-08/07 criteria, pivot signals, ## Evaluation
└── raw/                                  # raw JSON outputs from T1–T8, R1–R5, build & SBOM audits
spikes/gate-a/                            # preserved unchanged as historical Gate A evidence
```

**Structure Decision**: Four thin `packages/` (`@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`) separate dependency directions cleanly — core owns contracts/guards, transport owns Elysia dispatch, renderer owns React/Vite SSR, CLI consumes all three — avoiding a monolithic package that would bloat every consumer and blur the typed server/client boundary. One isolated `examples/gate-b-fixture/` app hosts T1–T8, R1–R5, and the ADR-08/07 PoCs without leaking fixture or tooling dependencies into published packages. `spikes/gate-a/` is kept intact as historical, reproducible Gate A evidence; all Gate B findings and raw measurements go to `docs/research/gate-b/`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

None — no Constitution violations or exceptions required.
