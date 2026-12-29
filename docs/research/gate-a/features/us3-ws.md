# US3 — WebSocket Echo & Broadcast with Backpressure

**Status**: Implemented, verified (ADR-11 / Constitution v1.1.0 Principle VIII — all 4 pillars complete).
**Date**: 2026-12-29 | **Spec**: [spec.md](../../../../specs/001-gate-a-feasibility-spike/spec.md)

---

## 1. Architecture & Flow

**Scope: LOCAL SINGLE-PROCESS ONLY** (Constitution Principle II, ADR-07). No distributed broker, cross-node pub/sub, or clustering; the subscription registry is in-process memory and is closed on `SIGTERM`/`SIGINT`.

```text
Client A/B ──WS /ws──► Elysia 1.4.34 .ws() ──► createWsRegistry()
                                                  ├─ clients: Map<rawSocket, {id, slowDrops}>
                                                  ├─ message: validate → safeSend(echo) → broadcast(frame)
                                                  └─ safeSend: getBufferedAmount() > 64 KiB OR send() <= 0
                                                       → drop; after 8 consecutive drops close(1013)
                                                       → drain resets slowDrops
```

- `server/realtime/ws.ts` uses `ws.raw` (Bun's native `ServerWebSocket`, accessed through Elysia's escape hatch) for `getBufferedAmount()`, `send()`, `close()`, `pause()`, `drain()`.
- `server/app.ts` mounts `/ws` and exposes `GET /api/realtime/stats` for deterministic observation.
- `server/index.ts` passes `maxPayloadLength`, `backpressureLimit`, `closeOnBackpressureLimit: false` to Elysia `.listen()` and calls `wsRegistry.closeAll()` on shutdown.

## 2. WS Message Contract & Declared Backpressure Policy

| Direction | Frame | Meaning |
| --- | --- | --- |
| Client → Server | raw UTF-8 text ≤ 65,536 B | payload to echo/broadcast (JSON-looking frames validated as JSON) |
| Server → Sender | `{"type":"echo","senderId":<number>,"payload":"..."}` | exact echo with sender id |
| Server → All other clients | `{"type":"broadcast","senderId":<number>,"payload":"..."}` | broadcast with sender metadata |
| Server → Sender (error) | `{"error":{"code":"PAYLOAD_TOO_LARGE"\|"INVALID_JSON"\|"BINARY_NOT_SUPPORTED","message":"..."}}` | non-fatal rejection; connection stays open |

**Declared policy (ADR-07, local-only)**:
- `MAX_WS_PAYLOAD_BYTES = 65536` (64 KiB), `backpressureLimit = 65536` (64 KiB), `closeOnBackpressureLimit = false`, `idleTimeout = 120s`.
- On send: if `raw.getBufferedAmount() > 65536` or `raw.send() <= 0` (`0` = dropped, `-1` = backpressure per Bun `ServerWebSocketSendStatus`), drop the frame for that socket, increment `dropped`/`backpressured`; after **8 consecutive drops**, close socket with code `1013` ("Backpressure limit exceeded"). `drain` resets `slowDrops = 0`.
- `close` removes the socket from the `Map`; shutdown calls `closeAll()` with code `1001`.

## 3. Configuration & Pinned Versions

Bun `1.5.0`, Elysia `1.4.34`, TypeScript `5.9.3`. Limits are exported constants in `server/realtime/ws.ts` and surfaced via `GET /api/realtime/stats` (`scope: "local-single-process"`). `PORT` env (default `3000`, `0` for tests).

## 4. Known Limits

- Local single-process only — no horizontal scaling, no external pub/sub, no replay of dropped frames.
- Dropped frames under sustained slow-consumer pressure are intentional (bounded memory over guaranteed delivery); the 8-drop close threshold is a spike policy, not a production SLA.
- Binary frames are rejected with `BINARY_NOT_SUPPORTED`; text only.
- `stats` counters are process-lifetime monotonic counters (not per-connection windowed metrics).

## 5. Repro Steps & Test Results

From `spikes/gate-a/`:

| Command | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | 0 | clean |
| `bun test` | 0 | **17 pass, 0 fail** (4 US3 tests in `tests/realtime.test.ts`) |
| `bun run bench/us3-ws.ts` | 0 | raw JSON written |

US3 tests cover: (1) echo + broadcast with `senderId` to 2 clients, (2) malformed JSON + 70 KiB oversized frame rejection with server still healthy, (3) slow-consumer burst 600 × 2 KiB with `0` uncaught exceptions and `dropped + backpressured > 0`, (4) mid-broadcast disconnect removing subscriber (`active` 2 → 1 → 0). 0 skipped/disabled checks.

## 6. Benchmark Raw Results vs Baseline

Raw capture: [us3-ws.json](../raw/us3-ws.json). Command: `bun run bench/us3-ws.ts` (exit 0).
Environment: Bun `1.4.5`, Node `v22.23.1`, Darwin 27.2.0 arm64 (T8132). Workload: 500 echo messages, 600 × 2 KiB backpressure burst, 1 peer broadcast receiver. `oha`/`autocannon`/`k6`: **NOT RUN** (absent on host).

| Metric | Bare `Bun.serve` WS echo (control) | Gate A Elysia `/ws` echo + broadcast |
| --- | --- | --- |
| Throughput (msg/s) | 18,265.90 | 15,091.53 |
| p50 / p95 / p99 latency (ms) | 0.877 / 1.148 / 1.192 | 2.570 / 2.874 / 2.912 |
| RSS (bytes) | 30,278,328 | 34,767,568 |
| Peer broadcast frames received | N/A | 822 |

Backpressure burst results: `dropped = 11`, `backpressured = 18`, `uncaughtExceptions = 0`, RSS after burst `29,508,328` bytes (bounded, < 512 MiB). Declared baseline: `N/A` — unbounded queue policy is unsafe/undeclared prior to this spike (ADR-07); bare `Bun.serve` WS is the in-run control. Unbounded no-policy baseline: **NOT RUN** (unsafe by design).

## Evaluation

- **Trade-offs**: Dropping/closing slow consumers preserves bounded memory and protects the shared single process at the cost of lost frames for that client; alternative (unbounded queue) risks OOM. Using `ws.raw` for `getBufferedAmount()` avoids wrapping Elysia's `ElysiaWS` with state; per-socket state lives in a `Map` keyed by raw socket. Trade-off: ~4.5 MB higher RSS than bare `Bun.serve` and ~17.4% lower echo msg/s in this single-run, attributable to JSON framing + broadcast to peer.
- **Acceptance & budget check**: US3 scenarios 1–3 PASS; SC-003 (0 uncaught exceptions, bounded queue/memory under declared limit) PASS; SC-008 4-pillar matrix complete. No numeric performance budget was declared in spec.md; backpressure limit (64 KiB) and drop counters verified directly.
- **Risks / bottlenecks**: Client-side `ws.pause()` in harness drives kernel buffer growth, so exact drop count varies with OS socket buffers and scheduling (single-run observation, not a stable SLA). `backpressureLimit` must be re-evaluated for multi-tenant workloads in Gate D.
- **Verdict**: **Pass** — local-only WS echo/broadcast, frame validation, and bounded slow-consumer policy verified. Evidence: `spikes/gate-a/tests/realtime.test.ts`, `spikes/gate-a/server/realtime/ws.ts`, `docs/research/gate-a/raw/us3-ws.json`.
