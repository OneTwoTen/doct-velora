# US6 — Reproducible Build, Packaging & Overhead Budget Verification

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contracts**: `contracts/public-api.md` §1–§4, `contracts/cli-json-v1.schema.json` | **Research**: `research.md` R-02, R-06, R-07

## Packaging Guide & Distribution Identity

ADR-10 distribution identity: root `doct-velora` (bin `doct-velora`) with four thin workspace packages `@doct-velora/{core,transport-elysia,renderer-react,cli}` under Bun workspaces (`packages/*`, `examples/gate-b-fixture`) and one root `bun.lock`. Dependency direction is strictly acyclic (`cli → {core, transport-elysia, renderer-react}`, `transport-elysia → core`, `renderer-react → core`, `core → none`). Every direct dependency is pinned exactly (no `^`/`~` ranges), so `bun install --frozen-lockfile` reproduces the exact tree (exit `0`). Public npm publish remains gated on ADR-10 administrative scope-claim steps.

## Build Pipeline: Vite 8 Default vs `Bun.build` Control

- **Default (ADR-02 / R-02)**: `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` on Bun `1.5.0` using Vite `8.4.6` (ADR-13) Environment API (`client` + `ssr`), emitting `dist/client/.vite/manifest.json` and hashed `assets/entry-Bw1XgvBX.js`. `singleEnvLoader: true` — Bun preloads `.env` once for the app; `--no-env-file` blocks `.env` preload in the Vite build process; Vite `loadEnv` is never called.
- **Control (R-02)**: `bun run scripts/build-bun.ts` uses `Bun.build` on Bun `1.5.0` against the same fixture client entry, emitting `dist/bun-client/entry.js` with **no `.vite/manifest.json`**. Recorded as a control only, not the default.
- **Boundary integration**: `examples/gate-b-fixture/vite.config.ts` runs `scanBoundary` pre-build and on `closeBundle` over emitted client artifacts, aborting the build on any `VELORA_BOUNDARY_VIOLATION` or `VELORA_SECRET_LEAK` (0 secret sentinel values in client artifacts).

## SBOM & License Audit Procedure

`bun run sbom:audit` (`examples/gate-b-fixture/scripts/sbom-audit.ts`) emits `docs/research/gate-b/sbom.json` with exact versions and licenses for all 11 direct dependencies: 9 MIT, 2 Apache-2.0 (`typescript@7.1.2`, `playwright@1.66.1` — explicitly MIT-compatible under Constitution Additional Constraints). 0 copyleft or source-available direct dependencies. Runtime recorded: Bun `1.5.0` (100% Bun toolchain per ADR-13, `node: "N/A (100% Bun per ADR-13)"`).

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

**Trade-offs**: Keeping Bun-hosted Vite `8.4.6` as default (ADR-13) still trades build speed versus `Bun.build` but delivers `.vite/manifest.json` content-hashed client entries required for opt-in hydration (FR-009 / R-03) and an explicit client/SSR boundary enforcement point (R-04). `Bun.build` is retained as a reproducible control so a future ADR can revisit the default only with evidence (ADR-02 Revisit Trigger).

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us6-build-overhead.json` and `docs/research/gate-b/raw/us3-rendering.json`, commands `cd examples/gate-b-fixture && bun run bench:us6-build-overhead` and `bun run bench:us3-rendering`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, TypeScript `7.1.2`, Elysia `1.4.34`, React `19.3.1`, `react-dom` `19.3.1`, Playwright `1.66.1`, Darwin `27.2.0` arm64 `RELEASE_ARM64_T8132`, 2 warm-up + 7 build runs, 21,000 API requests per target, 5 warm-up + 40 in-process SSR runs, 10 warm-up + 100 loopback HTTP runs):

| Measurement | Baseline p50 / p95 / p99 | Velora / control p50 / p95 / p99 | Delta |
| --- | --- | --- | --- |
| Vite 8 build p50 / p95 / p99 (Bun-hosted per ADR-13) | `Bun.build` 20.38 / 20.78 / 20.78 ms, 613,975 B, no manifest | Vite 118.50 / 119.10 / 119.10 ms, 218,330 B, manifest | +481.35% slower (−82.80% `Bun.build` vs Vite), −64.44% bytes, manifest present |
| Typed JSON API (R5) | Bare Elysia `1.4.34`: 0.000291 / 0.000583 / 0.001417 ms | Velora: 0.000250 / 0.000417 / 0.000917 ms | `−14.09% / −28.47% / −35.29%` (`<= 5%` pass) |
| Typed JSON API (R1 in-process `app.handle()`) | Bare Elysia `1.4.34`: 0.000458 / 0.000750 / 0.002292 ms | Velora: 0.000458 / 0.000708 / 0.002000 ms | 0.00% / −5.60% / −12.74% (`<= 5%` pass) |
| T6 real-server loopback SSR TTFB (Velora vs bare Elysia + React) | 0.072334 / 0.096625 / 0.182291 ms | 0.061875 / 0.075375 / 0.091208 ms | −14.46% / −21.99% / −49.97% |
| T6 real-server loopback stream (Velora vs bare Elysia + React) | 0.072625 / 0.096875 / 0.183541 ms | 0.062042 / 0.075584 / 0.091375 ms | −14.57% / −21.98% / −50.22% |
| T6 secondary reference (Velora vs bare `Bun.serve` + React stream) | 0.074209 / 0.106750 / 0.117541 ms | 0.062042 / 0.075584 / 0.091375 ms | −16.40% / −29.20% / −22.26% |
| In-process SSR TTFB (equalized) | Bare React `19.3.1`: 0.016042 / 0.036250 / 0.041000 ms | Velora: 0.017791 / 0.039375 / 0.041625 ms | +10.90% / +8.62% / +1.52% |
| In-process SSR stream (equalized) | Bare React `19.3.1`: 0.016375 / 0.037292 / 0.041333 ms | Velora: 0.020542 / 0.042583 / 0.047500 ms | +25.45% / +14.19% / +14.92% |

Frozen install, both builds, SBOM audit, 0 secret leaks, and 6/6 packaging tests pass with 0 skipped. T6 real-server loopback SSR and typed JSON API overhead are both `<= 5%` across all percentiles; Vite `8.4.6` runs under Bun `1.5.0` with `--no-env-file` per ADR-13. The ~2–6 µs fixed in-process wrapper cost is documented in `us3-rendering.md#evaluation`.

**Risks / bottlenecks**: Bun-hosted Vite 8 build is ~5.8× slower than `Bun.build` on this fixture; the fixed in-process SSR wrapper cost dominates sub-0.02 ms micro-workloads; ADR-08 static manifest cannot replace runtime registration without schema/macro fidelity work.

**Verdict**: **Pass** — 100% Bun toolchain (ADR-13), reproducible packaging, exact pins, MIT-compatible SBOM, both builds, 0 leaks, real-server typed API `<= 5%`, and T6 real-server loopback SSR `<= 5%` across p50/p95/p99 all verified; ADR-08/ADR-07 remain **Defer** with criteria and pivot signals recorded, and public npm publish remains blocked on ADR-10 administrative scope-claim steps.
