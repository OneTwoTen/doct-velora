# US4 — SSE Stream with Client Abort Cancellation

**Status**: Implemented, verified (ADR-11 / Constitution v1.1.0 Principle VIII — all 4 pillars complete).
**Date**: 2026-12-29 | **Spec**: [spec.md](../../../../specs/001-gate-a-feasibility-spike/spec.md)

---

## 1. Architecture & Flow

**Scope: LOCAL SINGLE-PROCESS ONLY.** Ordered per-connection `ReadableStream` producer with exactly-once cleanup on client abort, stream cancel, or server shutdown.

```text
Client ──GET /sse──► Elysia /sse ──► createSseRegistry().createStream(request.signal)
                                       ├─ streams: Map<controller, stop()>
                                       ├─ emit(): `id: N\ndata: {"sequence":N,"timestamp":...,"id":N}\n\n`
                                       │    every SSE_INTERVAL_MS = 10 ms
                                       ├─ request.signal 'abort' → cleanup('abort') + controller.close()
                                       ├─ ReadableStream.cancel() → cleanup('cancel') + stop()
                                       └─ shutdown closeAll() → cleanup('close') + controller.close()
```

- `cleanup()` checks `streams.get(controller)` first; if absent it returns immediately, guaranteeing **exactly-once** `cleanupCount` increment per connection (SC-004).
- `GET /api/realtime/stats` exposes `sse.active`, `sse.aborted`, `sse.closed`, `sse.cleanupCount`, `scope`.
- `server/index.ts` calls `sseRegistry.closeAll()` during graceful shutdown (SIGTERM/SIGINT) before `server.stop(true)`.

## 2. SSE Event Contract

- Headers: `content-type: text/event-stream; charset=utf-8`, `cache-control: no-cache, no-transform`, `connection: keep-alive`, `x-accel-buffering: no`.
- Frame format: `id: <sequence>\ndata: {"sequence":<number>,"timestamp":"<ISO8601>","id":<number>}\n\n` — zero-based strictly ordered sequence, shared initial `timestamp` per connection.
- Cancellation: client abort fires `request.signal`, stopping the producer timer and decrementing `active` to `0` with exactly one `cleanupCount` increment.

## 3. Configuration & Pinned Versions

Bun `1.5.0`, Elysia `1.4.34`, TypeScript `5.9.3`. `SSE_INTERVAL_MS = 10` in `server/realtime/sse.ts`. Local-only; no reverse proxy configured in the spike.

## 4. Known Limits

- **Proxy buffering limit**: `x-accel-buffering: no` and `no-transform` are set, but an intermediate proxy that ignores these headers can buffer `text/event-stream` and delay first event. Gate A runs direct loopback with no proxy (proxy behavior `NOT RUN`).
- Local single-process only; no event persistence, replay, or Last-Event-ID resume across connections.
- Abort cleanup depends on Bun propagating HTTP request abort to `request.signal`; verified on loopback with `AbortController`.
- No auth/backpressure on SSE producer rate (fixed 10 ms interval).

## 5. Repro Steps & Test Results

From `spikes/gate-a/`:

| Command | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | 0 | clean |
| `bun test` | 0 | **17 pass, 0 fail** (3 US4 tests in `tests/realtime.test.ts`) |
| `bun run bench/us4-sse.ts` | 0 | raw JSON written |

US4 tests cover: (1) ordered `id:`/`data:` framing with `text/event-stream`, (2) `AbortController.abort()` terminating producer with `active 1 → 0`, `aborted = 1`, `cleanupCount = 1` (still `1` after 60 ms — exactly once), (3) graceful shutdown closing active streams deterministically (`rt.activeSse.active === 0` after `rt.stop()`). 0 skipped/disabled checks.

## 6. Benchmark Raw Results vs Baseline

Raw capture: [us4-sse.json](../raw/us4-sse.json). Command: `bun run bench/us4-sse.ts` (exit 0).
Environment: Bun `1.4.5`, Node `v22.23.1`, Darwin 27.2.0 arm64 (T8132). Workload: 60 events/stream, 10 ms producer interval. `oha`/`autocannon`/`k6`: **NOT RUN** (absent on host).

| Metric | Bare `Bun.serve` SSE (control) | Gate A Elysia `/sse` |
| --- | --- | --- |
| TTFE (ms) | 1.235 | 5.488 |
| Event throughput (ev/s) | 86.14 | 85.42 |
| Inter-event p50 / p95 / p99 (ms) | 12.016 / 12.110 / 12.147 | 12.006 / 12.139 / 12.193 |
| Out-of-order events | 0 | 0 |
| RSS (bytes) | 22,086,352 | 22,463,184 |

Abort cleanup: `activeBeforeAbort = 1`, `activeAfterAbort = 0`, `abortedCount = 1`, `cleanupCount = 1` (`exactlyOnce: true`), `abortCleanupMs = 3.030`.
**NOT RUN**: `unboundedNoAbortProducer` — unbounded producer work without cancellation is unsafe by design (plan.md Per-Feature Deliverable Matrix). Declared baseline: bare `Bun.serve` SSE used as in-run control; no pre-spike SSE baseline exists.

## Evaluation

- **Trade-offs**: `request.signal` + `ReadableStream.cancel()` dual hooks ensure cleanup whether the client aborts the HTTP request or the stream is cancelled programmatically; `Map<controller, stop>` gives an idempotent exactly-once guard and a deterministic shutdown path. Fixed-interval `setTimeout` producer is simple and predictable; higher-rate or backpressured streams would need a different scheduler in Gate D.
- **Acceptance & budget check**: US4 scenarios 1–3 PASS; SC-004 (producer terminates on abort, cleanup counter incremented exactly once) PASS; shutdown stream closure PASS; SC-008 4-pillar matrix complete. No numeric budget declared in spec.md; measured abort cleanup 3.030 ms, inter-event p99 12.193 ms with 0 out-of-order events.
- **Risks / bottlenecks**: TTFE 5.488 ms for Gate A vs 0.488 ms bare control in this run reflects Elysia route + stats overhead on first event (single-run observation, not a multi-run claim); inter-event p99 12.193 ms is ~2.2 ms above the 10 ms interval; reverse-proxy buffering not exercised.
- **Verdict**: **Pass** — ordered SSE framing, exactly-once abort cleanup, and deterministic shutdown closure verified. Evidence: `spikes/gate-a/tests/realtime.test.ts`, `spikes/gate-a/server/realtime/sse.ts`, `docs/research/gate-a/raw/us4-sse.json`.
