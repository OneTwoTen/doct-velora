# US1 — Auth-Guarded WebSocket Channel & Schema Validation (`T9`)

## Documentation
- **API**: `defineWsChannel` / `registerWsChannel` in [`packages/transport-elysia/src/realtime.ts`](../../../packages/transport-elysia/src/realtime.ts).
- **Flow**: Validates `delivery: 'local'` fail-closed → checks `app.realtime.isDraining()` → resolves optional principal → evaluates `PolicyHook` on `ws.open` (rejects unauthorized with `1008` + `VELORA_POLICY_DENIED`) → validates each incoming frame with `validateMessage` (emits `VELORA_SCHEMA_INVALID` without closing healthy socket) → dispatches `onMessage`.
- **WeakMap key**: Keyed by `ws.raw ?? ws` because Elysia `1.4.34` creates fresh wrapper objects per lifecycle hook.
- **Limits**: Local single-process only; no distributed pub/sub.
- **Repro**: `PATH="$HOME/.bun/bin:$PATH" bun test packages/transport-elysia/tests/realtime-ws.test.ts`

## Tests
- `packages/transport-elysia/tests/realtime-ws.test.ts` (T9): non-local delivery rejection, 401/403 close `1008` with 0 leaks, `VELORA_SCHEMA_INVALID` non-fatal frame, valid echo with principal.

## Benchmarks
- Shared with US2 in [`raw/r7-ws.json`](raw/r7-ws.json) (Bun `1.5.0`, Linux x64): Velora validated WS echo `42,179.35 msg/s` (p50 `0.021 ms`, p95 `0.0395 ms`, p99 `0.0893 ms`) vs bare Elysia `41,543.48 msg/s` (p50 `0.0204 ms`, p95 `0.0516 ms`, p99 `0.0926 ms`).

## Evaluation
- **Trade-offs**: Slight per-message validation overhead (~0.6 µs at p50) buys strict auth/schema guarantees and zero crash on malformed frames.
- **Criteria & Budget**: T9 passes; p50/p95/p99 track bare Elysia closely with `0` drops and `0` leaks.
- **Risks**: Unbounded message payloads mitigated by `maxPayloadLength` default `65536`.
- **Verdict**: **Pass**
