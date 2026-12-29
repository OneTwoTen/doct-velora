# Feature Specification: Gate D — Realtime & Production Hardening

**Feature Branch**: `[004-gate-d-realtime-hardening]`

**Created**: 2026-12-29

**Status**: Approved for implementation

**Input**: Gate D — Realtime & Production Hardening: WebSocket (`ws`) channels with `ws.open` auth policy, `ws.message` schema validation, bounded `backpressureLimit` / `getBufferedAmount()` / `drain()` / `pause()` protection; SSE (`sse`) channels with pre-stream auth and exact-once `AbortSignal` cleanup; graceful `SIGTERM`/`SIGINT` drain; `T9`/`T10`/`T11` tests and `R7`/`R8`/`R9` benchmarks per Constitution `v1.1.1` (Principles I–VIII), `docs/adr/ADR-07.md`, `docs/research/05-benchmark-plan.md`, and `docs/research/06-poc-roadmap-and-recommendation.md`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Auth-Guarded WebSocket Channel & Schema Validation (Priority: P1)

A developer builds a bidirectional realtime channel on top of Elysia's native `.ws()` with explicit `delivery: 'local'` semantics, shared `PolicyHook` authorization evaluated before accepting messages, and runtime schema validation on every incoming frame.

**Independent Test (`T9`)**: Connect to a protected WS channel without a valid principal (rejected with close code `1008` and zero secret/stack leaks), connect with a valid principal and send malformed payloads (receives structured `VELORA_SCHEMA_INVALID` error frame without crashing the socket), and send valid payloads (echoed/broadcast deterministically).

**Acceptance Scenarios**:
1. **Given** a WS channel with `policy: 'authenticated'`, **When** a client opens a connection without an authorized principal, **Then** the channel closes/rejects with code `1008` and a structured `VELORA_POLICY_DENIED` payload containing no stack traces or secrets.
2. **Given** an authenticated WS connection, **When** a malformed message violates the declared schema validator, **Then** the channel emits a structured `VELORA_SCHEMA_INVALID` error frame and keeps the connection alive (unless explicitly closed).
3. **Given** a channel definition attempting to declare non-local delivery (e.g., `'distributed'`), **When** registered, **Then** registration fails closed (Constitution Principle II forbids silent promotion to distributed behavior).

---

### User Story 2 - Bounded Backpressure Policy & Slow-Consumer Protection (Priority: P1)

A server sending bursts to slow WebSocket clients enforces an explicit, bounded backpressure policy using `getBufferedAmount()`, `pause()`/`resume()`, `drain()`, and `close(1013)` so memory stays bounded and one slow consumer never crashes the server.

**Independent Test (`T10`)**: Trigger a burst against a slow WS consumer and assert that buffered bytes stay bounded, drops/backpressure counters increment accurately, `drain()` resets consecutive drops, `close(1013)` fires when `maxConsecutiveDrops` is exceeded, and healthy concurrent clients continue receiving frames with zero uncaught exceptions.

**Acceptance Scenarios**:
1. **Given** a channel configured with `backpressureLimit` and `maxConsecutiveDrops`, **When** `getBufferedAmount() > backpressureLimit` or `send()` returns `<= 0`, **Then** the frame is dropped (counted in `metrics.dropped` and `metrics.backpressured`), `pause()` is invoked, and `drain()` resets the consecutive-drop counter.
2. **Given** consecutive drops exceed `maxConsecutiveDrops`, **When** another send is attempted, **Then** the slow socket is closed with code `1013` and `VELORA_BACKPRESSURE_TIMEOUT` is recorded without crashing the process.

---

### User Story 3 - First-Class SSE Channel & Exact-Once Abort Cancellation (Priority: P1)

A developer defines an SSE channel with explicit `delivery: 'local'` semantics, pre-stream `PolicyHook` authorization, proper streaming headers (`text/event-stream`, `no-cache, no-transform`, `x-accel-buffering: no`), and deterministic `AbortSignal` cleanup invoked exactly once on client disconnect, completion, or error.

**Independent Test (`R8` correctness)**: Request a protected SSE channel without auth (`401`/`403` JSON `policyDenial`, never partial SSE), connect with auth, verify streamed events arrive in order, abort mid-stream, and assert `cleanupCount === 1` with zero leaked subscriptions or timers.

---

### User Story 4 - Graceful Shutdown & Active Realtime Drain (Priority: P2)

A running Velora server receiving `SIGTERM`/`SIGINT` (or `app.shutdown()`) marks itself as draining, rejects new WS/SSE upgrades with `503`, sends `1001 Going Away` to open WS sockets, aborts active SSE streams so their cleanups run, waits up to `timeoutMs`, and closes cleanly with deterministic drain telemetry.

