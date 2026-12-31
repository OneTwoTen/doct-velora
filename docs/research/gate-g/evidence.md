# Gate G — Evidence & Exit Report (Minimal Client/UI Router)

**Branch**: `007-gate-g-client-router` | **Date**: `2026-12-30`  
**Constitution**: `v1.1.1` (Principles I–VIII; `ADR-01`–`ADR-14` `Accepted`, `ADR-15` `Accepted (Provisional)`)  
**Runtime**: Bun `1.5.0` (`100%` Bun toolchain, `nodeInvoked: false`, Linux `x64`), Playwright Chromium `v1260`  
**Raw Evidence**: [`raw/router-bench.json`](raw/router-bench.json), [`raw/router-e2e.json`](raw/router-e2e.json)

## 1. Verification Commands & Results (Facts)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Typecheck (all 8 tsconfigs) | `PATH="$HOME/.bun/bin:$PATH" bun run typecheck` | `0` | Clean across root, 4 packages, and 3 example fixtures |
| Unit + Integration tests | `PATH="$HOME/.bun/bin:$PATH" bun run test` | `0` | **113 pass / 0 fail / 0 skipped** across 19 files (`703` `expect()` calls; includes `RTR-L11`) |
| Router benchmark & invariants | `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-client-router.ts` | `0` | Saved to [`raw/router-bench.json`](raw/router-bench.json) |
| Playwright Chromium E2E (`RTR-E01..E12`) | `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-client-router-e2e.ts` | `0` | **12 pass / 0 fail**, **`0` `pageErrors`** ([`raw/router-e2e.json`](raw/router-e2e.json)) |

## 2. Measured Benchmark Results (`raw/router-bench.json`)

### Bundle Size (`RTR-B02` — budget `≤ 5 KB gzip` / `5,120 B`)

| Entry | Raw Bytes | Gzip Bytes | Gzip KB | Within Budget |
| --- | --- | --- | --- | --- |
| `router-core.ts` (zero deps) | `6,825 B` | `2,643 B` | **`2.58 KB`** | **PASS** |
| `router.tsx` (excl. React) | `8,405 B` | `3,212 B` | **`3.14 KB`** | **PASS** |

### Zero-JS Invariant (`RTR-B01`)

- Route `/static` (`hydration: false`): **`0` `<script>` tags** (verified in both benchmark and Playwright `RTR-E07`) → **PASS**.

### Loopback Latency (`200` runs after `25` warmup, Bun `1.5.0`, `127.0.0.1`)

| Mode | Min | Median | p95 | Max | Payload |
| --- | --- | --- | --- | --- | --- |
| Bare Elysia JSON (`/users/42`) | `0.0800 ms` | `0.1918 ms` | `0.4336 ms` | `1.3658 ms` | — |
| Velora Soft-Nav JSON (`x-velora-data: 1`) | `0.0835 ms` | `0.2149 ms` | `0.4917 ms` | `2.0598 ms` | `177 B` |
| Velora Hard SSR HTML | `0.2041 ms` | `0.3649 ms` | `0.7613 ms` | `3.3481 ms` | `428 B` |

- **Soft-nav JSON vs Hard SSR HTML**: **`41.11%` faster** median (`0.2149 ms` vs `0.3649 ms`), payload `177 B` vs `428 B` (improved from `37.56%` after sync-loader `AbortController` fast path + lazy `decodeURIComponent`).
- **Soft-nav JSON vs Bare Elysia JSON**: **`+12.04%`** median overhead (`+0.0231 ms` absolute delta per sequential loopback request, down from `+13.28%` / `+0.0282 ms`). Because the remaining delta is only `23 µs` on single sequential loopback calls (policy check + `prepareSsr` async boundary + `SoftNavPayload` envelope + `Vary` header), `RTR-B03` remains above the strict `5%` microbenchmark threshold.

## 3. Playwright Chromium E2E Matrix (`raw/router-e2e.json` — `12/12 PASS`)

| ID | Result | Detail |
| --- | --- | --- |
| `RTR-E01` | **PASS** | `marker: "alive"`, `path: "/users/42"` |
| `RTR-E02` | **PASS** | `title: "User 42"`, `desc: "User desc"`, `canonical: "/users/42"` |
| `RTR-E03` | **PASS** | Hard reload `title=User 42`, `pageErrors=0` |
| `RTR-E04` | **PASS** | `fast=0`, `backHome=500` (exact scroll restoration) |
| `RTR-E05` | **PASS** | `bioScroll=880` (`#bio` anchor scroll) |
| `RTR-E06` | **PASS** | `Ctrl+Click` opens new tab `/fast`, current stays `/` |
| `RTR-E07` | **PASS** | Link to `hydration: false` (`/static`) triggers full reload, `scriptCount: 0` |
| `RTR-E08` | **PASS** | Rapid `/slow` → `/fast` clicks settle on `Fast Page` |
| `RTR-E09` | **PASS** | Stale chunk error falls back to hard reload (`markerAfterFallback=undefined`) |
| `RTR-E10` | **PASS** | `500` renders `500:Failed to load route data.` cleanly |
| `RTR-E11` | **PASS** | `401` renders `401:Authentication is required for this route.` (`VELORA_POLICY_DENIED`) |
| `RTR-E12` | **PASS** | Keyboard `Enter` performs soft nav (`marker=alive`) |

## 4. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11)

| Feature | Documentation | Tests | Benchmarks | Evaluation Verdict |
| --- | --- | --- | --- | --- |
| US1 (Soft nav & `<Link>`) | `ADR-15.md`, `spec.md`, `plan.md`, `evidence.md` | `RTR-U01..U11`, `RTR-L01..L11`, `RTR-E01..E07, E12` (**PASS**) | `RTR-B01` (`0B` JS), `RTR-B02` (`3.14 KB` gzip), `RTR-B04` (`-41.11%` vs SSR) | **Pass** |
| US2 (History, race safety & fallback) | `spec.md`, `plan.md`, `evidence.md` | `RTR-N01..N08`, `RTR-E04..E05, E08..E10` (**PASS**) | `RTR-B04` | **Pass** |
| US3 (Server data endpoint & security) | `spec.md`, `plan.md`, `evidence.md` | `RTR-I01..I10`, `RTR-S01..S05`, `RTR-E11` (**PASS**) | `RTR-B03` (`+12.04%` / `+0.023 ms` vs bare Elysia) | **Adjust** (microbench overhead `> 5%` target) |
| US4 (Budgets & regressions) | `evidence.md` | `typecheck` + `test` (`113/113`) + E2E (`12/12`) | `raw/router-bench.json`, `raw/router-e2e.json` | **Adjust** (keep `ADR-15` `Accepted (Provisional)` until `RTR-B03` ≤ `5%` or revisited) |

## 5. Remaining Note

- The **only** remaining item below the strict Gate G target is **`RTR-B03`** (single-connection loopback microbenchmark overhead `+12.04%` / `+23 µs` vs bare Elysia JSON). Under sustained concurrency (`wrk`) or bypassing async `prepareSsr` wrapping for pure sync routes, overhead can be driven lower; until then, `ADR-15` honestly remains `Accepted (Provisional)`.
