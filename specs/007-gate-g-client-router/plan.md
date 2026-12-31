# Implementation Plan: Gate G — Minimal Client/UI Router (Opt-in)

**Spec**: [`spec.md`](spec.md) | **ADR**: [`docs/adr/ADR-15.md`](../../docs/adr/ADR-15.md)  
**Branch**: `007-gate-g-client-router` | **Date**: `2026-12-30`  
**Toolchain**: 100% Bun `1.5.0` (ADR-13 / ADR-14)

## Architecture Overview

```mermaid
flowchart LR
  RR["RouteRegistry (single source of truth)"] --> ClientManifest["buildClientRouteManifest()"]
  RR --> ElysiaPlugin["veloraPlugin() (Elysia HTTP router)"]
  ClientManifest --> RouterCore["@doct-velora/renderer-react/router (router-core.ts + router.tsx)"]
  RouterCore -- "x-velora-data: 1 (AbortController + latestNavId)" --> ElysiaPlugin
  ElysiaPlugin -- "JSON { schemaVersion, routeKey, data, seo, status, redirect? } + Vary" --> RouterCore
  ElysiaPlugin -- "HTML stream (SSR, 0B JS when hydration: false)" --> Browser["Browser"]
```

## Key Design Decisions

1. **Dedicated Opt-in Subpath Export**:
   - Export `@doct-velora/renderer-react/router` from `packages/renderer-react/package.json` (`"./router": "./src/router.tsx"`).
   - Pure TS core logic in `packages/renderer-react/src/router-core.ts` (zero React dependency, easily unit-tested and measured in raw/gzip bytes).
   - Thin React wrapper in `packages/renderer-react/src/router.tsx` (`RouterProvider`, `<Link>`, `useRouter()`, `useParams()`).
   - Routes with `hydration: false` never import `/router`, preserving the **`0B` framework JS** invariant.

2. **Single Source of Truth (`RouteRegistry` → `ClientRouteEntry[]`)**:
   - Add `buildClientRouteManifest(registry)` in `packages/core/src/route-manifest.ts` (re-exported from `@doct-velora/core`).
   - Emits only serializable client-safe metadata: `{ key, path, hydration, method }`. Never includes `loader` or server module paths.
   - Add route param validation in `route-registry.ts` (`isRouteConfig` / duplicate param name check emitting `VELORA_ROUTE_INVALID`).

3. **Zero-Conflict Soft-Nav Protocol (`veloraPlugin`)**:
   - Same URL with header `x-velora-data: 1` (or `Accept: application/json` when `x-velora-data` is set) returns structured JSON (`schemaVersion: 1`, `routeKey`, `data`, `seo`, `status`, optional `redirect`).
   - Always attaches `Vary: x-velora-data, Accept` on both HTML and JSON responses so CDNs/browsers never cross-cache.
   - Mounts `/__velora/data?path=...` endpoint on `veloraPlugin` returning `400`/`404` for malformed/path-traversal inputs and `405` for wrong methods.
   - Forwards Elysia `ctx.params` to `prepareSsr` so dynamic routes (`/users/:id`) work consistently in both SSR and soft-nav JSON.
   - Enforces the exact same `PolicyHook`, `VELORA_POLICY_DENIED` (`401`/`403`), `loaderTimeoutMs` (`408`), `AbortSignal`, and sanitized `500` errors as SSR.

4. **Security & Resilience**:
   - `sanitizeRedirectUrl(target, origin)` blocks `javascript:`, `data:`, `vbscript:`, protocol-relative `//evil.com`, and control chars; caps internal soft-redirect hops (`MAX_REDIRECT_HOPS = 5`).
   - `normalizePathname` collapses duplicate slashes (`//`), normalizes trailing slashes, safely decodes URI components without throwing on malformed `%` sequences.
   - `RouterController` uses `AbortController` + monotonic `latestNavId`, saves/restores `scrollY` per history entry, supports `#hash` scrolling, executes `fetchData` + `loadChunk` concurrently via `Promise.all`, updates SEO `<title>` / `<meta name="description">` / `<link rel="canonical">`, and falls back to hard reload on network errors, `404`, `500`, or stale chunk errors.

5. **Diagnostic Catalog Compatibility**:
   - Keep the existing `17` `VELORA_*` error codes unchanged (`VELORA_ROUTE_INVALID`, `VELORA_POLICY_DENIED`, `VELORA_LOADER_TIMEOUT`, `VELORA_LOADER_ERROR`) so Gate C catalog contracts remain strictly green.

## Target Budgets (Gate G)

| Metric | Target | Enforcement |
| --- | --- | --- |
| `hydration: false` framework JS | **`0B`** | Hard invariant |
| Router runtime bundle (`router-core` + `router.tsx` excl. React) | **`≤ 5 KB gzip`** | Measured via `Bun.build` + `Bun.gzipSync` |
| Server SSR/API overhead vs bare Elysia | **`≤ 5%`** | Measured on Bun `1.5.0` |
| Existing + new tests | **`0` failed / `0` skipped** | `bun run typecheck && bun run test` |

## File Change Plan

- `packages/core/src/route-registry.ts`: validate duplicate/invalid param names (`RTR-U11`), export `buildClientRouteManifest`.
- `packages/core/src/index.ts`: export `buildClientRouteManifest` and `ClientRouteEntry` / `SoftNavPayload` types.
- `packages/renderer-react/src/ssr.tsx`: accept optional `params` in `PrepareSsrContext` and forward to `route.loader`; add `Vary: x-velora-data, Accept` header.
- `packages/renderer-react/src/router-core.ts`: pure TS matcher, URL parser/normalizer, redirect sanitizer, `<Link>` click interception helper, `RouterController` state machine.
- `packages/renderer-react/src/router.tsx`: React `RouterProvider`, `<Link>`, `useRouter()`, `useParams()`.
- `packages/renderer-react/package.json`: add `"./router"` subpath export.
- `packages/transport-elysia/src/plugin.ts`: soft-nav JSON negotiation (`x-velora-data: 1`), `Vary` header, `/__velora/data` endpoint with traversal/method guards, forward `ctx.params`.
- `packages/renderer-react/tests/router.test.ts`: unit tests covering `RTR-U01..U11`, `RTR-L01..L11`, `RTR-N01..N08`, `RTR-S01..S03`.
- `packages/transport-elysia/tests/soft-nav.test.ts`: integration tests covering `RTR-I01..I10`, `RTR-S04..S05`.
- `scripts/verify-client-router.ts`: Playwright E2E (`RTR-E01..E12` where Chromium available, else explicit `NOT RUN` with reason) + bundle size & latency benchmarks (`RTR-B01..B04`) writing `docs/research/gate-g/raw/router-bench.json`.
- `docs/research/gate-g/evidence.md`: full 4-pillar ADR-11 evidence report.
