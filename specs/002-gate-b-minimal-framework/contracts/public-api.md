# Public API Contract: `@doct-velora/*`

**Branch**: `002-gate-b-minimal-framework`
**Spec**: [`../spec.md`](../spec.md) | **Research**: [`../research.md`](../research.md) | **Data Model**: [`../data-model.md`](../data-model.md)
**Distribution identity (ADR-10)**: `doct-velora` (root CLI package) + `@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`.
**Pinned upstream (Gate A verified; TypeScript nâng cho Gate B; ADR-13 100% Bun)**: `elysia@1.4.34`, `@elysiajs/eden@1.4.9`, `react@19.3.1`, `react-dom@19.3.1`, `vite@8.4.6`, `typescript@7.1.2`, Bun `1.5.0`; Node `N/A` cho Gate B+ (chỉ historical Gate A).

> **Governance**: No custom HTTP router, UI engine, bundler, LLM SDK, distributed queue, or database/ORM (FR-017). Every internal Elysia plugin defaults to `.as('scoped')`; `'global'` is explicit opt-in (ADR-01, ADR-08).

---

## 1. `@doct-velora/core`

Runtime-agnostic core: configuration, deterministic route registry, static boundary guard, and shared contracts. No HTTP socket, no React, no Elysia import at runtime (types only where necessary).

```ts
export type HydrationMode = false | true;

export interface VeloraConfig {
  readonly name: string;                         // doct-velora or @doct-velora/*
  readonly rootDir: string;
  readonly appDir?: string;                      // default "app"
  readonly serverDir?: string;                   // default "server"
  readonly sharedDir?: string;                   // default "shared"
  readonly routeGlob?: string | readonly string[];
  readonly routes?: readonly RouteModule[];
  readonly boundary?: BoundaryConfig;
  readonly hydration?: HydrationMode;            // default false
  readonly loaderTimeoutMs?: number;             // default 5000, > 0
  readonly build?: BuildConfig;
  readonly cli?: CliConfig;
  readonly env?: EnvConfig;
}

export interface BoundaryConfig {
  readonly forbidden: readonly ['app/ -> server/'];   // immutable
  readonly allowed: readonly ['server/ -> app/'];     // immutable
  readonly aliases?: Readonly<Record<string, string>>;
  readonly barrels?: boolean;                         // default true
  readonly sharedTransitive?: boolean;                // default true
  readonly serverOnlyEnvPrefixes?: readonly string[];
  readonly secretEnvNames?: readonly string[];
  readonly secretValues?: readonly string[];
}

export interface BuildConfig {
  readonly defaultTool: 'vite';                  // fixed (ADR-02)
  readonly viteEnvironments: readonly ['client', 'ssr'];
  readonly viteCommand: 'bun --bun --no-env-file ./node_modules/vite/bin/vite.js build';
  readonly controlTool: 'bun-build';
  readonly manifest: '.vite/manifest.json';
  readonly singleEnvLoader: true;
}

export interface CliConfig {
  readonly schemaVersion: 1;
  readonly stdout: 'json-only';
  readonly stderr: 'human-logs';
  readonly exitCodes: { readonly pass: 0; readonly fail: 1; readonly invalid: 2 };
}

export interface EnvConfig {
  readonly singleSource: 'bun' | 'vite';         // exactly one loader injects .env
  readonly exposeToClientPrefix: 'VITE_';
  readonly forbidInClient: readonly string[];
}

/** Load declared configuration once at app entry. Invalid config throws VeloraConfigError (VELORA_CONFIG_INVALID). */
export function loadConfig(input: string | Partial<VeloraConfig>): Readonly<VeloraConfig>;

/** Deterministic, build/startup-time registry resolution. Never call per request (FR-005). */
export function createRouteRegistry(
  config: Readonly<VeloraConfig>,
  options?: { readonly resolvedAt?: 'build' | 'startup' }
): Readonly<RouteRegistry>;

export interface RouteRegistry {
  readonly version: 1;
  readonly routes: readonly RegisteredRoute[];   // sorted by (path, method)
  readonly byKey: ReadonlyMap<string, RegisteredRoute>;
  readonly resolvedAt: 'build' | 'startup';
  readonly diagnostics: readonly Diagnostic[];
}

export interface RegisteredRoute {
  readonly key: string;                          // `${method}:${path}`
  readonly file: string;
  readonly config: Readonly<RouteConfig>;
  readonly metadata: Readonly<RouteMetadata>;
  readonly loader: RouteLoader<unknown>;
  readonly Page: RoutePage<unknown>;
  readonly assetManifest: readonly string[] | null; // [] | null when hydration:false
}

/** Static boundary + secret isolation guard used by `check` and `build` (FR-010, FR-011). */
export interface BoundaryScanOptions {
  readonly config: Readonly<VeloraConfig>;
  readonly files?: readonly string[];            // default: entire workspace source tree
  readonly artifacts?: readonly string[];        // client dist + captured SSR HTML
  readonly tsconfigPath?: string;                // alias resolution
}

export interface BoundaryScanResult {
  readonly boundaryDiagnostics: readonly BoundaryDiagnostic[];
  readonly secretLeakDiagnostics: readonly SecretLeakDiagnostic[];
  readonly filesScanned: number;
  readonly ok: boolean;                          // true iff both arrays are empty
}

export function scanBoundary(options: BoundaryScanOptions): Promise<BoundaryScanResult>;

/** Minimal renderer interface (ADR-05); React 19 implementation lives in @doct-velora/renderer-react. */
export interface VeloraRenderer {
  render(request: Request, ctx: RenderContext): ReadableStream<Uint8Array>;
}

export interface RenderContext {
  readonly config: Readonly<VeloraConfig>;
  readonly route: Readonly<RegisteredRoute>;
  readonly data: unknown;
  readonly principal: Readonly<Principal> | null;
}

/** Stable diagnostic codes (ADR-09); never change meaning across patch versions. */
export type VeloraErrorCode =
  | 'VELORA_BOUNDARY_VIOLATION'
  | 'VELORA_SECRET_LEAK'
  | 'VELORA_ROUTE_INVALID'
  | 'VELORA_LOADER_ERROR'
  | 'VELORA_LOADER_TIMEOUT'
  | 'VELORA_POLICY_DENIED'
  | 'VELORA_CONFIG_INVALID'
  | 'VELORA_CLI_INVALID_FLAG'
  | 'VELORA_HYDRATION_MISMATCH'
  | 'VELORA_BUILD_FAILED'
  | 'VELORA_TEST_FAILED';
```

