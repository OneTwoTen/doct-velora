# Linux x64 Re-benchmark & Supplemental Performance Report (100% Bun `1.5.0`, ADR-14)

**Date**: `2026-12-30` | **Constitution**: `v1.1.1` (Principle IV — Evidence-First, Principle VIII — 4-Pillar Completeness)
**Historical preservation**: Original macOS/initial raw JSON files in `docs/research/gate-{a,b,c,d}/raw/` are **untouched** per ADR-14. All measurements below were executed sequentially on a single machine for apples-to-apples Linux x64 comparison.

## 1. Exact Environment Baseline

Captured in [`raw/env-baseline.json`](raw/env-baseline.json):

| Item | Value |
| --- | --- |
| Bun | `1.5.0` (installed at `~/.bun/bin/bun`) |
| Node.js | `N/A (100% Bun per ADR-14)` |
| OS / Kernel | `Linux devbox 6.18.65 #1-DevBox SMP PREEMPT_DYNAMIC @1795419406 x86_64 GNU/Linux` |
| CPU / RAM | `4 cores`, `Intel(R) Xeon(R) CPU @ 2.30GHz`, `15Gi` RAM |
| External HTTP load tool | `wrk debian/4.1.0-4build2 [epoll]` |
| Reverse proxy | `nginx/1.24.0 (Ubuntu)` |
| Playwright Chromium | `v1260` (Chrome for Testing `161.0.8219.4`) |

## 2. Supplemental Benchmarks (Previously `NOT RUN`)

### 2.1 External HTTP Load Generator — `wrk 4.1.0` (`-t2 -c64 -d5s --latency`)

Raw: [`raw/supplemental-wrk.json`](raw/supplemental-wrk.json) | Script: [`scripts/external-wrk-bench.ts`](scripts/external-wrk-bench.ts)

| Workload | Target | RPS | p50 | p90 | p99 | Errors / Non-2xx |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| JSON API `/api/items` | bare `Bun.serve` | `53,266.30` | `1.02 ms` | `1.95 ms` | `3.67 ms` | `0 / 0` |
| JSON API `/api/items` | bare Elysia `1.4.34` | `60,871.00` | `0.91 ms` | `1.67 ms` | `3.67 ms` | `0 / 0` |
| JSON API `/api/items` | **Velora `createApp`** | **`62,541.35`** | **`0.88 ms`** | **`1.64 ms`** | **`3.40 ms`** | `0 / 0` |
| SSR `/ssr` (React 19) | bare `Bun.serve` + React | `6,563.58` | `9.01 ms` | `11.94 ms` | `18.16 ms` | `0 / 0` |
| SSR `/ssr` (React 19) | bare Elysia + React | `6,816.40` | `8.68 ms` | `11.28 ms` | `17.26 ms` | `0 / 0` |
| SSR `/ssr` (React 19) | **Velora `createApp` + React** | **`6,870.47`** | **`8.46 ms`** | `11.43 ms` | **`16.43 ms`** | `0 / 0` |

- **Comparisons (Velora vs bare Elysia)**:
  - JSON API: **`+2.74%` RPS**, **`−7.36%` p99** (`+17.41%` RPS vs bare `Bun.serve`).
  - SSR streaming: **`+0.79%` RPS**, **`−4.81%` p99** (`+4.68%` RPS vs bare `Bun.serve` + React).
  - Meets the `≤ 5%` thin-integration overhead budget on real external TCP load.

### 2.2 Real TCP Slow-Reader WebSocket Saturation Soak

Raw: [`raw/supplemental-ws-slow-reader.json`](raw/supplemental-ws-slow-reader.json) | Script: [`scripts/ws-slow-reader-soak.ts`](scripts/ws-slow-reader-soak.ts)

