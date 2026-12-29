# Feature Specification: Gate B — Minimal Framework

**Feature Branch**: `002-gate-b-minimal-framework`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "Gate B — Minimal Framework: minimal public API (app entry + Elysia escape hatch, deterministic route module contract, streaming SSR + SEO + CSR Shell with 0B framework JS default and opt-in hydration), static server/client boundary guardrail, machine-readable CLI JSON contract (schemaVersion: 1), and reproducible packaging/benchmark verification for @doct-velora/*."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Minimal App Entry, Elysia Escape Hatch & Typed API Contract (Priority: P1)

As a Velora application developer, I need one minimal app entry that mounts a typed JSON API through the framework plugin while letting me attach Elysia plugins directly for auth and policy, so I can build backend-first applications with idiomatic Elysia types and no portability tax.

**Why this priority**: It establishes the public entry point and the native escape hatch mandated by Constitution Principle I; every other Gate B capability plugs into this assembled app instance.

**Independent Test**: Mount the framework plugin plus an auth/policy plugin on an Elysia instance, call `app.handle()` in-process (T4) and verify unauthorized requests return `401`/`403` while authorized requests return a typed JSON payload whose type is inferred end-to-end (JSON API part of T6 on a real server).

**Acceptance Scenarios**:

1. **Given** an app entry created from a declared config and an Elysia instance with `.use(velora.plugin())`, **When** auth and policy plugins are mounted alongside framework routes, **Then** the assembled app exposes the declared JSON API routes with statically inferred response types and no custom HTTP router.
2. **Given** a protected JSON API route and an unauthenticated request, **When** the request is handled, **Then** the server returns `401` with a structured `VELORA_POLICY_DENIED`-compatible error body and no stack trace.
3. **Given** an authenticated principal that lacks the required route policy, **When** the request is handled, **Then** the server returns `403` with a structured policy error body.
4. **Given** an authenticated and authorized principal, **When** the JSON API route is called through a typed client over a real server (T6), **Then** the response is the expected typed JSON payload with `200` and `application/json`.

---

### User Story 2 - Deterministic Route Module Registry & Validation (Priority: P1)

As a Velora application developer, I need file-based route modules with a deterministic contract (`config`, `loader`, `metadata`, `Page`) resolved into a stable route registry, so route discovery and validation happen at build/startup time rather than per request.

**Why this priority**: The route module contract is the foundation of streaming SSR, SEO, hydration selection, and compile-time-first guarantees (Constitution Principle V); ambiguity here breaks every rendering story.

**Independent Test**: Run T1 unit validation over a fixture route set and T5 loader-error integration: valid modules yield the documented deterministic route map; modules missing `config` or `metadata` are rejected with a structured diagnostic; a throwing or timing-out loader produces a structured error with no stack leak.

**Acceptance Scenarios**:

1. **Given** a route directory containing modules that each export `config`, `loader`, `metadata`, and `Page`, **When** the registry is built, **Then** the resulting route map is deterministic across repeated runs and identical file orderings, with declared path, method, hydration mode, and SEO metadata.
2. **Given** a route module missing `config` or missing `metadata`, **When** the registry validates it, **Then** validation fails with a structured diagnostic naming the file and missing export, and startup does not proceed with that route.
3. **Given** a route whose `loader` throws or exceeds its declared timeout, **When** the route is requested (T5), **Then** the server returns a defined structured error response containing a stable `VELORA_*` code and no stack trace, server environment value, or secret.

---

### User Story 3 - Streaming SSR, SEO Crawlability & Zero-JS / Opt-In Hydration Shell (Priority: P1)

As a Velora application developer and an SEO-conscious site owner, I need streaming SSR with SEO metadata in the initial HTML plus a CSR shell that emits zero framework JS by default and hydrates only when explicitly opted in, so crawlers see complete content without JS and interactive pages remain lean.

**Why this priority**: This is the core user-visible value of Gate B and the highest-risk rendering integration; it directly enforces the minimal-overhead promise (Constitution Principle V) while preserving a typed client path.