**Invariants**:
- `createRouteRegistry` rejects any module missing `config` or `metadata` with `VELORA_ROUTE_INVALID` naming `file` and `missingExport`; never synthesizes defaults (FR-006).
- `scanBoundary` parses ASTs without executing app code, follows direct + transitive `app/` → `server/` chains (including `shared/`, aliases, barrels), and attributes the violation to the originating `app/` import (`file`, `line`, `hint`).
- `scanBoundary` also scans `app/` sources for server-only env references and post-build client bundles/SSR HTML for leaked secret values, env markers, and stack traces; any finding sets `ok: false`.

---

## 2. `@doct-velora/transport-elysia`

Thin Elysia `1.4.34` adapter with a documented native escape hatch (ADR-01, FR-001–FR-004).

```ts
import type { Elysia } from 'elysia';

export interface Principal {
  readonly id: string;
  readonly roles: readonly string[];
  readonly [claim: string]: unknown;
}

export type PolicyHook = (ctx: {
  readonly principal: Readonly<Principal> | null;
  readonly policy: string;
  readonly request: Request;
}) => boolean | Promise<boolean>;

export interface VeloraPluginOptions {
  readonly config: Readonly<VeloraConfig>;
  readonly registry?: Readonly<RouteRegistry>;   // resolved at startup if omitted
  readonly policy?: PolicyHook;                  // supplied by mounted auth/policy plugin
}

export interface VeloraApp {
  /** Assembled Elysia instance. Native escape hatch — no portable wrapper. */
  readonly elysia: Elysia;
  /** Framework plugin mountable via `.use(velora.plugin())`; defaults `.as('scoped')`. */
  readonly plugin: () => Elysia;
  readonly registry: Readonly<RouteRegistry>;
  /** In-process invocation for T4, SSR pre-flight, and CLI tests. */
  handle(request: Request): Promise<Response>;
  /** Documented escape hatch: returns the raw Elysia 1.4.34 instance for .ws(), sse(), Bun.serve hooks. */
  native(): Elysia;
  /** Pass-through to Elysia `.use()`; internal plugins default `.as('scoped')`. */
  use<const T extends Elysia>(plugin: T): VeloraApp & { readonly elysia: T };
  listen(options?: { port?: number; hostname?: string }): Promise<{ port: number; stop(): Promise<void> }>;
}

export function createApp(options: VeloraPluginOptions): VeloraApp;
```

