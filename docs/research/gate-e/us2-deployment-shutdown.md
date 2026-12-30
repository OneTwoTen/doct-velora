# Gate E — US2: External Deployment & Proxy Verification Checklist

**Status**: **PASS** | **Date**: `2026-12-30` | **Bun**: `1.5.0` (`node: "N/A"`, ADR-14)

## 1. Documentation

- Operator checklist: [`docs/guide/deployment.md`](../../guide/deployment.md) (registered in VitePress `/guide/` sidebar).
- Covers streaming headers (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`), `nginx` snippet, `stopGracePeriod` alignment, JIT warmup probes, `ADR-07` revisit triggers, and `NOT RUN` boundaries.
- Reproduce: `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-signal-shutdown.ts` (exit `0`).

## 2. Tests

- `scripts/verify-signal-shutdown.ts`: spawned a real Bun subprocess (`@doct-velora/gate-e-signal-fixture`), opened concurrent WS + SSE connections, sent `SIGTERM` immediately followed by `SIGINT` (10 ms apart), and verified idempotent exit `0`, WS close code `1001`, exact-once SSE cleanup (`sseCleanups: 1`), `forcedClose: false`, `stderrBytes: 0`.
- Existing suite `packages/transport-elysia/tests/realtime-shutdown.test.ts` remains passing (including HTTP `503` + `retry-after: 1` during drain).

## 3. Benchmarks (Raw: `raw/us2-signal-shutdown.json`)

| Metric | Value | Budget |
| --- | ---: | --- |
| `totalExitMs` (double signal `SIGTERM` + `SIGINT`) | `10.61 ms` | `< 2,000 ms` |
| `shutdownReport.durationMs` | `0.87 ms` | `< 2,000 ms` |
| `wsCloseCode` | `1001` | `1001` (Going Away) |
| `drainedWs` / `drainedSse` / `sseCleanups` | `1 / 1 / 1` | exact-once |
| `managedProxyCdnSse` (`Cloudflare`/`ALB`/older `nginx`) | `NOT RUN` | No external proxy configured |
| `orchestratorOomSoak` (`k8s`/`systemd`) | `NOT RUN` | No staging cluster configured |

## 4. Evaluation {#evaluation}

- **Trade-offs**: In the fast local fixture (`0.87 ms` drain), a follow-up request arrived after the listening socket had already closed (`connection_closed`), while in-flight drain `503` behavior is verified deterministically in `realtime-shutdown.test.ts`.
- **Risks**: Managed proxy/CDN buffering and orchestrator OOM/SIGTERM soak still require verification on target staging infrastructure before production launch.
- **Verdict**: **Pass** (double-signal idempotency and operator checklist complete; external scenarios honestly marked `NOT RUN`).
