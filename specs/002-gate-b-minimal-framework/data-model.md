# Phase 1 Data Model: Gate B — Minimal Framework

**Branch**: `002-gate-b-minimal-framework`
**Spec**: [`spec.md`](./spec.md)
**Research**: [`research.md`](./research.md)
**Contracts**: [`contracts/`](./contracts/)
**Date**: 2026-12-29 (Asia/Saigon)

> All entities below are derived from `spec.md` § "Key Entities", Functional Requirements FR-001–FR-017, Success Criteria SC-001–SC-012, and Edge Cases. Types are TypeScript-notation contracts shared across `@doct-velora/*`; every structure crossing the CLI boundary is constrained by [`contracts/cli-json-v1.schema.json`](./contracts/cli-json-v1.schema.json).

---

## Entity Overview & Relationships

```text
VeloraConfig ──creates──> AppInstance ──mounts──> RouteRegistry ──contains──> RouteModule (1:N)
                    │                                   │
                    │                                   ├─ discovered/validated/registered
                    │                                   └─ produces──> RouteRuntimeState
                    │
                    ├─ uses Elysia plugin + auth/policy hooks (native escape hatch)
                    └─ produces──> BoundaryDiagnostic (app/ ↛ server/ violations)
                                      │
SecretLeakDiagnostic ──same scan──────┤
                                      ▼
                     CliVerificationReport (schemaVersion: 1, diagnostics[] includes both)
                                      │
                                      └─ feeds──> FeatureCompletenessRecord (US1–US6 × 4 pillars)
```

| Relationship | Cardinality | Direction / Rule |
| --- | --- | --- |
| `VeloraConfig` → `AppInstance` | 1 : 1 | Config is loaded once at app entry; immutable after assembly |
| `AppInstance` → `RouteRegistry` | 1 : 1 | Registry resolved at build/startup, never per request (FR-005) |
| `RouteRegistry` → `RouteModule` | 1 : N | Deterministic map keyed by canonical `path` + `method`; module exports `config`, `loader`, `metadata`, `Page` |
| `AppInstance` → Elysia instance | 1 : 1 | `.use(velora.plugin())`; native escape hatch `app.elysia` / `native()` (ADR-01) |
| `AppInstance` → auth/policy hooks | 1 : N | External Elysia plugins; produce `401` / `403` structured denials (FR-003) |
| Boundary scanner → `BoundaryDiagnostic` | 1 : N | Direct or transitive `app/` → `server/` import; exit `1` |
| Secret scanner → `SecretLeakDiagnostic` | 1 : N | Static env reference in `app/` or leaked value in client artifact / SSR HTML; exit `1` |
| `CliVerificationReport` → diagnostics | 1 : N | `diagnostics[]` contains `BoundaryDiagnostic`, `SecretLeakDiagnostic`, `RouteDiagnostic`, and other `VELORA_*` records |
| `CliVerificationReport` → `FeatureCompletenessRecord` | N : N | Verification evidence paths populate the 4-pillar slots for US1–US6 |

---

## 1. `VeloraConfig`

Declared configuration consumed by the minimal app entry (FR-001, ADR-01, R-01, R-02).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `name` | `string` | yes | Non-empty; package/artifact identity under `doct-velora` / `@doct-velora/*` (ADR-10); must not be bare `velora` |
| `rootDir` | `string` | yes | Absolute or repo-relative path to the app root; must exist |
| `appDir` | `string` | no (default `"app"`) | Directory containing client-safe route/application modules |
| `serverDir` | `string` | no (default `"server"`) | Directory containing server-only modules; must be disjoint from `appDir` |
| `sharedDir` | `string` | no (default `"shared"`) | Directory for contracts/schemas/serializable payloads (Constitution Principle I) |
| `routeGlob` | `string \| string[]` | no (default `"app/routes/**/*.tsx"`) | Resolves to route modules; deterministic sorted order |
| `routes` | `RouteModule[] \| RouteModuleFactory[]` | yes (one of `routes`/`routeGlob`) | Static assembly; **no dynamic route magic** so `typeof app`/Eden inference is preserved (ADR-06) |
| `boundary` | `BoundaryConfig` | no (defaults below) | Static guard policy |
| `hydration` | `HydrationMode` | no (default `false`) | Global default; per-route `config.hydration` overrides |
| `loaderTimeoutMs` | `number` (integer) | no (default `5000`) | `> 0`; per-route `config.loaderTimeoutMs` overrides (FR-007) |
| `build` | `BuildConfig` | no (defaults below) | Build pipeline selection (R-02) |
| `cli` | `CliConfig` | no (defaults below) | Machine contract options (R-05) |
| `env` | `EnvConfig` | no (defaults below) | Single-source env / secret declaration (R-02, R-04) |

