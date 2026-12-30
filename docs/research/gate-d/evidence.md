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
| Polish verification (`2026-12-30`, WS `503` pre-upgrade, async drain races, `VELORA_SERVICE_UNAVAILABLE` catalog) | `PATH="$HOME/.bun/bin:$PATH" bun run typecheck && PATH="$HOME/.bun/bin:$PATH" bun test packages/core/tests packages/transport-elysia/tests packages/renderer-react/tests packages/cli/tests examples/gate-c-fixture/tests` | `0` | Clean across all 7 tsconfigs; **73 pass / 0 fail / 0 skipped** (`558` `expect()` calls, `16` files, `525 ms`); `17` `VELORA_*` codes registered |

## 2. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11)

| featureId | documentation | tests | benchmarks | evaluation verdict |
| --- | --- | --- | --- | --- |
| US1 (`T9`) | [`us1-ws-auth-schema.md`](us1-ws-auth-schema.md) | `packages/transport-elysia/tests/realtime-ws.test.ts` | [`raw/r7-ws.json`](raw/r7-ws.json) | **Pass** |
| US2 (`T10`) | [`us2-ws-backpressure.md`](us2-ws-backpressure.md) | `packages/transport-elysia/tests/realtime-ws.test.ts` | [`raw/r7-ws.json`](raw/r7-ws.json) + [TCP slow-reader soak](../linux-x64-bun150/report.md#22-real-tcp-slow-reader-websocket-saturation-soak) | **Pass** |
| US3 (`R8`) | [`us3-sse-cancel.md`](us3-sse-cancel.md) | `packages/transport-elysia/tests/realtime-sse.test.ts` | [`raw/r8-sse.json`](raw/r8-sse.json) + [`nginx` SSE proxy](../linux-x64-bun150/report.md#23-real-nginx1240-reverse-proxy-sse-buffering-verification) | **Pass** |
| US4 (`T11`) | [`us4-shutdown-drain.md`](us4-shutdown-drain.md) | `packages/transport-elysia/tests/realtime-shutdown.test.ts` | `N/A` (correctness & bounded drain gate; `< 2000 ms`) | **Pass** |
| US5 (`R9`) | [`us5-mixed-load.md`](us5-mixed-load.md) + this report | Full monorepo `bun test` (`73/73` after `2026-12-30` polish) + `typecheck` | [`raw/r9-mixed-load.json`](raw/r9-mixed-load.json) + [sustained `R9`](../linux-x64-bun150/report.md#24-sustained-multi-round-r9-mixed-load-5-rounds--300-ws-samples--1500-samplestier) | **Pass** |

## 3. Supplemental Runs & Explicit `NOT RUN` Inventory

- **Completed on `2026-12-30` in [`docs/research/linux-x64-bun150/report.md`](../linux-x64-bun150/report.md) (PR #10, original `gate-d/raw/*.json` untouched)**:
  - Real TCP slow-reader WebSocket saturation soak (`25/25` `1013` evictions, peak `68,105 B`, healthy RTT `1.996 ms`, `0` leaks): [`supplemental-ws-slow-reader.json`](../linux-x64-bun150/raw/supplemental-ws-slow-reader.json).
  - Real loopback `nginx/1.24.0` reverse-proxy SSE buffering + abort cleanup (`5/5` incremental events, exact-once upstream cleanup): [`supplemental-sse-nginx.json`](../linux-x64-bun150/raw/supplemental-sse-nginx.json).
  - External HTTP load generator `wrk 4.1.0` (`-t2 -c64 -d5s --latency`): [`supplemental-wrk.json`](../linux-x64-bun150/raw/supplemental-wrk.json).
  - Sustained multi-round `R9` mixed load (`5 rounds × 300 WS samples/tier`): [`supplemental-r9-sustained.json`](../linux-x64-bun150/raw/supplemental-r9-sustained.json) (tier 1 cold/warmup aggregate p99 `5.4395 ms`, settled `2.68–2.70 ms` in rounds 4–5; warmed tier 2 `8 SSR + 2 API` p99 `3.9028 ms`, `0` errors).
- **Still `NOT RUN`**:
  - Multi-node distributed broker / Redis pub-sub: out of MVP bounds per Constitution Additional Constraints.
  - External managed reverse-proxy / CDN SSE buffering (`Cloudflare`, `ALB`, older `nginx` versions): `NOT RUN`.
  - Container orchestrator `SIGTERM` / OOM soak (`k8s`/`systemd`): `NOT RUN` (verified via `app.shutdown()` and `attachSignalShutdown`).
  - Isolated-process realtime broker vs single-process A/B benchmark (ADR-07 H6): `NOT RUN`.

## 4. Gate D Conclusion & ADR-07 Status

**Verdict: PASS.** All Gate D realtime primitives (`defineWsChannel`/`registerWsChannel`, `defineSseChannel`/`registerSseChannel`, `sendWithBackpressure`, `RealtimeRegistry`, `app.shutdown()`, `attachSignalShutdown`) are implemented with zero new dependencies, explicit `delivery: 'local'` semantics, zero secret/stack leaks, HTTP `503` pre-upgrade draining rejection for both WS (`beforeHandle`) and SSE, race-free async auth/cleanup draining (`73/73` passing tests, clean `typecheck`), and reproducible `R7`/`R8`/`R9` + supplemental raw JSON evidence. Per updated [`ADR-07`](../../adr/ADR-07.md) (**Accepted**), **single-process remains the default for the local-only MVP**, with explicit revisit triggers for cold-start/warmup jitter or sustained CPU-bound SSR load.
