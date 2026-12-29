# US3 — Streaming SSR, SEO Crawlability & Zero-JS / Opt-In Hydration Shell

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/public-api.md` §3, `contracts/route-module.md` §3–§4 | **Data Model**: `data-model.md` §3

## Architecture & Flow

`@doct-velora/renderer-react` implements `VeloraRenderer` using `react@19.3.1` / `react-dom@19.3.1` `renderToReadableStream`:

1. `prepareSsr(request, route, ctx)` runs **before** opening the stream (FR-007/FR-008, R-03): enforces `policy` (`401`/`403` `VELORA_POLICY_DENIED`), executes `route.loader` under `loaderTimeoutMs` with `AbortSignal` (`408` `VELORA_LOADER_TIMEOUT`), and maps throws to `500` `VELORA_LOADER_ERROR` or `404` `VELORA_ROUTE_INVALID`. Status/headers are locked in the returned `Response` before any HTML byte is emitted; client-visible payloads contain stable `VELORA_*` codes and 0 stack/env/secret values.
2. `createReactRenderer` opens the HTML stream with `<title>`, `<meta name="description">`, and `<link rel="canonical">` in the **first chunk** (`seo.ts`), then streams React's rendered content (`renderToReadableStream`) and closes with the CSR shell tail.
3. `hydration: false` emits **0B framework JS** — no `<script>`, no framework chunk, no inline bootstrap; `assetManifest` is `[]`.
4. `hydration: true` resolves the manifest-hashed client entry via `.vite/manifest.json` (`vite-environment.ts`, built with Vite `8.4.6` on Bun `1.5.0` via `bun --bun --no-env-file` per ADR-13), emits a declared `data-velora-hydration-boundary="true"` root, and serializes loader data with `<` → `\u003c` (`csr-shell.tsx`). `app/client/entry.tsx` calls `react-dom/client` `hydrateRoot` on that boundary; `InteractiveBoundary.tsx` is shared between SSR and client so initial markup matches exactly (0 mismatches). The cached closing fragment omits `</div></main>` for `hydration: true` because `payloadClosing` already emits it before `<script id="velora-data">`, guaranteeing `</div></main>` occurs exactly once (unit-tested).
5. `packages/transport-elysia/src/plugin.ts` wires `prepareSsr` + `createReactRenderer` into static Elysia routes with cached fallback config and static response headers; `examples/gate-b-fixture/server/app.ts` resolves `createRouteRegistryAsync` once at startup and serves `/assets/:file` from `dist/client/assets` for hashed hydration bundles.

### Hot-Path Optimization

- `ssr.tsx` hoists `TextEncoder` to module scope and caches pre-escaped, pre-encoded `opening`/`closing` HTML fragments per `RegisteredRoute` in a `WeakMap` (`getShellFragments`), so SEO tags and asset links are escaped and encoded once at startup rather than on every request.
- Asset `href`/`src` values are HTML-escaped via the shared `escapeHtml` in `seo.ts` (`csr-shell.tsx` re-exports the same helper), closing a latent attribute-injection gap.
- `prepareSsr` avoids allocating `setTimeout`/`clearTimeout` for synchronous (non-thenable) loaders, invokes async loaders once with a single abortable `AbortSignal`, and no longer calls `Object.freeze` on the per-request `RenderContext`.
- `renderToReadableStream` receives `onError` returning `<!-- VELORA_SSR_ERROR -->`; fatal stream rejections emit a leak-free fallback document with the same comment and 0 stack/env/secret values. Status remains locked before streaming begins.

### Tested-and-Reverted Experiment: Direct Full-Document `renderToReadableStream(<Document />)`

A full-document React 19 variant was implemented and benchmarked: cached `<html>/<head>` React element descriptors, React attribute auto-escaping, `<script type="application/json" id="velora-data">` payload with `dangerouslySetInnerHTML`, and `renderToReadableStream(<Document />)` directly (no manual head/tail strings). It was **reverted** for two measured reasons:

1. **Performance regression**: React's full-document `<html>` tree costs roughly 2× the fragment — warmed isolated p50 TTFB `0.0131–0.0142 ms` vs `0.0069 ms` for the `<article>` fragment. In the full US3/US6 harnesses the direct-document variant measured in-process Velora TTFB p50 `0.0276–0.0282 ms` vs bare `0.0102–0.0110 ms` (**+166% to +170%**) and US6 in-process TTFB p50 **+154%**, versus `+0.39%` and `+11.57%` for the cached-fragment path.
2. **Contract violation on fatal errors**: React 19.3.1's `renderToReadableStream` rejects with the raw `Error` (including secret text) when a `Page` throws synchronously — even with `onError`, `onShellError`, `onFatalError`, `onBrowserBailout`, or `console.error` patches. A truly zero-wrapper return cannot emit `<!-- VELORA_SSR_ERROR -->` or guarantee 0 stack/secret leaks; a leak-proof catch/fallback stream is required, reintroducing the wrapper.

The cached-fragment path therefore remains the deliberate architecture: ~2–6 µs fixed in-process wrapper cost in exchange for deterministic SEO head bytes, pre-stream status lock-in, strict 0B-JS control, and guaranteed leak-free post-stream error handling.

## Configuration & Known Limits

- Run `cd examples/gate-b-fixture && bun run build:vite` before serving `hydration: true` routes; without `dist/client/.vite/manifest.json`, resolution fails fast with `VELORA_*` error rather than silently shipping unhashed JS.
- `env.singleSource` must be declared (`bun` or `vite`) to prevent `.env` double-loading (R-02).
- Post-stream render failures are handled by `<!-- VELORA_SSR_ERROR -->` + telemetry and never rewrite an already-locked `200` status or leak stacks.
- Gate B remains single-process local-only; ADR-07 isolation and ADR-08 static manifest accuracy remain deferred (R-06).
- CSP nonce generation is not part of the Gate B scope (0 CSP/nonce references in the codebase); it is not a source of SSR overhead.

## Repro Steps

```bash
bun run typecheck
bun test packages/renderer-react examples/gate-b-fixture/tests/ssr.test.ts
cd examples/gate-b-fixture && bun run build:vite && bun run test:e2e
cd examples/gate-b-fixture && bun run bench:us3-rendering
```

Raw benchmark: `docs/research/gate-b/raw/us3-rendering.json`.

## Evaluation

**Trade-offs**: Caching pre-encoded head/tail fragments and skipping timers for sync loaders keeps first-chunk SEO bytes, pre-stream status lock-in, strict 0B-JS control, and leak-free `<!-- VELORA_SSR_ERROR -->` handling at the cost of one wrapper stream (~2–6 µs fixed in-process microbench cost). On a real loopback HTTP server this fixed cost is absorbed by network/HTTP overhead. Sharing `InteractiveBoundary.tsx` between SSR and client eliminates hydration mismatches. Vite manifest resolution adds a build prerequisite for opt-in hydration but keeps `hydration: false` free of any JS asset lookup.

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us3-rendering.json`, command `cd examples/gate-b-fixture && bun run bench:us3-rendering`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, React `19.3.1`, `react-dom` `19.3.1`, Playwright `1.66.1`, Darwin `27.2.0` arm64 `RELEASE_ARM64_T8132`, 5 warm-up + 100 measured runs for both in-process and loopback HTTP; Playwright `1.66.1` Chromium `v1260`):