**Independent Test**: Run T5/T6 in-process and real-server integration plus T7/T8 Playwright E2E: assert `<title>`, `<meta description>`, and canonical link in the initial HTML before JS executes, assert **0B framework JS** for a no-hydration route, and assert 0 hydration mismatches and 0 console errors on an opt-in hydration route.

**Acceptance Scenarios**:

1. **Given** a declared SSR route with SEO metadata and a `loader`, **When** a client or crawler requests the HTML (T5, T7), **Then** `<title>`, `<meta description>`, canonical URL, and server-rendered content are present in the streamed initial HTML before any JavaScript executes, with JavaScript disabled.
2. **Given** a no-hydration route (`hydration: false`), **When** the HTML and its asset references are inspected over a real server and browser network trace (T6, T7), **Then** the page emits **0B framework JS** (no React runtime, hydration chunk, or framework client entry) while remaining fully readable.
3. **Given** an opt-in hydration route (`hydration: true`) with a CSR shell (T8), **When** a browser loads and interacts with the page, **Then** hydration completes with 0 hydration mismatch warnings and 0 console errors, and interactive controls update without a full page reload.
4. **Given** a streaming SSR response, **When** the response is consumed, **Then** status and error semantics are finalized before streaming begins so late loader failures never turn a `200` stream into a truncated success page.

---

### User Story 4 - Static Server/Client Boundary Guardrail & Secret Isolation (Priority: P1)

As a Velora maintainer, I need a static guardrail that forbids `app/` from importing `server/` while allowing `server/` to import `app/`, integrated into `check` and `build`, so server-only code and secrets cannot leak into client bundles.

**Why this priority**: Constitution Principle VI is non-negotiable; a single leaked secret or unguarded server import invalidates every other Gate B guarantee.

**Independent Test**: Run T2 against fixture violations and clean code: direct and transitive `app/` → `server/` imports exit `1` with `VELORA_BOUNDARY_VIOLATION` including `file`, `line`, and `hint`; `server/` → `app/` passes; check/build scans of client outputs report 0 secret leaks.

**Acceptance Scenarios**:

1. **Given** a module under `app/` that imports from `server/`, **When** the static boundary guard runs via `check` or `build` (T2), **Then** the process exits `1` and emits a `VELORA_BOUNDARY_VIOLATION` diagnostic with exact `file`, `line`, and actionable `hint`.
2. **Given** a transitive chain where `app/` imports a `shared/` module that imports `server/`, **When** the guard runs, **Then** the originating `app/` import is flagged with the same structured diagnostic and exit code `1`.
3. **Given** a module under `server/` that imports a contract or serializable type from `app/`, **When** the guard runs, **Then** it reports no boundary violation and exits `0`.
4. **Given** server-only environment variables or secret values referenced in an `app/` route or present in a built client artifact, **When** `check`/`build` verification runs, **Then** 0 secret leaks are reported and any leak produces a failing diagnostic rather than a warning-only pass.

---

### User Story 5 - Machine-Readable CLI Verification Contract (Priority: P2)

As a coding agent consuming Velora tooling, I need `doct-velora check`, `test`, and `verify` to emit a deterministic `schemaVersion: 1` JSON report on stdout with human logs on stderr and stable exit codes, so verification results can be parsed reliably without scraping prose.

**Why this priority**: Constitution Principle III requires deterministic machine-readable CLI output for AI-first DX; Gate B establishes the contract that Gate C will extend with scoped context manifests.

**Independent Test**: Run T3 over `check`, `test`, and `verify` with clean inputs, violations, and invalid flags: assert 100% JSON schema v1 compliance on stdout, clean stderr separation, and exit codes `0`/`1`/`2` with `VELORA_*` diagnostic codes.

**Acceptance Scenarios**:

