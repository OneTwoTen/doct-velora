---

description: "Task list for Gate B — Minimal Framework"
---

# Tasks: Gate B — Minimal Framework

**Input**: Design documents from `/specs/002-gate-b-minimal-framework/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests & 4-Pillar Completeness**: Tests, Documentation, Benchmarks, and Evaluation are **MANDATORY** for every user story / feature item (ADR-11, Constitution v1.1.1 Principle VIII). Each user story phase MUST include explicit tasks for all four pillars before its checkpoint; never skip/disable tests, and record `NOT RUN` / `N/A` with reason only when a benchmark is genuinely unrun or inapplicable.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.1 Principle VIII)*

Every user story phase must contain tasks covering all four pillars, with exact paths:

| Feature Item | (a) Documentation | (b) Tests | (c) Benchmarks + raw capture | (d) Evaluation |
| --- | --- | --- | --- | --- |
| US1 | T025 `docs/research/gate-b/us1-app-entry.md` (+ `contracts/public-api.md`) | T015 `packages/transport-elysia/tests/app-entry.test.ts`, T016 `examples/gate-b-fixture/tests/api.test.ts`, T017 `examples/gate-b-fixture/tests/e2e.spec.ts` | T026 `examples/gate-b-fixture/bench/us1-api.ts` + `docs/research/gate-b/raw/us1-api.json` | T027 `docs/research/gate-b/us1-app-entry.md#evaluation` |
| US2 | T036 `docs/research/gate-b/us2-route-registry.md` (+ `contracts/route-module.md`) | T028 `packages/core/tests/registry.test.ts`, T029 `examples/gate-b-fixture/tests/registry.test.ts`, T030 `examples/gate-b-fixture/tests/loader-errors.test.ts` | T037 `examples/gate-b-fixture/bench/us2-registry.ts` + `docs/research/gate-b/raw/us2-registry.json` | T038 `docs/research/gate-b/us2-route-registry.md#evaluation` |
| US3 | T049 `docs/research/gate-b/us3-rendering.md` (+ `contracts/public-api.md`) | T039 `packages/renderer-react/tests/ssr.test.ts`, T040 `examples/gate-b-fixture/tests/ssr.test.ts`, T041 `examples/gate-b-fixture/tests/e2e.spec.ts` | T050 `examples/gate-b-fixture/bench/us3-rendering.ts` + `docs/research/gate-b/raw/us3-rendering.json` | T051 `docs/research/gate-b/us3-rendering.md#evaluation` |
| US4 | T060 `docs/research/gate-b/us4-boundary.md` (+ `contracts/boundary-guard.md`) | T052 `packages/core/tests/boundary.test.ts`, T053 `examples/gate-b-fixture/tests/boundary.test.ts`, T054 `packages/cli/tests/check-build-secrets.test.ts` | T061 `examples/gate-b-fixture/bench/us4-boundary.ts` + `docs/research/gate-b/raw/us4-boundary.json` | T062 `docs/research/gate-b/us4-boundary.md#evaluation` |
| US5 | T072 `docs/research/gate-b/us5-cli-contract.md` (+ `contracts/cli-json-v1.schema.json`) | T063 `packages/cli/tests/cli-contract.test.ts`, T064 `examples/gate-b-fixture/tests/cli-contract.test.ts`, T065 `examples/gate-b-fixture/tests/runner.test.ts` | T073 `examples/gate-b-fixture/bench/us5-cli.ts` + `docs/research/gate-b/raw/us5-cli.json` | T074 `docs/research/gate-b/us5-cli-contract.md#evaluation` |
| US6 | T082 `docs/research/gate-b/us6-packaging.md` (+ T077 `docs/research/gate-b/sbom.json`, T090 `docs/research/gate-b/evidence.md`) | T075 `packages/cli/tests/packaging.test.ts`, T076 `examples/gate-b-fixture/tests/packaging-build.test.ts` | T083 `examples/gate-b-fixture/bench/us6-build-overhead.ts` + `docs/research/gate-b/raw/us6-build-overhead.json` | T084 `docs/research/gate-b/us6-packaging.md#evaluation` |

## Path Conventions

- **Single project**: `src/`, `tests/` at repository root
- **Web app**: `backend/src/`, `frontend/src/`
- **Mobile**: `api/src/`, `ios/src/` or `android/src/`
- **Gate B (this feature)**: `packages/{core,transport-elysia,renderer-react,cli}/`, `examples/gate-b-fixture/`, `docs/research/gate-b/` per `plan.md` § Project Structure

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the Bun workspaces monorepo, exact version pins, tsconfig, Vite 8 Environment API config, and reproducible verification scripts from `plan.md` and `research.md` (R-01, R-02, R-07).

- [X] T001 Create root `package.json` with `name: "doct-velora"`, `workspaces: ["packages/*"]`, bin `doct-velora` delegating to `@doct-velora/cli`, and exact pinned devDependencies (`typescript@7.1.2`, `@types/bun@1.5.0`, `playwright@1.66.1`) with no `^`/`~` ranges per `research.md` R-01/R-07
- [X] T002 [P] Create `packages/core/package.json`, `packages/transport-elysia/package.json`, `packages/renderer-react/package.json`, `packages/cli/package.json` with ADR-10 names `@doct-velora/*`, acyclic workspace dependencies (`core` → none; `transport-elysia`/`renderer-react` → `core`; `cli` → all three), and exact pins `elysia@1.4.34`, `@elysiajs/eden@1.4.9`, `react@19.3.1`, `react-dom@19.3.1`, `vite@8.4.6`, `@vitejs/plugin-react@6.4.0`, `@types/react@19.3.4`, `@types/react-dom@19.3.0`
- [X] T003 [P] Create root `tsconfig.json` and per-package `packages/core/tsconfig.json`, `packages/transport-elysia/tsconfig.json`, `packages/renderer-react/tsconfig.json`, `packages/cli/tsconfig.json` with TypeScript `7.1.2` strict mode and path aliases for `@doct-velora/*` workspace resolution
- [X] T004 Run `bun install` to generate the single root `bun.lock` with exact resolved versions, then verify `bun install --frozen-lockfile` exits `0` on Bun `1.5.0` and record `bun --version`, `node --version`, and `uname -a` in `docs/research/gate-b/raw/env-baseline.json`
- [X] T005 [P] Create `examples/gate-b-fixture/package.json` (`private: true`, exact pins) and `examples/gate-b-fixture/tsconfig.json` with strict typecheck script `tsc --noEmit`, `test:e2e` Playwright script, `build:vite`, `build:bun`, `sbom:audit`, and `bench:us1-api`…`bench:us6-build-overhead` / `bench:adr-poc` scripts per `plan.md` and `quickstart.md`
- [X] T006 [P] Create `examples/gate-b-fixture/vite.config.ts` with Vite `8.4.6` Environment API declaring explicit `client` and `ssr` environments, `@vitejs/plugin-react@6.4.0`, `.vite/manifest.json` emission, and `singleEnvLoader` guarantee (never `bun --bun vite`) per `research.md` R-02
- [X] T007 [P] Create `examples/gate-b-fixture/scripts/build-bun.ts` implementing the `Bun.build` control experiment against the same fixture, and `examples/gate-b-fixture/scripts/sbom-audit.ts` emitting exact versions + licenses to `docs/research/gate-b/sbom.json`
- [X] T008 [P] Create `docs/research/gate-b/raw/.gitkeep` and `examples/gate-b-fixture/scripts/run-all.sh` skeleton invoking `bun install --frozen-lockfile`, `bun run typecheck`, T1–T8 suites, `build:vite`, `build:bun`, `doct-velora check --json`, `doct-velora verify --json`, `sbom:audit`, and R1–R5 bench scripts

