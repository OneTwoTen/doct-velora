# Phase 0 Research: Gate B — Minimal Framework

**Branch**: `002-gate-b-minimal-framework`
**Spec**: [`spec.md`](./spec.md)
**Constitution**: `.specify/memory/constitution.md` v1.1.1 (ADR-11, ADR-12)
**Entry condition**: Gate A PASS on Bun `1.5.0` — [`docs/research/gate-a/evidence.md`](../../docs/research/gate-a/evidence.md)
**Date**: 2026-12-29 (Asia/Saigon)

> **Evidence discipline (Constitution Principle IV)**: Every version, command, and behavior cited below is either (a) a Gate A verified fact with its evidence path, (b) an accepted ADR decision, or (c) an explicitly labeled **design decision / hypothesis** for Gate B. No Gate B performance number is claimed before measurement; all Gate B benchmarks are `NOT RUN` until `/speckit-implement` produces raw output under `docs/research/gate-b/raw/`.

## Environment Baseline (Gate A Facts — Bun `1.5.0`)

| Item | Value | Evidence |
| --- | --- | --- |
| Bun | `1.5.0` (`bun-v1.5.0`) | `docs/research/gate-a/evidence.md` §1 |
| Node (Vite CLI) | `v22.23.1` | `docs/research/gate-a/evidence.md` §1 |
| OS / Arch | `Darwin DoCT-MAC 27.2.0 ... RELEASE_ARM64_T8132 arm64` (`uname -a`) | `docs/research/gate-a/evidence.md` §1 |
| Playwright Chromium | `v1260` (Chrome for Testing `161.0.8219.4`) | `docs/research/gate-a/evidence.md` §1 |
| Lockfile | `spikes/gate-a/bun.lock` (48 packages, `--frozen-lockfile`) | `docs/research/gate-a/evidence.md` §1 |

---

## R-01: Workspace Package Topology

**Decision**: Adopt a Bun workspaces monorepo with four publishable packages plus a root CLI wrapper, using ADR-10 distribution identity:

```text
package.json                     # root workspaces = ["packages/*"], bin: doct-velora (ADR-10)
bun.lock                         # exact pinned versions (--frozen-lockfile)
packages/
├── core/                        # @doct-velora/core        — config, route registry, boundary guard, contracts
├── transport-elysia/            # @doct-velora/transport-elysia — Elysia plugin, escape hatch, API/auth hooks
├── renderer-react/              # @doct-velora/renderer-react — streaming SSR, SEO, CSR shell/hydration
└── cli/                         # @doct-velora/cli         — check/test/verify machine contract
```

- Root package name / binary: `doct-velora` (ADR-10 Accepted). All scoped packages under `@doct-velora/*`; "Velora" remains prose-only, never an npm package or scope name.
- Dependency direction is strictly acyclic: `cli → {core, transport-elysia, renderer-react}`, `transport-elysia → core`, `renderer-react → core`, `core → (no workspace deps)`. No circular workspace imports.
- Bun workspaces (`workspaces: ["packages/*"]`) with a single root `bun.lock`, installed with `bun install --frozen-lockfile`; exact version pins in every `package.json` (no `^`/`~` ranges for direct dependencies). Root `package.json` exports the `doct-velora` CLI binary that delegates to `@doct-velora/cli`.
- No `packages/` directory existed in Gate A (`AGENTS.md`: "do not create yet — Gate B+"); Gate B is the first phase permitted to create it.

**Rationale**:
- ADR-10 explicitly names `@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli` and `doct-velora` as the CLI/root package, eliminating the npm name collision and `@velora-dex/sdk` supply-chain taint (R5/B1 closed).
- ADR-01 (Accepted Provisional) requires "core thuần TS + thin Elysia adapter + native escape hatch"; splitting `core` from `transport-elysia` keeps core unit-testable without a socket while preserving 100% of Elysia `1.4.34` and Eden `1.4.9` inference.
- ADR-05 requires a minimal renderer interface with React `19.3.1` as the only verified implementation; isolating `renderer-react` enforces that boundary physically rather than by convention.
- Exact lockfile pinning satisfies FR-014 / SC-007 and is already proven reproducible on Bun `1.5.0` (`spikes/gate-a/bun.lock`, `bun install --frozen-lockfile` exit `0`).
- A single root `bun.lock` prevents version skew of `elysia` / `@elysiajs/eden` / `react` across workspace packages, which would break `treaty<App>` end-to-end inference (ADR-06 / R3).

