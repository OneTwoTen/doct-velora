# Gate B — Evidence & Exit Report

**Branch**: `002-gate-b-minimal-framework` | **Date**: 2026-12-29 (Asia/Saigon)
**Constitution**: `v1.1.1` (ADR-10, ADR-11, ADR-12 Accepted; ADR-08/07 deferred)
**Quickstart raw log**: `docs/research/gate-b/raw/quickstart-run.json` (exit `0`, **108 pass / 0 fail** across 10 test runs)

> **Evidence discipline (Constitution Principle IV)**: All numbers below come from raw JSON captured on this machine. Facts and hypotheses are separated; no performance number is estimated or fabricated.

## 1. Environment Baseline (Facts)

| Item | Value | Evidence |
| --- | --- | --- |
| Bun | `1.5.0` (`bun --version`) | `docs/research/gate-b/raw/env-baseline.json` |
| Node (Vite CLI) | `v22.23.1` (`node --version`) | `docs/research/gate-b/raw/env-baseline.json` |
| OS / Arch | `Darwin DoCT-MAC 27.2.0 ... RELEASE_ARM64_T8132 arm64` | `uname -a` in `env-baseline.json` |
| TypeScript | `7.1.2` (Apache-2.0; `typescript/ast` + `typescript/ast/scanner`) | `docs/research/gate-b/sbom.json` |
| Direct dependencies | 11 exact pins (9 MIT, 2 Apache-2.0 incl. Playwright `1.66.1`), 0 copyleft/source-available | `docs/research/gate-b/sbom.json` |
| Lockfile | single root `bun.lock`, `bun install --frozen-lockfile` exit `0` | `quickstart-run.json` |

## 2. T1–T8 Verification Status (Facts)

All T1–T8 suites pass with exit `0`, **0 skipped / 0 disabled** (`docs/research/gate-b/raw/quickstart-run.json`, `bash examples/gate-b-fixture/scripts/run-all.sh` → exit `0`):

| Suite | Focus | Command (workdir `examples/gate-b-fixture/` unless noted) | Exit | Result |
| --- | --- | --- | --- | --- |
| T1 | Deterministic registry, missing exports, duplicates | `bun test ../../packages/core/tests/registry.test.ts` and `bun test tests/registry.test.ts` | `0` | pass |
| T2 | AST direct/transitive boundary, 3-layer secret scan, Vite guard | `bun test ../../packages/core/tests/boundary.test.ts` and `bun test tests/boundary.test.ts` | `0` | pass, 0 leaks |
| T3 | CLI `schemaVersion: 1` contract, exit `0`/`1`/`2`, sorting | `bun test ../../packages/cli/tests/cli-contract.test.ts` and `bun test tests/cli-contract.test.ts` | `0` | pass, 0 pollution |
| T4 | `app.handle()` 401/403/200 typed JSON + `treaty<App>` | `bun test tests/api.test.ts` and `bun test ../../packages/transport-elysia/tests/` | `0` | pass, 0 stack traces |
| T5 | Loader throw/timeout, pre-stream status lock-in, SEO initial HTML | `bun test tests/loader-errors.test.ts`, `tests/ssr.test.ts`, `../../packages/renderer-react/tests/` | `0` | pass, 0 leaks |
| T6 | Real server 0B framework JS + CLI runner stdout guard | `bun test tests/runner.test.ts` and `bun run doct-velora verify --json` | `0` | pass, 0B JS |
| T7 | Playwright JS-disabled SEO crawlability + 0 JS network trace | `bun run test:e2e -- --grep T7` (full `bun run test:e2e` runs all E2E) | `0` | pass, 0 script bytes |
| T8 | Playwright opt-in hydration, 0 mismatches/console errors, interaction | `bun run test:e2e` | `0` | pass, counter 0 → 1 |

Additional suites: `packages/core/tests/config.test.ts` (T085/T089 hygiene + immutable boundary policy), `packages/cli/tests/check-build-secrets.test.ts` (T2 check/build secret scan), `packages/cli/tests/packaging.test.ts` and `examples/gate-b-fixture/tests/packaging-build.test.ts` (US6), plus cross-cutting edge cases in `cli-contract.test.ts` and `e2e.spec.ts` (T086).

## 3. SC-001–SC-012 Verification