**Checkpoint**: Monorepo initialized with frozen lockfile, pinned versions, and build/verification scaffolding; no user story work begins until Phase 2 completes.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core types, error/diagnostic catalog, config loading, shared contracts, and fixture skeletons shared across all user stories. NO user story work can begin until this phase is complete.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T009 Create `packages/core/src/errors.ts` defining `VeloraErrorCode` union and stable `StructuredRouteError`, `BoundaryDiagnostic`, `SecretLeakDiagnostic`, `RouteDiagnostic`, and `Diagnostic` union types per `data-model.md` (`BoundaryDiagnostic.code`, `BoundaryDiagnostic.severity`, `BoundaryDiagnostic.file`, `BoundaryDiagnostic.line`, `BoundaryDiagnostic.message`, `BoundaryDiagnostic.hint`, `BoundaryDiagnostic.importChain`, `BoundaryDiagnostic.column`, `SecretLeakDiagnostic.code`, `SecretLeakDiagnostic.severity`, `SecretLeakDiagnostic.file`, `SecretLeakDiagnostic.line`, `SecretLeakDiagnostic.message`, `SecretLeakDiagnostic.hint`, `SecretLeakDiagnostic.source`, `SecretLeakDiagnostic.envName`, `StructuredRouteError.code`, `StructuredRouteError.message`, `StructuredRouteError.status`, `StructuredRouteError.hint`) and `contracts/public-api.md`
- [X] T010 [P] Create `packages/core/src/config.ts` implementing `loadConfig`, `VeloraConfig`, `BoundaryConfig`, `BuildConfig`, `CliConfig`, `EnvConfig`, and `HydrationMode` with validation per `data-model.md` (`VeloraConfig.name`, `VeloraConfig.rootDir`, `VeloraConfig.appDir`, `VeloraConfig.serverDir`, `VeloraConfig.sharedDir`, `VeloraConfig.routeGlob`, `VeloraConfig.routes`, `VeloraConfig.boundary`, `VeloraConfig.hydration`, `VeloraConfig.loaderTimeoutMs`, `VeloraConfig.build`, `VeloraConfig.cli`, `VeloraConfig.env`) and `contracts/public-api.md`
- [X] T011 [P] Create `packages/core/src/types.ts` exporting route/rendering contracts `RouteConfig`, `RouteMetadata`, `SeoMetadata`, `RouteContext`, `RouteLoader`, `RoutePage`, `RouteModule`, `RegisteredRoute`, `RouteRegistry`, `VeloraRenderer`, `RenderContext`, `Principal`, and `CliVerificationReport` per `data-model.md` (`RouteConfig.path`, `RouteConfig.method`, `RouteConfig.hydration`, `RouteConfig.loaderTimeoutMs`, `RouteConfig.seo`, `RouteMetadata.policy`, `RouteMetadata.scope`, `RouteMetadata.title`, `RouteMetadata.tags`, `SeoMetadata.title`, `SeoMetadata.description`, `SeoMetadata.canonical`, `RouteRegistry.version`, `RouteRegistry.routes`, `RouteRegistry.byKey`, `RouteRegistry.resolvedAt`, `RouteRegistry.diagnostics`, `RegisteredRoute.key`, `RegisteredRoute.file`, `RegisteredRoute.config`, `RegisteredRoute.metadata`, `RegisteredRoute.loader`, `RegisteredRoute.Page`, `RegisteredRoute.assetManifest`, `CliVerificationReport.schemaVersion`, `CliVerificationReport.command`, `CliVerificationReport.status`, `CliVerificationReport.exitCode`, `CliVerificationReport.diagnostics`, `CliVerificationReport.summary`, `CliSummary.errors`, `CliSummary.warnings`, `CliSummary.checksRun`, `CliSummary.checksPassed`, `CliSummary.durationMs`, `CliSummary.artifacts`, `FeatureCompletenessRecord.featureId`, `FeatureCompletenessRecord.title`, `FeatureCompletenessRecord.documentation`, `FeatureCompletenessRecord.tests`, `FeatureCompletenessRecord.benchmarks`, `FeatureCompletenessRecord.evaluation`, `FeatureCompletenessRecord.verdict`, `PillarRecord.status`, `PillarRecord.artifactPaths`, `PillarRecord.reason`, `PillarRecord.commands`, `EvaluationRecord.tradeOffs`, `EvaluationRecord.criteriaCheck`, `EvaluationRecord.risks`, `EvaluationRecord.verdict`, `EvaluationRecord.evidencePaths`) and `contracts/route-module.md`
- [X] T012 [P] Create `packages/core/src/index.ts` re-exporting config, errors, and shared types; verify `bun run typecheck` passes across all four packages with zero `any` suppressions
- [X] T013 Create `examples/gate-b-fixture/shared/contracts.ts` and `examples/gate-b-fixture/shared/helpers/data.ts` with serializable types and a helper usable by both `app/` and `server/` (no server-only imports) per `contracts/boundary-guard.md`
- [X] T014 [P] Create `examples/gate-b-fixture/app/routes/` and `examples/gate-b-fixture/server/services/` directory structure with a placeholder clean route module and server-only secret fixture (`VELORA_SERVER_SECRET` sentinel) for isolated T1–T8 fixtures

**Checkpoint**: Foundation ready — core types, config validation, canonical diagnostic/report contracts, and isolated fixture skeleton complete; user story implementation can now begin.

---

## Phase 3: User Story 1 - Minimal App Entry, Elysia Escape Hatch & Typed API Contract (Priority: P1) 🎯 MVP

**Goal**: Deliver one minimal app entry that mounts a typed JSON API through the framework Elysia plugin while allowing external auth/policy and native Elysia plugins with end-to-end `treaty<App>` inference.

**Independent Test**: Mount the framework plugin plus auth/policy plugins on an Elysia instance, call `app.handle()` in-process (T4) and verify unauthorized requests return `401`/`403` with `VELORA_POLICY_DENIED` bodies and no stack traces while authorized requests return typed JSON `200` whose type is inferred through `treaty<App>`.