**Alternatives considered**:
1. **Single unscoped package `doct-velora` containing everything** — fewer publishable units and no workspace links, but collapses the ADR-01 core/adapter and ADR-05 renderer boundaries into one module graph, making static boundary enforcement (R-04) indistinguishable from internal imports and forcing CLI consumers to pull React+Elysia even for `check`. Rejected.
2. **Five or more fine-grained packages** (e.g. `@doct-velora/schema`, `@doct-velora/boundary`, `@doct-velora/config`) — better tree-shaking, but multiplies publish/version coordination before any external consumer exists and increases cross-package type-inference risk for Eden (ADR-06). Deferred.
3. **npm/yarn/pnpm workspaces** — viable, but Bun `1.5.0` is the pinned runtime (ADR-12), `bun.lock` is already verified in Gate A, and pnpm's strict symlink layout adds a second package manager to the toolchain. Rejected.
4. **Unpinned caret ranges** — contradicts FR-014 exact pinning and Constitution Principle IV reproducibility. Rejected.

---

## R-02: Build Pipeline — Vite 8 Environment API (default) + `Bun.build` (control)

**Decision**:
- **Default build path (historical Phase 0 design)**: Vite `8.4.6` Environment API with explicit `client` and `ssr` environments, originally designed as `node ./node_modules/vite/bin/vite.js build` on Node `v22.23.1`; **superseded for Gate B+ by ADR-13** (`bun --bun --no-env-file ./node_modules/vite/bin/vite.js build`).
- **Control baseline**: `Bun.build` on Bun `1.5.0` against the same Gate B fixture; both builds succeed and their exact versions, commands, outputs, caveats, and raw numbers are recorded factually (FR-015, SC-007 / US6).
- **Single `.env` source**: Bun preloads `.env` into `process.env` before Vite `loadEnv()`; Gate B must guarantee only one loader injects env values (Gate A experiment proved double-loading with `gate-a-sentinel-do-not-expose`, `docs/research/gate-a/evidence.md` §4). Server-only env never enters `VITE_*` or client environment.
- Gate B builds emit a `.vite/manifest.json` for content-hashed asset lookup; `Bun.build` control emits no equivalent manifest (Gate A fact).

**Rationale**:
- ADR-02 (`Accepted (Provisional)`) already selected this exact path: Vite `8.4.6` on Node `v22.23.1` to avoid the proven `.env` double-loading and Node-internals plugin caveats of `bun --bun vite`, while retaining the Environment API for SSR.
- Gate A measured (Bun `1.5.0`) `Bun.build` median `7.24 ms` vs Vite `120.64 ms` (`16.661×` faster) but `628,070 B` vs `228,205 B` output and **no `.vite/manifest.json`** (`docs/research/gate-a/raw/us5-build-compare.json`). Manifest-hashed asset resolution for opt-in hydration (R-03) depends on Vite's environment/manifest output; therefore speed alone is insufficient to flip the default.
- Vite `client` / `ssr` environments map directly onto the static boundary: the `ssr` environment may import `server/`, the `client` environment must not (R-04). This gives the guard a concrete build-time enforcement point integrated into both `check` and `build`.
- `Bun.build` remains a recorded control so a future ADR can revisit the default only with reproducible evidence, per ADR-02 Revisit Trigger.

**Alternatives considered**:
1. **`bun --bun vite`** — single runtime process, but Gate A/ADR-02 confirmed `.env` double-loading and risk of breaking plugins relying on deep Node internals. Rejected.
2. **`Bun.build` as default** — fastest measured build, but no Environment API equivalent, no manifest for hashed client entries (FR-009 / R-03), and larger output on the Gate A fixture. Kept strictly as control baseline, not default.
3. **esbuild / webpack / custom bundler** — violates Constitution "no custom bundler" / upstream integration rule and lacks Vite's SSR environment model. Rejected.
4. **Skip control build** — violates FR-015 and SC-007's documented comparison requirement. Rejected.

---

## R-03: Streaming SSR Status Finalization, Zero-JS Default & Opt-In CSR Shell