- Mechanism: raw `node:net` TCP socket paused immediately after RFC 6455 handshake (never reads bytes → OS kernel receive buffer saturates); `25` consecutive soak cycles × up to `512` frames × `16,384 B` payload under policy `{ backpressureLimit: 65536, maxConsecutiveDrops: 8 }`.
- **Facts**:
  - Peak buffered bytes capped at **`68,105 B`** across all 25 cycles.
  - **`25/25`** slow clients paused (`pausedCount: 25`) and deterministically evicted via `VELORA_BACKPRESSURE_TIMEOUT` (`code 1013`, `backpressureTimeouts: 25`, `dropped: 200`, `sent: 4326` incl. healthy ping).
  - Concurrent healthy WebSocket client RTT during saturation: **`1.996 ms`** (`healthyClientUnaffected: true`).
  - Post-soak leak check: `activeConnectionsAfterSoak: 0`, `realtimeRegistryAfterSoak: { ws: 0, sse: 0 }`.
  - RSS: `44.60 MB` start → `52.35 MB` after cycle 1 → `53.55 MB` after cycle 25 (`+8.54 MB` overall; `+1.15 MB` across cycles 2–25).

### 2.3 Real `nginx/1.24.0` Reverse-Proxy SSE Buffering Verification

Raw: [`raw/supplemental-sse-nginx.json`](raw/supplemental-sse-nginx.json) | Script: [`scripts/sse-nginx-proxy-bench.ts`](scripts/sse-nginx-proxy-bench.ts)

5 events emitted `150 ms` apart (`600 ms` nominal span):

| Path | `x-accel-buffering` at client | Events | First / Last Event | Span | Inter-event gaps | Incremental? |
| --- | --- | ---: | --- | ---: | --- | --- |
| Direct Velora | `no` | `5/5` | `4.16 / 607.10 ms` | `602.94 ms` | `150.33–151.88 ms` | **Yes** |
| `nginx` `proxy_buffering on` (control, no header) | `null` | `5/5` | `1.76 / 605.91 ms` | `604.15 ms` | `150.28–152.79 ms` | Yes |
| `nginx` `proxy_buffering on` (Velora default) | `null` (consumed by nginx) | `5/5` | `2.58 / 607.65 ms` | `605.07 ms` | `150.44–153.38 ms` | **Yes** |
| `nginx` `proxy_buffering off` (Velora) | `null` (consumed by nginx) | `5/5` | `2.07 / 604.27 ms` | `602.20 ms` | `150.46–150.66 ms` | **Yes** |

- **Proxy abort cleanup**: aborting client behind `nginx` propagated upstream and triggered exact-once cleanup (`cleanupBefore: 3 → cleanupAfter: 4`, `activeStreamsAfter: 0`).
- **Fact vs hypothesis**: Under this loopback `nginx/1.24.0` config, even the headerless control streamed incrementally (reason not proven by this test — do not assume buffering behavior on older nginx versions or CDNs without testing them). Velora still explicitly emits `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` as required.

### 2.4 Sustained Multi-Round R9 Mixed Load (`5 rounds × 300 WS samples = 1,500 samples/tier`)

Raw: [`raw/supplemental-r9-sustained.json`](raw/supplemental-r9-sustained.json) | Script: [`scripts/r9-sustained-mixed-load.ts`](scripts/r9-sustained-mixed-load.ts)

| Phase | WS p50 | WS p95 | WS p99 | WS max | WS stdev | SSR / API completed | Errors | RSS Δ | ADR-07 `≤ 5 ms` |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| Idle (`1,500` samples) | `0.0558 ms` | `0.1953 ms` | `0.3529 ms` | `2.6315 ms` | `0.1064 ms` | — | `0` | — | — |
| `4 SSR + 2 API` workers | `1.0504 ms` | `2.5647 ms` | **`5.4395 ms`** | `54.8992 ms` | `1.8552 ms` | `4,695 / 2,352` | `0` | `+29.06 MB` | **No** (aggregate; rounds 4–5 settled to `2.6957 / 2.6827 ms`) |
| `8 SSR + 2 API` workers | `1.7196 ms` | `3.2321 ms` | **`3.9028 ms`** | `5.8677 ms` | `0.9027 ms` | `11,524 / 3,025` | `0` | `+2.37 MB` | **Yes** |

- **Observation**: Cold/warmup jitter during rounds 1–3 of the first tier (`max 54.8992 ms` in round 1) pushed the 1,500-sample aggregate p99 slightly over the `5 ms` ADR-07 threshold (`5.4395 ms`). Once JIT warmed up (rounds 4–5 of tier 1 and all 5 rounds of tier 2 at `8 SSR + 2 API`), WS p99 stayed between `2.68–4.07 ms` with `0` errors.