1. **Given** a clean project, **When** `doct-velora check --json`, `doct-velora test --json`, or `doct-velora verify --json` is executed (T3, T6 runner), **Then** `stdout` contains exactly one parseable JSON document with `schemaVersion: 1`, `command`, `status`, `exitCode`, `diagnostics`, and `summary`, and the process exits `0`.
2. **Given** a failing check, test, or verify run, **When** the `--json` command finishes, **Then** `stdout` remains valid schema v1 JSON with `exitCode: 1`, structured `VELORA_*` diagnostics, and human-readable logs confined to `stderr`.
3. **Given** an invalid flag or malformed invocation, **When** the `--json` command is executed, **Then** the process exits `2` with a deterministic schema v1 report describing the invalid invocation and no unparseable text on `stdout`.
4. **Given** a runner emitting incidental logs, **When** verification captures both streams, **Then** `stdout` contains only the JSON report (0 mixed stdout pollution) and all human diagnostics appear on `stderr`.

---

### User Story 6 - Reproducible Build, Packaging & Overhead Budget Verification (Priority: P2)

As a Velora maintainer preparing the first publishable artifact set, I need reproducible packaging under the `@doct-velora/*` namespace with pinned dependencies, MIT-compatible license/SBOM auditing, and measured overhead against a bare baseline, so Gate B can decide whether the minimal core is ready to advance or must be adjusted.

**Why this priority**: Packaging identity and evidence-first budget checks (ADR-10, Constitution Principle IV) protect the release and prevent unverified performance claims from reaching users.

**Independent Test**: Produce a frozen lockfile build, run the license/SBOM audit and the documented overhead benchmark versus bare Elysia/React baselines, and record deferred ADR-07/ADR-08 evaluation criteria plus Gate B pivot signals in reproducible artifacts with exact versions, hardware/OS, commands, and raw numbers.

**Acceptance Scenarios**:

1. **Given** the ADR-10 Accepted identity, **When** artifacts are packaged, **Then** the CLI/root package is `doct-velora` and scoped packages use `@doct-velora/*`, with exact version pinning in a lockfile that reproduces the same dependency tree from a clean install.
2. **Given** Vite 8 Environment API as default on Node 22.x and `Bun.build` as the control experiment, **When** both builds run on the same Gate B fixture, **Then** both succeed, exact tool versions and commands are recorded, and any difference in output or caveats is documented factually.
3. **Given** the full dependency tree including Playwright (Apache-2.0), **When** the license/SBOM audit runs, **Then** every direct dependency is confirmed MIT-compatible with no copyleft or source-available packages, and the generated SBOM lists exact versions and licenses.
4. **Given** the documented baseline and Gate B harness under identical hardware/OS and workload, **When** overhead is measured with at least 5 runs plus warm-up, **Then** framework overhead is `<= 5%` versus bare Elysia/React baselines at p50/p95/p99, or the budget breach is recorded with raw evidence and a `Pass` / `Adjust` / `Defer` / `Reject` recommendation.
5. **Given** the Gate A results and Gate B measurements, **When** Gate B evaluation is compiled, **Then** deferred ADR-08 (AST vs runtime manifest) and ADR-07 (process isolation) evaluation criteria and explicit Gate B pivot signals are recorded as evidence-backed decision inputs rather than claims.

---

### Edge Cases