**Contract mapping**: `contracts/public-api.md` §1–§2 (`@doct-velora/core`, `@doct-velora/transport-elysia`).

### Tests for User Story 1 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T015 [P] [US1] Write contract tests for `createApp`, `velora.plugin()`, `native()`, `use()`, `handle()`, and `listen()` in `packages/transport-elysia/tests/app-entry.test.ts` asserting `contracts/public-api.md` §2 shapes and `.as('scoped')` default
- [X] T016 [P] [US1] Write T4 API + auth/policy tests in `examples/gate-b-fixture/tests/api.test.ts` covering `app.handle()` 401 unauthenticated, 403 insufficient policy, 200 typed JSON (`Content-Type: application/json`), `VELORA_POLICY_DENIED` body with 0 stack traces, and a compile-time `treaty<App>` inference assertion
- [X] T017 [P] [US1] Write real-server typed client E2E test in `examples/gate-b-fixture/tests/e2e.spec.ts` verifying authorized JSON API payload over loopback HTTP with inferred types and 0 `any` degradation

### Implementation for User Story 1

- [X] T018 [P] [US1] Create `examples/gate-b-fixture/server/auth-policy/plugins.ts` with isolated external Elysia auth and policy plugins populating `Principal` and enforcing `401`/`403` structured denials
- [X] T019 [P] [US1] Create `packages/transport-elysia/src/auth-policy.ts` implementing `Principal`, `PolicyHook`, and policy-denial structured error mapping per `contracts/public-api.md` §2 and `data-model.md` (`AppInstance.authPolicy`, `AppInstance.config`, `RouteMetadata.policy`)
- [X] T020 [US1] Create `packages/transport-elysia/src/plugin.ts` implementing the framework Elysia plugin with `.as('scoped')` default, static route registration delegating to Elysia, and no custom HTTP router (FR-002, FR-003)
- [X] T021 [US1] Create `packages/transport-elysia/src/app.ts` implementing `createApp`, `VeloraApp`, and `AppInstance` per `data-model.md` (`AppInstance.config`, `AppInstance.elysia`, `AppInstance.plugin`, `AppInstance.registry`, `AppInstance.authPolicy`, `AppInstance.clientType`) and `contracts/public-api.md` §2, including `handle()`, `native()`, `use()`, and `listen()` (depends on T019, T020)
- [X] T022 [P] [US1] Create `packages/transport-elysia/src/client.ts` exporting the typed `treaty<App>` client surface via `@elysiajs/eden@1.4.9` with zero codegen and `typeof app` inference (FR-004)
- [X] T023 [US1] Create `examples/gate-b-fixture/server/app.ts` assembling declared config, `createApp`, auth/policy plugins, native escape hatch `/health` and `.ws()` registration, and `export type App = typeof secured`
- [X] T024 [US1] Run `bun test tests/api.test.ts` in `examples/gate-b-fixture/` and `bun run typecheck` and fix defects until T015–T017 (T4 + typed client) tests pass with 0 skipped checks

### Completeness Deliverables for User Story 1 (MANDATORY — ADR-11)

- [X] T025 [P] [US1] (Documentation) Write app entry/escape-hatch architecture, typed API contract, auth/policy plugin configuration, known limits, and repro steps in `docs/research/gate-b/us1-app-entry.md` (cross-reference `contracts/public-api.md`)
- [X] T026 [P] [US1] (Benchmarks) Implement `examples/gate-b-fixture/bench/us1-api.ts` measuring p50/p95/p99 of the typed JSON API vs bare Elysia `1.4.34` with ≥5 runs + warm-up, recording exact versions, `uname -a`, command, and raw output to `docs/research/gate-b/raw/us1-api.json` (or `NOT RUN` with reason)
- [X] T027 [US1] (Evaluation) Write trade-offs, `<= 5%` overhead budget check, risks/bottlenecks, and explicit `Pass`/`Adjust`/`Defer`/`Reject` verdict in `docs/research/gate-b/us1-app-entry.md#evaluation` citing T026 raw paths

**Checkpoint**: US1 fully functional and independently testable (T4 + typed client E2E + all 4 pillars).

---

## Phase 4: User Story 2 - Deterministic Route Module Registry & Validation (Priority: P1)

**Goal**: Provide file-based route modules with the deterministic `config`, `loader`, `metadata`, `Page` contract resolved once at build/startup into a stable `RouteRegistry`.

**Independent Test**: Run T1 unit validation over a fixture route set and T5 loader-error integration: valid modules yield the deterministic route map; modules missing `config` or `metadata` are rejected with `VELORA_ROUTE_INVALID` naming file and missing export; a throwing or timing-out loader produces a structured `VELORA_*` error with no stack leak.

**Contract mapping**: `contracts/route-module.md`, `contracts/public-api.md` §1 (`createRouteRegistry`, `RouteRegistry`).

### Tests for User Story 2 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T028 [P] [US2] Write T1 registry unit/contract tests in `packages/core/tests/registry.test.ts` covering determinism across permuted file orderings, duplicate `(path, method)` rejection, missing `config`/`metadata`/`loader`/`Page` exports with `VELORA_ROUTE_INVALID` + `missingExport`, and `resolvedAt` never `'request'`
- [X] T029 [P] [US2] Write T1 fixture validation tests in `examples/gate-b-fixture/tests/registry.test.ts` asserting the exact sorted route map over `examples/gate-b-fixture/app/routes/` and rejecting missing-export fixtures
- [X] T030 [P] [US2] Write T5 loader error/timeout tests in `examples/gate-b-fixture/tests/loader-errors.test.ts` asserting `VELORA_LOADER_ERROR` (500), `VELORA_LOADER_TIMEOUT` (408), `RouteContext.signal` abort, and 0 stack/env/secret strings in client-visible payloads

### Implementation for User Story 2

