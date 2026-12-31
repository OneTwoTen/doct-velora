# Feature Specification: Gate G — Minimal Client/UI Router (Opt-in)

**Feature Branch**: `007-gate-g-client-router`  
**Created**: `2026-12-30`  
**Status**: Implemented, **Adjust** pending RTR-B03 ([evidence](../../docs/research/gate-g/evidence.md))
**Governance**: `.specify/memory/constitution.md` (`v1.1.1`, Principles I–VIII; ADR-01–14 `Accepted`, ADR-15 `Accepted (Provisional)`)  
**Toolchain**: 100% Bun `1.5.0` (ADR-13 / ADR-14)

## Goal & Scope

Provide a minimal, zero-extra-dependency client/UI router for **opt-in `hydration: true` routes** backed by the existing `RouteRegistry` as the single source of truth, while keeping **Elysia** as the sole HTTP router at the server and preserving **`0B` framework JS** for `hydration: false` routes.

### Non-Goals (Out of Scope for v1)

- File-based routing conventions (`[id].tsx`, `(group)`, `layout.tsx`, `loading.tsx`, `error.tsx`).
- Deep nested layouts, SWR/query caching layers, optimistic mutations, or predictive prefetching.
- Replacing Elysia's HTTP routing, middleware, WebSocket/SSE, or `PolicyHook`.
- Bundling or initializing the router runtime on routes with `hydration: false`.

## User Scenarios & Acceptance Criteria

### US1 — Soft Navigation Between Hydrated Routes (P1)

A user on a `hydration: true` route clicks an internal `<Link>` targeting another `hydration: true` route and transitions smoothly without a full-page reload.

- **Given** a hydrated route with `window.__marker = 'alive'`, **when** clicking `<Link href="/other">`, **then** `window.__marker` remains `'alive'`, the URL updates via `history.pushState`, the new route's `data` and `chunk` load in parallel, the DOM updates, and SEO tags (`document.title`, `<meta name="description">`, `<link rel="canonical">`) update from the server response.
- **Given** a `<Link>` pointing to a `hydration: false` route, external origin, `target="_blank"`, `download`, modified click (`ctrl`/`cmd`/`shift`/`alt`), or non-left click, **when** clicked, **then** the router **does not intercept** and lets the browser perform native navigation.

### US2 — History, Scroll Restoration, Race Safety & Fallback (P1)

Navigation behaves deterministically under rapid user interaction, browser history buttons, and runtime failures.

- **Given** route `A` (slow 400ms loader) followed immediately by route `B` (fast 20ms loader), **when** navigating `A → B`, **then** request `A` is aborted via `AbortController`, stale responses are discarded via `latestNavId`, and the final UI renders `B`.
- **Given** a user scrolls down on page A, navigates to page B (scrolls to `0` or `#hash`), and presses Browser Back (`popstate`), **when** returning to page A, **then** the saved `scrollY` position is restored.
- **Given** a network error, `404`, `500`, or stale JS chunk after deployment, **when** navigating, **then** the router clears pending state and safely falls back to `window.location.assign(targetUrl)` (or renders the structured error UI).

### US3 — Server Data Endpoint, Security & Boundary Integrity (P1)

Soft navigation requests fetch route data through the exact same server security and validation contracts as SSR.

- **Given** a protected route (`policy: 'authenticated'` or `'admin'`), **when** requesting soft-nav data without valid auth/role, **then** the server returns `401` / `403` with `VELORA_POLICY_DENIED` and zero stack traces or secrets.
- **Given** a soft-nav JSON request and a normal HTML request to the same URL, **when** served, **then** response headers include `Vary` so HTML and JSON are never cross-cached.
- **Given** an untrusted redirect target (`javascript:`, `data:`, `//evil.com`) or XSS payload in `params`/`seo`/`data`, **when** processed, **then** the redirect is rejected/sanitized and payloads are escaped with zero script execution.

### US4 — Size, Zero-JS & Performance Budgets (P1)

- `hydration: false` routes continue to ship **`0B` framework JS**.
- Router client runtime bundle size target: **`≤ 5 KB gzip`** (recorded raw + gzip in Gate G evidence).
- Server SSR/API overhead on Bun `1.5.0` vs bare Elysia remains **`≤ 5%`**.

## Functional Requirements

- **FR-001 (Single Source of Truth)**: Derive the client route table directly from `RouteRegistry` (`key`, `path`, `hydration`, client chunk entry from Vite 8 manifest); never expose `loader` code or `server/` modules to client bundles.
- **FR-002 (Matcher Parity)**: Support static paths, dynamic params (`:id`), priority order (`static > param > wildcard`), trailing-slash normalization, and safe URI decoding matching Elysia semantics.
- **FR-003 (Public Client API)**: Export `<Link>`, `useRouter()`, and optional `useParams()` from a dedicated opt-in subpath (e.g., `@doct-velora/renderer-react/router`).
- **FR-004 (Data Protocol)**: Support structured soft-nav JSON responses (`schemaVersion`, `routeKey`, `data`, `seo`, `status`, optional `redirect`) with `Vary` header, `PolicyHook` enforcement, `loaderTimeoutMs`, and `AbortSignal` propagation.
- **FR-005 (Boundary & Diagnostics)**: Pass AST boundary guard (`app/` ↛ `server/`), 3-layer secret scan, and keep CLI `context`/`check`/`diagnostics` contracts green (register new `VELORA_*` codes only if needed, updating catalog tests).
- **FR-006 (Safe Fallback & a11y)**: Support `aria-current="page"`, keyboard `Enter` activation, open-redirect blocking, and hard-reload fallback on errors or stale chunks.