### Native escape hatch & auth/policy hooks

```ts
import { Elysia } from 'elysia';
import { treaty } from '@elysiajs/eden';
import { createApp } from '@doct-velora/transport-elysia';

const app = createApp({ config });

// External Elysia auth/policy plugins mount directly — no Velora identity provider.
const secured = app.native()
  .use(authPlugin)       // populates principal, returns 401 when absent
  .use(policyPlugin)     // enforces route policy, returns 403 on denial
  .use(app.plugin());

// Escape hatch for Elysia-native realtime / Bun.serve capabilities:
secured.ws('/stream', { /* Elysia 1.4.34 native .ws() */ });
secured.get('/health', () => ({ ok: true }));

export type App = typeof secured;
export const client = treaty<App>('http://127.0.0.1:3000');
```

**Typed inference contract (FR-004, ADR-06)**:
- `export type App = typeof <assembled Elysia instance>` MUST be statically inferable by `treaty<App>` (`@elysiajs/eden@1.4.9`) with **zero codegen** and no `any` degradation.
- Route assembly MUST remain static (explicit imports/registrations); no dynamic-import route magic.
- Standard Schema / TypeBox is the single source of truth for request/response validation; no `as any` suppression.
- Unauthenticated protected request → `401`, unauthorized → `403`, both with structured `VELORA_POLICY_DENIED`-compatible body and **0 stack traces** (FR-003).
- No custom HTTP router: all dispatch delegates to Elysia (FR-002).

---

## 3. `@doct-velora/renderer-react`

React `19.3.1` streaming SSR, SEO metadata, zero-JS default, and opt-in CSR Shell (ADR-04, ADR-05, R-03).

```ts
import type { ReadableStream } from 'node:stream/web';
import type { VeloraRenderer, RenderContext, RegisteredRoute, VeloraConfig } from '@doct-velora/core';

export interface SsrResult {
  readonly status: 200;
  readonly headers: { readonly 'content-type': 'text/html; charset=utf-8' };
  readonly body: ReadableStream<Uint8Array>;
}

export interface StructuredRouteError {
  readonly code: 'VELORA_LOADER_ERROR' | 'VELORA_LOADER_TIMEOUT'
               | 'VELORA_POLICY_DENIED' | 'VELORA_ROUTE_INVALID';
  readonly status: 401 | 403 | 404 | 408 | 500;
  readonly message: string;
  readonly hint?: string;
}

/** Pre-flight: resolve policy + loader with timeout BEFORE opening the stream. */
export function prepareSsr(
  request: Request,
  route: Readonly<RegisteredRoute>,
  ctx: { readonly config: Readonly<VeloraConfig>; readonly principal: unknown; readonly policyHook?: unknown }
): Promise<{ ok: true; context: RenderContext } | { ok: false; error: StructuredRouteError; response: Response }>;

/** Implements @doct-velora/core VeloraRenderer using React 19 renderToReadableStream. */
export function createReactRenderer(options?: {
  readonly manifestPath?: '.vite/manifest.json';
}): VeloraRenderer;

export function renderHtml(
  request: Request,
  ctx: RenderContext
): Promise<SsrResult>;
```