**Decision**:
- **Status finalization before stream (ADR-04 option 1)**: For every SSR route, resolve policy and execute `loader` (with its declared timeout) **before** calling React 19.3.1 `renderToReadableStream`. HTTP status/headers are finalized from the pre-flight outcome:
  - `401` / `403` from mounted auth/policy hooks → structured `VELORA_POLICY_DENIED`-compatible JSON/HTML error body, no stack.
  - `loader` throw or timeout → stable `VELORA_LOADER_ERROR` / `VELORA_LOADER_TIMEOUT` structured error response (status `500` or declared error status), no stack/env/secret.
  - `404` for unknown/invalid route params → structured error before any byte is streamed.
  - Only after success → stream HTML with `Content-Type: text/html` and status `200`; a late post-stream render failure is handled inside a server error boundary + telemetry and never truncates a `200` into a fake success page (FR-008, US3 AC4, Edge Cases).
- **Zero-JS default (`hydration: false`)**: Emit **0B framework JS** — no React runtime, no hydration entry, no framework client chunk, no framework inline bootstrap script. HTML contains `<title>`, `<meta description>`, canonical `<link rel="canonical">`, and server-rendered content in the initial stream before any JS executes (SC-003, SC-004). Verified both by HTML asset-reference inspection and browser network trace with JS disabled.
- **Opt-in CSR Shell (`hydration: true`)**: Embed the client entry reference resolved through the Vite manifest-hashed bundle (`client` environment), plus the minimal serialized loader payload safely escaped (`<` → `\u003c`, per Gate A ADR-04 evidence) and a declared hydration boundary. Hydration uses React 19 `hydrateRoot`; E2E asserts 0 hydration mismatch warnings and 0 console errors (`VELORA_HYDRATION_MISMATCH` on violation).
- **Minimal renderer interface** (ADR-05): `render(request, ctx) → ReadableStream<Uint8Array>`; React `19.3.1` is the sole Gate B implementation. Zero-JS HTML validation is a mandatory contract check independent of headless browser JS.

**Rationale**:
- HTTP status/headers become immutable once the first byte of a stream is emitted; pre-flight loader resolution is the only way to guarantee `4xx/5xx` semantics for loader errors without truncating a `200` stream (ADR-04 R4, FR-007, FR-008).
- Gate A already demonstrated this pattern: pre-flight `instance.handle(Request)` locked `404` for `?item=missing` and `500` for `?fail=500` before `renderToReadableStream`; `SsrErrorBoundary` emitted no stack/env values; E2E reported 0 hydration mismatch warnings and 0 duplicate fetches (`docs/research/gate-a/evidence.md` §4).
- Zero-JS default is a hard user-visible guarantee (FR-009 / SC-003) and avoids paying React hydration cost on pages that need only crawlable HTML; opt-in hydration keeps a typed interactive path without making JS mandatory.
- Manifest-hashed bundle lookup ties R-03 directly to R-02 (Vite `client` environment) and makes the 0B assertion mechanically checkable: a `hydration: false` route must have zero `<script>` references to framework assets.

**Alternatives considered**:
1. **Stream immediately, report loader errors in HTML/JS payload** — best TTFB, but violates HTTP status semantics and machine-readable error contracts (ADR-04 option 3, ADR-09). Rejected.
2. **Wait for `allReady` then flush one chunk** — exact status, but forfeits streaming TTFB and React Suspense streaming benefit (ADR-04 option 2). Rejected for the general path; only the *critical loader* is awaited, non-critical Suspense boundaries may still stream.
3. **Hydration on by default, opt-out to zero-JS** — inverse default would risk accidentally shipping framework JS on SEO/crawler routes and violates FR-009's explicit `hydration: false` 0B guarantee. Rejected.
4. **Inline `window.__DATA__` without escaping / custom dehydration script** — Gate A proved `<` → `\u003c` escaping neutralizes `</script>` breakout; unescaped inline data is an XSS/secret-leak vector. Rejected.

---

## R-04: Static Boundary Guardrail & Secret Leak Scanner