- [X] T031 [P] [US2] Create `examples/gate-b-fixture/app/routes/home.tsx` and `examples/gate-b-fixture/app/routes/interactive.tsx` exporting `config`, `metadata`, `loader`, and `Page` per `contracts/route-module.md` and `data-model.md` (`RouteModule.config`, `RouteModule.metadata`, `RouteModule.loader`, `RouteModule.Page`, `RouteConfig.path`, `RouteConfig.method`, `RouteConfig.hydration`, `RouteConfig.loaderTimeoutMs`, `RouteConfig.seo`, `RouteMetadata.policy`, `RouteMetadata.scope`, `RouteMetadata.title`, `RouteMetadata.tags`, `SeoMetadata.title`, `SeoMetadata.description`, `SeoMetadata.canonical`)
- [X] T032 [P] [US2] Create invalid-export fixture modules under `examples/gate-b-fixture/tests/fixtures/routes/` (missing `config`, missing `metadata`, duplicate key, timeout loader, throwing loader) for T1/T5 checks
- [X] T033 [US2] Create `packages/core/src/route-registry.ts` implementing `createRouteRegistry` with lexicographic `routeGlob` sorting, four-export validation, `(path, method)` uniqueness, `byKey` map, and `VELORA_ROUTE_INVALID` diagnostics per `contracts/route-module.md` and `data-model.md` (`RouteRegistry.version`, `RouteRegistry.routes`, `RouteRegistry.byKey`, `RouteRegistry.resolvedAt`, `RouteRegistry.diagnostics`, `RegisteredRoute.key`, `RegisteredRoute.file`, `RegisteredRoute.config`, `RegisteredRoute.metadata`, `RegisteredRoute.loader`, `RegisteredRoute.Page`, `RegisteredRoute.assetManifest`)
- [X] T034 [US2] Wire `createRouteRegistry` into `packages/core/src/index.ts` and into startup assembly in `examples/gate-b-fixture/server/app.ts` so registry resolution happens exactly once (depends on T021, T033)
- [X] T035 [US2] Run `bun test tests/registry.test.ts tests/loader-errors.test.ts` in `examples/gate-b-fixture/` and `bun test` in `packages/core/`; fix defects until all pass with 0 skips

### Completeness Deliverables for User Story 2 (MANDATORY — ADR-11)

- [X] T036 [P] [US2] (Documentation) Write `config`/`loader`/`metadata`/`Page` contract, registry determinism, timeout/error configuration, known limits, and repro steps in `docs/research/gate-b/us2-route-registry.md` (cross-reference `contracts/route-module.md` and `data-model.md`)
- [X] T037 [P] [US2] (Benchmarks) Implement `examples/gate-b-fixture/bench/us2-registry.ts` measuring registry build/startup cost vs a direct static-map baseline with exact versions, `uname -a`, command, and raw output in `docs/research/gate-b/raw/us2-registry.json` (or `N/A` with concrete reason)
- [X] T038 [US2] (Evaluation) Write trade-offs, validation coverage & budget check, risks/bottlenecks, and explicit verdict in `docs/research/gate-b/us2-route-registry.md#evaluation` citing T037 raw paths

**Checkpoint**: US2 fully functional and independently testable (T1 + T5 loader errors + all 4 pillars).

---

## Phase 5: User Story 3 - Streaming SSR, SEO Crawlability & Zero-JS / Opt-In Hydration Shell (Priority: P1)

**Goal**: Stream React 19 SSR HTML with `<title>`, `<meta description>`, canonical link in the initial bytes, **0B framework JS** when `hydration: false`, and clean opt-in CSR hydration when `hydration: true`, with status finalized before streaming.

**Independent Test**: Run T5/T6 in-process and real-server integration plus T7/T8 Playwright E2E: assert SEO tags in initial HTML with JS disabled, assert 0B framework JS in HTML references and browser network trace on no-hydration routes, and assert 0 hydration mismatches and 0 console errors on opt-in hydration routes.

**Contract mapping**: `contracts/public-api.md` §3 (`@doct-velora/renderer-react`), `contracts/route-module.md` §3/§4.

### Tests for User Story 3 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T039 [P] [US3] Write T5 SSR pre-flight/status-lock-in tests in `packages/renderer-react/tests/ssr.test.ts` asserting `prepareSsr` enforces timeout, locks 200/401/403/404/408/500 before `renderToReadableStream`, and emits 0 stack/env/secret values
- [X] T040 [P] [US3] Write T5 SSR HTML contract tests in `examples/gate-b-fixture/tests/ssr.test.ts` asserting `<title>`, `<meta name="description">`, `<link rel="canonical">`, and rendered content in the first streamed chunk, plus 0 `<script>` framework references for `hydration: false`
- [X] T041 [P] [US3] Write T6/T7/T8 Playwright E2E tests in `examples/gate-b-fixture/tests/e2e.spec.ts` covering SEO crawlability with JavaScript disabled (T7), 0B framework JS network trace on `hydration: false` (T6/T7), 0 hydration mismatch warnings and 0 console errors on `hydration: true` with interactive control update without reload (T8), and `VELORA_HYDRATION_MISMATCH` on missing boundary

### Implementation for User Story 3

- [X] T042 [P] [US3] Create `packages/renderer-react/src/seo.ts` serializing `SeoMetadata` into `<title>`, `<meta name="description">`, and `<link rel="canonical">` in initial HTML per `data-model.md` (`SeoMetadata.title`, `SeoMetadata.description`, `SeoMetadata.canonical`)
- [X] T043 [P] [US3] Create `packages/renderer-react/src/csr-shell.tsx` implementing 0B framework JS for `hydration: false` and the opt-in CSR shell for `hydration: true` with declared hydration boundary, `.vite/manifest.json` hashed client entry, and `<` → `\u003c` escaped serialized loader payload per `data-model.md` (`RouteConfig.hydration`, `RegisteredRoute.assetManifest`, `RouteConfig.seo`) and `contracts/public-api.md` §3
- [X] T044 [US3] Create `packages/renderer-react/src/ssr.tsx` implementing `prepareSsr`, `renderHtml`, `SsrResult`, `StructuredRouteError`, and `createReactRenderer` via React `19.3.1` `renderToReadableStream` with pre-stream status lock-in, server error boundary, and post-stream error telemetry (depends on T042, T043)
- [X] T045 [P] [US3] Create `examples/gate-b-fixture/app/client/entry.tsx` client hydration entry using `react-dom@19.3.1` `hydrateRoot` at the declared boundary, built only for `hydration: true` via the Vite `client` environment
- [X] T046 [P] [US3] Create `packages/renderer-react/src/vite-environment.ts` resolving `.vite/manifest.json` client chunks for `hydration: true` and returning `[]`/`null` for `hydration: false` per `data-model.md` (`RegisteredRoute.assetManifest`, `BuildConfig.manifest`)
- [X] T047 [US3] Wire `createReactRenderer` and `prepareSsr` into `packages/transport-elysia/src/plugin.ts` so SSR routes finalize status before streaming and API routes return `application/json` (depends on T020, T044)
- [X] T048 [US3] Run `bun test` SSR suites plus `bun run test:e2e -- --grep T7` and `--grep T8` in `examples/gate-b-fixture/`, fix defects until 0 mismatches, 0 console errors, 0B JS, and exit `0`

### Completeness Deliverables for User Story 3 (MANDATORY — ADR-11)

