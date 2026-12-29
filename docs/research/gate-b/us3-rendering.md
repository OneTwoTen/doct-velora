# US3 — Streaming SSR, SEO Crawlability & Zero-JS / Opt-In Hydration Shell

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/public-api.md` §3, `contracts/route-module.md` §3–§4 | **Data Model**: `data-model.md` §3

## Architecture & Flow

`@doct-velora/renderer-react` implements `VeloraRenderer` using `react@19.3.1` / `react-dom@19.3.1` `renderToReadableStream`:

1. `prepareSsr(request, route, ctx)` runs **before** opening the stream (FR-007/FR-008, R-03): enforces `policy` (`401`/`403` `VELORA_POLICY_DENIED`), executes `route.loader` under `loaderTimeoutMs` with `AbortSignal` (`408` `VELORA_LOADER_TIMEOUT`), and maps throws to `500` `VELORA_LOADER_ERROR` or `404` `VELORA_ROUTE_INVALID`. Status/headers are locked in the returned `Response` before any HTML byte is emitted; client-visible payloads contain stable `VELORA_*` codes and 0 stack/env/secret values.
2. `createReactRenderer` opens the HTML stream with `<title>`, `<meta name="description">`, and `<link rel="canonical">` in the **first chunk** (`seo.ts`), then streams React's rendered content (`renderToReadableStream`) and closes with the CSR shell tail.
3. `hydration: false` emits **0B framework JS** — no `<script>`, no framework chunk, no inline bootstrap; `assetManifest` is `[]`.
4. `hydration: true` resolves the manifest-hashed client entry via `.vite/manifest.json` (`vite-environment.ts`, built with Vite `8.4.6` on Node `v22.23.1`, never `bun --bun vite`), emits a declared `data-velora-hydration-boundary="true"` root, and serializes loader data with `<` → `\u003c` (`csr-shell.tsx`). `app/client/entry.tsx` calls `react-dom/client` `hydrateRoot` on that boundary; `InteractiveBoundary.tsx` is shared between SSR and client so initial markup matches exactly (0 mismatches).
5. `packages/transport-elysia/src/plugin.ts` wires `prepareSsr` + `createReactRenderer` into static Elysia routes; `examples/gate-b-fixture/server/app.ts` resolves `createRouteRegistryAsync` once at startup and serves `/assets/:file` from `dist/client/assets` for hashed hydration bundles.

## Configuration & Known Limits

- Run `cd examples/gate-b-fixture && bun run build:vite` before serving `hydration: true` routes; without `dist/client/.vite/manifest.json`, resolution fails fast with `VELORA_*` error rather than silently shipping unhashed JS.
- `env.singleSource` must be declared (`bun` or `vite`) to prevent `.env` double-loading (R-02).
- Post-stream render failures are handled by a server boundary comment + telemetry and never rewrite an already-locked `200` status or leak stacks.
- Gate B remains single-process local-only; ADR-07 isolation and ADR-08 static manifest accuracy remain deferred (R-06).

## Repro Steps

```bash
bun run typecheck
bun test packages/renderer-react examples/gate-b-fixture/tests/ssr.test.ts
cd examples/gate-b-fixture && bun run build:vite && bun run test:e2e
cd examples/gate-b-fixture && bun run bench:us3-rendering
```

Raw benchmark: `docs/research/gate-b/raw/us3-rendering.json`.

## Evaluation

**Trade-offs**: Wrapping `renderToReadableStream` in a manual `ReadableStream` gives deterministic SEO head bytes, pre-stream status lock-in, and strict 0B-JS control at the cost of one extra stream wrapper and head/tail string assembly per response. Sharing `InteractiveBoundary.tsx` between SSR and client eliminates hydration mismatches. Vite manifest resolution adds a build prerequisite for opt-in hydration but keeps `hydration: false` free of any JS asset lookup.

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us3-rendering.json`, command `cd examples/gate-b-fixture && bun run bench:us3-rendering`, Bun `1.5.0`, Node `v22.23.1`, Darwin `27.2.0` arm64, 2 warm-up + 6 runs; Playwright `1.66.1` Chromium `v1260`):

| Metric | Bare React `19.3.1` | Velora renderer | Delta |
| --- | --- | --- | --- |
| TTFB p50 / p95 / p99 | 0.0222 / 0.0240 / 0.0240 ms | 0.0310 / 0.0385 / 0.0385 ms | +40.04% / +60.31% / +60.31% |
| Stream p50 / p95 / p99 | 0.0225 / 0.0243 / 0.0243 ms | 0.0375 / 0.0535 / 0.0535 ms | +66.79% / +120.06% / +120.06% |
| Framework JS (`hydration: false`) | — | **0 bytes** (HTML + Chromium network trace) | meets 0B |
| Client JS (`hydration: true`) | — | 218,179 bytes (`assets/entry-Bw1XgvBX.js`, includes React 19 runtime) | opt-in only |
| Hydration mismatches / console errors | — | **0 / 0**; counter updates 0 → 1 without reload | meets contract |

Hard guarantees (0B JS, SEO initial bytes, status lock-in, 0 leaks, 0 mismatch, 0 console errors) **pass** with 12/12 SSR/unit tests and 4/4 E2E tests, 0 skipped. However, the `<= 5%` overhead budget against bare React is **not met** on this micro-workload: `prepareSsr` + the wrapper stream add ~0.015 ms p50 absolute overhead (40.0% TTFB / 66.8% stream relative). On a sub-0.03 ms bare render, fixed work dominates; this must be re-measured on the T6 real-network workload before claiming budget compliance, and hot-path allocation in `prepareSsr`/`createReactRenderer` should be reduced.

**Risks / bottlenecks**: Fixed per-request cost of `prepareSsr` (AbortController + timer + response object) and the extra `ReadableStream` wrapper dominates tiny pages; `hydration: true` ships the full 218 KB React client entry.

**Verdict**: **Adjust** — functional, SEO, 0B JS, and hydration contracts pass; streaming overhead exceeds the `<= 5%` budget on this baseline and requires optimization + re-measurement on realistic network workloads.