### Nested types

```ts
type HydrationMode = false | true; // false = 0B framework JS default; true = opt-in CSR shell

interface BoundaryConfig {
  forbidden: readonly ['app/ -> server/'];          // fixed, non-overridable (Constitution VI)
  allowed: readonly ['server/ -> app/'];             // contracts & serializable payloads only
  aliases?: Record<string, string>;                  // tsconfig path aliases to resolve in graph
  barrels?: boolean;                                 // default true: follow index.ts re-exports
  sharedTransitive?: boolean;                        // default true: follow shared/ chains
  serverOnlyEnvPrefixes?: readonly string[];         // default ['VELORA_', 'SERVER_', 'DATABASE_']
  secretEnvNames?: readonly string[];                // explicit server-only secret keys
  secretValues?: readonly string[];                  // literal values to forbid in client artifacts
}

interface BuildConfig {
  defaultTool: 'vite';                               // fixed for Gate B (ADR-02)
  viteEnvironments: readonly ['client', 'ssr'];      // Vite 8 Environment API
  viteCommand: 'bun --bun --no-env-file ./node_modules/vite/bin/vite.js build';
  controlTool: 'bun-build';                          // control baseline only
  manifest: '.vite/manifest.json';                   // hashed asset lookup for hydration:true
  singleEnvLoader: true;                             // never both Bun preload and Vite loadEnv
}

interface CliConfig {
  schemaVersion: 1;
  stdout: 'json-only';                               // exactly 1 JSON document
  stderr: 'human-logs';
  exitCodes: { pass: 0; fail: 1; invalid: 2 };
}

interface EnvConfig {
  singleSource: 'bun' | 'vite';                      // exactly one loader injects .env
  exposeToClientPrefix: 'VITE_';                     // only explicitly public vars
  forbidInClient: readonly string[];                 // server-only env keys
}
```

**Validation rules**:
- `name` MUST use `doct-velora` or `@doct-velora/*`; violation → `VELORA_CONFIG_INVALID`, exit `2`.
- `routes` and `routeGlob` MUST NOT both be empty; `routeGlob` paths MUST be sorted lexicographically before registry construction for deterministic output (US2 AC1).
- `appDir`, `serverDir`, `sharedDir` MUST be pairwise disjoint.
- `boundary.forbidden` and `boundary.allowed` are immutable policy constants; config cannot weaken them (Principle VI / FR-010).
- `build.defaultTool` MUST be `'vite'`; `'bun-build'` may appear only as `controlTool` (ADR-02 / R-02).
- `env.singleSource` MUST be set explicitly; if unset, build fails with `VELORA_CONFIG_INVALID` rather than silently double-loading `.env`.
- Unparseable config → `VELORA_CONFIG_INVALID`, exit `2`, valid schema v1 JSON on `stdout` (FR-013).

---

## 2. `AppInstance`

The assembled Elysia-backed server entry holding declared config, framework plugin, auth/policy plugins, and escape hatch (FR-001–FR-004, ADR-01, ADR-06).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `config` | `Readonly<VeloraConfig>` | yes | Frozen at assembly; no runtime mutation |
| `elysia` | `Elysia` (`elysia@1.4.34`) | yes | Native instance returned by `native()` / `.elysia`; full `.ws()`, `sse()`, plugin surface |
| `plugin` | `() => Elysia` | yes | Framework plugin mountable via `.use(velora.plugin())`; internal plugins default `.as('scoped')` |
| `registry` | `Readonly<RouteRegistry>` | yes | Resolved at build/startup; never rebuilt per request |
| `authPolicy` | `AuthPolicyHook[]` | no | External Elysia plugins; must be mounted before protected routes respond |
| `clientType` | `type App = typeof app` | derived | Static type only; must remain inferable by `treaty<App>` (`@elysiajs/eden@1.4.9`), never `any` |