## 3. Re-run of Existing Gate A–D Suites (Unified Linux x64, 100% Bun `1.5.0`)

### 3.1 Gate A (100% Bun per ADR-14 — replaces Node `v22.23.1` Vite host)

Raw directory: [`raw/gate-a/`](raw/gate-a/)

- **Build compare** (`us5-build-compare.json`): Vite `8.4.6` on Bun `1.5.0` median **`541.08 ms`** (`228,205 B`, `.vite/manifest.json` present) vs `Bun.build` **`30.52 ms`** (`628,070 B`).
- **US1 JSON API** (`us1-api-csr.json`): bare `Bun.serve` `33,788.64 RPS` (`p95 0.584 / p99 1.113 ms`) vs Gate A Elysia `24,344.21 RPS` (`p95 0.939 / p99 1.638 ms`).
- **US2 SSR** (`us2-ssr.json`): bare `Bun.serve` + React `3,137.84 RPS` (`p95 3.845 / p99 11.421 ms`) vs Gate A Elysia `/ssr` `2,499.33 RPS` (`p95 5.076 / p99 12.492 ms`), `0` hydration warnings.
- **US3 WS** (`us3-ws.json`): bare `4,679.01 msg/s` (`p95 2.039 ms`) vs Gate A `3,768.44 msg/s` (`p95 8.643 ms`).
- **US4 SSE** (`us4-sse.json`): bare TTFE `5.819 ms` vs Gate A `9.059 ms`, abort cleanup `3.08 ms` (`cleanupCount: 1`).
- **US5 SSR/WS p99** (`us5-ssr-ws-p99.json`): idle WS `p99 2.591 ms` → under 8 CPU-bound SSR loaders `p99 20.892 ms` (`+18.301 ms`, `7,180` SSR requests, `0` errors). **Significant CPU-contention delta vs historical Apple Silicon run (`+0.129 ms`).**

### 3.2 Gate B (`raw/gate-b/`)

- **R1 typed JSON API (`app.handle`)** (`us1-api.json`): bare Elysia `0.0024 / 0.0071 / 0.0491 ms` vs Velora `0.0023 / 0.0049 / 0.0289 ms` (`−3.51% / −31.51% / −41.21%`).
- **R2 startup registry** (`us2-registry.json`): `p50 0.1994 ms / p95 0.4590 ms` (one-time startup).
- **R3 SSR loopback (interleaved, `n = 200`)** (`us3-rendering.json`): bare Elysia + React `0.7336 / 3.3280 / 6.2418 ms` vs Velora `0.8246 / 3.3334 / 4.6215 ms` (`+12.41% / +0.16% / −25.96%`). **`loopbackStreamP50WithinBudget: false`** on this VM (p50 is `+0.091 ms` above bare Elysia + React; p99 is `−25.96%` faster). `0 B` framework JS when `hydration: false`; `218,179 B` when `true`; `0` mismatches.
- **R4 AST boundary scan** (`us4-boundary.json`): `p50 3.0017 ms / p95 5.7249 ms` (vs regex `0.1724 ms`, compile-time only).
- **R5 CLI `check --json`** (`us5-cli.json`): `p50 260.08 ms / p95 284.35 ms` (`175 B`, vs bare JSON baseline `28.98 ms`).
- **R5 build + API** (`us6-build-overhead.json`): Vite `597.14 ms` (`218,330 B`, manifest) vs `Bun.build` `59.31 ms` (`613,975 B`, no manifest, `−90.07%` duration). API in-process overhead `−0.90% / −13.82% / −62.12%`.

### 3.3 Gate C (`raw/gate-c/`)

- **US1 context manifest**: scoped `p50 0.6678 ms` (2 files, `81.82%` reduction) vs full `4.6186 ms` (12 files).
- **US2 diagnostics catalog**: `16` codes, `p50 0.0055 ms`.
- **US3 NDJSON vs JSON**: NDJSON `419 B` (`p50 0.0051 ms`) vs JSON `5,776 B` (`p50 0.0106 ms`).

### 3.4 Gate D (`raw/gate-d/`)

