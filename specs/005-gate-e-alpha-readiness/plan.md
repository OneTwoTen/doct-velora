# Implementation Plan: Gate E — Alpha Readiness & Verification Closure

**Branch**: `005-gate-e-alpha-readiness` | **Date**: `2026-12-30` | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-gate-e-alpha-readiness/spec.md`

## Summary

Gate E closes the remaining pre-alpha verification gaps after Gates A–D passed and `ADR-01`–`ADR-14` were accepted: (1) verify documentation `docs:dev`/`docs:preview`, Vite dev-server smoke, and internal link integrity on 100% Bun `1.5.0`; (2) ship an operator deployment checklist plus an idempotent multi-signal shutdown harness (`SIGTERM` + `SIGINT`); (3) verify release packaging via non-destructive local tarball dry-runs, explicit file allowlists, SBOM license checks, and an isolated standalone consumer smoke install (**no npm publish**); and (4) close out the Gate C AI-DX ablation reporting with a credential-gated validator that emits honest `NOT RUN` / `INCONCLUSIVE` rollups when no pinned credentials are present.

## Technical Context

**Language/Version**: TypeScript `7.1.2` (`strict`), Bun `1.5.0` (100% Bun toolchain per `ADR-13` / `ADR-14`; no `node` binary)

**Primary Dependencies**: Existing pinned workspace stack only (`elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6`, `vitepress 1.6.4`, `playwright 1.66.1`) — **zero new runtime dependencies**

**Storage**: Local JSON evidence files under `docs/research/gate-e/raw/` and temporary tarball/consumer directories (no database)

**Testing**: `bun test`, `tsc --noEmit`, subprocess smoke harnesses, internal link audit, local tarball consumer install

**Target Platform**: Linux x64 (primary CI/devbox), macOS arm64 (supported dev); single-process local-only MVP (`ADR-07`)

**Project Type**: Framework monorepo (`@doct-velora/core`, `transport-elysia`, `renderer-react`, `cli`) + VitePress documentation site

**Performance Goals**: Docs dev/preview startup `< 15,000 ms`; graceful signal shutdown `< 2,000 ms` under active load; zero regression to existing `typecheck` and `73/73` test suite

**Constraints**:
- **No npm publish** (`private: true` MUST remain set in root and all `packages/*/package.json`)
- **100% Bun `1.5.0`** (`bun --bun --no-env-file` for Vite/VitePress; zero `node` calls)
- **Zero mandatory LLM runtime deps** (Constitution Principle III)
- **MIT-compatible licenses only** (`MIT`, `Apache-2.0`, `BSD`, `ISC`)
- **Honest evidence** (`NOT RUN` / `INCONCLUSIVE` explicitly labeled; never fabricated)

**Scale/Scope**: 4 workspace packages, 1 VitePress docs site, 4 new verification scripts under `scripts/`, 1 deployment guide (`docs/guide/deployment.md`), 4-pillar Gate E evidence under `docs/research/gate-e/`

## Constitution Check

*GATE: Passed before Phase 0 research and re-verified after Phase 1 design.*

| Principle | Status | Notes |
| --- | --- | --- |
| I. Backend-First & Thin Boundary | **PASS** | No new transport abstractions or shims; preserves `app.native()` |
| II. Realtime-Native | **PASS** | US2 tests multi-signal drain, `503` pre-upgrade rejection, exact-once cleanup on local-only MVP (`ADR-07`) |
| III. AI-First DX | **PASS** | US4 keeps LLM ablation strictly credential-gated with 0 LLM SDK runtime deps; US3 verifies deterministic CLI JSON output from standalone consumer |
| IV. Evidence-First | **PASS** | Every script emits raw JSON under `docs/research/gate-e/raw/`; external proxies/orchestrators & live LLM cells stay explicitly `NOT RUN` |
| V. Compile-Time-First | **PASS** | Packaging, link audits, and schema validation run offline/build-time; zero hot-path runtime cost added |
| VI. Security, Isolation & Test-First | **PASS** | Sentinel-secret non-exposure tested in dev server & tarballs; no tests skipped/weakened; `private: true` enforced |
| VII. Spec-Driven Development | **PASS** | Follows Spec Kit `specify → plan → tasks → implement` under `specs/005-gate-e-alpha-readiness/` |
| VIII. Per-Feature Completeness (ADR-11) | **PASS** | Matrix below maps US1–US4 to all 4 pillars before implementation |

### Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.1 Principle VIII)*

| Feature Item | Documentation | Tests | Benchmarks (scenario, versions, HW/OS, command, raw vs baseline) | Evaluation (trade-offs, criteria/budget, risks, verdict) |
| --- | --- | --- | --- | --- |
| **US1** Dev Server & Docs Preview Closure | `docs/research/gate-e/us1-dev-docs.md` | `scripts/verify-docs-dev.ts` + link audit + secret non-exposure assertions | Startup/shutdown timing (`bun run scripts/verify-docs-dev.ts` → `docs/research/gate-e/raw/us1-dev-docs.json`); Vite HMR recorded with raw result or justified `NOT RUN` | `docs/research/gate-e/us1-dev-docs.md#evaluation` |
| **US2** External Deployment & Proxy Checklist | `docs/guide/deployment.md`, `docs/research/gate-e/us2-deployment-shutdown.md` | `scripts/verify-signal-shutdown.ts` + existing `realtime-shutdown.test.ts` | Subprocess drain latency under load (`raw/us2-signal-shutdown.json`); external CDN/managed proxy/k8s explicitly `NOT RUN` with reason | `docs/research/gate-e/us2-deployment-shutdown.md#evaluation` |
| **US3** Release Packaging Dry-Run Readiness | `docs/research/gate-e/us3-packaging.md` | `scripts/verify-pack-dryrun.ts` (allowlist, SBOM license, isolated consumer `tsc` + CLI verify) | Archive byte sizes + pack/install/verify durations (`raw/us3-packaging.json`) | `docs/research/gate-e/us3-packaging.md#evaluation` |
| **US4** AI-DX Hypothesis Closure | `docs/research/gate-e/us4-ablation-closure.md` | `scripts/verify-ablation-closure.ts` + existing `examples/gate-c-fixture/tests/ablation-scorer.test.ts` | Live LLM cells `NOT RUN` / `INCONCLUSIVE` without pinned creds (`raw/us4-ablation-closure.json`) | `docs/research/gate-e/us4-ablation-closure.md#evaluation` |

## Project Structure

### Documentation (this feature)

```text
specs/005-gate-e-alpha-readiness/
├── spec.md                         # Feature spec (created)
├── plan.md                         # This file (/speckit-plan)
├── research.md                     # Phase 0 findings
├── data-model.md                   # Phase 1 artifact schemas
├── quickstart.md                   # Phase 1 validation guide
├── checklists/requirements.md      # Spec quality checklist
└── contracts/
    └── gate-e-verification.md      # Script, allowlist & deployment checklist contract
```

### Source Code & Evidence Additions (planned for `/speckit-implement`)

```text
scripts/
├── verify-docs-dev.ts              # US1: docs:preview/docs:dev smoke, link audit, secret check
├── verify-signal-shutdown.ts       # US2: subprocess SIGTERM+SIGINT drain check
├── verify-pack-dryrun.ts           # US3: local tarball pack, allowlist, SBOM, consumer smoke
└── verify-ablation-closure.ts      # US4: Gate C ablation validator & honest rollup

packages/{core,renderer-react,transport-elysia,cli}/
└── package.json                    # Add explicit "files" allowlist (keep "private": true)

docs/
├── guide/deployment.md             # US2: operator deployment & proxy checklist
├── .vitepress/config.mts           # Add Deployment guide to /guide/ sidebar
└── research/gate-e/
    ├── evidence.md                 # Gate E exit report & NOT RUN closure table
    ├── us1-dev-docs.md
    ├── us2-deployment-shutdown.md
    ├── us3-packaging.md
    ├── us4-ablation-closure.md
    └── raw/
        ├── env-baseline.json
        ├── us1-dev-docs.json
        ├── us2-signal-shutdown.json
        ├── us3-packaging.json
        └── us4-ablation-closure.json
```

## Phase Breakdown (Inputs for `/speckit-tasks`)

1. **Setup**: Capture `docs/research/gate-e/raw/env-baseline.json` (Bun `1.5.0`, OS/arch, CPU/RAM, `node: "N/A (ADR-14)"`).
2. **US1 (P1)**: Implement `scripts/verify-docs-dev.ts`, run `docs:build` + smoke tests + internal link check, capture `raw/us1-dev-docs.json`, write `us1-dev-docs.md`.
3. **US2 (P1)**: Write `docs/guide/deployment.md`, register in VitePress sidebar, implement & run `scripts/verify-signal-shutdown.ts`, capture `raw/us2-signal-shutdown.json`, write `us2-deployment-shutdown.md`.
4. **US3 (P2)**: Add `"files"` allowlists to `packages/*/package.json` (keeping `"private": true`), implement & run `scripts/verify-pack-dryrun.ts` against an isolated temp consumer directory, capture `raw/us3-packaging.json`, write `us3-packaging.md`.
5. **US4 (P2)**: Implement & run `scripts/verify-ablation-closure.ts`, capture `raw/us4-ablation-closure.json` (honest `NOT RUN` / `INCONCLUSIVE`), write `us4-ablation-closure.md`.
6. **Exit / Closure**: Write `docs/research/gate-e/evidence.md`, run full `bun run typecheck && bun run test && bun run docs:build`, update `.github/workflows/ci.yml` only if explicitly desired in tasks, and verify zero skipped tests / zero forbidden files / zero npm publish calls.
