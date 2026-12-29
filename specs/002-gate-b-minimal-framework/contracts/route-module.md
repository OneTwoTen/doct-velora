# Route Module Contract

**Branch**: `002-gate-b-minimal-framework`
**Spec**: [`../spec.md`](../spec.md) | **Data Model**: [`../data-model.md`](../data-model.md) | **Public API**: [`./public-api.md`](./public-api.md)
**Scope**: FR-005, FR-006, FR-007, FR-008, FR-009, US2, US3, Edge Cases.

A route module is a file-based unit under `app/routes/` that exports exactly four required symbols: `config`, `metadata`, `loader`, `Page`. The registry resolves all route modules once at build/startup time (never per request) into a deterministic `RouteRegistry` (FR-005, Principle V).

---

## Required Exports

| Export | Required | Missing behavior |
| --- | --- | --- |
| `config` | **yes** | Reject with `VELORA_ROUTE_INVALID` naming `file` and `missingExport: "config"`; startup does not proceed with that route. Never defaulted or silently skipped (FR-006, Edge Cases). |
| `metadata` | **yes** | Reject with `VELORA_ROUTE_INVALID` naming `file` and `missingExport: "metadata"`; never defaulted (FR-006). |
| `loader` | yes | If absent or non-function, reject with `VELORA_ROUTE_INVALID` (`missingExport: "loader"`). |
| `Page` | yes | If absent or non-renderable, reject with `VELORA_ROUTE_INVALID` (`missingExport: "Page"`). |

```ts
import type { HydrationMode, Principal, StructuredRouteError } from '@doct-velora/core';

export interface SeoMetadata {
  readonly title: string;        // required, non-empty -> <title>
  readonly description: string;  // required, non-empty -> <meta name="description">
  readonly canonical: string;    // required -> <link rel="canonical">
}

export interface RouteConfig {
  readonly path: string;                             // starts with '/'
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; // default 'GET'
  readonly hydration: HydrationMode;                 // false = 0B framework JS; true = opt-in CSR shell
  readonly loaderTimeoutMs?: number;                 // integer > 0; overrides VeloraConfig.loaderTimeoutMs
  readonly seo: SeoMetadata;                         // required for declared SSR routes
}

export interface RouteMetadata {
  readonly policy?: 'public' | 'authenticated' | (string & {}); // default 'public'
  readonly scope?: 'scoped' | 'global';              // default 'scoped' (ADR-01/ADR-08 hard rule)
  readonly title?: string;
  readonly tags?: readonly string[];
}

export interface RouteContext {
  readonly request: Request;
  readonly params: Readonly<Record<string, string>>;
  readonly principal: Readonly<Principal> | null;    // supplied by mounted auth/policy plugin
  readonly signal: AbortSignal;                      // aborted on timeout or client disconnect
}

export type RouteLoader<TData> = (ctx: RouteContext) => TData | Promise<TData>;
export type RoutePage<TData> = (props: TData) => React.ReactElement; // React 19.3.1

// Canonical module shape:
export const config: RouteConfig = { /* ... */ };
export const metadata: RouteMetadata = { /* ... */ };
export const loader: RouteLoader<MyData> = async ({ request, principal, signal }) => ({ /* serializable */ });
export const Page: RoutePage<MyData> = (data) => <main>{/* ... */}</main>;
```

---

## Validation Rules

1. **Determinism**: `(config.path, config.method)` MUST be unique across the registry; registry entries are sorted by `(path, method)` so repeated runs and permuted file orderings produce identical maps (US2 AC1).
2. **SEO completeness**: `config.seo.title`, `config.seo.description`, `config.seo.canonical` MUST be non-empty; all three appear in the initial streamed HTML before any JS executes (FR-008, SC-004).
3. **Hydration mode**:
   - `hydration: false` → **0B framework JS**: no React runtime, no hydration entry, no framework client chunk, no framework inline bootstrap script (FR-009, SC-003).
   - `hydration: true` → client entry + manifest-hashed bundle from `.vite/manifest.json`, declared hydration boundary, and escaped serialized loader data (`<` → `\u003c`); 0 hydration mismatches and 0 console errors (FR-009, SC-003).
4. **Policy**: `metadata.policy` is enforced by mounted Elysia auth/policy hooks. Unauthenticated on a protected route → `401`; authenticated without policy → `403`; both return structured `VELORA_POLICY_DENIED`-compatible bodies with 0 stack traces (FR-003).
5. **Scope**: `metadata.scope` defaults to `'scoped'`; `'global'` requires explicit opt-in (ADR-01, ADR-08).
6. **Boundary**: A route module under `app/` MUST NOT import from `server/`, directly or transitively via `shared/`, aliases, or barrels; violation → `VELORA_BOUNDARY_VIOLATION`, exit `1` (FR-010, R-04). Server-only env references in `app/` → `VELORA_SECRET_LEAK`, exit `1`.
7. **Serializability**: `loader` return value MUST be JSON-serializable and MUST NOT include functions, class instances with server internals, env values, or secrets.

---

## Loader Timeout & Structured Error Payload (FR-007, SC-002)

- Timeout = `config.loaderTimeoutMs ?? VeloraConfig.loaderTimeoutMs` (integer `> 0`, default `5000` ms). `RouteContext.signal` aborts on timeout or client disconnect.
- **Pre-flight status finalization**: The loader runs and its timeout/catch resolves **before** React 19 `renderToReadableStream` opens. HTTP status is locked from this outcome; a late loader failure can never truncate a `200` stream into a false success page (FR-008, US3 AC4, ADR-04).
- Throws (sync or async), timeouts, and policy denials produce a structured error payload with a stable `VELORA_*` code:

```ts
export interface StructuredRouteError {
  readonly code: 'VELORA_LOADER_ERROR' | 'VELORA_LOADER_TIMEOUT'
               | 'VELORA_POLICY_DENIED' | 'VELORA_ROUTE_INVALID';
  readonly status: 401 | 403 | 404 | 408 | 500;
  readonly message: string;   // stable, non-sensitive human text
  readonly hint?: string;     // optional actionable guidance, no internals
}
```

| Failure | `code` | `status` |
| --- | --- | --- |
| Unauthenticated protected route | `VELORA_POLICY_DENIED` | `401` |
| Authenticated, insufficient policy | `VELORA_POLICY_DENIED` | `403` |
| Unknown route / invalid param | `VELORA_ROUTE_INVALID` | `404` |
| Loader throws / rejects | `VELORA_LOADER_ERROR` | `500` |
| Loader exceeds timeout | `VELORA_LOADER_TIMEOUT` | `408` (or `500` when declared by config) |

**Hard hygiene rules**:
- **0 stack traces**, **0 server environment values**, **0 secrets**, **0 file-system internals** in the client-visible error body (HTML or JSON), logs on `stderr` only (FR-007, SC-002, Edge Cases).
- Error payloads are served with `application/json` for API routes and a minimal structured HTML error page for SSR routes; both conform to the same `VELORA_*` code contract.
- Post-stream render errors are caught by an error boundary + telemetry; they never rewrite status or expose stack traces to the client.

---

## Canonical Route Lifecycle

```text
Discovered ──validate exports──> Validated ──register──> Registered
     │                                │                      │
     └── missing config/metadata ──────┴──> Errored           │ policy/loader
                                        (VELORA_ROUTE_INVALID) │
                                                               ▼
                                       Errored (401/403/500/408) | LoaderResolved (200 locked)
                                                                       │
                                                                       ▼
                                                                   Streamed (SSR HTML;
                                                                   0B JS or opt-in hydration)
```