- [X] T049 [P] [US3] (Documentation) Write streaming SSR, SEO metadata, CSR shell & hydration selection architecture, config, known limits, and repro steps in `docs/research/gate-b/us3-rendering.md`
- [X] T050 [P] [US3] (Benchmarks) Implement `examples/gate-b-fixture/bench/us3-rendering.ts` measuring TTFB, stream time, framework JS bytes, and hydration metrics vs bare React `19.3.1` with exact versions, `uname -a`, command, and raw output in `docs/research/gate-b/raw/us3-rendering.json` (or `NOT RUN` with reason)
- [X] T051 [US3] (Evaluation) Write trade-offs, 0B/0-mismatch/`<= 5%` budget check, risks/bottlenecks, and explicit verdict in `docs/research/gate-b/us3-rendering.md#evaluation` citing T050 raw paths

**Checkpoint**: US3 fully functional and independently testable (T5/T6/T7/T8 + all 4 pillars).

---

## Phase 6: User Story 4 - Static Server/Client Boundary Guardrail & Secret Isolation (Priority: P1)

**Goal**: Statically forbid direct and transitive `app/` → `server/` imports while allowing `server/` → `app/` contract imports, integrated into `check` and `build`, with 0 secret leaks.

**Independent Test**: Run T2 against fixture violations and clean code: direct and transitive `app/` → `server/` imports exit `1` with `VELORA_BOUNDARY_VIOLATION` including `file`, `line`, `hint`; `server/` → `app/` passes; check/build scans report 0 secret leaks.

**Contract mapping**: `contracts/boundary-guard.md`, `contracts/cli-json-v1.schema.json` (`VELORA_BOUNDARY_VIOLATION`, `VELORA_SECRET_LEAK` branches).

### Tests for User Story 4 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T052 [P] [US4] Write T2 boundary unit tests in `packages/core/tests/boundary.test.ts` covering AST direct import, transitive `app/` → `shared/` → `server/` chain, barrel re-export, tsconfig alias, static dynamic `import()`, fail-closed computed `import(variable)`, `server/` → `app/` contract pass, and `VELORA_BOUNDARY_VIOLATION` required fields
- [X] T053 [P] [US4] Write T2 fixture violation tests in `examples/gate-b-fixture/tests/boundary.test.ts` asserting exit `1` with originating `app/` `file`/`line`/`hint`/`importChain` and secret sentinel detection across `app/` sources, client bundles, and SSR HTML
- [X] T054 [P] [US4] Write `check`/`build` secret-scan tests in `packages/cli/tests/check-build-secrets.test.ts` asserting 0 leaks on clean artifacts and failing `VELORA_SECRET_LEAK` diagnostics (no secret value echoed) on injected leaks

### Implementation for User Story 4

- [X] T055 [P] [US4] Create violation fixtures under `examples/gate-b-fixture/tests/fixtures/boundary/` (direct `app/` → `server/`, transitive `app/` → `shared/` → `server/`, clean `server/` → `app/` contract import, server-only env reference in `app/`) per `contracts/boundary-guard.md` §1–§3
- [X] T056 [US4] Create `packages/core/src/boundary-guard.ts` implementing `scanBoundary` with TypeScript `7.1.2` `typescript/ast` subpath API or `Bun.Transpiler` (no app code execution, no legacy `import * as ts from 'typescript'`), directed import graph resolving relative/aliases/barrels/transitive chains, and `BoundaryDiagnostic` attribution to originating `app/` import per `data-model.md` (`BoundaryDiagnostic.code`, `BoundaryDiagnostic.severity`, `BoundaryDiagnostic.file`, `BoundaryDiagnostic.line`, `BoundaryDiagnostic.message`, `BoundaryDiagnostic.hint`, `BoundaryDiagnostic.importChain`, `BoundaryDiagnostic.column`) and `contracts/boundary-guard.md`
- [X] T057 [US4] Extend `packages/core/src/boundary-guard.ts` with three-layer secret leak scanner (`ast`, `bundle`, `ssr-html`) producing `SecretLeakDiagnostic` without echoing secret values per `data-model.md` (`SecretLeakDiagnostic.code`, `SecretLeakDiagnostic.severity`, `SecretLeakDiagnostic.file`, `SecretLeakDiagnostic.line`, `SecretLeakDiagnostic.message`, `SecretLeakDiagnostic.hint`, `SecretLeakDiagnostic.source`, `SecretLeakDiagnostic.envName`) and `contracts/boundary-guard.md` §3
- [X] T058 [US4] Export `scanBoundary` and `BoundaryScanOptions`/`BoundaryScanResult` from `packages/core/src/index.ts` and integrate the client environment boundary guard into `examples/gate-b-fixture/vite.config.ts` (depends on T056, T057)
- [X] T059 [US4] Run `bun test` boundary suites in `packages/core/`, `packages/cli/`, and `examples/gate-b-fixture/` plus `bun run check` clean/violation cases; fix defects until 0 leaks and exit `1` on all violations

### Completeness Deliverables for User Story 4 (MANDATORY — ADR-11)

- [X] T060 [P] [US4] (Documentation) Write static boundary scan flow, `VELORA_BOUNDARY_VIOLATION` contract, check/build integration, known limits, and repro steps in `docs/research/gate-b/us4-boundary.md` (cross-reference `contracts/boundary-guard.md`)
- [X] T061 [P] [US4] (Benchmarks) Implement `examples/gate-b-fixture/bench/us4-boundary.ts` measuring AST graph + secret scan duration on the fixture tree vs a regex-scan baseline with exact versions, `uname -a`, command, and raw output in `docs/research/gate-b/raw/us4-boundary.json` (or `N/A` with reason)
- [X] T062 [US4] (Evaluation) Write trade-offs, 0-leak & exit-`1` budget check, risks/bottlenecks, and explicit verdict in `docs/research/gate-b/us4-boundary.md#evaluation` citing T061 raw paths

**Checkpoint**: US4 fully functional and independently testable (T2 + all 4 pillars).

---

## Phase 7: User Story 5 - Machine-Readable CLI Verification Contract (Priority: P2)

**Goal**: Deliver `doct-velora check`, `test`, and `verify` emitting one deterministic `schemaVersion: 1` JSON report on stdout, human logs on stderr, and stable exit codes `0`/`1`/`2`.

**Independent Test**: Run T3 over `check`, `test`, and `verify` with clean inputs, violations, and invalid flags: assert 100% schema v1 compliance on stdout, clean stderr separation, and exit codes `0`/`1`/`2` with `VELORA_*` diagnostic codes.

**Contract mapping**: `contracts/cli-json-v1.schema.json`, `contracts/public-api.md` §4 (`@doct-velora/cli`).

