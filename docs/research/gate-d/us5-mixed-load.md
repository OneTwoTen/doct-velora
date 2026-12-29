# US5 — Mixed-Load Benchmark (`R9`) & ADR-07 Evaluation

## Documentation
- **Script**: [`examples/gate-d-fixture/bench/r9-mixed-load.ts`](../../../examples/gate-d-fixture/bench/r9-mixed-load.ts).
- **Workload**: Single-process Velora server on Bun `1.5.0` running `4` concurrent React 19 SSR workers + `1` JSON API worker while probing `400` WebSocket echo round-trips (compared against `400` idle WS baseline round-trips).
- **Repro**: `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-d-fixture/bench/r9-mixed-load.ts`

## Tests
- Verified clean execution with `errors: 0` and full monorepo `bun test` + `typecheck` in [`evidence.md`](evidence.md).

## Benchmarks
- [`raw/r9-mixed-load.json`](raw/r9-mixed-load.json) (Bun `1.5.0`, Linux x64 `6.18.65`):
  - **WS idle**: p50 `0.023 ms` / p95 `0.0839 ms` / p99 `0.3474 ms` / max `1.0209 ms`.
  - **WS under mixed load** (`140` SSR + `36` API completed, `0` errors): p50 `0.0221 ms` / p95 `1.6806 ms` / p99 `2.852 ms` / max `5.9965 ms`.
  - **Delta p99**: `+2.5046 ms`.
  - **ADR-07 threshold**: `5 ms` → `withinSingleProcessBudget: true`.

## Evaluation
- **ADR-07 Decision Input**: Single-process Elysia `.ws()` + SSE + SSR meets the `<= 5 ms` WS p99 budget under concurrent SSR load (`2.852 ms`), with `0` errors. **Keep single-process default** for local-only MVP; isolated-process broker remains deferred until higher SSR concurrency or sustained p99 > `5 ms` is measured in production-like soak tests.
- **Risks**: Single sample run shows `max: 5.9965 ms` (tail spike under GC/SSR burst); sustained multi-minute soak is `NOT RUN`.
- **Verdict**: **Pass**
