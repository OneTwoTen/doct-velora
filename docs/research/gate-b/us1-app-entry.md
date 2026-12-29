# US1 — Minimal App Entry, Elysia Escape Hatch & Typed API Contract

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/public-api.md` §1–§2 | **Data Model**: `data-model.md` §2

## Architecture & Flow

`@doct-velora/transport-elysia` wraps `elysia@1.4.34` without any custom HTTP router (FR-002, FR-003):

1. `createApp({ config, registry?, policy? })` constructs a `VeloraApp` holding frozen `config`, a `RouteRegistry`, and a native `Elysia` instance (`app.elysia`).
2. `app.plugin()` returns `veloraPlugin()` with `.as('scoped')` default (ADR-01 / ADR-08); static registry routes are registered by delegating to Elysia's own `.get`/`.post`/... methods.
3. `app.native()` returns the raw Elysia instance for `.ws()`, `sse()`, and `Bun.serve` hooks; `app.use()` passes plugins through to Elysia.
4. External Elysia auth and policy plugins attach to `app.native()` **before** `app.plugin()`; `policyPlugin` exposes a typed `policy` macro returning `401`/`403` structured `VELORA_POLICY_DENIED` bodies with 0 stack traces (FR-003).
5. Static route assembly preserves `export type App = typeof secured` for zero-codegen `treaty<App>` (`@elysiajs/eden@1.4.9`) inference (FR-004, ADR-06).

## Configuration & Known Limits

- `app.listen({ port, hostname })` defaults to loopback `127.0.0.1:3000`; `stop()` closes the server.
- Auth/policy are supplied by mounted external Elysia plugins; Velora provides no identity provider.
- `policy` is declared via Elysia's typed `macro` option (Elysia 1.4.34 rejects unknown `detail.policy` keys).
- Gate B is single-process local-only; realtime hardening and multi-process isolation remain deferred (ADR-07).

## Repro Steps

```bash
bun run typecheck
bun test packages/transport-elysia/tests/app-entry.test.ts
bun test examples/gate-b-fixture/tests/api.test.ts examples/gate-b-fixture/tests/e2e.spec.ts
cd examples/gate-b-fixture && bun run bench:us1-api
```

Tests: T015 (`packages/transport-elysia/tests/app-entry.test.ts`), T016 (`examples/gate-b-fixture/tests/api.test.ts`), T017 (`examples/gate-b-fixture/tests/e2e.spec.ts` — real-server loopback HTTP `treaty<App>` E2E runnable via `bun test` / `bun run test:e2e`). Benchmark raw output: `docs/research/gate-b/raw/us1-api.json`.

## Evaluation

**Trade-offs**: Wrapping Elysia directly preserves 100% of `typeof app` inference and the native escape hatch at the cost of tying `@doct-velora/transport-elysia` to Elysia `1.4.x`; this is intentional under ADR-01/ADR-06 (no portable adapter layer). Using Elysia `macro` for policy keeps route options type-checked and scopes hooks to `.as('scoped')`.

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us1-api.json`, command `cd examples/gate-b-fixture && bun run bench:us1-api`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, Darwin `27.2.0` arm64, 7 runs × 3,000 requests + 500 warm-up per target):

| Metric | Bare Elysia `1.4.34` | Velora app | Overhead |
| --- | --- | --- | --- |
| p50 | 0.0005 ms | 0.0005 ms | −0.00% |
| p95 | 0.0008 ms | 0.0006 ms | −16.67% |
| p99 | 0.0018 ms | 0.0014 ms | −19.09% |

Measured overhead is within the `<= 5%` budget; negative deltas reflect sub-microsecond timer noise plus inline `app.plugin()` registration in the same process rather than an inherent speedup — treat them as "no measurable regression" rather than a performance gain. 401/403/200 and `treaty<App>` inference verified by 9/9 passing tests, 0 skipped.

**Risks / bottlenecks**: Sub-microsecond in-process latencies are noise-sensitive; real network latency dominates T6 workloads. Policy macro depends on Elysia 1.4.x macro semantics (monitor on upgrade).

**Verdict**: **Pass** — US1 contract, auth/policy, and typed client verified; overhead budget met.
