# US2 — Deterministic Route Module Registry & Validation

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/route-module.md`, `contracts/public-api.md` §1 | **Data Model**: `data-model.md` §3–§4

## Architecture & Flow

A route module under `app/routes/` exports four required symbols: `config`, `metadata`, `loader`, `Page` (`contracts/route-module.md`). `@doct-velora/core` exposes:

- `createRouteRegistry(config, { resolvedAt })` — synchronous resolution over declared `routes` (or a `routeGlob` without dynamic imports).
- `createRouteRegistryAsync(config, { resolvedAt })` — glob discovery with brace-aware pattern matching (`**/*.{ts,tsx}`), lexicographic file sorting, and dynamic `import()` of route modules once at build/startup.

Validation guarantees:
1. Missing any of `config`, `metadata`, `loader`, `Page` → `VELORA_ROUTE_INVALID` naming `file` and `missingExport`, never synthesized defaults (FR-006).
2. `config.path` must start with `/`; `config.seo` must contain non-empty `title`, `description`, `canonical`; `config.hydration` must be boolean; `config.loaderTimeoutMs` must be a positive integer.
3. `(method, path)` uniqueness enforced via `byKey`; duplicates produce `VELORA_ROUTE_INVALID`.
4. `routes` sorted by `(path, method)`; `resolvedAt` is `'build' | 'startup'`, never `'request'`.
5. `hydration: false` sets `assetManifest` to `[]` (0B framework JS).

Loader errors are handled pre-stream by `examples/gate-b-fixture/server/loader-runner.ts`: `runLoader` enforces `route.config.loaderTimeoutMs ?? config.loaderTimeoutMs`, aborts `RouteContext.signal`, and maps throws/timeouts to stable `VELORA_LOADER_ERROR` (500) / `VELORA_LOADER_TIMEOUT` (408) with 0 stack/env/secret values (FR-007).

## Configuration & Known Limits

- `VeloraConfig.routeGlob` defaults to `'app/routes/**/*.tsx'` per data model; fixture uses `'app/routes/**/*.{ts,tsx}'` to include both `.tsx` and `.ts` modules.
- Synchronous `createRouteRegistry` supports `routeGlob` only for CommonJS-requireable modules; ESM/TSX glob discovery uses `createRouteRegistryAsync`.
- `RouteModule.file` is an optional diagnostic attribution field for inline route modules; glob modules are attributed by their repo-relative path.

## Repro Steps

```bash
bun test packages/core/tests/registry.test.ts
cd examples/gate-b-fixture && bun test tests/registry.test.ts tests/loader-errors.test.ts
cd examples/gate-b-fixture && bun run bench:us2-registry
```

Raw benchmark: `docs/research/gate-b/raw/us2-registry.json`.

## Evaluation

**Trade-offs**: Validating four exports and SEO metadata at startup plus glob-based discovery costs ~0.027 ms on the 3-route fixture compared with a hard-coded static map, in exchange for deterministic file-based authoring, fail-fast missing-export diagnostics, and zero per-request discovery (Constitution Principle V). `createRouteRegistryAsync` dynamically imports route modules once at startup, so route code executes during resolution (accepted: route contracts are runtime-registered per R-06 until ADR-08 resolves).

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us2-registry.json`, command `cd examples/gate-b-fixture && bun run bench:us2-registry`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, Darwin `27.2.0` arm64, 3 warm-up + 7 runs):

| Metric | Direct static-map baseline | Velora registry | Delta |
| --- | --- | --- | --- |
| p50 | 0.0005 ms | 0.0278 ms | +5035.24% |
| p95 | 0.0047 ms | 0.3298 ms | +6905.80% |
| p99 | 0.0047 ms | 0.3298 ms | +6905.80% |

The large relative delta is a one-time **startup** cost of dynamic glob/import/validation (~0.028–0.330 ms for 3 routes, including JIT warm-up on the 7-run sample), not a hot-path overhead; the `<= 5%` hot-path budget applies to request latency (R1/R3/R5), while registry resolution is explicitly excluded from per-request work (`resolvedAt: 'startup'`, zero per-request discovery or allocation). Determinism (permuted orderings), missing-export `VELORA_ROUTE_INVALID`, duplicate rejection, and T5 loader throw/timeout hygiene verified by 9/9 passing tests, 0 skipped.

**Risks / bottlenecks**: Linear file scan and module import scale with route count; acceptable for Gate B's 3-route fixture but should be measured if a larger app is introduced. Async glob resolution requires `createRouteRegistryAsync`; callers using sync `createRouteRegistry` must pass declared `routes`.

**Verdict**: **Pass** — deterministic registry contract and loader error hygiene verified; one-time startup cost explicitly documented and outside the hot-path `<= 5%` budget.