**Decision**:
- **Direction rule**: `app/` ↛ `server/` (forbidden, direct **and transitive**); `server/` → `app/` allowed for contracts and serializable payloads only.
- **Static import graph**: Parse TypeScript/Bun source into an AST using `typescript@7.1.2`'s subpath AST API (`typescript/ast` — `typescript/ast/visitor`, `typescript/ast/scanner`) or `Bun.Transpiler` (no runtime execution of app code), resolve relative imports, `@doct-velora/*` aliases, barrels/index re-exports, and `shared/` helper chains into a directed graph. Note: `typescript@7.1.2` drops the legacy 5.x default `typescript` JS Compiler API entry (package `.` exports only `./lib/version.cjs`), so R-04 must use the `typescript/ast` subpaths or `Bun.Transpiler`. For any path from a module under `app/` to a module under `server/`, attribute the violation to the **originating `app/` import** with exact `file`, `line`, and actionable `hint`, and emit `VELORA_BOUNDARY_VIOLATION` with `severity: "error"` and exit `1`.
- **Secret leak scanner (static + bundle)**: Combine (a) static detection of server-only env var references inside `app/` sources (e.g. `process.env.VELORA_SERVER_SECRET`, non-`VITE_` env reads declared server-only) and (b) post-build scanning of client bundles, SSR HTML, and inline payloads for configured secret values, server-only module markers, and stack traces. Gate A's `spikes/gate-a/scripts/check-boundary.ts` sentinel approach is generalized into `@doct-velora/core` with structured `SecretLeakDiagnostic` records.
- **Integration**: Runs in both `doct-velora check` and `doct-velora build` (and `verify`), with a single shared rule set so the two entry points cannot drift. A leak is always a failing diagnostic (exit `1`), never a warning-only pass (FR-011, US4 AC4).
- **Compile-time-first**: The graph is built at check/build time, never per request (Constitution Principle V).

**Rationale**:
- Constitution Principle VI is NON-NEGOTIABLE: server-only code, secrets, and env values must not leak into client bundles or payloads; mechanical verifiability is required.
- Gate A's regex-based scanner (`check-boundary.ts`) caught only literal patterns in built files; a transitive `app/ → shared/helper → server/` chain would evade it. An AST-derived transitive graph closes SC-005's 100% direct + transitive detection requirement.
- Attributing the violation to the originating `app/` import (rather than the deepest `server/` node) gives agents an actionable `file`/`line`/`hint` for the first edit needed to fix the boundary (ADR-09 machine contract).
- `server/` → `app/` allowance is required by US4 AC3 and Constitution Principle I ("shared code limited to contracts, schemas, serializable payloads"); the graph is directional, so this passes with exit `0`.
- Running the same scanner in `check` and `build` satisfies FR-010 and prevents a "passed check, leaked build" gap.

**Alternatives considered**:
1. **Regex/text-only source + bundle scan** — simple, zero parser cost, works on built artifacts (Gate A approach), but cannot resolve aliases, barrels, or transitive chains reliably and yields false positives/negatives. Rejected as the primary guard; retained only as the post-build bundle/HTML layer.
2. **Runtime bundler alias blocking only** (Vite `client` environment `resolve.alias` pointing `server/` to an error module) — catches direct imports at build time, but misses transitive chains through `shared/` and cannot produce pre-build `check` diagnostics with source line numbers. Rejected as sole mechanism; can be layered as defense in depth.
3. **ESLint plugin with dependency rules** — mature ecosystem, but adds a linter runtime + config surface and does not inherently scan built bundles/HTML for secret values. Rejected for Gate B's single-source guard.
4. **Allow `app/` → `server/` if tree-shaken** — unsound (side effects, dynamic import, serialization mistakes) and violates Principle VI. Rejected.

---

## R-05: Machine-Readable CLI Contract (`schemaVersion: 1`)

