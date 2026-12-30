# US2 — Bounded Backpressure Policy & Slow-Consumer Protection (`T10`)

## Documentation
- **API**: `sendWithBackpressure`, `DEFAULT_BACKPRESSURE_POLICY`, `createChannelMetrics` in [`packages/transport-elysia/src/realtime.ts`](../../../packages/transport-elysia/src/realtime.ts).
- **Defaults**: `maxPayloadLength: 65536`, `backpressureLimit: 65536`, `maxConsecutiveDrops: 8`, `drainTimeoutMs: 2000`.
- **Flow**: Checks `getBufferedAmount() > backpressureLimit` or `send() <= 0` → increments `dropped`/`backpressured`/`consecutiveDrops` → invokes `pause()` if available → resets on `drain()` → closes socket with `1013` and emits `VELORA_BACKPRESSURE_TIMEOUT` once `maxConsecutiveDrops` is reached.
- **Repro**: `PATH="$HOME/.bun/bin:$PATH" bun test packages/transport-elysia/tests/realtime-ws.test.ts`

## Tests
- `packages/transport-elysia/tests/realtime-ws.test.ts` (T10): healthy send, over-limit drop + pause, `drain()` reset recovery, `send() <= 0` consecutive drops closing with `1013` and `VELORA_BACKPRESSURE_TIMEOUT`.

## Benchmarks
- [`raw/r7-ws.json`](raw/r7-ws.json) (Bun `1.5.0`, Linux x64): `2,600` frames sent (incl. `100` warm-up), `0` drops, `0` backpressure events under nominal load.

## Evaluation
- **Trade-offs**: Dropping frames on slow consumers trades guaranteed delivery for bounded memory and process stability.
- **Criteria & Budget**: T10 passes; zero uncaught exceptions.
- **Risks**: Unit test covers slow-consumer burst deterministically; real TCP slow-reader soak under kernel buffer saturation was subsequently run on `2026-12-30` ([`supplemental-ws-slow-reader.json`](../linux-x64-bun150/raw/supplemental-ws-slow-reader.json): `25/25` `1013` evictions, peak `68,105 B`, healthy RTT `1.996 ms`, `0` leaks).
- **Verdict**: **Pass**