### Tests for User Story 5 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T063 [P] [US5] Write T3 CLI contract tests in `packages/cli/tests/cli-contract.test.ts` validating every emitted stdout document against `contracts/cli-json-v1.schema.json` for pass/fail/invalid paths, diagnostic sorting by `(code, file, line)`, deterministic field order, `VELORA_CLI_INVALID_FLAG` / `VELORA_CONFIG_INVALID` on exit `2`, and byte-identical reports for identical inputs
- [X] T064 [P] [US5] Write T3 fixture CLI tests in `examples/gate-b-fixture/tests/cli-contract.test.ts` running `check`, `test`, `verify` with `--json` over clean and violating fixtures, asserting 0 mixed stdout pollution and human logs confined to stderr
- [X] T065 [P] [US5] Write T6 runner tests in `examples/gate-b-fixture/tests/runner.test.ts` asserting a runner that writes incidental logs to stdout produces 0 stdout pollution (all redirected to stderr) and one valid schema v1 JSON document

### Implementation for User Story 5

- [X] T066 [P] [US5] Create `packages/cli/src/report.ts` implementing schema v1 report construction, deterministic diagnostic sorting, `summary` counting, and single-document stdout emission per `data-model.md` (`CliVerificationReport.schemaVersion`, `CliVerificationReport.command`, `CliVerificationReport.status`, `CliVerificationReport.exitCode`, `CliVerificationReport.diagnostics`, `CliVerificationReport.summary`, `CliSummary.errors`, `CliSummary.warnings`, `CliSummary.checksRun`, `CliSummary.checksPassed`, `CliSummary.durationMs`, `CliSummary.artifacts`) and `contracts/cli-json-v1.schema.json`
- [X] T067 [P] [US5] Create `packages/cli/src/commands/check.ts` implementing `doct-velora check --json` with config + registry validation and `scanBoundary` integration from T058 (depends on T058, T066)
- [X] T068 [P] [US5] Create `packages/cli/src/commands/test.ts` implementing `doct-velora test --json` executing T1–T8 suites with child stdout captured to stderr (depends on T066)
- [X] T069 [P] [US5] Create `packages/cli/src/commands/verify.ts` implementing `doct-velora verify --json` combining `check` + `test` + build artifact scan + 4-pillar completeness matrix check (depends on T066, T067, T068)
- [X] T070 [US5] Create `packages/cli/src/index.ts` implementing bin `doct-velora` argument parsing, `--json` default, exit `0`/`1`/`2`, stdout/stderr separation, and `runCli` export per `contracts/public-api.md` §4 (depends on T067, T068, T069)
- [X] T071 [US5] Run `bun test` CLI contract suites in `packages/cli/` and `examples/gate-b-fixture/` plus `bun run doct-velora check --json` and `verify --json`; fix defects until 100% schema compliance and 0 pollution

### Completeness Deliverables for User Story 5 (MANDATORY — ADR-11)

- [X] T072 [P] [US5] (Documentation) Write `schemaVersion: 1` JSON contract, stdout/stderr policy, exit code table, `VELORA_*` code catalog, and repro steps in `docs/research/gate-b/us5-cli-contract.md` (cross-reference `contracts/cli-json-v1.schema.json`)
- [X] T073 [P] [US5] (Benchmarks) Implement `examples/gate-b-fixture/bench/us5-cli.ts` measuring CLI invocation latency and report size vs a JSON-printing baseline with exact versions, `uname -a`, command, and raw output in `docs/research/gate-b/raw/us5-cli.json` (or `N/A` with reason)
- [X] T074 [US5] (Evaluation) Write trade-offs, 100% schema v1 & exit-code budget check, risks/bottlenecks, and explicit verdict in `docs/research/gate-b/us5-cli-contract.md#evaluation` citing T073 raw paths

**Checkpoint**: US5 fully functional and independently testable (T3 + T6 runner + all 4 pillars).

---

## Phase 8: User Story 6 - Reproducible Build, Packaging & Overhead Budget Verification (Priority: P2)

**Goal**: Produce reproducible `@doct-velora/*` packaging with exact lockfile pinning, MIT-compatible license/SBOM audit, Vite 8 default vs `Bun.build` control comparison, measured `<= 5%` overhead, and deferred ADR-08/ADR-07 evaluation inputs.

**Independent Test**: Produce a frozen-lockfile clean install, run both builds, the license/SBOM audit, and the overhead benchmark vs bare Elysia/React baselines; record deferred ADR-08/ADR-07 criteria and Gate B pivot signals in reproducible artifacts with exact versions, hardware/OS, commands, and raw numbers.

**Contract mapping**: `contracts/public-api.md` §1–§4 (distribution identity + CLI verify integration), `contracts/cli-json-v1.schema.json`.

### Tests for User Story 6 (MANDATORY — write FIRST) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T075 [P] [US6] Write packaging/contract tests in `packages/cli/tests/packaging.test.ts` asserting `doct-velora` root name, `@doct-velora/*` package names, exact pinned versions with no ranges, `bun install --frozen-lockfile` reproducibility, and MIT-compatible direct dependency licenses including Playwright `1.66.1` Apache-2.0 in `docs/research/gate-b/sbom.json`
- [X] T076 [P] [US6] Write build/baseline harness tests in `examples/gate-b-fixture/tests/packaging-build.test.ts` (invoked by `examples/gate-b-fixture/scripts/run-all.sh`) checking Vite 8 default and `Bun.build` control both exit `0`, `.vite/manifest.json` presence, 0 secret leaks on emitted client artifacts, and R1–R5 raw output files exist with version/HW/OS/command metadata

### Implementation for User Story 6

- [X] T077 [US6] Complete `examples/gate-b-fixture/scripts/build-bun.ts` control build and `examples/gate-b-fixture/scripts/sbom-audit.ts` license/SBOM generator, then run `bun run build:vite`, `bun run build:bun`, and `bun run sbom:audit` to produce `docs/research/gate-b/sbom.json` with exact versions/licenses and 0 copyleft/source-available direct dependencies
- [X] T078 [P] [US6] Create `examples/gate-b-fixture/bench/bench-common.ts` with warm-up, ≥5 runs, p50/p95/p99 calculation, exact version capture, `uname -a`, and raw JSON writer for `docs/research/gate-b/raw/*.json` (no fabricated numbers)
- [X] T079 [P] [US6] Create bare Elysia `1.4.34` and bare React `19.3.1` baseline harnesses under `examples/gate-b-fixture/bench/baselines/` for R1, R3, and R5 overhead comparison
- [X] T080 [US6] Run frozen-lockfile clean install (`bun install --frozen-lockfile`), strict typecheck (`bun run typecheck`), and `bun run build:vite` / `bun run build:bun`; fix defects until both builds exit `0` and single `.env` loader holds (no double-loading per `research.md` R-02)
- [X] T081 [P] [US6] Create `examples/gate-b-fixture/bench/adr-poc.ts` implementing the non-blocking ADR-08 (AST vs runtime manifest accuracy, Standard Schema/TypeBox, `.as('scoped')`, Eden inference) and ADR-07 (single-process p99 vs declared pivot threshold) PoC harness, writing raw results to `docs/research/gate-b/raw/adr-poc.json`