**Decision**:
- Commands `doct-velora check`, `doct-velora test`, `doct-velora verify` support `--json` (and default to JSON for deterministic agent consumption), emitting **exactly one** JSON document on `stdout` conforming to [`contracts/cli-json-v1.schema.json`](./contracts/cli-json-v1.schema.json) with `schemaVersion: 1`, `command`, `status`, `exitCode`, `diagnostics[]`, `summary`.
- `stderr` receives exclusively human-readable logs; third-party/runner stdout output is captured and redirected to `stderr` before the single report is written (0 mixed stdout pollution, US5 AC4).
- Exit codes: `0` = `pass`, `1` = `fail` (check/test/verify failure with `VELORA_*` diagnostics), `2` = `invalid` (unknown flag, unparseable config, malformed invocation). Schema v1 JSON is emitted on `stdout` in **all three** cases.
- Stable `VELORA_*` code catalog (ADR-09; no meaning change between patch versions): `VELORA_BOUNDARY_VIOLATION`, `VELORA_SECRET_LEAK`, `VELORA_ROUTE_INVALID`, `VELORA_LOADER_ERROR`, `VELORA_LOADER_TIMEOUT`, `VELORA_POLICY_DENIED`, `VELORA_CONFIG_INVALID`, `VELORA_CLI_INVALID_FLAG`, `VELORA_HYDRATION_MISMATCH`, `VELORA_BUILD_FAILED`, `VELORA_TEST_FAILED`. Codes with `VELORA_E_*` / `VELORA_W_*` prefixes reserved per ADR-09 for future error/warning expansion.
- Deterministic field ordering and sorted diagnostics (by `code`, `file`, `line`) so identical inputs yield byte-identical reports.

**Rationale**:
- ADR-09 (`Accepted (Provisional)`) mandates JSON/NDJSON with `schemaVersion`, strict `stdout`/`stderr` separation, stable exit codes, and stable `VELORA_*` codes for AI-first DX (Constitution Principle III).
- FR-012 / FR-013 / SC-006 require 100% schema v1 compliance including invalid invocations; emitting JSON on exit `2` prevents agents from scraping prose on malformed commands.
- Single-document `stdout` (rather than NDJSON) is the tightest contract for `check`/`test`/`verify`, where a complete report is produced once per invocation; NDJSON remains available for future streaming commands without changing v1.
- Deterministic ordering makes reports diffable in CI and reproducible under ADR-11's documentation/evaluation requirements.

**Alternatives considered**:
1. **Human text with `--json` opt-in only** — violates FR-012's requirement that all three exit paths emit schema v1 JSON and reintroduces prose scraping for agents. Rejected.
2. **NDJSON on stdout for `check`/`test`/`verify`** — valid under ADR-09 but forces consumers to assemble multi-line documents for a single finite result; unnecessary complexity for Gate B. Deferred to streaming commands.
3. **Raw process exit code with diagnostic text on stderr only** — breaks SC-006 and ADR-09 machine contract. Rejected.
4. **Unversioned JSON or ad-hoc error strings** — no forward compatibility and unstable codes across patches. Rejected.

---

## R-06: Deferred ADR-08 (Manifest AST vs Runtime) & ADR-07 (Process Isolation)

**Decision**:
- **Non-blocking for T1–T8**: Gate B does **not** require resolving ADR-08 or ADR-07 to implement T1–T8; both remain `Deferred` with recorded evaluation criteria and explicit Gate B pivot signals (FR-017, US6 AC5, SC-008). Only concrete measurement evidence may force an architecture change before T8.
- **ADR-08 PoC criteria** (context manifest: AST/compiler vs runtime registration):
  - Fixture must include **nested routes**, **Standard Schema / TypeBox** schemas, and Elysia plugin encapsulation **`.as('scoped')` (default) / opt-in `'global'`** (ADR-06, ADR-01 / R6).
  - Compare: manifest accuracy vs actual runtime registration, type-check cost, ability to operate **without executing app code** (static CLI requirement), and compatibility with Eden `treaty<App>` inference (`typeof app` must not degrade to `any`).
  - Until PoC resolves, **runtime registration is the source of truth** for app contracts; no static manifest is treated as authoritative, and the default scope remains `.as('scoped')` (ADR-08 hard rule).
- **ADR-07 evaluation criteria & pivot signals** (single-process vs isolated realtime broker):
  - Gate B records Gate A's measured baseline (Bun `1.5.0`): WS p99 under CPU-bound SSR load `0.359 → 0.488 ms` (`+0.129 ms`), mixed-load HTTP p99 `0.257 ms`, SSR p99 `0.497 ms`, SSE inter-event p99 `10.195 ms`, 0 errors (`docs/research/gate-a/evidence.md` §4, `raw/us5-ssr-ws-p99.json`, `raw/us5-mixed-load.json`).
  - **Pivot signals** (evidence-backed, not assumed): (a) p99 of WS/SSE under Gate B streaming SSR load exceeds the pre-declared threshold established in the Gate B benchmark harness; (b) a controlled single-process vs worker-isolated comparison demonstrates H6 (isolation reduces p99 beyond measurement noise); (c) ADR-04 stream finalization changes CPU-hold profile enough to invalidate the Gate A p99 baseline; (d) Elysia/Bun upgrade changes `.ws()`/`sse()` semantics. If any triggers with raw evidence, open an ADR amendment before proceeding; otherwise keep single-process local-only semantics (Gate D hardening).
  - No distributed queue, Redis/pub-sub, or multi-node clustering in Gate B (Constitution MVP bounds).

