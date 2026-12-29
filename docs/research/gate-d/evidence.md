# Gate D — Evidence & Exit Report

**Branch**: `004-gate-d-realtime-hardening` | **Date**: 2026-12-29
**Constitution**: `v1.1.1` (ADR-07, ADR-10, ADR-11, ADR-12, ADR-13)
**Environment baseline**: [`docs/research/gate-d/raw/env-baseline.json`](raw/env-baseline.json) (Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, Linux x64 `6.18.65`, TypeScript `7.1.2`, Elysia `1.4.34`, React `19.3.1`)

> **Evidence discipline (Constitution Principle IV)**: All numbers below come directly from raw JSON and test outputs captured on this machine. Unrun production scenarios are explicitly labeled `NOT RUN`.

## 1. Verification Results (Facts)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Frozen install | `PATH="$HOME/.bun/bin:$PATH" bun install --frozen-lockfile` | `0` | 168 packages installed |
| Full tests (Gate B + Gate C + Gate D T9/T10/T11) | `PATH="$HOME/.bun/bin:$PATH" bun test packages/core/tests packages/transport-elysia/tests packages/renderer-react/tests packages/cli/tests examples/gate-c-fixture/tests` | `0` | **71 pass / 0 fail / 0 skipped** (529 `expect()` calls, 16 files, `612 ms`) |
| TypeScript `7.1.2` typecheck | `PATH="$HOME/.bun/bin:$PATH" bun run typecheck` | `0` | Clean across all 7 tsconfigs |
| R7 benchmark (WS echo + validation) | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-d-fixture/bench/r7-ws.ts` | `0` | [`raw/r7-ws.json`](raw/r7-ws.json): bare `41,543.48 msg/s` (p50 `0.0204 ms`, p99 `0.0926 ms`) vs Velora `42,179.35 msg/s` (p50 `0.021 ms`, p99 `0.0893 ms`), 0 drops |
| R8 benchmark (SSE TTFE + abort cleanup) | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-d-fixture/bench/r8-sse.ts` | `0` | [`raw/r8-sse.json`](raw/r8-sse.json): Velora TTFE p50 `0.2331 ms` / p99 `1.2639 ms`; abort cleanup p50 `0.0257 ms`; `160/160` exact-once cleanups |
| R9 benchmark (Mixed load SSR + API + WS) | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-d-fixture/bench/r9-mixed-load.ts` | `0` | [`raw/r9-mixed-load.json`](raw/r9-mixed-load.json): WS idle p99 `0.3474 ms` → mixed-load p99 `2.852 ms` (`+2.5046 ms`, `0` errors; within ADR-07 `5 ms` budget) |

## 2. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11)

| featureId | documentation | tests | benchmarks | evaluation verdict |
| --- | --- | --- | --- | --- |
| US1 (`T9`) | [`us1-ws-auth-schema.md`](us1-ws-auth-schema.md) | `packages/transport-elysia/tests/realtime-ws.test.ts` | [`raw/r7-ws.json`](raw/r7-ws.json) | **Pass** |
| US2 (`T10`) | [`us2-ws-backpressure.md`](us2-ws-backpressure.md) | `packages/transport-elysia/tests/realtime-ws.test.ts` | [`raw/r7-ws.json`](raw/r7-ws.json) | **Pass** |
| US3 (`R8`) | [`us3-sse-cancel.md`](us3-sse-cancel.md) | `packages/transport-elysia/tests/realtime-sse.test.ts` | [`raw/r8-sse.json`](raw/r8-sse.json) | **Pass** |
| US4 (`T11`) | [`us4-shutdown-drain.md`](us4-shutdown-drain.md) | `packages/transport-elysia/tests/realtime-shutdown.test.ts` | `N/A` (correctness & bounded drain gate; `< 2000 ms`) | **Pass** |
| US5 (`R9`) | [`us5-mixed-load.md`](us5-mixed-load.md) + this report | Full monorepo `bun test` (71/71) + `typecheck` | [`raw/r9-mixed-load.json`](raw/r9-mixed-load.json) | **Pass** |

## 3. Explicit `NOT RUN` Inventory

- Multi-node distributed broker / Redis pub-sub: out of MVP bounds per Constitution Additional Constraints.
- Real TCP slow-reader soak under kernel buffer saturation: `NOT RUN` (T10 validates bounded policy deterministically in unit tests).
- Reverse-proxy SSE buffering (`nginx` / Cloudflare): `NOT RUN` (loopback only; `x-accel-buffering: no` is set).
- Container orchestrator `SIGTERM` integration (k8s/systemd): `NOT RUN` (verified via `app.shutdown()` and `attachSignalShutdown` helper).
- External load generators (`k6`, `oha`, `autocannon`): `NOT RUN` (Bun native harness used).

## 4. Gate D Conclusion & ADR-07 Input

**Verdict: PASS.** All Gate D realtime primitives (`defineWsChannel`/`registerWsChannel`, `defineSseChannel`/`registerSseChannel`, `sendWithBackpressure`, `RealtimeRegistry`, `app.shutdown()`, `attachSignalShutdown`) are implemented with zero new dependencies, explicit `delivery: 'local'` semantics, zero secret/stack leaks, **71/71 passing tests**, clean `typecheck`, and reproducible `R7`/`R8`/`R9` raw JSON evidence. Under `R9` mixed load (4 concurrent SSR + API workers), WS p99 is `2.852 ms` (`<= 5 ms` ADR-07 threshold, `0` errors), confirming single-process remains viable for the local-only MVP.
