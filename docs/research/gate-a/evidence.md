# Gate A — Evidence & Exit Report

**Status**: **PASS — Ready for Gate B planning** (Constitution `v1.1.1`, ADR-11, ADR-12; T001–T060 complete; re-verified on Bun `1.5.0`).
**Date**: 2026-12-29 (Asia/Saigon) | **Spec**: [spec.md](../../../specs/001-gate-a-feasibility-spike/spec.md) | **Plan**: [plan.md](../../../specs/001-gate-a-feasibility-spike/plan.md) | **Tasks**: [tasks.md](../../../specs/001-gate-a-feasibility-spike/tasks.md)
**Official distribution identity**: `doct-velora` (ADR-10 Accepted); Gate A publishes nothing and uses neutral private internal artifacts (`gate-a-spike`).

---

## 1. Exact Environment & Pinned Versions (Facts)

| Item | Value | Verification |
| --- | --- | --- |
| Bun | `1.5.0` (`bun-v1.5.0`, upgraded from `1.4.5` via `bun upgrade`, exit 0) | `bun --version` |
| Node (Vite CLI / builds) | `v22.23.1` | `node --version` |
| OS / Arch | `Darwin DoCT-MAC 27.2.0 Darwin Kernel Version 27.2.0: Wed Oct 14 23:47:07 PDT 2026; root:xnu-13432.41.4~25/RELEASE_ARM64_T8132 arm64` | `uname -a` |
| Playwright Chromium | `v1260` (Chrome for Testing 161.0.8219.4) | `bunx playwright install chromium` (exit 0) |
| Absent global tools | `oha`, `autocannon`, `k6`, global `playwright`, global `tsc` | `command -v` → ABSENT |

Pinned npm versions and licenses (`bun install --frozen-lockfile`, 48 packages, `spikes/gate-a/bun.lock`):

| Package | Version | License |
| --- | --- | --- |
| elysia | 1.4.34 | MIT |
| @elysiajs/eden | 1.4.9 | MIT |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| vite | 8.4.6 | MIT |
| @vitejs/plugin-react | 6.4.0 (peer `vite: ^8.0.0`) | MIT |
| typescript | 5.9.3 | Apache-2.0 |
| @types/react | 19.3.4 | MIT |
| @types/react-dom | 19.3.0 | MIT |
| @types/bun | 1.5.0 | MIT |
| playwright | 1.66.1 | Apache-2.0 |

All direct dependencies are MIT-compatible (Constitution Additional Constraints). Vite is always invoked via `node ./node_modules/vite/bin/vite.js build`, **never** `bun --bun vite` (ADR-02).

## 2. Canonical Verification Commands & Exit Codes

End-to-end pipeline on **Bun `1.5.0`**: `bash spikes/gate-a/scripts/run-all.sh` → **exit 0** (all 15 steps; full raw log captured). **Supersession notice**: the earlier Gate A verification run on Bun `1.4.5` is **superseded** by this Bun `1.5.0` run per ADR-12; all benchmark numbers below and in `docs/research/gate-a/raw/*.json` are from `1.5.0` exclusively (prior `1.4.5` numbers remain only in git history). Individual steps (all workdir `spikes/gate-a/`):

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 01 | `bun install --frozen-lockfile` | 0 | exact pinned versions above |
| 02 | `bun run typecheck` (`tsc --noEmit`) | 0 | clean, strict TS |
| 03 | `bun run build:vite` | 0 | Vite `8.4.6` on Node `v22.23.1`; 20 modules; `.vite/manifest.json` |
| 04 | `bun run build:bun` | 0 | 3 outputs → `dist/bun-client/` |
| 05 | `bun test tests/` | 0 | **23 pass, 0 fail, 0 skipped**, 158 expect() calls across 5 suites |
| 06 | `bun run test:e2e` | 0 | **3/3 PASS** (0 console/page errors, 0 hydration mismatch warnings, 0 duplicate fetches, SEO with JS disabled, interactive control without reload) |
| 07 | `bun run check:boundary <live /ssr HTML> <live /ssr?fail=500 HTML>` | 0 | **6 files scanned, 0 leaks** (`VELORA_SERVER_SECRET`, server-only imports/env, stack traces) |
| 08 | `bun run bench/build-compare.ts` | 0 | `docs/research/gate-a/raw/us5-build-compare.json` |
| 09 | `bun run bench/us1-api-csr.ts` | 0 | `docs/research/gate-a/raw/us1-api-csr.json` |
| 10 | `bun run bench/us2-ssr.ts` | 0 | `docs/research/gate-a/raw/us2-ssr.json` |
| 11 | `bun run bench/us3-ws.ts` | 0 | `docs/research/gate-a/raw/us3-ws.json` |
| 12 | `bun run bench/us4-sse.ts` | 0 | `docs/research/gate-a/raw/us4-sse.json` |
| 13 | `bun run bench/mixed-load.ts` | 0 | `docs/research/gate-a/raw/us5-mixed-load.json` |
| 14 | `bun run bench/ssr-ws-p99.ts` | 0 | `docs/research/gate-a/raw/us5-ssr-ws-p99.json` |
| 15 | `bun run bench/emit-results.ts` | 0 | `docs/research/gate-a/raw/us5-build-routing-mixed.json` |

