# Feature Specification: Gate H — Runtime Hardening & Review Fixes (V01–V08)

**Feature Branch**: `t3/detailed-project-review` (shared worktree; no branch changes)
**Created**: `2026-12-31`
**Status**: Local verification complete, remote CI pending
**Governance**: `.specify/memory/constitution.md` (`v1.1.1`, Principles I–VIII; no amendment)
**Toolchain**: 100% Bun `1.5.0`, Elysia `1.4.34`, React `19.3.1` (ADR-13 / ADR-14)

## Goal & Scope

Resolve V01–V08 and document onboarding. This maintenance work does not promote
Gate G or change ADR-15. See [verification](verification.md) for the local results.

## User Scenarios & Acceptance Criteria

### V01 — Single Shared Policy Evaluator (P1)

**Given** any non-public route (SSR, soft-nav JSON, WebSocket `ws.open`, SSE pre-stream),
**when** a `PolicyHook` is configured, **then** the same shared evaluator invokes it and
uses its boolean decision for all non-public policies including `'authenticated'`.

- **Given** `principal === null` on a non-public route, **when** evaluated, **then** the
  result is a deny with status `401` regardless of hook return value ("null denies").
- **Given** no hook is configured, **when** evaluating `'authenticated'` with a non-null
  principal, **then** allow; for other non-public policies, SSR/JSON require a matching role. WS and SSE
  require an explicit hook for named policies to retain the existing default denial.
- **Given** denial, **when** responding, **then** `VELORA_POLICY_DENIED` with `401`/`403`
  and zero stack traces or secrets; WS still closes `1008`, SSE denies before streaming.

### V02 — Soft-Nav Query Endpoint Parent Middleware Parity (P1)

**Given** `GET /__velora/data?path=/protected` mounted via
`new Elysia().derive(...).use(veloraPlugin(...))` (or `.onBeforeHandle(...)` guards),
**when** dispatched, **then** the target runs through the full parent app so the derived
principal and parent route guards match a direct `GET /protected` request.

- **Given** a recursive or self-referential target (`/__velora/data`, internal dispatch
  marker present, or encoded equivalent), **when** requested, **then** return structured
  `400 VELORA_ROUTE_INVALID` without recursion.
- **Given** missing parent app (standalone plugin handle), **when** requested, **then**
  fall back safely to the plugin's own dispatch without losing path validation.

### V03 — Loader `ctx.signal` Abort Semantics (P1)

**Given** an async route loader using `ctx.signal`, **when** `loaderTimeoutMs` elapses or
the client disconnects, **then** `ctx.signal.aborted === true` before the loader settles,
the response is `408 VELORA_LOADER_TIMEOUT`, and timer + `AbortSignal` listeners are
cleaned up. Sync loaders keep their zero-timer fast path.

### V04 — SSE Bare CR Handling (P2)

**Given** an SSE event whose `id`, `event`, or `data` contains bare `\r`, **when**
formatted, **then** `\r`, `\r\n`, and `\n` are all normalized to `\n` line delimiters and
header-injection characters are stripped.

### V05 — Diagnose Skipped Route Factories (P2)

**Given** `createRouteRegistry` called with `RouteModuleFactory` functions in
`config.routes`, **when** resolving, **then** emit a `VELORA_ROUTE_INVALID` diagnostic
whose hint names `createRouteRegistryAsync`; `createRouteRegistryAsync` continues to
resolve factories deterministically.

### V06 — CLI contract

A consumer can validate every event from all six NDJSON commands including `init`.
The terminal event carries the exit code for successful, failed and invalid invocations.

### V07 — Schema validation

CI fails on a missing or invalid Gate B/C schema, a version mismatch or an incompatible
CLI response. The validation runs against actual CLI stdout and uses draft 2020-12.

### V08 — CI coverage and onboarding

Pushes to branches 005–008 and PRs targeting main run scaffold, router and browser
verification. Contributors can find local setup, the release checklist and Gate G's
provisional status from the root README and guides.

## Functional Requirements

- **FR-001**: One shared evaluator (in `@doct-velora/core`) is the only policy decision
  point for SSR, soft-nav, WS, and SSE; no duplicated hook/role logic.
- **FR-002**: Parent app dispatch for `/__velora/data?path=` uses Elysia's mounted-parent
  API with an explicit recursion guard; target path safety checks remain enforced.
- **FR-003**: `prepareSsr` supplies an `AbortController.signal` to async loaders that is
  aborted by both timeout and request abort, returning `408` with deterministic cleanup.
- **FR-004**: `formatSseEvent` splits `data` on `/\r\n|\r|\n/` and strips `[\r\n]` from
  `id`/`event`.
- **FR-005**: `createRouteRegistry` reports skipped `RouteModuleFactory` entries via
  `VELORA_ROUTE_INVALID` diagnostics pointing to `createRouteRegistryAsync`.
- **FR-006**: No skipped/weakened tests, no Node.js invocation, no secrets, no npm publish.

## Per-Feature Completeness Matrix (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| V01 Shared policy | `specs/008*/{spec,plan,tasks}.md` | Shared evaluator + SSR/WS/SSE regression | `N/A` (correctness fix; no perf claim) | Pass on green focused + typecheck |
| V02 Query endpoint | `specs/008*/{spec,plan,tasks}.md` | Parent parity, guards, recursion | `N/A` (correctness fix) | Pass on principal/target parity |
| V03 Loader signal | `specs/008*/{spec,plan,tasks}.md` | Actual signal abort on timeout/disconnect | `N/A` (correctness fix) | Pass on 408 + cleanup assertions |
| V04 SSE bare CR | `specs/008*/{spec,plan,tasks}.md` | `formatSseEvent` CR cases | `N/A` (correctness fix) | Pass on framing assertions |
| V05 Registry diagnostic | `specs/008*/{spec,plan,tasks}.md` | Sync diagnostic + async resolution | `N/A` (correctness fix) | Pass on diagnostic hint |
| V06 CLI | NDJSON schema | Six CLI commands | N/A, contract | Pass |
| V07 Validation | CI workflow | Four schemas and actual stdout | N/A, validation | Pass locally |
| V08 Coverage | README, release guide | Scaffold, browser and docs build | See verification | Pass locally, remote CI pending |