### Completeness Deliverables for User Story 6 (MANDATORY — ADR-11)

- [X] T082 [P] [US6] (Documentation) Write `@doct-velora/*` packaging guide, Vite 8 / `Bun.build` config, SBOM/license audit procedure, ADR-08/ADR-07 criteria, Gate B pivot signals, and repro steps in `docs/research/gate-b/us6-packaging.md`
- [X] T083 [P] [US6] (Benchmarks) Implement `examples/gate-b-fixture/bench/us6-build-overhead.ts` recording Vite `8.4.6` vs `Bun.build` comparison and `<= 5%` framework overhead vs bare Elysia/React at p50/p95/p99 with exact versions, `uname -a`, commands, and raw results in `docs/research/gate-b/raw/us6-build-overhead.json` (or `NOT RUN` with reason)
- [X] T084 [US6] (Evaluation) Write trade-offs, packaging & `<= 5%` budget check, risks/bottlenecks, deferred ADR-08/ADR-07 criteria, Gate B pivot signals, and explicit `Pass`/`Adjust`/`Defer`/`Reject` verdict in `docs/research/gate-b/us6-packaging.md#evaluation` citing `docs/research/gate-b/raw/us6-build-overhead.json` and `docs/research/gate-b/raw/adr-poc.json`

**Checkpoint**: US6 fully functional and independently testable (frozen install, both builds, SBOM, overhead + all 4 pillars).

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Cross-cutting hardening, full `quickstart.md` E2E verification, Gate B exit checklist, and final 4-pillar consolidation for ADR-11 / Constitution v1.1.1 Principle VIII.

- [X] T085 [P] Harden `packages/core/src/errors.ts` and `packages/cli/src/report.ts` so all `VELORA_*` diagnostic messages and hints exclude stack traces, env values, and secret values across every story
- [X] T086 [P] Add cross-cutting edge-case tests for CLI invalid flags, mixed stdout pollution, hydration mismatch, and server-only secret env in `app/` routes in `examples/gate-b-fixture/tests/cli-contract.test.ts` and `examples/gate-b-fixture/tests/e2e.spec.ts`, with zero skipped/disabled tests
- [X] T087 Execute full `quickstart.md` validation from repo root: `bun --version && node --version && uname -a`, `bun install --frozen-lockfile`, `bunx playwright install chromium`, then `bash examples/gate-b-fixture/scripts/run-all.sh` and capture raw logs to `docs/research/gate-b/raw/quickstart-run.json`
- [X] T088 Run all R1–R5 benchmarks (`bench:us1-api`, `bench:us2-registry`, `bench:us3-rendering`, `bench:us4-boundary`, `bench:us5-cli`, `bench:us6-build-overhead`, `bench:adr-poc`) and verify every `docs/research/gate-b/raw/*.json` includes exact versions, hardware/OS, commands, workload, ≥5 runs, and p50/p95/p99 or explicit `NOT RUN` / `N/A` + reason
- [X] T089 [P] Verify `packages/core/src/config.ts` enforces immutable `BoundaryConfig.forbidden`/`allowed` and explicit `EnvConfig.singleSource` with no config path able to weaken Constitution Principle VI
- [X] T090 Write the Gate B evidence and exit report in `docs/research/gate-b/evidence.md`: facts vs hypotheses, T1–T8 exit statuses, SC-001–SC-012 verification, `NOT RUN` inventory, ADR-08/ADR-07 criteria and pivot signals, and Gate B `Pass` / `Adjust` / `Defer` / `Reject` conclusion
- [X] T091 Verify Per-Feature Completeness Matrix (Documentation + Tests + Benchmarks + Evaluation) for US1–US6 against `spec.md`, `plan.md`, and `docs/research/gate-b/evidence.md`, populating `FeatureCompletenessRecord` evidence in `docs/research/gate-b/evidence.md` and confirming 0 missing pillars and 0 unjustified `NOT RUN`/`N/A`

**Checkpoint**: Gate B exit criteria verified and recorded; all T1–T8 suites pass with 0 skips and all four pillars complete for US1–US6.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - US1 → US2 → US3 → US4 → US5 → US6 in priority order (P1: US1–US4, P2: US5–US6)
  - US2 depends on US1's assembled `VeloraApp` (T034 imports T021)
  - US3 depends on US1's plugin (T047 imports T020) and US2's registry/routes
  - US4's `scanBoundary` + Vite guard (T056–T058) has no dependency on US5; US5's `check` command (T067) integrates `scanBoundary` from T058
  - US5 depends on US2's registry validation and US4's `scanBoundary` for `check`/`verify`; `report.ts` (T066) is independently testable
  - US6 depends on all prior stories' T1–T8 suites and benchmark harnesses
- **Polish (Final Phase)**: Depends on US1–US6 completion

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Foundational (Phase 2) - No dependencies on other stories
- **User Story 2 (P1)**: Depends on US1 `VeloraApp` assembly (T021) for startup integration; registry core (T033) is independently implementable and testable
- **User Story 3 (P1)**: Depends on US2 route modules/registry for routes and US1 plugin for SSR registration; renderer core (T042–T046) is independently testable
- **User Story 4 (P1)**: Depends on US2 fixtures only; `scanBoundary` + Vite guard (T056–T058) has no dependency on US5 and is independently testable
- **User Story 5 (P2)**: Depends on US2 registry validation and US4 `scanBoundary` for `check`/`verify`; `report.ts` (T066) is independently testable
- **User Story 6 (P2)**: Depends on all T1–T8 suites, boundary scans, and 4-pillar artifacts from US1–US5

### Within Each User Story

- All 4 pillars are mandatory per user story: Documentation, Tests, Benchmarks (or explicit `NOT RUN`/`N/A` + reason), Evaluation
- Tests MUST be written and FAIL before implementation
- Models/types before services
- Services before endpoints/CLI/UI
- Core implementation before integration
- Story complete before moving to next priority

### Parallel Opportunities

- Phase 1: 6 `[P]` tasks (T002, T003, T005, T006, T007, T008)
- Phase 2: 4 `[P]` tasks (T010, T011, T012, T014)
- US1: 8 `[P]` tasks (T015, T016, T017, T018, T019, T022, T025, T026, T027)
- US2: 7 `[P]` tasks (T028, T029, T030, T031, T032, T036, T037, T038)
- US3: 9 `[P]` tasks (T039, T040, T041, T042, T043, T045, T046, T049, T050, T051)
- US4: 6 `[P]` tasks (T052, T053, T054, T055, T060, T061, T062)
- US5: 9 `[P]` tasks (T063, T064, T065, T066, T067, T068, T069, T072, T073, T074)
- US6: 7 `[P]` tasks (T075, T076, T078, T079, T081, T082, T083, T084)
- Polish: 3 `[P]` tasks (T085, T086, T089)
- Total `[P]` tasks: 59 parallel opportunities