## Detailed Test Case Checklist

### 1. Unit Tests — Route Matcher & URL Parser

- [ ] **`RTR-U01`** Static route exact match (`/` matches `/`, `/about` matches `/about`, rejects `/about/team`).
- [ ] **`RTR-U02`** Single dynamic param (`/users/:id` matches `/users/42` → `{ id: '42' }`).
- [ ] **`RTR-U03`** Multiple dynamic params (`/orgs/:orgId/items/:itemId`).
- [ ] **`RTR-U04`** Priority order: `/users/:id` registered before `/users/new` → `/users/new` still matches static route.
- [ ] **`RTR-U05`** Trailing slash normalization (`/about/` vs `/about`) consistent with Elysia, no redirect loop.
- [ ] **`RTR-U06`** Double slashes (`//about`, `/users//123`) handled consistently with Elysia.
- [ ] **`RTR-U07`** URL decoding & Unicode (`/users/nguy%C3%AAn` → `'nguyên'`); malformed `%E0%A4%A` does not throw unhandled errors.
- [ ] **`RTR-U08`** Query & hash ignored during path match (`/users/42?tab=posts#bio` → `params.id = '42'`, `search = '?tab=posts'`, `hash = '#bio'`).
- [ ] **`RTR-U09`** No-match returns `null` (no prefix collision: `/about-us` does not match `/about`).
- [ ] **`RTR-U10`** Wildcard behavior (`/docs/*` if supported; otherwise rejected explicitly at config/registry validation).
- [ ] **`RTR-U11`** Duplicate pattern or invalid param name (e.g. `/users/:id/:id`) reports `VELORA_ROUTE_INVALID`.

### 2. Unit Tests — `<Link>` Click Interception

- [ ] **`RTR-L01`** Plain left click (`button === 0`, no modifiers) to `hydration: true` calls `preventDefault()` and `navigate()`.
- [ ] **`RTR-L02`** Middle/right click (`button !== 0`) is not intercepted.
- [ ] **`RTR-L03`** Modifier keys (`metaKey`, `ctrlKey`, `shiftKey`, `altKey`) are not intercepted.
- [ ] **`RTR-L04`** Already `defaultPrevented` event is not intercepted.
- [ ] **`RTR-L05`** `target="_blank"` or `download` attribute is not intercepted.
- [ ] **`RTR-L06`** Cross-origin / `mailto:` / `tel:` links are not intercepted.
- [ ] **`RTR-L07`** Same `pathname` + `search` with `#hash`-only change does not trigger server loader fetch.
- [ ] **`RTR-L08`** Link to `hydration: false` route is not intercepted (triggers full reload for zero-JS).
- [ ] **`RTR-L09`** Link to unknown route (404) falls back to native full reload.
- [ ] **`RTR-L10`** `replace={true}` calls `history.replaceState` instead of `pushState`.
- [ ] **`RTR-L11`** Active link sets `aria-current="page"`.

### 3. Unit Tests — Navigation State, Race Safety & History

- [ ] **`RTR-N01`** Successful transition updates `pathname`, `params`, `data`, `seo`, and cycles `isPending` `true → false`.
- [ ] **`RTR-N02`** Rapid nav `A` (300ms) → `B` (20ms): `A` is aborted via `AbortController`, final UI is `B`.
- [ ] **`RTR-N03`** Late response ignoring abort (`A` resolves after `B`): `latestNavId` discards `A`.
- [ ] **`RTR-N04`** Clicking identical current URL does not push duplicate history entries.
- [ ] **`RTR-N05`** `loadChunk(routeKey)` and `fetchData(url)` execute concurrently (`Promise.all`).
- [ ] **`RTR-N06`** Fetch or chunk error resets `isPending = false` and invokes error handler or `location.assign`.
- [ ] **`RTR-N07`** `popstate` (Back/Forward) updates route state and restores saved `scrollY`.
- [ ] **`RTR-N08`** Internal redirect executes soft nav with loop cap (e.g. max `5` hops).

### 4. Integration Tests — Server Data Endpoint & Guardrails