**Methods / operations**:
- `handle(request: Request): Promise<Response>` — in-process invocation (T4); delegates dispatch to Elysia, no custom HTTP router (FR-002).
- `native(): Elysia` — documented escape hatch for Elysia plugins and `Bun.serve`-specific capabilities (FR-001).
- `use(plugin)` — pass-through to the underlying Elysia instance with `.as('scoped')` default (ADR-01 / ADR-08 hard rule).
- `listen(options)` — loopback HTTP server for T6/T7/T8 real-server tests.

**Validation / behavior rules**:
- Unauthenticated request to a protected route → `401` with structured `VELORA_POLICY_DENIED`-compatible body, 0 stack traces (FR-003, US1 AC2).
- Authenticated principal lacking route policy → `403` with structured policy error body (FR-003, US1 AC3).
- Authorized request → typed JSON payload, `200`, `Content-Type: application/json` (US1 AC4).
- No custom HTTP router, WS/SSE protocol, UI engine, or bundler may be introduced (FR-017).

---

## 3. `RouteModule`

File-based unit exporting the four required symbols (FR-005, FR-006, US2, [`contracts/route-module.md`](./contracts/route-module.md)).

| Export | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `config` | `RouteConfig` | **yes** | Missing → `VELORA_ROUTE_INVALID` naming file + missing export; never defaulted or silently skipped (Edge Cases) |
| `metadata` | `RouteMetadata` | **yes** | Missing → `VELORA_ROUTE_INVALID` naming file + missing export; never defaulted |
| `loader` | `RouteLoader<TData>` | yes | Must honor declared timeout; throws/timeouts → structured `VELORA_LOADER_ERROR` / `VELORA_LOADER_TIMEOUT`, no stack/env/secret |
| `Page` | `RoutePage<TData>` | yes | Must be a renderable React `19.3.1` component accepting loader data |

### `RouteConfig`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `path` | `string` | yes | Canonical route path, starts with `/`; unique with `method` across registry |
| `method` | `'GET' \| 'POST' \| 'PUT' \| 'PATCH' \| 'DELETE'` | no (default `'GET'`) | Must be a valid Elysia HTTP method |
| `hydration` | `HydrationMode` | no (default `false`) | `false` → 0B framework JS; `true` → client entry + manifest-hashed bundle |
| `loaderTimeoutMs` | `number` (integer) | no (default `VeloraConfig.loaderTimeoutMs`) | `> 0`; enforced before stream opens |
| `seo` | `SeoMetadata` | yes | Required for declared SSR routes (FR-008) |

### `RouteMetadata`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `policy` | `'public' \| 'authenticated' \| string` | no (default `'public'`) | Policy key resolved by mounted auth/policy hooks; `401`/`403` on denial |
| `scope` | `'scoped' \| 'global'` | no (default `'scoped'`) | Elysia plugin encapsulation; `'global'` requires explicit opt-in (ADR-01/ADR-08) |
| `title` | `string` (optional alias/tag) | no | Human-readable route identifier for diagnostics |
| `tags` | `readonly string[]` | no | Static labels for verification reports |

### `SeoMetadata`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `title` | `string` | yes | Non-empty; serialized into `<title>` in initial HTML before JS |
| `description` | `string` | yes | Non-empty; serialized into `<meta name="description">` in initial HTML |
| `canonical` | `string` | yes | Absolute or canonical path URL; serialized into `<link rel="canonical">` in initial HTML |

### Loader & Page types

```ts
interface RouteContext {
  request: Request;
  params: Readonly<Record<string, string>>;
  principal: Readonly<Principal | null>;   // populated by mounted auth plugin
  signal: AbortSignal;                     // cancels on timeout or client disconnect
}

type RouteLoader<TData> = (ctx: RouteContext) => TData | Promise<TData>;

type RoutePage<TData> = (props: TData) => React.ReactElement; // React 19.3.1

interface StructuredRouteError {
  code: 'VELORA_LOADER_ERROR' | 'VELORA_LOADER_TIMEOUT' | 'VELORA_POLICY_DENIED' | 'VELORA_ROUTE_INVALID';
  message: string;                 // stable, non-sensitive human text
  status: number;                  // 401 | 403 | 404 | 408 | 500
  hint?: string;
}
```