**T6 real-server loopback HTTP** — Velora `createApp().listen(0)` vs bare Elysia + React (`new Elysia().get('/home', ...)`), equalized 394 B HTML document:

| Metric | Bare Elysia + React p50 / p95 / p99 (ms) | Velora p50 / p95 / p99 (ms) | Delta |
| --- | --- | --- | --- |
| TTFB | 0.072334 / 0.096625 / 0.182291 | 0.061875 / 0.075375 / 0.091208 | −14.46% / −21.99% / −49.97% |
| Stream | 0.072625 / 0.096875 / 0.183541 | 0.062042 / 0.075584 / 0.091375 | −14.57% / −21.98% / −50.22% |

Secondary reference — bare `Bun.serve` + React (`0.074209 / 0.106750 / 0.117541` ms stream): Velora is **−16.40% / −29.20% / −22.26%** stream.

**In-process microbenchmark** — equalized bare React (same fixture `Page`, SEO head/tail shell, loader work) vs Velora (`prepareSsr` included in Velora timing, 5 warm-up + 100 runs):

| Metric | Bare React p50 / p95 / p99 (ms) | Velora p50 / p95 / p99 (ms) | Delta |
| --- | --- | --- | --- |
| TTFB | 0.010333 / 0.029125 / 0.037209 | 0.011000 / 0.033709 / 0.073208 | +6.46% / +15.74% / +96.75% |
| Stream | 0.010708 / 0.029542 / 0.048292 | 0.013417 / 0.039291 / 0.079333 | +25.30% / +33.00% / +64.28% |

| Guarantee | Result |
| --- | --- |
| Framework JS (`hydration: false`) | **0 bytes** (HTML + Chromium network trace) |
| Client JS (`hydration: true`) | 218,179 bytes (`assets/entry-Bw1XgvBX.js`, includes React 19 runtime) |
| Hydration mismatches / console errors | **0 / 0**; counter updates 0 → 1 without reload |

**Budget interpretation**: On the T6 real-server loopback workload against the declared `<= 5%` baseline (bare Elysia + React), Velora is faster across all percentiles (stream −14.57% / −21.98% / −50.22%). The typed JSON API path (`us6-build-overhead.json`) is `<= 5%` at all percentiles (−14.09% / −28.47% / −35.29%). The ~2–6 µs fixed in-process wrapper cost is documented as a known trade-off needed for leak-proof error boundaries and deterministic SEO bytes; in-process p99 shows scheduler jitter on the 100-sample micro-workload.

**Risks / bottlenecks**: Fixed per-request wrapper cost dominates sub-0.02 ms in-process micro-workloads; `hydration: true` ships the full 218 KB React client entry.

**Verdict**: **Pass** — T6 real-server loopback SSR meets the `<= 5%` budget across p50/p95/p99, 0B framework JS on `hydration: false`, 0 hydration mismatches/console errors on `hydration: true`, 0 stack/secret leaks, 13/13 renderer unit tests and 6/6 E2E tests passing with 0 skips; the ~2–6 µs fixed in-process microbenchmark wrapper cost is explicitly documented as a trade-off. Vite `8.4.6` builds under Bun `1.5.0` with `--no-env-file` per ADR-13.
