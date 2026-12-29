# US2 — React 19 SSR Route with Data & Hydration

**Status**: Implemented, verified (ADR-11 / Constitution v1.1.0 Principle VIII — all 4 pillars complete).
**Date**: 2026-12-29 | **Spec**: [spec.md](../../../../specs/001-gate-a-feasibility-spike/spec.md)

---

## 1. Architecture & Flow (ADR-04 / Risk R4 Mitigation)

```text
GET /ssr?item=...&fail=500
  │
  ├─ 1. PRE-FLIGHT (before streaming): instance.handle(new Request('.../api/items'))
  │     ├─ failure / ?fail=500 → renderSsrDocument(status=500) → HTML error page, no stack/env
  │     ├─ ?item=missing → renderSsrDocument(status=404) → HTML Not Found, no stack/env
  │     └─ success → items[]
  │
  └─ 2. STREAM: renderToReadableStream(<SsrErrorBoundary><SsrPage items={...}/></SsrErrorBoundary>)
        ├─ head: <script type="application/json" id="__VELORA_DATA__">safeJsonForScript({items})</script>
        ├─ streamed React HTML (single occurrence of item data in JSON payload; React escapes text nodes)
        └─ tail: <script type="module" nonce="<per-response>" src="/assets/ssr-hydrate-<hash>.js">
```

- **Status lock-in**: HTTP status and `Content-Type: text/html` are decided before the first byte of the stream (ADR-04 R4). `/ssr?item=missing` returns 404, `/ssr?fail=500` returns 500.
- **CSP nonce**: `randomBytes(16).toString('base64')` generated per response; sent in `Content-Security-Policy` header (`script-src 'self' 'nonce-...'`) and on the module script tag. Verified different across two consecutive responses.
- **XSS escaping**: `safeJsonForScript()` escapes `<` → `\u003c` so `</script>` cannot break out of `__VELORA_DATA__`; React's own text escaping emits `&lt;/script&gt;` in the HTML text. Tested with `title: '</script><script>window.__PWNED__=1</script>'`.
- **Post-stream fallback**: `spikes/gate-a/server/ssr/error-boundary.tsx` (`SsrErrorBoundary`) and render try/catch emit a fixed message with no stack trace or env values.
- **Hydration**: `client/entry-ssr-hydrate.tsx` calls `hydrateRoot(rootEl, <SsrPage items={JSON.parse(__VELORA_DATA__)}/>)` — reads dehydrated payload once, performs **0** `/api/items` fetches. `SsrPage` has an interactive "Toggle filter" button that filters items to `status === 'active'` via local state with no full reload.

## 2. Contract / API

| Route / Query | Status | Content-Type | Behavior |
| --- | --- | --- | --- |
| `GET /ssr` | 200 | `text/html; charset=utf-8` | SEO-visible `<h1>Gate A SSR</h1>` + 3 items, embedded JSON once, CSP nonce |
| `GET /ssr?item=2` | 200 | `text/html; charset=utf-8` | Single selected item |
| `GET /ssr?item=missing` | 404 | `text/html; charset=utf-8` | Pre-flight `Not Found` page; no stack/env leak |
| `GET /ssr?fail=500` | 500 | `text/html; charset=utf-8` | Pre-flight `Internal Server Error` page; no stack/env leak |

Every response carries `content-security-policy` and `cache-control: no-store`.

## 3. Configuration & Pinned Versions

Bun `1.5.0`, React `19.3.1`, `react-dom 19.3.1`, Elysia `1.4.34`, Vite `8.4.6` (Node `v22.23.1`), `@types/react 19.3.4`, `playwright 1.66.1` + Chromium v1260 (Chrome for Testing 161.0.8219.4). `vite.config.ts` builds `client/entry-ssr-hydrate.tsx` into `dist/client/assets/ssr-hydrate-<hash>.js` (831 B). `server/ssr/render.tsx` is also declared as an SSR environment entry in `vite.config.ts`; for this spike `/ssr` renders in-process via `react-dom/server` against the Elysia app (no separate SSR server process).

## 4. Known Limits

- Local single-process SSR only; no distributed render cache or edge deployment.
- Pre-flight calls `instance.handle(new Request('http://localhost/api/items'))` in-process; a real remote upstream would require timeout handling (spec Edge Cases).
- Post-stream errors render a static fallback section inside the streamed HTML rather than changing status (HTTP status already sent); this is the documented ADR-04 post-stream fallback.
- CSP nonce is per-response; strict `script-src` requires the hydrate bundle to be served from `'self'`.