**Validation rules (FR-006, FR-007, Edge Cases)**:
- Missing `config` or `metadata` export → registry rejects module with `VELORA_ROUTE_INVALID` including `file` and `missingExport`; startup does not proceed with that route.
- Duplicate `(path, method)` → `VELORA_ROUTE_INVALID`.
- Loader throws synchronously, rejects asynchronously, or exceeds `loaderTimeoutMs` → structured error with stable `VELORA_*` code, **0 stack traces, 0 env values, 0 secrets** in client-visible payload.
- Status is finalized from loader outcome **before** `renderToReadableStream` opens (FR-008, R-03); late render failures never turn a `200` stream into a truncated success page.
- For `hydration: true`, a declared hydration boundary must be present; mismatch or missing boundary → `VELORA_HYDRATION_MISMATCH` E2E failure (Edge Cases).

---

## 4. `RouteRegistry`

Deterministic build/startup-time map of validated route modules (FR-005, US2 AC1, ADR-05).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `version` | `1` | yes | Schema version for registry snapshots |
| `routes` | `readonly RegisteredRoute[]` | yes | Sorted by `(path, method)`; byte-identical across repeated runs and file orderings |
| `byKey` | `ReadonlyMap<string, RegisteredRoute>` | derived | Key = `${method}:${path}` |
| `resolvedAt` | `'build' \| 'startup'` | yes | Never `'request'` (Principle V) |
| `diagnostics` | `readonly RouteDiagnostic[]` | yes | Empty when valid; any error aborts assembly |

### `RegisteredRoute`

| Field | Type | Description |
| --- | --- | --- |
| `key` | `string` | `${method}:${path}` |
| `file` | `string` | Relative path to the route module |
| `config` | `Readonly<RouteConfig>` | Resolved path, method, hydration mode, timeout, SEO |
| `metadata` | `Readonly<RouteMetadata>` | Policy and routing attributes |
| `loader` | `RouteLoader<unknown>` | Resolved loader reference |
| `Page` | `RoutePage<unknown>` | Resolved renderable component |
| `assetManifest` | `readonly string[] \| null` | For `hydration: true`: manifest-hashed client entry/chunks; **must be `[]` or `null`** for `hydration: false` |

**Validation rules**:
- Deterministic: repeated resolution over identical fixtures (including permuted filesystem order) yields identical `routes` ordering and content.
- Every entry MUST have all four exports; no fallback `config` or `metadata` objects are synthesized.
- Registry resolution happens exactly once per build or startup; zero per-request discovery/allocation on the hot path.

---

## 5. `BoundaryDiagnostic`

Structured `VELORA_BOUNDARY_VIOLATION` record for direct or transitive `app/` → `server/` imports (FR-010, FR-011, US4 AC1–AC3, [`contracts/boundary-guard.md`](./contracts/boundary-guard.md)).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `code` | `'VELORA_BOUNDARY_VIOLATION'` | yes | Fixed for boundary violations (ADR-09 stable code) |
| `severity` | `'error'` | yes | Always error; never a warning-only pass (FR-011) |
| `file` | `string` | yes | Originating `app/` module that starts the forbidden chain |
| `line` | `number` (integer ≥ 1) | yes | 1-based source line of the originating import statement |
| `message` | `string` | yes | Describes direct or transitive `app/` → `server/` path |
| `hint` | `string` | yes | Actionable fix: move contract/type to `shared/`, remove server import, or invert dependency |
| `importChain` | `readonly string[]` | no | Ordered module chain from `file` to the `server/` target, useful for transitive diagnostics |
| `column` | `number` (integer ≥ 1) | no | 1-based column when available |

**Validation rules**:
- `server/` → `app/` imports of contracts/serializable payloads produce **no** `BoundaryDiagnostic` (US4 AC3).
- Transitive `app/` → `shared/` (or alias/barrel) → `server/` MUST be flagged with the same `code` and exit `1`, attributing `file`/`line` to the originating `app/` import (US4 AC2, Edge Cases).
- Integrated into both `check` and `build`; any diagnostic → exit `1`.

---

## 6. `SecretLeakDiagnostic`

