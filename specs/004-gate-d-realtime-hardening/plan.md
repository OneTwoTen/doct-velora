# Implementation Plan: Gate D — Realtime & Production Hardening

**Branch**: `004-gate-d-realtime-hardening` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md)

## Design Decisions

1. **Zero new runtime dependencies**: Everything is implemented directly in `@doct-velora/transport-elysia` using `elysia@1.4.34` native `.ws()`, Web standard `ReadableStream`, and `AbortController`. No custom HTTP router, custom WS protocol, or distributed queue (Constitution Principles I, II, Additional Constraints).
2. **Explicit local delivery semantics**: Both `defineWsChannel` and `defineSseChannel` require `delivery: 'local'` and throw a structured `VELORA_CONFIG_INVALID` error if any other value is passed (no silent promotion to distributed).
3. **Structured, leak-free error envelopes**:
   - WS auth denial: close code `1008` + JSON `{ code: 'VELORA_POLICY_DENIED', message, hint? }`.
   - WS schema error: JSON `{ type: 'error', code: 'VELORA_SCHEMA_INVALID', message, hint? }` without closing healthy connection.
   - WS backpressure timeout: close code `1013` + metric increment + optional `onBackpressureTimeout` callback reporting `VELORA_BACKPRESSURE_TIMEOUT`.
   - SSE auth denial: pre-stream HTTP `401`/`403` using existing `policyDenial()`.
   - Draining upgrade rejection: HTTP `503` JSON `{ code: 'VELORA_POLICY_DENIED' | 'SERVICE_UNAVAILABLE', ... }` — clean `503` with `retry-after: 1`.
4. **Per-app `RealtimeRegistry`**: Instantiated inside `createApp()` (zero global mutable state per Constitution Principle VI). Tracks active WS sockets and SSE abort controllers for deterministic `shutdown({ timeoutMs })` draining.
5. **Reproducible `R7`/`R8`/`R9` benchmark suite**: Self-contained Bun scripts under `examples/gate-d-fixture/bench/` running on pinned Bun `1.5.0`, comparing Velora channels against bare Elysia `.ws()` / SSE and measuring WS latency under concurrent SSR load (`R9`).

## File Changes

- `packages/transport-elysia/src/realtime.ts` *(new)* — `RealtimeRegistry`, `defineWsChannel`, `registerWsChannel`, `defineSseChannel`, `registerSseChannel`, `sendWithBackpressure`, `attachSignalShutdown`.
- `packages/transport-elysia/src/app.ts` *(edit)* — Add `realtime: RealtimeRegistry`, `shutdown(options?)` method, and draining state on `VeloraApp` (backward compatible with all Gate B/C callers).
- `packages/transport-elysia/src/index.ts` *(edit)* — Re-export Gate D realtime types and helpers.
- `packages/transport-elysia/tests/realtime-ws.test.ts` *(new)* — T9 & T10 unit + integration tests.
- `packages/transport-elysia/tests/realtime-sse.test.ts` *(new)* — SSE pre-stream auth, framing, abort cleanup tests.
- `packages/transport-elysia/tests/realtime-shutdown.test.ts` *(new)* — T11 graceful shutdown drain tests.
- `examples/gate-d-fixture/bench/r7-ws.ts` *(new)* — R7 WS throughput & backpressure benchmark.
- `examples/gate-d-fixture/bench/r8-sse.ts` *(new)* — R8 SSE TTFE & abort cleanup benchmark.
- `examples/gate-d-fixture/bench/r9-mixed-load.ts` *(new)* — R9 mixed-load HTTP + SSR + WS p99 benchmark.
- `docs/research/gate-d/` *(new)* — `raw/*.json`, `us1-*.md` … `us5-*.md`, `evidence.md`.
- `AGENTS.md` *(edit)* — Update current phase summary to reflect Gate D implementation.

## Constitution Compliance Check

- Principle I (Backend-First & Thin Boundary): Wraps Elysia native `.ws()` and Web `ReadableStream`; exposes native escape hatch (`app.native()`).
- Principle II (Realtime-Native): Explicit `delivery: 'local'`, lifecycle, backpressure, cancellation, shutdown drain.
- Principle IV (Evidence-First): Exact Bun `1.5.0`, OS/kernel, raw JSON, `NOT RUN` labels.
- Principle V (Compile-Time-First): Zero per-request scanning; per-app `RealtimeRegistry` uses O(1) `Set` add/delete.
- Principle VI (Security & Test-First): No secret/stack leaks; isolated per-app fixtures; 0 skipped tests.
- Principle VIII (Per-Feature Completeness): All 4 pillars for US1–US5.