**Rationale**:
- ADR-08 is explicitly `Deferred to Gate B (PoC bắt buộc)` and ADR-07 `Deferred to Gate A/B`; both are decision inputs for Gate B exit, not prerequisites for the minimal framework surface T1–T8.
- Gate A already established the single-process baseline as viable for local-only semantics, with p99 measured rather than guessed; re-measuring on the Gate B pre-flight + streaming path is required before any isolation pivot (Principle IV: measure before optimizing).
- Keeping runtime registration as source of truth preserves 100% alignment with `typeof app` / Eden `1.4.9` and `.as('scoped')` encapsulation (ADR-06 / R3 / R6), avoiding a premature static manifest that could drift from runtime.
- Recording criteria and pivot signals up front prevents post-hoc rationalization and satisfies US6 AC5 / SC-008.

**Alternatives considered**:
1. **Block T1–T8 until ADR-08/ADR-07 are finalized** — adds a full PoC + isolation harness to the critical path and expands scope beyond the minimal framework gate. Rejected.
2. **Pick AST manifest as authoritative immediately** — fast static CLI, but ADR-08 explicitly warns AST may fail to reproduce Standard Schema/TypeBox and `.as('scoped')` semantics; would risk R6 isolation break and Eden drift. Rejected pending PoC.
3. **Pivot to worker/process isolation preemptively** — adds IPC, auth bridging, and cross-process context manifest requirements (ADR-07 consequences) with no measured Gate B p99 breach. Rejected.
4. **Omit evaluation criteria entirely and defer indefinitely** — violates FR-017 / US6 AC5 / SC-008 and ADR-08's mandatory PoC. Rejected.

---

## R-07: License/SBOM & Exact Version Pinning

**Decision**: Pin exact direct dependency versions in the root `bun.lock` (`bun install --frozen-lockfile`) and generate a license/SBOM audit as a Gate B verification artifact listing exact versions and licenses for every direct dependency. Pinned set (Gate A verified on Bun `1.5.0`, [`docs/research/gate-a/evidence.md`](../../docs/research/gate-a/evidence.md) §1; `typescript` upgraded to `7.1.2` for Gate B):

| Dependency | Exact version | License | Role |
| --- | --- | --- | --- |
| `bun` (runtime) | `1.5.0` (`bun-v1.5.0`) | MIT | Application runtime (ADR-12) |
| `node` (Vite CLI) | `N/A` cho Gate B+ | MIT | Vite 8 process historical (ADR-02); superseded bởi ADR-13 |
| `elysia` | `1.4.34` | MIT | HTTP/plugin runtime, `app.handle`, `.ws()`, `sse()` |
| `@elysiajs/eden` | `1.4.9` | MIT | Zero-codegen typed client (`treaty<App>`) |
| `react` | `19.3.1` | MIT | UI + SSR renderer |
| `react-dom` | `19.3.1` | MIT | `renderToReadableStream`, `hydrateRoot` |
| `vite` | `8.4.6` | MIT | Environment API default build |
| `@vitejs/plugin-react` | `6.4.0` (peer `vite: ^8.0.0`) | MIT | React JSX/transform |
| `typescript` | `7.1.2` | Apache-2.0 | Typecheck (`tsc`), static AST via `typescript/ast` or `Bun.Transpiler` |
| `@types/react` | `19.3.4` | MIT | React types |
| `@types/react-dom` | `19.3.0` | MIT | React DOM types |
| `@types/bun` | `1.5.0` | MIT | Bun types |
| `playwright` | `1.66.1` | **Apache-2.0** | E2E/browser verification (explicit MIT-compatible exception, Constitution Additional Constraints) |