Structured record for server-only env values or secret markers detected in `app/` sources or built client artifacts / SSR HTML (FR-011, US4 AC4, Edge Cases).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `code` | `'VELORA_SECRET_LEAK'` | yes | Stable `VELORA_*` code (ADR-09) |
| `severity` | `'error'` | yes | Always failing, never warning-only |
| `file` | `string` | yes | Source file or built client artifact / HTML path |
| `line` | `number \| null` | yes | 1-based line for source; `null` for minified/binary artifact matches |
| `message` | `string` | yes | Names the forbidden env key or category without echoing the secret value |
| `hint` | `string` | yes | Actionable fix: move access to `server/`, pass serializable data via `loader`, remove secret from client payload |
| `source` | `'ast' \| 'bundle' \| 'ssr-html'` | yes | Which layer detected the leak |
| `envName` | `string \| null` | no | Server-only env key, if applicable; value MUST never be included in the report |

**Validation rules**:
- Secret values MUST NOT appear in the diagnostic message, hint, or any client-visible payload (no secondary leak through reporting).
- Detection layers: (1) AST scan of `app/` sources for server-only env references, (2) post-build scan of client bundles, (3) scan of SSR HTML and inline serialized payloads.
- 0 leaks required for `check`, `build`, and client artifacts (SC-005); any leak → exit `1`.

---

## 7. `CliVerificationReport` (`schemaVersion: 1`)

Single JSON document on `stdout` for `doct-velora check|test|verify --json` (FR-012, FR-013, US5, R-05, [`contracts/cli-json-v1.schema.json`](./contracts/cli-json-v1.schema.json)).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `schemaVersion` | `1` (const) | yes | Exact literal `1` |
| `command` | `'check' \| 'test' \| 'verify'` | yes | Invoked command |
| `status` | `'pass' \| 'fail' \| 'invalid'` | yes | Maps 1:1 to `exitCode` (`pass→0`, `fail→1`, `invalid→2`) |
| `exitCode` | `0 \| 1 \| 2` | yes | `0` pass, `1` check/test/verify failure, `2` invalid invocation |
| `diagnostics` | `Diagnostic[]` | yes | Array (empty on pass); deterministic sort by `(code, file, line)` |
| `summary` | `CliSummary` | yes | Counts + machine-readable outcome details |

### `Diagnostic` (discriminated union)

```ts
type Diagnostic =
  | BoundaryDiagnostic
  | SecretLeakDiagnostic
  | {
      code: 'VELORA_ROUTE_INVALID' | 'VELORA_LOADER_ERROR' | 'VELORA_LOADER_TIMEOUT'
          | 'VELORA_POLICY_DENIED' | 'VELORA_CONFIG_INVALID' | 'VELORA_CLI_INVALID_FLAG'
          | 'VELORA_HYDRATION_MISMATCH' | 'VELORA_BUILD_FAILED' | 'VELORA_TEST_FAILED';
      severity: 'error' | 'warning';
      file: string | null;
      line: number | null;
      message: string;
      hint?: string;
    };
```

### `CliSummary`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `errors` | `number` (integer ≥ 0) | yes | Count of `severity: "error"` diagnostics |
| `warnings` | `number` (integer ≥ 0) | yes | Count of `severity: "warning"` diagnostics |
| `checksRun` | `number` (integer ≥ 0) | yes | Number of discrete checks/tests/verifications executed |
| `checksPassed` | `number` (integer ≥ 0) | yes | `<= checksRun`; `=== checksRun` iff `status === 'pass'` |
| `durationMs` | `number` (≥ 0) | no | Wall-clock duration of the invocation |
| `artifacts` | `readonly string[]` | no | Paths to generated reports/evidence |

**Validation rules**:
- `stdout` MUST contain exactly one parseable JSON document; 0 mixed stdout pollution even when a runner writes logs to stdout (those bytes are redirected to `stderr`).
- `stderr` carries all human-readable logs.
- `schemaVersion: 1` JSON MUST be emitted for exit `0`, `1`, and `2`; invalid flags produce `VELORA_CLI_INVALID_FLAG` with `status: "invalid"`, `exitCode: 2`.
- All `VELORA_*` codes are stable across patch versions (ADR-09).

---

## 8. `FeatureCompletenessRecord`

