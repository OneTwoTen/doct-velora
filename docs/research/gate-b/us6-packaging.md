# US6 — Reproducible Build, Packaging & Overhead Budget Verification

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/public-api.md` §1–§4, `contracts/cli-json-v1.schema.json` | **Research**: `research.md` R-02, R-06, R-07

## Packaging Guide & Distribution Identity

ADR-10 distribution identity: root `doct-velora` (bin `doct-velora`) with four thin workspace packages `@doct-velora/{core,transport-elysia,renderer-react,cli}` under Bun workspaces (`packages/*`, `examples/gate-b-fixture`) and one root `bun.lock`. Dependency direction is strictly acyclic (`cli → {core, transport-elysia, renderer-react}`, `transport-elysia → core`, `renderer-react → core`, `core → none`). Every direct dependency is pinned exactly (no `^`/`~` ranges), so `bun install --frozen-lockfile` reproduces the exact tree (exit `0`). Public npm publish remains gated on ADR-10 administrative scope-claim steps.

## Build Pipeline: Vite 8 Default vs `Bun.build` Control

- **Default (ADR-02 / R-02)**: `node ./node_modules/vite/bin/vite.js build` on Node `v22.23.1` using Vite `8.4.6` Environment API (`client` + `ssr`), emitting `dist/client/.vite/manifest.json` and hashed `assets/entry-Bw1XgvBX.js`. `singleEnvLoader: true` — Bun preloads `.env` once; Vite `loadEnv` is never called; `bun --bun vite` is explicitly avoided.
- **Control (R-02)**: `bun run scripts/build-bun.ts` uses `Bun.build` on Bun `1.5.0` against the same fixture client entry, emitting `dist/bun-client/entry.js` with **no `.vite/manifest.json`**. Recorded as a control only, not the default.
- **Boundary integration**: `examples/gate-b-fixture/vite.config.ts` runs `scanBoundary` pre-build and on `closeBundle` over emitted client artifacts, aborting the build on any `VELORA_BOUNDARY_VIOLATION` or `VELORA_SECRET_LEAK` (0 secret sentinel values in client artifacts).

## SBOM & License Audit Procedure

`bun run sbom:audit` (`examples/gate-b-fixture/scripts/sbom-audit.ts`) emits `docs/research/gate-b/sbom.json` with exact versions and licenses for all 11 direct dependencies: 9 MIT, 2 Apache-2.0 (`typescript@7.1.2`, `playwright@1.66.1` — explicitly MIT-compatible under Constitution Additional Constraints). 0 copyleft or source-available direct dependencies. Runtimes recorded: Bun `1.5.0`, Node `v22.23.1`.

## Repro Steps

```bash
bun install --frozen-lockfile && bun run typecheck
cd examples/gate-b-fixture
bun run build:vite && bun run build:bun && bun run sbom:audit
bun run doct-velora check --json
bun run bench:us6-build-overhead && bun run bench:adr-poc
bun test ../../packages/cli/tests/packaging.test.ts tests/packaging-build.test.ts
```

Raw evidence: `docs/research/gate-b/raw/us6-build-overhead.json`, `docs/research/gate-b/raw/us6-build-bun.json`, `docs/research/gate-b/raw/adr-poc.json`, `docs/research/gate-b/sbom.json`, `docs/research/gate-b/raw/env-baseline.json`. Shared helpers: `examples/gate-b-fixture/bench/bench-common.ts`, bare baselines under `examples/gate-b-fixture/bench/baselines/`.

## Deferred ADR-08 / ADR-07 Criteria & Gate B Pivot Signals

**ADR-08 (AST/static manifest vs runtime registration)** — evidence `docs/research/gate-b/raw/adr-poc.json`:
- Fixture includes nested routes (`/api/health`), Elysia `t.Object` Standard Schema/TypeBox validation, `.as('scoped')` default with explicit `'global'` opt-in, and `treaty<App>` inference.
- Measured: `nestedRoutes: true`, `edenTreatyInference: true`, `defaultScope: "scoped"`, `staticSchemaFaithful: false` — AST route paths match file discovery but cannot reproduce Standard Schema/TypeBox constraints or Elysia macro scope semantics.
- **Conclusion**: runtime registration remains the source of truth; ADR-08 stays **Defer** pending PoC resolution.

**ADR-07 (single-process vs worker isolation)** — evidence `docs/research/gate-b/raw/adr-poc.json`:
- Gate A baseline: WS p99 under CPU-bound SSR `0.488 ms`, mixed HTTP p99 `0.257 ms`, SSR p99 `0.497 ms`, SSE inter-event p99 `10.195 ms`, 0 errors.
- Declared pivot thresholds: WS/SSE p99 under Gate B streaming SSR load `> 5 ms`, OR controlled isolation reduction `> 1 ms` beyond noise, OR ADR-04 status finalization invalidating the baseline, OR Elysia/Bun `.ws()`/`sse()` semantic changes.
- `gateBPivotObserved: false`; no distributed queue, Redis/pub-sub, or clustering introduced (MVP bounds). ADR-07 stays **Defer** with Gate D hardening.

## Evaluation

**Trade-offs**: Keeping Vite `8.4.6` as default sacrifices build speed versus `Bun.build` but delivers `.vite/manifest.json` content-hashed client entries required for opt-in hydration (FR-009 / R-03) and an explicit client/SSR boundary enforcement point (R-04). `Bun.build` is retained as a reproducible control so a future ADR can revisit the default only with evidence (ADR-02 Revisit Trigger).

**Criteria & budget check** (evidence `docs/research/gate-b/raw/us6-build-overhead.json`, command `cd examples/gate-b-fixture && bun run bench:us6-build-overhead`, Bun `1.5.0`, Node `v22.23.1`, TypeScript `7.1.2`, Elysia `1.4.34`, React `19.3.1`, Darwin `27.2.0` arm64, 2 warm-up + 7 build runs, 21,000 API requests per target + 7 SSR runs):

| Measurement | Baseline | Velora / control | Delta |
| --- | --- | --- | --- |
| Vite 8 build p50 / p95 / p99 | `Bun.build` 46.99 / 47.36 / 47.36 ms, 613,975 B, no manifest | Vite 177.12 / 178.10 / 178.10 ms, 218,330 B, manifest | +276.9% slower, −64.4% bytes, manifest present |
| Typed JSON API p50 / p95 / p99 | Bare Elysia `1.4.34`: 0.00025 / 0.00046 / 0.00133 ms | Velora: 0.00025 / 0.00038 / 0.00063 ms | 0.00% / −18.12% / −53.11% (`<= 5%` pass) |
| SSR stream p50 vs bare React TTFB p50 | Bare React `19.3.1`: 0.0234 ms | Velora: 0.0327 ms | +0.0093 ms absolute (+39.7%) |

Typed API overhead is within the `<= 5%` budget (0.00% p50, negative p95/p99 = no measurable regression at sub-microsecond resolution). SSR streaming remains above the `<= 5%` budget on this micro-workload (+39.7% p50, consistent with US3's **Adjust** verdict), so the overall framework `<= 5%` budget is not claimed across all paths — see `us3-rendering.md#evaluation`. Frozen install, both builds, SBOM audit, 0 secret leaks, and 6/6 packaging tests pass with 0 skipped.

**Risks / bottlenecks**: Vite 8 build is ~3.8× slower than `Bun.build` on this fixture; SSR streaming fixed overhead dominates tiny pages; ADR-08 static manifest cannot replace runtime registration without schema/macro fidelity work.

**Verdict**: **Adjust** — reproducible packaging, frozen lockfile, MIT-compatible SBOM, both builds, 0 leaks, and typed API `<= 5%` budget **pass**; ADR-08/ADR-07 criteria and pivot signals recorded with `Defer`; SSR streaming overhead still exceeds `<= 5%` and must be optimized before a full **Pass** (same finding as US3).