Prior governance commit: `488a81b docs: adopt ADR-11 & constitution v1.1.0 (4-pillar completeness) and add Gate A plan & tasks` (verified via `git log -n 2 --oneline`, exit 0). Follow-up governance: ADR-12 amends Constitution `v1.1.0` → `v1.1.1` for Bun `1.5.0`; ADR-10 confirms GitHub repo `https://github.com/OneTwoTen/doct-velora`.

## 3. Cross-Feature 4-Pillar ADR-11 Completeness Matrix

| Feature | (1) Documentation | (2) Tests | (3) Benchmarks + Raw Capture | (4) Evaluation & Verdict |
| --- | --- | --- | --- | --- |
| **US1** JSON API & CSR | [us1-api-csr.md](features/us1-api-csr.md) | `tests/api.test.ts` (6), `tests/e2e.spec.ts` | [us1-api-csr.json](raw/us1-api-csr.json): bare `Bun.serve` 117,082.31 RPS / p95 0.159 ms vs Elysia `/api/items` 153,427.67 RPS / p95 0.100 ms; CSR entry 8,676 B | [us1-api-csr.md#evaluation](features/us1-api-csr.md) — **Pass** |
| **US2** React 19 SSR & Hydration | [us2-ssr.md](features/us2-ssr.md) | `tests/ssr.test.ts` (4), `tests/e2e.spec.ts` | [us2-ssr.json](raw/us2-ssr.json): bare `Bun.serve`+React 27,451.24 RPS / p95 0.375 ms vs Elysia `/ssr` 22,248.13 RPS / p95 0.490 ms; hydrate chunk 831 B; 0 hydration warnings, 0 duplicate fetches | [us2-ssr.md#evaluation](features/us2-ssr.md) — **Pass** |
| **US3** WS Echo/Broadcast/Backpressure | [us3-ws.md](features/us3-ws.md) | `tests/realtime.test.ts` US3 (4) | [us3-ws.json](raw/us3-ws.json): bare WS 18,265.90 msg/s / p95 1.148 ms vs Gate A 15,091.53 msg/s / p95 2.874 ms; slow-consumer burst dropped 11, backpressured 18, 0 uncaught exceptions | [us3-ws.md#evaluation](features/us3-ws.md) — **Pass** |
| **US4** SSE & Abort Cancellation | [us4-sse.md](features/us4-sse.md) | `tests/realtime.test.ts` US4 (3) | [us4-sse.json](raw/us4-sse.json): bare SSE TTFE 1.235 ms vs Gate A 5.488 ms, ~86 ev/s; abort cleanup 3.030 ms, `cleanupCount = 1` (exactly once) | [us4-sse.md#evaluation](features/us4-sse.md) — **Pass** |
| **US5** Build/Routing/Shutdown/Mixed | [us5-build-routing-mixed.md](features/us5-build-routing-mixed.md) | `tests/routing-shutdown.test.ts` (6), `tsc --noEmit`, boundary check | [us5-build-compare.json](raw/us5-build-compare.json), [us5-mixed-load.json](raw/us5-mixed-load.json), [us5-ssr-ws-p99.json](raw/us5-ssr-ws-p99.json), consolidated [us5-build-routing-mixed.json](raw/us5-build-routing-mixed.json) | [us5-build-routing-mixed.md#evaluation](features/us5-build-routing-mixed.md) — **Pass** |

All 5 feature items have all 4 pillars (Documentation + Tests + Benchmarks + Evaluation), zero skipped/disabled tests, zero fabricated numbers (see [raw/*.json](raw/)).

## 4. Consolidated ADR Findings

- **ADR-02 (Vite `8.4.6` vs `Bun.build` + `.env` pitfall)**: `Bun.build` median 7.24 ms vs Vite 120.64 ms (16.661× faster) but emits 628,070 B vs 228,205 B and **no `.vite/manifest.json`**. `/csr` and `/ssr` resolve hashed assets through Vite's manifest and Vite Environment API. `.env` experiment: Bun preload exposed `gate-a-sentinel-do-not-expose`, Vite `loadEnv('production', cwd, 'VITE_')` returned `{"hasSecret": false, "keys": []}` — two independent loaders, single `.env` source mandatory. **Decision input: keep Vite 8.4.6 provisional**; reversal requires a new ADR.
- **ADR-03 (Thin static mapping vs TanStack Router / React Router)**: `client/router.ts` (~60 lines, 0 dependencies) maps paths/params statically; Elysia owns HTTP dispatch. Type-level assertions prove Eden `treaty<App>` does not degrade to `any`. TanStack Router `1.172.1` + Start `1.170.3` and React Router `8.5.5` PoCs: **NOT RUN** (no measured superiority claim). **Decision input: thin static PoC adequate for Gate A**; richer routing deferred to Gate B.
- **ADR-04 (SSR status lock-in, errors, hydration, CSP/XSS)**: Pre-flight `instance.handle(Request)` locks 4xx/5xx before `renderToReadableStream` begins (`?item=missing` → 404, `?fail=500` → 500); per-response CSP nonce verified distinct across responses; `<` → `\u003c` JSON escaping and React HTML escaping neutralize `</script>` breakout; post-stream `SsrErrorBoundary` emits no stack/env values; E2E reports **0 hydration mismatch warnings**, **0 duplicate `/api/items` fetches**, working interactive control without reload.
- **ADR-07 (WS backpressure + local-only + mixed-load p99)**: Declared local-only policy (`maxPayloadLength = 65536`, `backpressureLimit = 65536`, `closeOnBackpressureLimit = false`, drop on `getBufferedAmount() > limit` or `send() <= 0`, `close(1013)` after 8 consecutive drops, `drain` resets). Slow-consumer burst: 0 uncaught exceptions, bounded queue/memory. Mixed-load (Bun native harness, Bun `1.5.0`): HTTP 68,164.75 req/s p99 0.257 ms, SSR 21,987.00 req/s p99 0.497 ms, WS p99 2.081 ms, SSE inter-event p99 10.195 ms, 0 errors across all workloads. WS p99 under CPU-bound SSR load: 0.359 → 0.488 ms (**+0.129 ms**) with 95,959 SSR requests / 0 errors — unified single process holds for local-only Gate A; isolation revisited in Gate D.

## 5. Explicit `NOT RUN` Inventory

| Item | Reason |
| --- | --- |
| `oha`, `autocannon`, `k6` | Absent on host (`command -v`); Bun native harness used instead |
| TanStack Router `1.172.1` + Start `1.170.3` PoC | Not executed; comparison in ADR-03 is hypothesis, not measured |
| React Router `8.5.5` PoC | Not executed; comparison in ADR-03 is hypothesis, not measured |
| Multi-node distributed broker / clustering | Out of Gate A scope (local single-process only by spec) |
| Unbounded WS queue baseline | Unsafe by design; declared bounded policy used |
| Unbounded no-abort SSE producer | Unsafe by design; abort-cleanup benchmark used |
| Reverse-proxy SSE buffering | Direct loopback only; no proxy in spike |
| Pre-spike framework build/mixed-load baseline | `N/A` — Gate A is the first baseline; no optimization before measurement |

## 6. Constitution v1.1.0 (Principles I–VIII) Gate A Exit Checklist

| Principle | Requirement | Evidence | Status |
| --- | --- | --- | --- |
| **I. Backend-First & Thin Boundary** | Elysia defines contracts; thin typed boundary; native escape hatch | `server/app.ts` exports `App = ReturnType<typeof createApp>`; `treaty<App>` inference; `ws.raw` / `Bun.serve` escape hatch | **PASS** |
| **II. Realtime-Native** | WS/SSE first-class; local semantics; lifecycle/backpressure/cancellation | `server/realtime/{ws,sse}.ts`; declared policy in §4; `tests/realtime.test.ts` 7/7 | **PASS** |
| **III. AI-First Developer Experience** | No mandatory LLM runtime; deterministic machine-readable outputs; `AGENTS.md` entry point | No CLI (spec FR-013); deterministic JSON API + structured 404; `AGENTS.md` respected | **PASS** |
| **IV. Evidence-First & Measure Before Optimizing** | Exact versions, HW/OS, commands, raw results; `NOT RUN` labels; facts vs hypotheses | §1, §2, §3, §5; all `raw/*.json`; no fabricated numbers | **PASS** |
| **V. Compile-Time-First & Minimal Overhead** | Static route table, build/startup boundary checks, lean hot paths | `server/routes.ts`, `client/router.ts` static assembly, `scripts/check-boundary.ts`, `tsc --noEmit` | **PASS** |
| **VI. Security, Isolation & Test-First (NON-NEGOTIABLE)** | Mechanically verifiable boundary; no secret leaks; isolated fixtures; no disabled tests | `check:boundary` 0 leaks on 6 files; per-instance `createItemsService()`; 23/23 tests, 0 skips; TDD verified before each phase | **PASS** |
| **VII. Spec-Driven Development via Spec Kit** | Constitution → Specify → Plan → Tasks → Implement → Verify | Commit `488a81b`; ADR-12 / Constitution `v1.1.1`; `spec.md`, `plan.md`, `tasks.md` (60/60 `[x]`); this report | **PASS** |
| **VIII. Per-Feature Completeness (NON-NEGOTIABLE, ADR-11)** | All 4 pillars for every US1–US5 item; verdict before Done | §3 matrix; 5 feature docs with `## Evaluation` and explicit **Pass** verdicts; re-verified on Bun `1.5.0` | **PASS** |
| **AGENTS.md Guardrail: NO `packages/`** | `packages/` is Gate B+ | `packages/` ABSENT; no CLI or framework packages created | **PASS** |
| **SC-001–SC-008** | All acceptance criteria verified & recorded | §2–§4; 23/23 bun test, 3/3 E2E, shutdown exit `0` in 45.70 ms (<10 s), 4-pillar matrix complete | **PASS** |

## 7. Facts vs Hypotheses & Final Verdict

- **Facts**: exact versions (Bun `1.5.0`), licenses, host info, commands, exit codes, raw benchmark metrics (all from Bun `1.5.0`; `1.4.5` run superseded), test counts, 0-leak boundary scans, `NOT RUN` inventory above.
- **Hypotheses (unmeasured)**: TanStack/React Router superiority, production multi-node isolation thresholds, reverse-proxy SSE behavior, external load-generator results — all explicitly labeled and deferred to Gate B/D.

**Final Gate A Verdict: PASS — Ready for Gate B planning.**