**Rendering contract**:
1. **Status finalization (FR-008, US3 AC4)**: `prepareSsr` enforces `loaderTimeoutMs` and catches throws/rejections; status (`200` or structured error) is locked before `renderToReadableStream` begins. No loader failure may turn a `200` stream into a truncated success page.
2. **SEO in initial HTML (FR-008, SC-004)**: `<title>`, `<meta name="description">`, `<link rel="canonical">`, and server-rendered content appear in the first streamed HTML bytes, verifiable with JavaScript disabled.
3. **Zero-JS default (`hydration: false`, FR-009, SC-003)**: exactly **0B framework JS** — no React runtime, no hydration entry, no framework client chunk, no framework inline bootstrap. `assetManifest` is `[]`/`null`.
4. **Opt-in CSR Shell (`hydration: true`, FR-009, SC-003)**: embeds client entry + chunks resolved via `.vite/manifest.json` content hashes, a declared hydration boundary, and safely escaped serialized loader data (`<` → `\u003c`). Hydration uses `react-dom@19.3.1` `hydrateRoot`; mismatch or missing boundary produces `VELORA_HYDRATION_MISMATCH`.
5. **Error payload hygiene (FR-007, SC-002)**: structured error responses contain stable `VELORA_*` code and non-sensitive message only — 0 stack traces, 0 env values, 0 secrets. Post-stream render errors handled by error boundary + telemetry, never leaking stack to client.

---

## 4. `@doct-velora/cli` (binary `doct-velora`)

Machine-readable verification CLI (ADR-09, FR-012, FR-013, R-05, [`cli-json-v1.schema.json`](./cli-json-v1.schema.json)).

```ts
export type CliCommand = 'check' | 'test' | 'verify';

export interface CliInvocation {
  readonly command: CliCommand;
  readonly json: true;                            // --json (default for agent consumers)
  readonly configPath?: string;
}

/** Execute a verification command and return the exact report written to stdout. */
export function runCli(invocation: CliInvocation): Promise<{
  readonly report: CliVerificationReport;         // schemaVersion: 1
  readonly exitCode: 0 | 1 | 2;
  readonly stderrLogs: readonly string[];
}>;

export interface CliVerificationReport {
  readonly schemaVersion: 1;
  readonly command: CliCommand;
  readonly status: 'pass' | 'fail' | 'invalid';
  readonly exitCode: 0 | 1 | 2;
  readonly diagnostics: readonly Diagnostic[];    // sorted by (code, file, line)
  readonly summary: {
    readonly errors: number;
    readonly warnings: number;
    readonly checksRun: number;
    readonly checksPassed: number;
    readonly durationMs?: number;
    readonly artifacts?: readonly string[];
  };
}
```

### Commands

| Command | Behavior | Integrated checks |
| --- | --- | --- |
| `doct-velora check --json` | Static config + route registry + AST transitive boundary guard + static env reference scan + bundle/SSR HTML secret scan | `scanBoundary` (R-04), registry validation (FR-006) |
| `doct-velora build --json` | Pre-build AST boundary scan, Bun-only Vite build (`bun --bun --no-env-file ./node_modules/vite/bin/vite.js build`), post-build client artifact scan | `scanBoundary` (R-04), `BuildConfig.viteCommand` |
| `doct-velora test --json` | Executes T1–T8 verification suites, capturing runner stdout to stderr | Unit, integration, E2E; 0 skipped/disabled |
| `doct-velora verify --json` | End-to-end verification: `check` + `test` + build/baseline + 4-pillar completeness matrix | All of the above + SBOM/license + ADR-08/ADR-07 criteria |

**Stream & exit contract (FR-012, FR-013, SC-006)**:
- `stdout`: **exactly one** JSON document matching `cli-json-v1.schema.json`; 0 mixed stdout pollution (runner/third-party stdout is redirected to `stderr`).
- `stderr`: all human-readable logs and diagnostics.
- `exitCode`: `0` (`pass`), `1` (`fail`, ≥ 1 `VELORA_*` error diagnostic), `2` (`invalid`, unknown flag / unparseable config / malformed invocation, `VELORA_CLI_INVALID_FLAG` or `VELORA_CONFIG_INVALID`).
- Reports are byte-deterministic for identical inputs (sorted diagnostics, stable field order).
