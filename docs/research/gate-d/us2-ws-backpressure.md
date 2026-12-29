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
- **Risks**: Synthetic unit test covers slow-consumer burst deterministically; real TCP slow-reader soak under kernel buffer saturation is `NOT RUN` (deferred to post-MVP production soak).
- **Verdict**: **Pass**