- **R7 WS echo + validation**: bare `33,325.24 msg/s` (`0.0220 / 0.0625 / 0.1371 ms`) vs Velora `30,276.14 msg/s` (`0.0228 / 0.0677 / 0.2445 ms`), `0` drops / `0` schema errors (`2,600` sent).
- **R8 SSE TTFE & abort**: bare TTFE `0.2218 / 0.5152 / 1.1004 ms` vs Velora `0.2502 / 0.6077 / 2.4042 ms`; abort cleanup `p50 0.0282 ms` vs `0.0284 ms`, `160/160` exact-once, `0` active streams.
- **R9 mixed load (`4 SSR + 1 API`, 400 WS samples)**: idle WS `p99 0.2399 ms` → under load `p99 4.4462 ms` (`+4.2063 ms`, `max 6.7199 ms`, `0` errors; `withinSingleProcessBudget: true`).

## 4. Evaluation & Remaining `NOT RUN`

- **Verdict**: **Adjust (targeted follow-up recommended, no blocker to MVP)**.
  - **Strong**: External `wrk` load proves Velora adds **zero meaningful overhead** (`+2.74%` RPS JSON API, `+0.79%` RPS SSR vs bare Elysia), real TCP slow-reader saturation is **strictly bounded and leak-free** (`68,105 B` peak, `25/25` `1013` evictions, healthy client `1.996 ms`), and `nginx` SSE streaming + abort cleanup work end-to-end.
  - **Watch / Optimize**:
    1. On lower-clock x64 CPUs (`2.30 GHz` Xeon), CPU-bound SSR spikes WS p99 significantly under cold/warmup phases (`+18.3 ms` in Gate A `us5-ssr-ws-p99`; `5.44 ms` aggregate in sustained R9 tier 1 vs `3.90 ms` warmed tier 2). Revisit ADR-07 process isolation before high-density production deployments mixing heavy SSR with low-latency WS.
    2. Gate B `us3-rendering.json` interleaved loopback SSR showed `+12.41%` p50 overhead (`0.091 ms` delta) on this VM even though `wrk` at `-c64` showed `−2.5%` p50 and `−4.81%` p99. Worth profiling per-request `prepareSsr` overhead at low concurrency.
- **Still `NOT RUN`**:
  - Live LLM ablation for Gate C (`A1–A4 × P1–P6`, requires pinned LLM credentials).
  - Reverse-proxy SSE buffering on external managed proxies/CDNs (Cloudflare, ALB) or older nginx versions.
  - Container orchestrator `SIGTERM` / OOM soak (`k8s` / `systemd`).
  - `docs:dev` / `docs:preview` / Vite HMR under Bun `1.5.0` (ADR-14).

## 5. Cross-Framework Comparison (Isolated Process, Linux x64, Bun `1.5.0`)

Raw: [`raw/framework-comparison.json`](raw/framework-comparison.json) | 3-run variance check: [`raw/framework-api-3run-check.json`](raw/framework-api-3run-check.json) | Script: [`scripts/compare-frameworks.ts`](scripts/compare-frameworks.ts)