## 5. Repro Steps & Test Results

From `spikes/gate-a/`:

| Command | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | 0 | clean |
| `bun run build:vite` | 0 | built in 40ms; hydrate chunk 831 B |
| `bun test` | 0 | 10 pass, 0 fail (4 US2 SSR tests) |
| `bun run test:e2e` | 0 | SEO JS-disabled + 0 hydration warnings + 0 duplicate fetches + interactive control |
| `bun run check:boundary /tmp/gate-a-live-ssr.html /tmp/gate-a-live-ssr-500.html` | 0 | PASS (6 files, 0 leaks; sentinel `VELORA_SERVER_SECRET` absent) |

US2 E2E verifies: (1) SEO-visible HTML with `javaScriptEnabled: false`, (2) `0` hydration mismatch warnings, `0` console errors, `0` duplicate `/api/items` requests during hydration, (3) "Toggle filter" updates `[data-testid="ssr-filter-state"]` to `filtered` without full page reload (`__NO_RELOAD__` window marker preserved). All 3 US2 acceptance scenarios pass; 0 skipped/disabled checks.

## 6. Benchmark Raw Results vs Baseline

Raw capture: [us2-ssr.json](../raw/us2-ssr.json). Command: `bun run bench/us2-ssr.ts` (exit 0).
Environment: Bun `1.4.5`, Node `v22.23.1`, Darwin 27.2.0 arm64 (T8132). Workload: 50 warm-up + 400 measured requests, concurrency 8, in-process loopback `fetch`. `oha`/`autocannon`/`k6`: **NOT RUN** (absent on host).

| Metric | Bare `Bun.serve` + React 19 `renderToReadableStream` (in-run control) | Gate A Elysia `/ssr` |
| --- | --- | --- |
| Throughput (RPS) | 27,451.24 | 22,248.13 (0.810×) |
| TTFB p50 / p95 / p99 (ms) | 0.243 / 0.375 / 0.538 | 0.276 / 0.490 / 1.534 |
| Full-response p50 / p95 / p99 (ms) | 0.243 / 0.375 / 0.538 | 0.276 / 0.490 / 1.534 |
| Errors | 0 | 0 |

Playwright hydration: `warnings: []`, `duplicateApiItemsFetches: 0`, no reload. `ssr-hydrate-kCXtXJ-D.js` = 831 B; shared `jsx-runtime-BaWDELkA.js` = 218,151 B.

**Declared baseline**: Vite `8.4.6` CSR build size/time from US5 is **NOT RUN** (US5 not yet executed). Bare `Bun.serve` + React 19 `renderToReadableStream` is used as the in-run control. Single-run observation; no optimization performed before baseline.

## Evaluation

- **Trade-offs**: Pre-flight status lock-in via `app.handle(Request)` adds one in-process API dispatch (~0.033 ms p50 delta vs bare baseline: 0.276 vs 0.243 ms) but guarantees correct 4xx/5xx before streaming — required by ADR-04 R4. Per-response CSP nonce + JSON `<` escaping adds ~178 bytes/response and modest CPU (`randomBytes`), accepted for Principle VI boundary/security guarantees. Streaming via a `ReadableStream` wrapper around React's stream enables injecting the dehydrated JSON `<head>` before React HTML without a custom UI engine.
- **Acceptance & budget check**: SC-002 and US2 scenarios 1–3 all PASS — server-fetched data present in initial HTML (single occurrence), 0 hydration mismatch warnings, 0 duplicate `/api/items` fetches, interactive control without reload, defined 404/500 with no stack trace or `VELORA_SERVER_SECRET` leak. No numeric performance budget was declared in spec.md for US2; p95 0.490 ms vs 0.375 ms bare control in this single-run measurement (in-process pre-flight + CSP overhead, unoptimized baseline).
- **Risks / bottlenecks**: Gate A's SSR HTML includes CSP nonce, `__VELORA_DATA__`, and the hydrate script tag, increasing response bytes vs the bare control — expected, not a defect. Mid-stream error fallback cannot change HTTP status (inherent to streaming); documented. Remote-upstream timeout behavior not yet exercised (`?fail=500` simulates pre-flight throw).
- **Verdict**: **Pass** — ADR-04 status lock-in, CSP nonce, XSS escaping, and hydration parity are verified. Evidence: `spikes/gate-a/tests/ssr.test.ts`, `spikes/gate-a/tests/e2e.spec.ts`, `docs/research/gate-a/raw/us2-ssr.json`.