| SC | Verdict | Evidence |
| --- | --- | --- |
| SC-001 | **Pass** | 108 pass / 0 fail in `quickstart-run.json`; all T1–T8 independently executable with exit `0`, 0 skips |
| SC-002 | **Pass** | `packages/core/tests/registry.test.ts`, `examples/gate-b-fixture/tests/registry.test.ts`, `loader-errors.test.ts`; structured `VELORA_*` with 0 stacks/env/secrets |
| SC-003 | **Pass** | `examples/gate-b-fixture/tests/ssr.test.ts`, `e2e.spec.ts`, `docs/research/gate-b/raw/us3-rendering.json`: 0B framework JS on `hydration:false`, 0 mismatches/console errors on `hydration:true` |
| SC-004 | **Pass** | `tests/ssr.test.ts` initial chunk + `e2e.spec.ts` T7 with JS disabled; `<title>`, `<meta description>`, `<link rel="canonical">` |
| SC-005 | **Pass** | `packages/core/tests/boundary.test.ts`, `tests/boundary.test.ts`, `check-build-secrets.test.ts`; direct/transitive/computed fail-closed, `server/ → app/` allowed, 0 leaks |
| SC-006 | **Pass** | `cli-contract.test.ts`, `runner.test.ts`, `verify --json` exit `0`; schema v1 JSON on `stdout`, human logs on `stderr`, exit `0`/`1`/`2` |
| SC-007 | **Adjust** | Packaging exact pins + MIT-compatible SBOM (`sbom.json`) **pass**; typed API `<= 5%` **pass** (0.00% p50); **SSR streaming overhead +31–40% p50 vs bare React** (`us3-rendering.json`, `us6-build-overhead.json`) exceeds the `<= 5%` budget |
| SC-008 | **Pass** | 4-pillar `FeatureCompletenessRecord` matrix below; ADR-08/ADR-07 criteria & pivot signals in §5; explicit verdicts `Pass`/`Adjust`/`Defer` |
| SC-009 | **Pass** | `docs/research/gate-b/us1-app-entry.md` … `us6-packaging.md` each cover architecture/flow, contract/API, config, known limits, repro steps |
| SC-010 | **Pass** | Unit, integration, edge/error, and Playwright E2E across `packages/*/tests`, `examples/gate-b-fixture/tests`; 0 skips |
| SC-011 | **Pass** | 7 raw benchmark JSONs in `docs/research/gate-b/raw/` with versions, `uname -a`, commands, workload, `>= 5` runs, p50/p95/p99 (or `N/A` reason for qualitative `adr-poc.json`) |
| SC-012 | **Pass** | Every `usN-*.md#evaluation` records trade-offs, budget check, risks, and explicit verdict |

## 4. Benchmark Summary (Facts — Raw Paths)

| Scenario | Baseline p50/p95/p99 | Velora p50/p95/p99 | Raw |
| --- | --- | --- | --- |
| R1 typed JSON API | 0.0005 / 0.0007 / 0.0015 ms | 0.0005 / 0.0007 / 0.0017 ms (p99 +11.07%) | `raw/us1-api.json` |
| R2 registry startup | 0.0007 / 0.0012 / 0.0012 ms | 0.0409 / 0.0570 / 0.0570 ms (one-time startup) | `raw/us2-registry.json` |
| R3 SSR TTFB | 0.0230 / 0.0289 / 0.0289 ms | 0.0305 / 0.0399 / 0.0399 ms (0B JS, 0 mismatches) | `raw/us3-rendering.json` |
| R4 AST boundary scan | 0.0811 / 0.0881 / 0.0881 ms | 0.4996 / 0.6879 / 0.6879 ms (compile-time only) | `raw/us4-boundary.json` |
| R5 CLI `check --json` | 9.62 / 9.89 / 9.89 ms | 46.29 / 50.04 / 50.04 ms (includes AST guard) | `raw/us5-cli.json` |
| R5 build + API/SSR | `Bun.build` 48.96 ms (no manifest);bare Elysia 0.00025 ms p50; bare React 0.023 ms p50 | Vite 185.31 ms (manifest); Velora API 0.00025 ms p50 (0.00%); Velora SSR 0.033 ms p50 | `raw/us6-build-overhead.json`, `raw/us6-build-bun.json` |

**NOT RUN inventory**: None for T1–T8, R1–R5, or SBOM. Deferred by design (Gate D/later gates): multi-process worker isolation implementation, distributed queue/Redis broker, public npm publish (ADR-10 administrative scope-claim pending), and Gate C scoped context manifest. `adr-poc.json` records `runs: N/A (qualitative ADR-08/ADR-07 PoC)`.

## 5. Deferred ADR-08 / ADR-07 Criteria & Gate B Pivot Signals (Hypotheses / Decision Inputs)

