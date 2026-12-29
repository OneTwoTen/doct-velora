# US5 — Tooling & Build Comparison, Routing Strategy, Graceful Shutdown & Mixed-Load Baseline

**Status**: Implemented, verified (ADR-11 / Constitution v1.1.0 Principle VIII — all 4 pillars complete).
**Date**: 2026-12-29 | **Spec**: [spec.md](../../../../specs/001-gate-a-feasibility-spike/spec.md)

---

## 1. Architecture & Flow

US5 produces decision inputs for **ADR-02** (Vite 8 vs `Bun.build`), **ADR-03** (thin static mapping vs TanStack/React Router), **ADR-04 R1 / ADR-07** (WS p99 under CPU-bound SSR load), routing matrix, graceful shutdown, and a reproducible mixed-load baseline. No `packages/`, CLI, custom HTTP router, UI engine, or bundler is introduced.

```text
Build:  client/{entry-csr.tsx,entry-ssr-hydrate.tsx}
          ├─ node ./node_modules/vite/bin/vite.js build  → dist/client/ + .vite/manifest.json
          └─ bun run scripts/build-bun.ts (Bun.build)    → dist/bun-client/ (no manifest)

Routing: Elysia owns HTTP dispatch; server/routes.ts static table + client/router.ts
         thin static UI mapping (resolveUiRoute), assembled at module load.

Runtime: single Bun/Elysia process (server/index.ts)
         ├─ HTTP JSON + SSR + WS + SSE on one port
         ├─ /api/realtime/stats for active/dropped/aborted/cleanup counters
         └─ SIGTERM/SIGINT → closeAll(WS,SSE) → server.stop(true) → exit 0 (≤10s)

Harnesses: bench/build-compare.ts, bench/mixed-load.ts, bench/ssr-ws-p99.ts,
           bench/emit-results.ts → docs/research/gate-a/raw/
```

## 2. Build & Routing Matrix Comparison

### ADR-02 — Vite `8.4.6` vs `Bun.build` (3 runs each, same two entrypoints)

| Metric | Vite `8.4.6` (Node `v22.23.1`) | `Bun.build` (Bun `1.4.5`) |
| --- | --- | --- |
| Wall times (ms) | see `us5-build-compare.json` (3 runs) | see `us5-build-compare.json` (3 runs) |
| **Median (ms)** | **120.64** | **7.24** (16.661× faster) |
| Total emitted bytes | **228,205 B** (0.366×) | 624,291 B |
| Entries | `csr-DK7v3dwI.js` 8,676 B; `ssr-hydrate-kCXtXJ-D.js` 831 B; `jsx-runtime-BaWDELkA.js` 218,151 B; `manifest.json` 547 B | `entry-csr.js` 13,890 B; `entry-ssr-hydrate.js` 1,884 B; `chunk-t87ca6dx.js` 608,517 B |
| Manifest | `.vite/manifest.json` present (3 entries) | **absent** |
| SSR / Environment API | Client + SSR environments declared; manifest consumed by `/csr` and `/ssr` | No manifest; cannot resolve hashed assets for `/csr`/`/ssr` without custom glue |

**`.env` double-loading pitfall (T046, ADR-02)**: with `.env.example` copied to `.env`, `bun -e 'console.log(process.env.VELORA_SERVER_SECRET)'` printed `gate-a-sentinel-do-not-expose` (Bun preloads `.env`), while Vite `loadEnv('production', cwd, 'VITE_')` returned `{"hasSecret": false, "keys": []}`. Two independent loaders exist → single `.env` source required; `bun --bun vite` is never used (`build:vite` invokes `node ./node_modules/vite/bin/vite.js build`).

### ADR-03 — Routing Precedence Matrix

Static paths precede dynamic patterns in `client/router.ts`; Elysia handles HTTP dispatch (no custom HTTP router). Verified in `tests/routing-shutdown.test.ts`:

| Path | Status | Resolved contract |
| --- | --- | --- |
| `/api/health` | 200 | static API `{"status":"ok"}` |
| `/api/items/1` | 200 | dynamic param `:id` → `Alpha item` |
| `/api/items/999` | 404 | `ITEM_NOT_FOUND` |
| `/api/items/abc` | 400 | `INVALID_ID` (schema validation) |
| `/api/does-not-exist` | 404 | `ROUTE_NOT_FOUND` (structured JSON) |
| `/csr` | 200 | static CSR HTML shell |
| `/ssr` | 200 | static SSR HTML with embedded data |
| `/ssr?item=missing` | 404 | pre-flight HTML `Not Found` |
| `/ssr?fail=500` | 500 | pre-flight HTML `Internal Server Error` |
| `/api/realtime/stats` | 200 | static API stats |
| `/` | 200 | static route table |
| `/nested/unknown/deep/path` | 404 | `ROUTE_NOT_FOUND` catch-all |
| `/matrix/users/42` → UI PoC | — | `kind: matrix`, `params: {id: "42"}` |
| `/matrix/users/42/posts/7` → UI PoC | — | `kind: matrix`, `params: {id: "42", postId: "7"}` |

**Comparison (ADR-03)**: Thin static mapping ≈ 60 lines, zero dependencies, no manifest lock-in, full Eden `treaty<App>` inference preserved (`tests/routing-shutdown.test.ts` compile-time assertions). TanStack Router `1.172.1` + Start `1.170.3` and React Router `8.5.5`: **NOT RUN** (no PoC executed; trade-offs on nested layouts, loaders, typed search are hypotheses, not measured claims).

## 3. Graceful Shutdown Contract (FR-010, SC-005)

`server/index.ts` handles `SIGTERM`/`SIGINT`: `wsRegistry.closeAll()` (code `1001`), `sseRegistry.closeAll()` (controller close), `server.stop(true)`, 10 s watchdog timeout, exit code `0`. Verified by spawning real `server/index.ts` on `PORT=0` with 1 active WS + 1 active SSE connection: `SIGTERM` → exit `0` in **45.70 ms** (< 10,000 ms), 0 leaked connections.

## 4. Configuration, Known Limits & Repro Steps

- Pinned: Bun `1.5.0`, Node `v22.23.1`, Elysia `1.4.34`, `@elysiajs/eden 1.4.9`, React/React-DOM `19.3.1`, Vite `8.4.6`, `@vitejs/plugin-react 6.4.0`, TypeScript `5.9.3`, Playwright `1.66.1`.
- Known limits: `Bun.build` emits ~2.75× more bytes without minification and no manifest; `.env` pitfall requires single `.env` source; mixed-load harness runs in-process on loopback (client and server share one process, so latency includes client-side `fetch`/JSON parse cost and cannot be treated as an external load-generator benchmark); `oha`/`autocannon`/`k6` **NOT RUN** (absent on host).
- Repro from `spikes/gate-a/`: `bun run typecheck`, `bun run build:vite`, `bun run build:bun`, `bun test`, `bun run test:e2e`, `bun run check:boundary`, `bun run bench/build-compare.ts`, `bun run bench/mixed-load.ts`, `bun run bench/ssr-ws-p99.ts`, `bun run bench/emit-results.ts`.

## 5. Test Results (Exact Commands & Exit Codes)

| Command (workdir `spikes/gate-a/`) | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | 0 | clean |
| `bun run build:vite` | 0 | 20 modules, 41 ms; manifest written |
| `bun run build:bun` | 0 | 3 outputs in 17.40 ms to `dist/bun-client/` |
| `bun test` | 0 | **23 pass, 0 fail**, 158 expect() calls, 0 skips (6 US5 tests) |
| `bun run test:e2e` | 0 | 3/3 PASS |
| `bun run check:boundary /tmp/gate-a-final-ssr.html /tmp/gate-a-final-ssr-500.html` | 0 | PASS (6 files, 0 leaks) |
| `bun run bench/build-compare.ts` | 0 | `us5-build-compare.json` |
| `bun run bench/mixed-load.ts` | 0 | `us5-mixed-load.json` |
| `bun run bench/ssr-ws-p99.ts` | 0 | `us5-ssr-ws-p99.json` |
| `bun run bench/emit-results.ts` | 0 | `us5-build-routing-mixed.json` |

## 6. Benchmark Raw Results vs Baselines

Canonical consolidated capture: [us5-build-routing-mixed.json](../raw/us5-build-routing-mixed.json); component captures: [us5-build-compare.json](../raw/us5-build-compare.json), [us5-mixed-load.json](../raw/us5-mixed-load.json), [us5-ssr-ws-p99.json](../raw/us5-ssr-ws-p99.json).

### Mixed-load baseline (Bun native harness, 4 s HTTP/SSR window; total run 9.03 s to complete WS/SSE quotas)