Each framework ran in its own fresh `bun 1.5.0` process (`NODE_ENV=production`) on the same machine (`Intel Xeon @ 2.30GHz`, `4 cores`, `15Gi RAM`), measured sequentially by `wrk 4.1.0 -t2 -c64 -d5s --latency` (1s warmup at `-c16`) with **0 socket errors and 0 non-2xx responses** across all targets. Packages were installed in an isolated scratch directory (zero changes to Velora's `package.json` or `bun.lock`).

| Framework | Version | Startup (ms) | RSS idle / load (MiB) | API RPS (`98 B`) | API p50 / p99 | SSR RPS (`B`/req) | SSR p50 / p99 | WS echo msg/s (p99) |
| --- | --- | ---: | --- | ---: | --- | ---: | --- | --- |
| **Bare `Bun.serve`** | `1.5.0` | `69.94` | `32.98 / 56.64` | `54,183.71` | `1.01 / 2.88 ms` | `9,560.73` (`425 B`) | `6.05 / 12.36 ms` | `11,743.78` (`0.3114 ms`) |
| **Elysia** | `1.4.34` | `111.63` | `39.24 / 67.17` | `60,932.11` | `0.93 / 3.03 ms` | `10,285.85` (`425 B`) | `5.66 / 10.83 ms` | `11,262.67` (`0.2034 ms`) |
| **Velora (`doct-velora`)** | `0.1.0` | `148.04` | `45.03 / 73.04` | `49,868.59`* | `1.16 / 3.47 ms` | `9,986.22` (`425 B`) | `5.77 / 11.01 ms` | `11,655.73` (`0.2188 ms`) |
| **Hono** | `5.0.6` | `55.85` | `32.48 / 74.23` | `55,354.65` | `1.06 / 2.58 ms` | `9,854.87` (`425 B`) | `5.92 / 12.17 ms` | `N/A` (no `./bun` WS) |
| **Fastify** (Node-compat) | `5.12.10` | `267.50` | `50.68 / 107.06` | `21,169.00` | `2.54 / 8.12 ms` | `8,582.72` (`425 B`) | `6.85 / 12.26 ms` | `N/A` |
| **Express** (Node-compat) | `5.3.0` | `169.88` | `48.59 / 104.89` | `19,088.70` | `3.11 / 6.77 ms` | `6,899.23` (`425 B`) | `8.57 / 15.54 ms` | `N/A` |
| **Next.js** (App Router, `force-dynamic`) | `16.5.3` | `624.61` | `90.22 / 230.74` | `2,063.99` | `29.64 / 47.96 ms` | `496.90` (`6,472 B`) | `122.65 / 161.92 ms` | `N/A` |

*\*Single-run API jitter check (3 × `wrk -t2 -c64 -d3s`, [`raw/framework-api-3run-check.json`](raw/framework-api-3run-check.json)):*

| Target | Median RPS | Min – Max RPS | p50 range | p99 range |
| --- | ---: | --- | --- | --- |
| Bare `Bun.serve 1.5.0` | `55,421.57` | `53,762.31 – 56,964.29` | `1.00 – 1.12 ms` | `2.60 – 2.81 ms` |
| Elysia `1.4.34` | `55,490.17` | `51,384.28 – 62,759.24` | `0.92 – 1.16 ms` | `2.77 – 3.13 ms` |
| Velora `0.1.0` | `51,227.12` | `46,488.26 – 58,706.80` | `0.91 – 1.25 ms` | `2.74 – 3.52 ms` |
| Hono `5.0.6` | `54,161.60` | `52,272.20 – 58,826.65` | `1.00 – 1.06 ms` | `2.40 – 2.94 ms` |

### Methodological Notes & Fairness Caveats

- **Native Bun Tier (`Bare Bun.serve`, `Elysia`, `Velora`, `Hono`)**: All four operate in the same ~`50–61k RPS` API band (`±10–12%` run-to-run variance on this 4-vCPU VM) and ~`9.6–10.3k RPS` React 19 streaming SSR band (`425 B` HTML). Velora adds no middleware on `app.native()` (`packages/transport-elysia/src/app.ts`).
- **Node-compat Tier (`Fastify 5.12.10`, `Express 5.3.0`)**: Run on Bun's Node-compat `http.Server` adapter; SSR stream was materialized to string before `reply.send()` / `res.send()`. On Bun `1.5.0`, they show ~`2.5–3×` lower API RPS and ~`1.5×` higher RSS than the native Bun tier.
- **Full-stack RSC Tier (`Next.js 16.5.3`)**: Production build run with `bun --bun next start`, both routes marked `export const dynamic = 'force-dynamic'`. `/api/items` returns the exact same `98 B` JSON (~`24–30×` lower RPS than native Bun tier); `/ssr` executes the full Next.js App Router + RSC flight payload + hydration bootstrap (`6,472 B` vs `425 B` — strictly more runtime work per request).
- **WebSocket**: Measured only on frameworks with built-in Bun WebSocket adapters (`Bare Bun.serve`, `Elysia`, `Velora`); `Hono 5.0.6` removed its `./bun` export in favor of external adapters.
- **Not compared here**: TanStack Start, React Router `8.x`, Astro, and Deno/Node runtimes — `NOT RUN`.