Per-feature (US1–US6) 4-pillar evidence record enforcing ADR-11 / Constitution v1.1.1 Principle VIII (FR-016, SC-008–SC-012).

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `featureId` | `'US1' \| 'US2' \| 'US3' \| 'US4' \| 'US5' \| 'US6'` | yes | One record per user story |
| `title` | `string` | yes | Matches `spec.md` story heading |
| `documentation` | `PillarRecord` | yes | Architecture/flow, contract/API, configuration, known limits, repro steps |
| `tests` | `PillarRecord` | yes | Unit, integration, edge/error, E2E/browser where UI/SSR applies; 0 skipped/disabled |
| `benchmarks` | `PillarRecord` | yes | Reproducible scenario, versions, HW/OS, commands, raw numbers vs baseline; or `NOT RUN` / `N/A` + reason |
| `evaluation` | `EvaluationRecord` | yes | Trade-offs, criteria & budget check, risks/bottlenecks, explicit verdict |
| `verdict` | `'Pass' \| 'Adjust' \| 'Defer' \| 'Reject'` | yes | Required before the story is Done or Gate B exits |

### `PillarRecord`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `status` | `'complete' \| 'NOT RUN' \| 'N/A'` | yes | `NOT RUN`/`N/A` requires non-empty `reason`; not permitted to mask runnable work |
| `artifactPaths` | `readonly string[]` | yes | Concrete repo paths, or `[]` only with `NOT RUN`/`N/A` + reason |
| `reason` | `string \| null` | no | Mandatory when `status` is `NOT RUN` or `N/A` |
| `commands` | `readonly string[]` | no | Exact verification commands and exit statuses |

### `EvaluationRecord`

| Field | Type | Required | Validation rule |
| --- | --- | --- | --- |
| `tradeOffs` | `string` | yes | Explicit design trade-offs with rationale |
| `criteriaCheck` | `string` | yes | Per-acceptance-criterion & budget (`<= 5%` overhead, 0B JS, 0 leaks, etc.) check |
| `risks` | `readonly string[]` | yes | Discovered risks/bottlenecks |
| `verdict` | `'Pass' \| 'Adjust' \| 'Defer' \| 'Reject'` | yes | Evidence-backed conclusion |
| `evidencePaths` | `readonly string[]` | yes | Raw benchmark JSON, test logs, SBOM, etc. |

**Validation rules (SC-008–SC-012)**:
- All 4 pillars MUST be present for each of US1–US6; a story with any pillar missing or with an unjustified `NOT RUN`/`N/A` cannot be marked Done.
- Planned deliverable paths follow `spec.md` § "Per-Feature Completeness Matrix" (Documentation `docs/research/gate-b/usN-*.md`, Tests `tests/*`, Benchmarks `bench/usN-*.ts` + `docs/research/gate-b/raw/usN-*.json`, Evaluation `docs/research/gate-b/usN-*.md#evaluation`); `/speckit-tasks` and `/speckit-implement` confirm and fill them.
- US6's evaluation MUST additionally record deferred ADR-08 (AST vs runtime manifest) and ADR-07 (process isolation) criteria plus explicit Gate B pivot signals (R-06, US6 AC5).

---

## State Transitions

### A. Route Lifecycle

```text
Discovered ──validate exports──> Validated ──register in registry──> Registered
     │                                │                                   │
     │ missing config/metadata        │ duplicate key / invalid SEO       │ request arrives
     ▼                                ▼                                   ▼
  Errored                           Errored                       LoaderResolved
  (VELORA_ROUTE_INVALID,            (VELORA_ROUTE_INVALID,             │
   startup aborts for route)         startup aborts for route)         ├── loader throw/timeout
                                                                      │   ▼
                                                                      │  Errored
                                                                      │  (VELORA_LOADER_ERROR /
                                                                      │   VELORA_LOADER_TIMEOUT,
                                                                      │   status finalized pre-stream)
                                                                      │
                                                                      └── success, status 200 finalized
                                                                              ▼
                                                                          Streamed
                                                                     (renderToReadableStream;
                                                                      hydration:false → 0B JS;
                                                                      hydration:true → CSR shell +
                                                                      manifest-hashed bundle;
                                                                      post-stream error → boundary,
                                                                      never truncated 200 success)
```