**Independent Test (`T11`)**: Open active WS and SSE clients, initiate `app.shutdown({ timeoutMs: 2000 })`, verify new connections receive `503`, active WS clients receive close `1001`, SSE cleanup hooks run exactly once, and the shutdown result reports exact `drainedWs`, `drainedSse`, `forcedClose`, and `durationMs`.

---

### User Story 5 - Mixed-Load Benchmarks (`R7` / `R8` / `R9`) & Gate D Exit Evidence (Priority: P2)

A maintainer runs reproducible loopback benchmarks on pinned Bun `1.5.0`: `R7` (WS throughput + backpressure vs bare Elysia WS), `R8` (SSE TTFE + abort cleanup vs bare Elysia SSE), and `R9` (single-process mixed load: HTTP API + SSR + WS latency under concurrent SSR load), capturing raw JSON files and recording the explicit ADR-07 single-process vs isolated-process evaluation.

**Independent Test**: Run the benchmark scripts, inspect raw JSON in `docs/research/gate-d/raw/`, verify exact versions/OS/commands/p50/p95/p99, and audit the 4-pillar ADR-11 completeness matrix across US1–US5.

---

## Requirements

### Functional Requirements
- **FR-001**: Channels MUST explicitly declare `delivery: 'local'` and reject any non-local delivery mode at registration time (Constitution Principle II).
- **FR-002**: All WS/SSE channel helpers MUST wrap Elysia native `.ws()` / Web standard `ReadableStream` without implementing a custom HTTP router, custom WS protocol, or distributed queue.
- **FR-003**: WS channels MUST evaluate shared `PolicyHook` on `ws.open` and reject unauthorized connections with close code `1008` and structured `VELORA_POLICY_DENIED` payload (no stack traces/secrets).
- **FR-004**: WS channels MUST validate incoming messages before invoking the application handler and emit structured `VELORA_SCHEMA_INVALID` frames on failure without crashing the socket.
- **FR-005**: WS channels MUST enforce explicit bounded backpressure (`maxPayloadLength`, `backpressureLimit`, `maxConsecutiveDrops`, `drainTimeoutMs`), expose deterministic metrics, reset drop counters on `drain()`, and close slow consumers with code `1013`.
- **FR-006**: SSE channels MUST enforce `PolicyHook` pre-stream (returning JSON `401`/`403` before streaming begins) and run cleanup **exactly once** on abort/cancel/complete/error.
- **FR-007**: `VeloraApp` MUST provide a `RealtimeRegistry` and `shutdown({ timeoutMs })` drain contract (plus signal helper) that rejects new upgrades with `503` while draining, closes WS with `1001`, aborts SSE streams, and reports drain metrics.
- **FR-008**: All existing Gate B and Gate C tests and contracts MUST remain green with zero skipped/disabled tests and zero LLM runtime dependencies.

### Success Criteria
- **SC-001**: `T9`, `T10`, `T11` automated test suites pass with exit `0` and 0 skips.
- **SC-002**: `R7`, `R8`, `R9` benchmarks run on Bun `1.5.0` and save raw JSON in `docs/research/gate-d/raw/` with exact hardware/OS, versions, commands, and p50/p95/p99 metrics.
- **SC-003**: Zero secret/stack leaks in WS denial, WS schema error, SSE denial, and shutdown responses.
- **SC-004**: All 5 user stories satisfy all 4 ADR-11 pillars (Documentation, Tests, Benchmarks, Evaluation) in `docs/research/gate-d/`.
- **SC-005**: ADR-07 evaluation recorded explicitly with single-process vs isolated-process recommendation grounded in R9 data.

### Per-Feature Completeness Matrix (ADR-11 / Constitution v1.1.1)

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 — WS Auth & Schema (`T9`) | `docs/research/gate-d/us1-ws-auth-schema.md` | `packages/transport-elysia/tests/realtime-ws.test.ts` | `raw/r7-ws.json` (shared WS baseline) | `us1-ws-auth-schema.md#evaluation` |
| US2 — WS Backpressure (`T10`) | `docs/research/gate-d/us2-ws-backpressure.md` | `packages/transport-elysia/tests/realtime-ws.test.ts` | `raw/r7-ws.json` | `us2-ws-backpressure.md#evaluation` |
| US3 — SSE & Abort Cleanup | `docs/research/gate-d/us3-sse-cancel.md` | `packages/transport-elysia/tests/realtime-sse.test.ts` | `raw/r8-sse.json` | `us3-sse-cancel.md#evaluation` |
| US4 — Graceful Drain (`T11`) | `docs/research/gate-d/us4-shutdown-drain.md` | `packages/transport-elysia/tests/realtime-shutdown.test.ts` | `raw/r8-sse.json` + drain timing in test report | `us4-shutdown-drain.md#evaluation` |
| US5 — Mixed Load (`R9`) & Evidence | `docs/research/gate-d/us5-mixed-load.md` + `evidence.md` | Full monorepo `bun test` + `typecheck` | `raw/r9-mixed-load.json` | `us5-mixed-load.md#evaluation` |