- **ADR-08 (Defer)**: `raw/adr-poc.json` confirms nested routes, `t.Object` Standard Schema/TypeBox validation, `.as('scoped')` default, `treaty<App>` inference, and AST path accuracy, but `staticSchemaFaithful: false` — AST cannot reproduce schema/macro semantics. Runtime registration remains source of truth.
- **ADR-07 (Defer)**: Gate A single-process baseline (WS p99 0.488 ms, mixed HTTP p99 0.257 ms, SSR p99 0.497 ms, SSE inter-event p99 10.195 ms). Declared pivot thresholds: WS/SSE p99 > 5 ms under Gate B streaming SSR load, controlled isolation delta > 1 ms beyond noise, ADR-04 status finalization invalidating baseline, or Elysia/Bun `.ws()`/`sse()` semantic change. `gateBPivotObserved: false`.
- **Gate B pivot signals**: measure and optimize SSR streaming fixed overhead (currently the sole `<= 5%` budget breach); if real-network R3/R5 workloads still exceed budget after hot-path optimization, open an ADR amendment before Gate C.

## 6. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11 / SC-008–SC-012)

| featureId | documentation | tests | benchmarks | evaluation verdict |
| --- | --- | --- | --- | --- |
| US1 | complete: `us1-app-entry.md`, `contracts/public-api.md` | complete: `packages/transport-elysia/tests/app-entry.test.ts`, `examples/gate-b-fixture/tests/api.test.ts`, `e2e.spec.ts` | complete: `bench/us1-api.ts`, `raw/us1-api.json` | **Pass** (`us1-app-entry.md#evaluation`) |
| US2 | complete: `us2-route-registry.md`, `contracts/route-module.md` | complete: `packages/core/tests/registry.test.ts`, `examples/gate-b-fixture/tests/registry.test.ts`, `loader-errors.test.ts` | complete: `bench/us2-registry.ts`, `raw/us2-registry.json` | **Pass** (`us2-route-registry.md#evaluation`) |
| US3 | complete: `us3-rendering.md`, `contracts/public-api.md` §3 | complete: `packages/renderer-react/tests/ssr.test.ts`, `examples/gate-b-fixture/tests/ssr.test.ts`, `e2e.spec.ts` | complete: `bench/us3-rendering.ts`, `raw/us3-rendering.json` | **Adjust** (`us3-rendering.md#evaluation`) |
| US4 | complete: `us4-boundary.md`, `contracts/boundary-guard.md` | complete: `packages/core/tests/boundary.test.ts`, `examples/gate-b-fixture/tests/boundary.test.ts`, `packages/cli/tests/check-build-secrets.test.ts` | complete: `bench/us4-boundary.ts`, `raw/us4-boundary.json` | **Pass** (`us4-boundary.md#evaluation`) |
| US5 | complete: `us5-cli-contract.md`, `contracts/cli-json-v1.schema.json` | complete: `packages/cli/tests/cli-contract.test.ts`, `examples/gate-b-fixture/tests/cli-contract.test.ts`, `runner.test.ts` | complete: `bench/us5-cli.ts`, `raw/us5-cli.json` | **Pass** (`us5-cli-contract.md#evaluation`) |
| US6 | complete: `us6-packaging.md`, `sbom.json`, this report | complete: `packages/cli/tests/packaging.test.ts`, `examples/gate-b-fixture/tests/packaging-build.test.ts` | complete: `bench/us6-build-overhead.ts`, `raw/us6-build-overhead.json`, `raw/adr-poc.json` | **Adjust** (`us6-packaging.md#evaluation`) |

**Matrix audit**: 6/6 features × 4 pillars = 24/24 present, 0 missing pillars, 0 unjustified `NOT RUN`/`N/A`, 0 skipped tests. Verification commands and exit statuses are recorded in `raw/quickstart-run.json`.

## 7. Gate B Conclusion

**Verdict: Adjust** — Gate B delivers the complete minimal framework surface, reproducible packaging/SBOM, exact `schemaVersion: 1` CLI contract, 0 secret leaks, 0B framework JS default, clean opt-in hydration, and 108/108 passing tests across T1–T8 with 0 skips. However, SC-007's `<= 5%` overhead budget is **not met for React SSR streaming** (+31% to +40% p50 vs bare React on the measured micro-workload), so a full **Pass** is withheld pending hot-path optimization and re-measurement on realistic T6 network workloads (see `us3-rendering.md#evaluation` and `us6-packaging.md#evaluation`). ADR-08 and ADR-07 remain explicitly **Defer** with criteria and pivot signals recorded above. No public npm publish until ADR-10 administrative scope-claim steps complete.