- **Missing `config` or `metadata` export**: A route module with a valid `Page` and `loader` but no `config` or no `metadata` MUST be rejected at registry validation with a structured diagnostic naming file and missing export, never silently skipped or defaulted.
- **Loader throw or timeout**: A loader that throws synchronously, rejects asynchronously, or exceeds its declared timeout MUST yield a structured error response with a stable `VELORA_*` code and zero stack traces, env values, or server internals in the client-visible payload.
- **Transitive `app/` → `server/` import**: An indirect import chain (`app/` → non-`server/` helper → `server/`) MUST be detected by static analysis with the same `VELORA_BOUNDARY_VIOLATION` exit `1` contract as a direct import.
- **Invalid CLI flags and mixed stdout pollution**: Unknown flags, missing required options, or a runner that writes logs to stdout MUST NOT corrupt the machine contract; invalid invocation exits `2` with valid schema v1 JSON on stdout, and all human logs are redirected to stderr.
- **Hydration mismatch or missing hydration boundary**: If a route opted into hydration produces a server/client markup mismatch, or omits the declared hydration boundary, the E2E check MUST fail with `VELORA_HYDRATION_MISMATCH` diagnostics and 0 undetected console errors rather than falling back silently to no hydration.
- **Secret environment variable referenced in a client route**: An `app/` route referencing a server-only secret env var MUST fail both the static boundary check and bundle verification with 0 secret values present in client HTML, JS, or inline payloads.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The framework MUST expose a minimal app entry that loads declared configuration and produces a framework plugin mountable on an Elysia instance, with a documented native escape hatch for direct Elysia plugins and `Bun.serve`-specific capabilities.
- **FR-002**: The framework MUST NOT implement a custom HTTP router; route registration and dispatch MUST delegate to Elysia.
- **FR-003**: The app entry MUST support mounting external auth and policy plugins and MUST produce `401` for unauthenticated and `403` for unauthorized access to protected API and route `loader` contexts, with structured error bodies and no stack leaks.
- **FR-004**: The JSON API exposed through the app entry MUST preserve end-to-end static type inference for request/response contracts when consumed by a typed client.
- **FR-005**: The framework MUST define a deterministic route module contract requiring `config`, `loader`, `metadata`, and `Page` exports, and MUST resolve the route registry at build or startup time, never per request.
- **FR-006**: Route registry validation MUST reject any module missing `config` or `metadata` with a structured diagnostic identifying the file and missing export.
- **FR-007**: Route `loader` execution MUST enforce a declared timeout and MUST convert thrown errors and timeouts into structured `VELORA_*` error responses containing no stack trace, server environment value, or secret.
- **FR-008**: The framework MUST stream SSR HTML with `<title>`, `<meta description>`, and canonical URL present in the initial HTML before any JavaScript executes, and MUST finalize response status before streaming begins.
- **FR-009**: A route with `hydration: false` MUST emit **0B framework JS** (no React runtime, hydration entry, or framework client chunk), while a route with `hydration: true` MUST support a CSR Shell with clean opt-in hydration.
- **FR-010**: The static boundary guard MUST forbid any `app/` → `server/` import including transitive chains, MUST allow `server/` → `app/` imports of contracts and serializable payloads, and MUST be integrated into both `check` and `build`.
- **FR-011**: Any `VELORA_BOUNDARY_VIOLATION` MUST exit with code `1` and include `code`, `severity`, `file`, `line`, `message`, and `hint`; secret env values MUST NOT appear in client bundles or SSR HTML payloads.
- **FR-012**: The `doct-velora check`, `test`, and `verify` commands MUST support `--json` and emit exactly one deterministic JSON document with `schemaVersion: 1`, `command`, `status`, `exitCode`, `diagnostics`, and `summary` on `stdout`, with human-readable logs on `stderr` only.
- **FR-013**: CLI exit codes MUST be `0` for pass, `1` for check/test/verify failure with `VELORA_*` diagnostics, and `2` for invalid invocation (unknown flag, unparseable config, or malformed invocation), with schema v1 JSON emitted on `stdout` in all three cases.
- **FR-014**: Distribution packages MUST use `doct-velora` for the CLI/root package and `@doct-velora/*` for scoped packages (ADR-10 Accepted), MUST pin exact dependency versions in a lockfile, and MUST pass an MIT-compatible license/SBOM audit that explicitly accounts for Playwright under Apache-2.0.
- **FR-015**: Gate B builds MUST use Vite 8 Environment API on Node 22.x as the default build path with `Bun.build` as a recorded control experiment, and MUST record exact versions, hardware/OS, commands, workload, and raw numbers for overhead (`<= 5%` vs bare Elysia/React baseline) plus explicit `NOT RUN` / `N/A` labels for anything unmeasured or inapplicable.
- **FR-016**: Per-Feature Completeness (ADR-11 / Constitution v1.1.1 Principle VIII): every feature item (US1–US6) MUST produce all four pillars — Documentation (architecture/flow, contract/API, configuration, known limits, repro steps), Tests (unit, integration, edge/error paths, E2E/browser where UI/SSR applies, no skipped/disabled checks), Benchmarks (reproducible scenario, exact versions, hardware/OS, commands, raw numbers vs baseline, or justified `NOT RUN`/`N/A`), and Evaluation (trade-offs, acceptance & budget check, risks/bottlenecks, explicit `Pass` / `Adjust` / `Defer` / `Reject` verdict with evidence paths) — before it is marked Done or Gate B exits.
- **FR-017**: MVP scope guardrails MUST be enforced in Gate B deliverables: no custom HTTP router, no custom UI engine, no custom bundler, no LLM SDK, no distributed queue, and no database/ORM; deferred ADR-08 and ADR-07 evaluation criteria plus explicit Gate B pivot signals MUST be recorded as evaluation inputs.