| From | To | Trigger | Guard / Output |
| --- | --- | --- | --- |
| `Discovered` | `Validated` | Route module parsed at build/startup | All 4 exports (`config`, `loader`, `metadata`, `Page`) present; `seo` complete |
| `Discovered` / `Validated` | `Errored` | Missing `config` or `metadata`, duplicate `(path, method)` | `VELORA_ROUTE_INVALID` with `file` + `missingExport`; route not registered |
| `Validated` | `Registered` | Registry built deterministically | Sorted by `(path, method)`; resolved once, never per request |
| `Registered` | `Errored` | Auth/policy denial or loader throw/timeout | `401`/`403` (`VELORA_POLICY_DENIED`) or `500`/`408` (`VELORA_LOADER_ERROR`/`VELORA_LOADER_TIMEOUT`); status locked before stream; 0 stack/env/secret |
| `Registered` | `LoaderResolved` | Pre-flight loader completes within `loaderTimeoutMs` | Status `200` locked; SEO metadata + loader data ready |
| `LoaderResolved` | `Streamed` | `renderToReadableStream` invoked | `<title>`, `<meta description>`, canonical in initial HTML; 0B framework JS or opt-in hash-manifest CSR shell |

### B. CLI Run Lifecycle

```text
Invoked ──parse args/config──> Parsed ──dispatch command──> Running ──collect diagnostics──> Reported
    │                             │                            │
    │ unknown flag / malformed    │ unparseable config         │ check/test/verify failure
    ▼                             ▼                            ▼
 Invalid (exit 2)             Invalid (exit 2)             Fail (exit 1)
 VELORA_CLI_INVALID_FLAG      VELORA_CONFIG_INVALID        VELORA_* diagnostics
 JSON v1 on stdout            JSON v1 on stdout            JSON v1 on stdout
                                                           human logs on stderr
                                                                │
                                                           all green
                                                                ▼
                                                        Pass (exit 0)
                                                        JSON v1 on stdout
```

| From | To | Trigger | Guard / Output |
| --- | --- | --- | --- |
| `Invoked` | `Parsed` | Flags and config parse cleanly | `--json` contract active; stdout captured for single-document emission |
| `Invoked` / `Parsed` | `Invalid` | Unknown flag, missing required option, unparseable config | `status: "invalid"`, `exitCode: 2`, `VELORA_CLI_INVALID_FLAG` or `VELORA_CONFIG_INVALID`, schema v1 JSON on `stdout` |
| `Parsed` | `Running` | `check` / `test` / `verify` dispatched | Boundary guard (AST transitive + secret scanner) runs in both `check` and `build`; runner stdout redirected to `stderr` |
| `Running` | `Fail` | ≥ 1 error diagnostic | `status: "fail"`, `exitCode: 1`, sorted `VELORA_*` diagnostics, 0 mixed stdout pollution |
| `Running` | `Pass` | 0 error diagnostics | `status: "pass"`, `exitCode: 0`, `diagnostics: []`, `summary.errors === 0` |

### C. Boundary Guard Lifecycle

```text
Sources/Artifacts ──AST parse (no execution)──> ImportGraph ──transitive DFS from app/──> BoundaryDiagnostics
                  └──static env + bundle/HTML scan─────────────────────────────────────> SecretLeakDiagnostics
                                                                                              │
                                                                     any error diagnostic ───┴── none ──> Pass (exit 0)
                                                                              ▼
                                                                       Fail (exit 1)
                                                                       VELORA_BOUNDARY_VIOLATION /
                                                                       VELORA_SECRET_LEAK
```

---

## Non-Entities & Scope Boundaries

- No `User` / identity / session entity: auth and policy are supplied by mounted Elysia plugins (Spec Assumptions, FR-003); only a `Principal` shape in `RouteContext` is referenced.
- No database / ORM / distributed queue / realtime broker entities: Gate B is local single-process (Spec Assumptions, FR-017); ADR-07 isolation remains deferred with criteria recorded in [`research.md`](./research.md#r-06-deferred-adr-08-ast-vs-runtime--adr-07-process-isolation).
- No Gate C scoped context manifest entity: deferred to Gate C (Spec Out of Scope); ADR-08 PoC only records evaluation criteria.