All direct dependencies are MIT-compatible (`MIT`, `Apache-2.0`, `BSD`, `ISC` or equivalent); no copyleft or source-available packages (FR-014, SC-007). Playwright's Apache-2.0 license is explicitly recorded in the SBOM and never mislabeled as MIT. Public npm publish remains gated on ADR-10's administrative steps (claim `@doct-velora` scope, trademark/typosquat review).

**Rationale**:
- Constitution v1.1.1 MVP bound pins `Bun 1.5.x`, `Elysia 1.4.x`, `React 19.x`, `Vite 8.x`; version changes outside these minors require a new ADR.
- Gate A already verified the 48-package tree with `bun install --frozen-lockfile` exit `0` and confirmed 100% MIT-compatible direct dependencies including Playwright `1.66.1` Apache-2.0 (`docs/research/gate-a/evidence.md` §1). Gate B keeps every Gate A pin unchanged and upgrades only `typescript` to `7.1.2` (Apache-2.0), minimizing unmeasured variables against the `<= 5%` overhead budget (Principle IV).
- Actual verified facts for `typescript@7.1.2`: CLI binary is `tsc` and license is `Apache-2.0`. The non-destructive smoke check `bunx -p typescript@7.1.2 tsc --noEmit -p spikes/gate-a/tsconfig.json` → exit `0`, `0 diagnostics` (Gate A sources remain untouched as historical evidence, verified on `5.9.3`). `typescript@7.1.2` **no longer ships** the legacy 5.x default `main` JS Compiler API — the `.` package entry resolves only to `./lib/version.cjs` — so R-04's static import graph (no app code execution) must use the `typescript/ast` subpath API (`typescript/ast/visitor`, `typescript/ast/scanner`) or `Bun.Transpiler` instead of `import * as ts from 'typescript'`. Its Apache-2.0 license remains accounted for in the license/SBOM audit.
- Exact lockfile pinning is a direct FR-014 / SC-007 requirement for reproducible clean installs.

**Alternatives considered**:
1. **Range specifiers (`^1.4.34`) with lockfile-only pinning** — violates FR-014's exact pinning contract and risks a clean install without frozen lockfile drifting into an unverified minor. Rejected.
2. **Upgrade to newer Bun/Elysia/React/Vite during Gate B** — violates ADR-12 / Constitution v1.1.1 bounds and invalidates Gate A evidence supersession discipline (would require a new ADR + full re-verification). Deferred.
3. **Replace Playwright with an MIT-only E2E tool** — Gate A already validated Playwright `1.66.1` (Chromium `v1260`) with 3/3 E2E passing and Apache-2.0 is explicitly MIT-compatible under the constitution. No justification to churn tooling. Rejected.
4. **Omit SBOM / license audit until release** — violates FR-014 and SC-007 for Gate B exit. Rejected.

---

## Research Summary & Gate Readiness

| ID | Decision status | Gates resolved |
| --- | --- | --- |
| R-01 | Resolved (ADR-01, ADR-05, ADR-10) | Workspace names, dependency direction, exact lockfile |
| R-02 | Resolved (ADR-02, Gate A raw build compare) | Vite 8 default + `Bun.build` control + single `.env` |
| R-03 | Resolved (ADR-04, ADR-05, Gate A SSR/E2E facts) | Pre-flight status finalization, 0B JS default, opt-in hashed hydration |
| R-04 | Resolved (Constitution VI, Gate A sentinel scanner extended) | AST transitive graph + bundle secret scanner, `VELORA_BOUNDARY_VIOLATION` |
| R-05 | Resolved (ADR-09) | `schemaVersion: 1` single JSON stdout, stderr logs, exit `0`/`1`/`2` |
| R-06 | Deferred with criteria (ADR-07, ADR-08) | Non-blocking PoC + measured pivot signals |
| R-07 | Resolved (ADR-12, Gate A §1) | Exact pins + MIT-compatible license/SBOM incl. Playwright Apache-2.0 |

All Technical Context unknowns are resolved; no `[NEEDS CLARIFICATION]` remain for Phase 1 design. **Historical Phase 0 status**: Gate B performance/overhead claims were `NOT RUN` at design time; `/speckit-implement` has since captured measured raw output and the final Gate B **PASS** evaluation in [`docs/research/gate-b/evidence.md`](../../docs/research/gate-b/evidence.md) and `docs/research/gate-b/raw/*.json`.