### Key Entities *(include if feature involves data)*

- **App Instance**: The assembled Elysia-backed server entry holding declared config, the framework plugin, and any mounted auth/policy or escape-hatch plugins; owns typed API contracts and graceful request handling.
- **Route Module**: A file-based unit exporting `config` (path, method, hydration mode, SEO metadata), `loader` (typed data/policy resolution with timeout), `metadata` (policy and routing attributes), and `Page` (renderable component).
- **Route Registry**: The deterministic build/startup-time map of validated route modules to resolved paths, methods, hydration modes, SEO metadata, and loader references; the single source for dispatch registration and verification.
- **Boundary Diagnostic**: A structured `VELORA_BOUNDARY_VIOLATION` record carrying `code`, `severity`, `file`, `line`, `message`, and `hint` that pinpoints direct or transitive `app/` → `server/` imports or secret exposure.
- **CLI Verification Report**: A versioned (`schemaVersion: 1`) JSON document on `stdout` with `command`, `status`, `exitCode`, `diagnostics`, and `summary`, paired with human logs on `stderr` and stable exit codes `0`/`1`/`2`.
- **Feature Completeness Record**: Per-feature (US1–US6) 4-pillar evidence record tracking Documentation, Tests, Benchmarks, and Evaluation deliverable slots, their concrete artifact paths, `NOT RUN`/`N/A` justifications where applicable, and an explicit Gate B evaluation verdict.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: T1–T8 verification suites are independently executable and 100% of their defined acceptance scenarios pass with exit code `0`, with zero skipped or disabled tests or checks (T1 registry, T2 boundary, T3 CLI, T4 API+auth/policy, T5 loader+SSR stream, T6 real server 0B JS, T7 SEO E2E, T8 hydration E2E).
- **SC-002**: 100% of route modules missing `config` or `metadata` are rejected by registry validation, and 100% of loader throws/timeouts produce a structured error response with 0 stack traces, 0 env values, and 0 secret strings in the client-visible payload (T1, T5).
- **SC-003**: Every no-hydration route emits exactly **0B framework JS** in both HTML asset references and browser network trace, and every opt-in hydration route has 0 hydration mismatch warnings and 0 browser console errors (T6, T7, T8).
- **SC-004**: `<title>`, `<meta description>`, and canonical URL are present in the initial streamed HTML before JS execution in 100% of declared SSR routes, verified with JavaScript disabled (T5, T7).
- **SC-005**: Static boundary detection catches 100% of direct and transitive `app/` → `server/` imports with exit code `1` and complete `VELORA_BOUNDARY_VIOLATION` (`file`, `line`, `hint`) fields, allows `server/` → `app/` contract imports, and yields 0 secret leaks across `check`, `build`, and client artifacts (T2, Constitution Principle VI).
- **SC-006**: 100% of `doct-velora check/test/verify --json` invocations produce valid `schemaVersion: 1` JSON on `stdout` with 0 mixed stdout pollution, human logs exclusively on `stderr`, and exact exit codes `0`/`1`/`2` including invalid flags (T3, T6 runner).
- **SC-007**: Packaging uses `doct-velora` / `@doct-velora/*` with exact lockfile pinning, 100% MIT-compatible direct dependencies with Playwright Apache-2.0 explicitly recorded in the SBOM, and measured overhead `<= 5%` versus bare Elysia/React baselines at p50/p95/p99 with exact versions, hardware/OS, commands, and raw output recorded (T6 benchmarks).
- **SC-008**: 100% of feature items (US1–US6) have a verified Per-Feature Completeness Matrix (Documentation + Tests + Benchmarks + Evaluation) with concrete artifact paths or explicit `NOT RUN` / `N/A` plus reason, deferred ADR-08/ADR-07 criteria and Gate B pivot signals recorded, and an explicit `Pass` / `Adjust` / `Defer` / `Reject` verdict before any story is marked Done or Gate B exits (ADR-11, Constitution v1.1.1 Principle VIII).

