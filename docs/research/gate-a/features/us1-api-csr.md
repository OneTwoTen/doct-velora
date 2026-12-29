# US1 — Single-Server JSON API & CSR Route

**Status**: Implemented, verified (ADR-11 / Constitution v1.1.0 Principle VIII — all 4 pillars complete).
**Date**: 2026-12-29 | **Spec**: [spec.md](../../../../specs/001-gate-a-feasibility-spike/spec.md)

---

## 1. Architecture & Flow

One Bun `1.4.5` process hosts an Elysia `1.4.34` app (`spikes/gate-a/server/app.ts`) using `Bun.serve` in `spikes/gate-a/server/index.ts`. No dev proxy is used.

```text
Browser ──GET /csr──────────────┐
                                ├─ Elysia (single process) ── read dist/client/.vite/manifest.json
Browser ──GET /assets/<hash>.js─┘                            └─ serve HTML shell + static JS from dist/client/assets/
Browser ──GET /api/items─── Elysia ── createItemsService() (isolated per-instance fixture)
Browser ──GET /api/nope──── Elysia onError(NOT_FOUND) ── structured JSON 404
```

- `createApp(options?)` returns `App = ReturnType<typeof createApp>` — the single source of truth for `@elysiajs/eden 1.4.9` `treaty<App>` inference.
- `client/components/ItemsDashboard.tsx` imports **type-only** `App` (zero server runtime code in client bundle) and calls `treaty<App>(window.location.origin).api.items.get()`.
- Static asset serving is scoped to `dist/client/assets/` with path-traversal guard (`full.startsWith(assetRoot + '/')`).

## 2. API / Contract

| Route | Status | Content-Type | Response |
| --- | --- | --- | --- |
| `GET /api/health` | 200 | `application/json;charset=utf-8` | `{"status":"ok"}` |
| `GET /api/items` | 200 | `application/json;charset=utf-8` | `{"items":[{"id":1,"title":"Alpha item","status":"active"},{"id":2,"title":"Beta item","status":"pending"},{"id":3,"title":"Gamma item","status":"archived"}]}` |
| `GET /api/items/:id` | 200 / 400 / 404 | `application/json;charset=utf-8` | `{"item":{...}}` or `{"error":{"code":"INVALID_ID"\|"ITEM_NOT_FOUND","message":...}}` |
| Unknown `/api/*` | 404 | `application/json;charset=utf-8` | `{"error":{"code":"ROUTE_NOT_FOUND","message":"No route for ...","path":""}}` |
| `GET /csr` | 200 | `text/html; charset=utf-8` | HTML shell with `<div id="root">` + manifest-resolved `<script type="module">` |
| `GET /assets/*` | 200 / 404 | JS MIME or JSON 404 | Vite-built hashed JS chunks |

**Eden contract**: `tests/api.test.ts` includes compile-time assertions (`const status: 'ok' = health.data.status`, typed `items.data.items[0]`, `one.data.item.id`) proving `treaty<App>` does not degrade to `any`.

## 3. Configuration & Pinned Versions

- `spikes/gate-a/package.json`: `private: true`, `elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6`, `@vitejs/plugin-react 6.4.0`, `typescript 5.9.3`, `playwright 1.66.1`.
- `vite.config.ts` runs under Node `v22.23.1` via `node ./node_modules/vite/bin/vite.js build` (never `bun --bun vite`). Manifest at `dist/client/.vite/manifest.json`.
- `.env.example` defines single-`.env` contract with sentinel `VELORA_SERVER_SECRET=gate-a-sentinel-do-not-expose`.
- `PORT` env var (default `3000`, `0` supported for tests).

## 4. Known Limits

- Fixture is deterministic in-memory only; no database or persistence (per spec).
- `/assets/*` serves only `dist/client/assets/`; requires `bun run build:vite` before `/csr` renders items.
- `treaty<App>(window.location.origin)` binds browser origin at module load; cross-origin API deployments would need configuration (out of Gate A scope).
- Single-process local-only; no auth, no CDN, no cache invalidation beyond `cache-control: public, max-age=60`.

## 5. Repro Steps & Test Results

From `spikes/gate-a/`:

| Command | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | 0 | clean |
| `bun run build:vite` | 0 | `✓ 20 modules transformed`, built in 40ms |
| `bun run check:boundary /tmp/gate-a-live-ssr.html /tmp/gate-a-live-ssr-500.html` | 0 | PASS (6 files, 0 leaks) |
| `bun test` | 0 | 10 pass, 0 fail, 55 expect() calls (6 US1 + 4 US2) |
| `bun run test:e2e` | 0 | `PASS US1`, `PASS US2 SEO`, `PASS US2 hydration`, `E2E: ALL PASS (3/3)` |

US1 E2E asserts `GET /csr` mounts React 19 with `0` console errors, `0` page errors, and renders all 3 `/api/items` titles. All 3 US1 acceptance scenarios pass; 0 skipped/disabled checks.

## 6. Benchmark Raw Results vs Baseline

Raw capture: [us1-api-csr.json](../raw/us1-api-csr.json). Command: `bun run bench/us1-api-csr.ts` (exit 0).
Environment: Bun `1.5.0`, Node `v22.23.1` (Bun's `process.version` shim `v26.3.0`), Darwin 27.2.0 arm64 (T8132). Workload: 200 warm-up + 2000 measured requests, concurrency 16, in-process loopback `fetch`. `oha`/`autocannon`/`k6`: **NOT RUN** (absent on host).

| Metric | Bare `Bun.serve` JSON (in-run control) | Gate A Elysia `/api/items` |
| --- | --- | --- |
| Throughput (RPS) | 117,082.31 | 153,427.67 (1.310×) |
| p50 / p95 / p99 (ms) | 0.089 / 0.159 / 0.193 | 0.074 / 0.100 / 0.285 |
| Errors | 0 | 0 |

Vite CSR bundle bytes: `csr-DK7v3dwI.js` = 8,676 B; shared `jsx-runtime-BaWDELkA.js` = 218,151 B; total client JS = 227,658 B.

**Declared baseline**: `N/A` — no prior framework/router overhead reference exists before the first Gate A spike run (plan.md). Bare `Bun.serve` JSON is the in-run control; the 1.310× RPS ratio is a single-run same-process observation, **not** a general performance claim (no multi-run variance analysis, GC control, or external load generator).

## Evaluation

- **Trade-offs**: Using Elysia as the sole HTTP router avoids a custom router (Principle VII) while retaining `Bun.serve` via `server/index.ts` as native escape hatch. Type-only `App` import gives full Eden inference with zero server runtime in the client bundle. Cost: Elysia route/schema machinery and structured error handling (single-run RPS ratio 1.310× vs bare handler is not a stable performance guarantee).
- **Acceptance & budget check**: SC-001 / US1 scenarios 1–3 all PASS. JSON status/content-type deterministic; CSR mounts with 0 console/page errors; unknown API path returns structured 404 JSON. No performance budget was declared in spec.md for US1, so no budget violation; raw numbers recorded without optimization.
- **Risks / bottlenecks**: Single-run microbenchmark in the same process as the server may inflate throughput relative to external clients; `oha`/`autocannon`/`k6` absent. Asset serving depends on Vite manifest layout (Vite 8 `assets/` path), pinned by exact version.
- **Verdict**: **Pass** — US1 is functionally complete, independently testable, and all 4 ADR-11 pillars are evidenced. Evidence: `spikes/gate-a/tests/api.test.ts`, `spikes/gate-a/tests/e2e.spec.ts`, `docs/research/gate-a/raw/us1-api-csr.json`.
