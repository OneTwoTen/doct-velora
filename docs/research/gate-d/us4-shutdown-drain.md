# US4 — Graceful Shutdown & Active Realtime Drain (`T11`)

## Documentation
- **API**: `RealtimeRegistry`, `VeloraApp.shutdown({ timeoutMs })`, `attachSignalShutdown(app, options)` in [`packages/transport-elysia/src/realtime.ts`](../../../packages/transport-elysia/src/realtime.ts) and [`app.ts`](../../../packages/transport-elysia/src/app.ts).
- **Flow**: Marks `draining = true` (new SSE **and** new WS upgrades return HTTP `503` + `retry-after: 1` via `beforeHandle`; mid-upgrade or in-flight auth re-check closes WS with `1001` / returns SSE `503` without registering) → closes active WS with `1001` → aborts active SSE streams → waits for cleanup promises up to `timeoutMs` (sets `forcedClose: true` if timed out) → stops Elysia server if listening.
- **Repro**: `PATH="$HOME/.bun/bin:$PATH" bun test packages/transport-elysia/tests/realtime-shutdown.test.ts`

## Tests
- `packages/transport-elysia/tests/realtime-shutdown.test.ts` (T11): active WS closes with `1001`, SSE cleanup runs once, `drainedWs: 1`, `drainedSse: 1`, `forcedClose: false`, post-drain SSE and WS upgrade requests return HTTP `503` + `retry-after: 1`, draining during async `resolvePrincipal` prevents registration/`onOpen`/`onSubscribe`, and hanging cleanup triggers `forcedClose: true`.

## Benchmarks
- Functional drain-correctness gate (`N/A` separate load benchmark); verified drain completes in `< 2000 ms` inside T11 and R9 teardown.

## Evaluation
- **Trade-offs**: Per-app `RealtimeRegistry` uses O(1) `Set` add/delete with zero global mutable state.
- **Criteria & Budget**: T11 passes with `forcedClose: false` on clean teardown and bounded wait on hung cleanup.
- **Risks**: Graceful shutdown under SIGTERM inside containerized orchestrators (k8s/systemd) is `NOT RUN` (verified via in-process API and signal attach/detach helper).
- **Verdict**: **Pass**