### Per-Feature Completeness Requirements *(mandatory — ADR-11 / Constitution v1.1.1 Principle VIII)*

Every user story / feature item below MUST define all four deliverables; none may be marked Done or pass a Gate with a pillar missing:

- **SC-009**: For each feature item, **Documentation** MUST cover architecture/flow, contract/API, configuration, known limits, and reproducible run instructions.
- **SC-010**: For each feature item, **Tests** MUST cover unit, integration, edge/error paths, and E2E/browser where UI/SSR/realtime applies, with no skipped/disabled checks.
- **SC-011**: For each feature item, **Benchmarks** MUST record a reproducible scenario, exact versions, hardware/OS, commands, and raw metrics vs baseline — or explicit `NOT RUN` / `N/A` with reason.
- **SC-012**: For each feature item, **Evaluation** MUST record trade-offs, acceptance criteria & performance budget check, risks/bottlenecks, and a `Pass` / `Adjust` / `Defer` / `Reject` recommendation.

### Per-Feature Completeness Matrix *(mandatory)*

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 | `docs/research/gate-b/us1-app-entry.md`: app entry/escape-hatch architecture, typed API contract, auth/policy plugin config, known limits, repro steps | `tests/app-entry.test.ts`, `tests/api.test.ts` (T4), `tests/e2e.spec.ts` (T6) | `bench/us1-api.ts` + `docs/research/gate-b/raw/us1-api.json`: p50/p95/p99 vs bare Elysia, exact versions/HW/OS/commands | `docs/research/gate-b/us1-app-entry.md#evaluation`: trade-offs, <= 5% budget check, risks, explicit verdict |
| US2 | `docs/research/gate-b/us2-route-registry.md`: `config`/`loader`/`metadata`/`Page` contract, registry determinism, timeout/error config, known limits, repro steps | `tests/registry.test.ts` (T1), `tests/loader-errors.test.ts` (T5) | `bench/us2-registry.ts` + `docs/research/gate-b/raw/us2-registry.json`: registry build/startup cost vs baseline, or `N/A` with reason | `docs/research/gate-b/us2-route-registry.md#evaluation`: trade-offs, validation coverage & budget check, risks, explicit verdict |
| US3 | `docs/research/gate-b/us3-rendering.md`: streaming SSR, SEO metadata, CSR shell & hydration selection architecture, config, known limits, repro steps | `tests/ssr.test.ts` (T5), `tests/e2e.spec.ts` (T6/T7/T8: 0B JS, SEO with JS disabled, hydration) | `bench/us3-rendering.ts` + `docs/research/gate-b/raw/us3-rendering.json`: TTFB, stream time, framework JS bytes, hydration metrics vs bare React | `docs/research/gate-b/us3-rendering.md#evaluation`: trade-offs, 0B/0-mismatch/<= 5% budget check, risks, explicit verdict |
| US4 | `docs/research/gate-b/us4-boundary.md`: static boundary scan flow, `VELORA_BOUNDARY_VIOLATION` contract, check/build integration, known limits, repro steps | `tests/boundary.test.ts` (T2), secret-leak scans on `check`/`build` outputs | `bench/us4-boundary.ts` + `docs/research/gate-b/raw/us4-boundary.json`: scan duration on fixture tree vs baseline, or `N/A` with reason | `docs/research/gate-b/us4-boundary.md#evaluation`: trade-offs, 0-leak & exit-`1` budget check, risks, explicit verdict |
| US5 | `docs/research/gate-b/us5-cli-contract.md`: `schemaVersion: 1` JSON contract, stdout/stderr policy, exit code table, `VELORA_*` code catalog, repro steps | `tests/cli-contract.test.ts` (T3, T6 runner): schema compliance, invalid flags, stdout pollution | `bench/us5-cli.ts` + `docs/research/gate-b/raw/us5-cli.json`: CLI invocation latency & report size vs baseline, or `N/A` with reason | `docs/research/gate-b/us5-cli-contract.md#evaluation`: trade-offs, 100% schema v1 & exit-code budget check, risks, explicit verdict |
| US6 | `docs/research/gate-b/us6-packaging.md`: `@doct-velora/*` packaging guide, Vite 8 / `Bun.build` config, SBOM/license audit, ADR-08/07 criteria & pivot signals, repro steps | Frozen-lockfile install, build, license/SBOM audit, and benchmark harness checks | `bench/us6-build-overhead.ts` + `docs/research/gate-b/raw/us6-build-overhead.json`: overhead <= 5% vs bare Elysia/React, build comparison, exact versions/HW/OS/commands | `docs/research/gate-b/us6-packaging.md#evaluation`: trade-offs, packaging & budget check, risks, explicit verdict |