---

## Parallel Example: User Story 1

```bash
# Launch all US1 tests together (mandatory, write FIRST):
Task: T015 [P] [US1] Contract tests in packages/transport-elysia/tests/app-entry.test.ts
Task: T016 [P] [US1] T4 API + auth/policy tests in examples/gate-b-fixture/tests/api.test.ts
Task: T017 [P] [US1] Typed client E2E in examples/gate-b-fixture/tests/e2e.spec.ts

# Launch independent US1 implementation modules together:
Task: T018 [P] [US1] server/auth-policy/plugins.ts
Task: T019 [P] [US1] packages/transport-elysia/src/auth-policy.ts
Task: T022 [P] [US1] packages/transport-elysia/src/client.ts

# Launch completeness deliverables together after implementation passes:
Task: T025 [P] [US1] docs/research/gate-b/us1-app-entry.md
Task: T026 [P] [US1] examples/gate-b-fixture/bench/us1-api.ts
```

## Parallel Example: User Story 2

```bash
# Tests FIRST:
Task: T028 [P] [US2] packages/core/tests/registry.test.ts
Task: T029 [P] [US2] examples/gate-b-fixture/tests/registry.test.ts
Task: T030 [P] [US2] examples/gate-b-fixture/tests/loader-errors.test.ts

# Fixtures + completeness deliverables:
Task: T031 [P] [US2] examples/gate-b-fixture/app/routes/home.tsx + interactive.tsx
Task: T032 [P] [US2] examples/gate-b-fixture/tests/fixtures/routes/
Task: T036 [P] [US2] docs/research/gate-b/us2-route-registry.md
Task: T037 [P] [US2] examples/gate-b-fixture/bench/us2-registry.ts
```

## Parallel Example: User Story 3

```bash
# Tests FIRST:
Task: T039 [P] [US3] packages/renderer-react/tests/ssr.test.ts
Task: T040 [P] [US3] examples/gate-b-fixture/tests/ssr.test.ts
Task: T041 [P] [US3] examples/gate-b-fixture/tests/e2e.spec.ts

# Independent renderer modules + completeness deliverables:
Task: T042 [P] [US3] packages/renderer-react/src/seo.ts
Task: T043 [P] [US3] packages/renderer-react/src/csr-shell.tsx
Task: T045 [P] [US3] examples/gate-b-fixture/app/client/entry.tsx
Task: T046 [P] [US3] packages/renderer-react/src/vite-environment.ts
Task: T049 [P] [US3] docs/research/gate-b/us3-rendering.md
Task: T050 [P] [US3] examples/gate-b-fixture/bench/us3-rendering.ts
```

## Parallel Example: User Story 4

```bash
# Tests FIRST:
Task: T052 [P] [US4] packages/core/tests/boundary.test.ts
Task: T053 [P] [US4] examples/gate-b-fixture/tests/boundary.test.ts
Task: T054 [P] [US4] packages/cli/tests/check-build-secrets.test.ts

# Fixtures + completeness deliverables:
Task: T055 [P] [US4] examples/gate-b-fixture/tests/fixtures/boundary/
Task: T060 [P] [US4] docs/research/gate-b/us4-boundary.md
Task: T061 [P] [US4] examples/gate-b-fixture/bench/us4-boundary.ts
```

## Parallel Example: User Story 5

```bash
# Tests FIRST:
Task: T063 [P] [US5] packages/cli/tests/cli-contract.test.ts
Task: T064 [P] [US5] examples/gate-b-fixture/tests/cli-contract.test.ts
Task: T065 [P] [US5] examples/gate-b-fixture/tests/runner.test.ts

# Independent command/report modules + completeness deliverables:
Task: T066 [P] [US5] packages/cli/src/report.ts
Task: T067 [P] [US5] packages/cli/src/commands/check.ts
Task: T068 [P] [US5] packages/cli/src/commands/test.ts
Task: T069 [P] [US5] packages/cli/src/commands/verify.ts
Task: T072 [P] [US5] docs/research/gate-b/us5-cli-contract.md
Task: T073 [P] [US5] examples/gate-b-fixture/bench/us5-cli.ts
```

## Parallel Example: User Story 6

```bash
# Tests FIRST:
Task: T075 [P] [US6] packages/cli/tests/packaging.test.ts
Task: T076 [P] [US6] examples/gate-b-fixture/tests/packaging-build.test.ts

# Baselines, harnesses + completeness deliverables:
Task: T078 [P] [US6] examples/gate-b-fixture/bench/bench-common.ts
Task: T079 [P] [US6] examples/gate-b-fixture/bench/baselines/
Task: T081 [P] [US6] examples/gate-b-fixture/bench/adr-poc.ts
Task: T082 [P] [US6] docs/research/gate-b/us6-packaging.md
Task: T083 [P] [US6] examples/gate-b-fixture/bench/us6-build-overhead.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL - blocks all stories)
3. Complete Phase 3: User Story 1 (minimal app entry + Elysia escape hatch + typed API)
4. **STOP and VALIDATE**: Run T4 + typed client E2E independently, verify all 4 pillars for US1
5. Demo the assembled backend-first app with 401/403/200 typed JSON before continuing

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add US1 → T4 & typed API → Demo (MVP!)
3. Add US2 → T1 + T5 loader errors → Demo
4. Add US3 → T5 SSR + T6/T7/T8 E2E (0B JS, SEO, hydration) → Demo
5. Add US4 → T2 boundary + secret isolation → Demo
6. Add US5 → T3 CLI JSON contract + T6 runner → Demo
7. Add US6 → frozen install, builds, SBOM, <= 5% overhead, ADR-08/07 criteria → Gate B candidate
8. Each story adds value without breaking previous stories; every story delivers Docs + Tests + Benchmarks + Evaluation before Done

### Parallel Team Strategy

With multiple developers:

1. Team completes Setup + Foundational together
2. Once Foundational is done:
   - Developer A: User Story 1 → User Story 2 (backend core + registry)
   - Developer B: User Story 3 (renderer + E2E) after US2 routes land
   - Developer C: User Story 4 + User Story 5 (boundary guard + CLI contract)
3. Developer D: User Story 6 baselines/bench harness can begin once T078/T079 fixtures exist
4. Stories complete and integrate independently; Polish phase consolidates evidence

---

## Notes

- [P] tasks = different files, no dependencies
- [US#] label maps task to specific user story for traceability (Setup, Foundational, and Polish phases carry no story label)
- Each user story must be independently completable and deliver all ADR-11 pillars (Docs / Tests / Benchmarks / Evaluation)
- Verify tests fail before implementing
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence
- All `Entity.field` constraints are canonical in `data-model.md`; tasks cite `data-model.md` rather than duplicating constraint prose
