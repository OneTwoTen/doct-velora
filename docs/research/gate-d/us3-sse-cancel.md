# US3 — First-Class SSE Channel & Abort Cancellation (`R8`)

## Documentation
- **API**: `defineSseChannel`, `registerSseChannel`, `formatSseEvent` in [`packages/transport-elysia/src/realtime.ts`](../../../packages/transport-elysia/src/realtime.ts).
- **Flow**: Validates `delivery: 'local'` → rejects with `503` when draining (both pre-auth and post-auth) → evaluates `PolicyHook` **before** streaming starts (returns `401`/`403` JSON `policyDenial`) → sets `content-type: text/event-stream; charset=utf-8`, `cache-control: no-cache, no-transform`, `x-accel-buffering: no` → runs cleanup **exactly once** on abort, cancel, close, or error, deferring `cleanupPromise` resolution until async `onSubscribe` settles and any late cleanup callback completes (`2026-12-30`).
- **Limits**: Loopback `nginx/1.24.0` verified in PR #10; external managed proxies/CDNs (Cloudflare, ALB, older nginx) remain `NOT RUN`.
- **Repro**: `PATH="$HOME/.bun/bin:$PATH" bun test packages/transport-elysia/tests/realtime-sse.test.ts`

## Tests
- `packages/transport-elysia/tests/realtime-sse.test.ts`: non-local delivery rejection, CRLF injection stripping in `formatSseEvent`, pre-stream `401`/`403` JSON denial, ordered SSE stream delivery, exact-once cleanup on abort with `clearInterval`, and waiting for late async `userCleanup` when shutdown aborts before `onSubscribe` resolves.

## Benchmarks
- [`raw/r8-sse.json`](raw/r8-sse.json) (Bun `1.5.0`, Linux x64, `160` sessions incl. `10` warm-up):
  - Bare Elysia SSE: TTFE p50 `0.1937 ms` / p95 `0.4665 ms` / p99 `0.7906 ms`; abort cleanup p50 `0.0246 ms` / p95 `0.0397 ms` / p99 `0.2076 ms`.
  - Velora SSE channel: TTFE p50 `0.2331 ms` / p95 `0.7365 ms` / p99 `1.2639 ms`; abort cleanup p50 `0.0257 ms` / p95 `0.0533 ms` / p99 `0.297 ms`; `160/160` exact-once cleanups (`exactOnceParity: true`, `activeStreamsAfterRun: 0`).

## Evaluation
- **Trade-offs**: `+0.039 ms` p50 TTFE overhead for pre-stream auth, draining check, and exact-once abort lifecycle guarantees.
- **Criteria & Budget**: Exact-once cleanup parity holds (`160/160`, `0` leaked streams).
- **Risks**: Loopback `nginx/1.24.0` incremental streaming + abort cleanup verified ([`supplemental-sse-nginx.json`](../linux-x64-bun150/raw/supplemental-sse-nginx.json)); external managed proxies/CDNs remain `NOT RUN`. Header `x-accel-buffering: no` is set proactively.
- **Verdict**: **Pass**