- [ ] **`RTR-I01`** Valid GET returns `200`, `application/json`, with `schemaVersion`, `routeKey`, `data`, `seo`.
- [ ] **`RTR-I02`** `Vary` header separates JSON (soft nav) and HTML (hard nav) on identical URLs.
- [ ] **`RTR-I03`** Protected route (`authenticated`) without principal returns `401` + `VELORA_POLICY_DENIED`, zero stack/secret.
- [ ] **`RTR-I04`** Restricted route (`admin`) with insufficient role returns `403` + `VELORA_POLICY_DENIED`.
- [ ] **`RTR-I05`** Unknown route returns `404` structured JSON error.
- [ ] **`RTR-I06`** Throwing `loader` returns `500` structured error with zero secret/internal-path leak.
- [ ] **`RTR-I07`** Slow `loader` exceeding `loaderTimeoutMs` times out cleanly.
- [ ] **`RTR-I08`** Client abort propagates `ctx.signal.aborted === true` inside `loader`.
- [ ] **`RTR-I09`** Wrong HTTP method rejected (e.g. `POST` on `GET`-only route).
- [ ] **`RTR-I10`** AST boundary guard + 3-layer secret scan pass with zero violations.

### 5. E2E Browser Tests — Playwright Chromium

- [ ] **`RTR-E01`** Soft nav preserves `window.__marker === 'alive'` while updating DOM and URL.
- [ ] **`RTR-E02`** SEO tags (`document.title`, `meta[name="description"]`, `link[rel="canonical"]`) update on soft nav.
- [ ] **`RTR-E03`** Hard reload (F5) on `/users/42` yields `0` hydration mismatch and `0` console/page errors.
- [ ] **`RTR-E04`** Back/Forward restores scroll position (`500px` on A → `0` on B → Back restores ~`500px`).
- [ ] **`RTR-E05`** Navigation to `#anchor` scrolls to matching element ID.
- [ ] **`RTR-E06`** Ctrl/Cmd+Click opens a new tab while leaving current tab intact.
- [ ] **`RTR-E07`** Navigating from `hydration: true` to `hydration: false` triggers full reload (`window.__marker` cleared) and `0B` framework JS.
- [ ] **`RTR-E08`** Rapid clicks `A` (delayed 400ms) → `B` (fast) settle on `B` with no flicker back to `A`.
- [ ] **`RTR-E09`** Simulated `404` on JS chunk (stale deployment) falls back to `window.location.assign` cleanly.
- [ ] **`RTR-E10`** Simulated offline / `500` displays error UI or falls back; Back/retry still works.
- [ ] **`RTR-E11`** Expired session (`401`) on soft nav renders clean denial without stale protected data.
- [ ] **`RTR-E12`** Keyboard `Enter` activation on `<Link>` works identically to mouse click.

### 6. Security & Negative Tests

- [ ] **`RTR-S01`** Open redirects blocked (`//evil.com`, `javascript:alert(1)`, `data:text/html,...`).
- [ ] **`RTR-S02`** XSS payloads (`</script><script>window.__xss=1</script>`) in `params`/`seo`/`data` are escaped in both SSR and soft nav.
- [ ] **`RTR-S03`** Line separator Unicode (`\u2028`, `\u2029`) in serialized payload does not break JS syntax.
- [ ] **`RTR-S04`** Soft-nav JSON never leaks `VELORA_SERVER_SECRET` or `.env` values.
- [ ] **`RTR-S05`** Spoofed soft-nav headers and path traversal queries (`path=/../../etc/passwd`) return `400`/`404` safely.

### 7. Regression & Benchmark Invariants

- [ ] **`RTR-B01`** `hydration: false` routes ship **`0B` framework JS**.
- [ ] **`RTR-B02`** Router client bundle size (raw & gzip bytes) verified against `≤ 5 KB gzip` target.
- [ ] **`RTR-B03`** SSR/API overhead on Bun `1.5.0` vs bare Elysia remains **`≤ 5%`**.
- [ ] **`RTR-B04`** Soft-nav vs hard-nav latency benchmark (median, p95, p99) saved as raw JSON.
- [ ] **`RTR-B05`** `0` skipped/disabled tests across `bun run typecheck`, `bun run test`, and Playwright E2E.

## Per-Feature Completeness Matrix (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 (Soft nav & `<Link>`) | `docs/research/gate-g/evidence.md` + `docs/guide/` | `RTR-U*`, `RTR-L*`, `RTR-E01..E07`, `RTR-E12` | `RTR-B01`, `RTR-B02`, `RTR-B04` | Verdict in `evidence.md` |
| US2 (History, race safety & fallback) | `docs/research/gate-g/evidence.md` | `RTR-N*`, `RTR-E04..E05`, `RTR-E08..E10` | `RTR-B04` | Verdict in `evidence.md` |
| US3 (Server data endpoint & security) | `docs/research/gate-g/evidence.md` | `RTR-I*`, `RTR-S*`, `RTR-E11` | `RTR-B03` | Verdict in `evidence.md` |
| US4 (Budgets & regressions) | `docs/research/gate-g/evidence.md` | `RTR-B05` (`typecheck` + `test` + E2E) | `RTR-B01..B04` raw JSON | Verdict in `evidence.md` |