## Assumptions

- Gate A (`specs/001-gate-a-feasibility-spike/`) has **PASS** status with reproducible evidence on Bun `1.5.0` (`docs/research/gate-a/evidence.md`) and is the required entry condition for Gate B.
- Runtime and dependency bounds follow Constitution v1.1.1 / ADR-12: Bun `1.5.x`, Elysia `1.4.x`, React `19.x`, Vite `8.x` on Node `22.x`, with MIT-compatible direct dependencies; Playwright `Apache-2.0` is an explicit licensed exception for E2E tooling already verified in Gate A.
- ADR-10 is Accepted and governs distribution identity: `doct-velora` for the CLI/root package and `@doct-velora/*` for scoped packages; no public npm publish occurs before administrative scope-claim steps are completed.
- Gate B operates in a single-process local runtime with loopback HTTP and no database, ORM, distributed queue, or clustering; local-only semantics apply throughout.
- Auth and policy are supplied via mounted Elysia plugins and shared service hooks rather than a built-in identity provider; test fixtures are isolated and deterministic.
- `AGENTS.md` remains the authoritative entry point for coding agents; Gate B does not implement the full Gate C scoped context manifest or ablation harness.
- Concrete deliverable paths listed in the Per-Feature Completeness Matrix are planned targets; `/speckit-plan` and `/speckit-tasks` confirm or adjust them, and `/speckit-implement` fills them with measured evidence and explicit verdicts.

## Out of Scope

- Gate C: AI-DX vertical slice including scoped context manifests, the full diagnostics catalog, and the 4-arm ablation benchmark (T12).
- Gate D: realtime WS/SSE channel hardening, backpressure policy enforcement, cancellation, graceful shutdown, reverse-proxy SSE buffering, and production deployment/clustering (T9–T11).
- Custom HTTP router, custom UI engine, custom bundler, LLM SDK, distributed queue, database/ORM, and built-in identity provider.
- Multi-renderer support (Vue/Svelte/Solid/template engines) and multi-runtime compatibility shims.
- Production deployment automation, multi-node clustering, field RUM claims, and published marketing benchmarks not backed by reproducible measurements.