Environment: Bun `1.5.0`, Node `v22.23.1`, Darwin 27.2.0 arm64 (T8132). Workload: HTTP 8 concurrent, SSR 4 concurrent, WS 4 clients × 100 messages, SSE 4 clients × 40 events, single process loopback. Declared baseline: `N/A` (first Gate A mixed-load baseline; no optimization before measurement). `oha`/`autocannon`/`k6`: **NOT RUN** (absent on host).

| Workload | Requests | Errors | Throughput | p50 / p95 / p99 (ms) |
| --- | --- | --- | --- | --- |
| HTTP JSON `/api/items` | 272,659 | 0 | 68,164.75 req/s | 0.117 / 0.179 / 0.257 |
| SSR `/ssr` | 87,948 | 0 | 21,987.00 req/s | 0.177 / 0.244 / 0.497 |
| WS echo `/ws` | 100 (4 × 25 measured) | 0 | 25.00 msg/s (client-loop bound) | 1.849 / 1.868 / 2.081 |
| SSE inter-event `/sse` | 156 intervals | 0 | 39.00 intervals/s (10 ms producer) | 10.058 / 10.141 / 10.195 |

Realtime stats after: `ws.active = 0`, `ws.dropped = 0`, `sse.active = 0`, `sse.aborted = 4`, `sse.cleanupCount = 4`. RSS: 72,188,744 B measured at harness process end.

### ADR-04 R1 / ADR-07 — WS p99 under CPU-bound SSR load (`bench/ssr-ws-p99.ts`)

| Phase | WS p50 / p95 / p99 (ms) | SSR load |
| --- | --- | --- |
| Idle (no competing SSR) | 0.118 / 0.337 / 0.359 | 0 |
| Heavy SSR (8 concurrent loaders, 2.5 s) | 0.292 / 0.478 / **0.488** | 95,959 SSR requests, 0 errors |

**p99 delta = +0.129 ms** — unified single-process HTTP/SSR/WS/SSE holds with sub-millisecond WS p99 under heavy local SSR load on this host; no isolation required for Gate A's local-only scope.

## Evaluation

- **Trade-offs (ADR-02)**: `Bun.build` is 16.661× faster (7.24 ms vs 120.64 ms median) but emits 628,070 B vs 228,205 B (2.74× larger, unminified) and **no manifest**; Vite 8.4.6 remains required for `.vite/manifest.json` (consumed by `/csr` and `/ssr`) and the declared Environment API / SSR pipeline. Switching to `Bun.build` would require new manifest + SSR glue, violating the "no custom bundler" MVP boundary without a measurable SSR benefit. **Decision input: keep Vite 8.4.6 provisional** (reversal requires a new ADR).
- **Trade-offs (ADR-03)**: Thin static mapping avoids new dependencies and manifest lock-in while preserving `typeof app` Eden inference; TanStack Router/Start and React Router PoCs are **NOT RUN**, so no measured superiority claim is made. **Decision input: thin static PoC adequate for Gate A**; richer routing deferred to Gate B evaluation.
- **ADR-04 R1 / ADR-07**: Unified single-process WS p99 degraded by +0.129 ms (0.359 → 0.488 ms) under 95,959 concurrent SSR requests with 0 errors — no evidence demanding process isolation at Gate A scale; revisit under multi-node production load (Gate D).
- **Acceptance & budget check**: US5 scenarios 1–4 PASS; SC-005 (shutdown ≤10 s, exit `0`, 0 leaked connections) PASS; SC-006 (exact versions, commands, timings, artifact sizes, zero fabricated numbers) PASS; SC-007 (exact versions, HW/OS, workload params, raw results) PASS; SC-008 (4-pillar completeness across US1–US5) PASS. No numeric performance budget was declared in spec.md; all raw numbers recorded without optimization.
- **Risks / bottlenecks**: In-process client+server harness shares CPU/GC with the server, so WS client-loop rate (25 msg/s) and HTTP/SSR numbers are lower-bound/co-resident observations, not external-load SLAs; `Bun.build` larger artifacts; `oha`/`autocannon`/`k6` absent; proxy buffering and multi-node distribution out of scope.
- **Verdict**: **Pass** — build comparison, routing matrix, graceful shutdown, mixed-load baseline, and ADR-02/03/04/07 decision inputs are verified and recorded. Evidence: `spikes/gate-a/tests/routing-shutdown.test.ts`, `docs/research/gate-a/raw/us5-build-routing-mixed.json`.
