# Gate E Data Model — Alpha Readiness Artifacts

**Feature**: `specs/005-gate-e-alpha-readiness` | **Date**: `2026-12-30`

Gate E produces verification metadata and dry-run release records (no new runtime database or user-app state).

## 1. `AlphaPackageAudit`

Represents the dry-run packaging inspection result for a single `@doct-velora/*` workspace package.

| Field | Type | Validation Rules |
| --- | --- | --- |
| `name` | `string` | Exact match to workspace `package.json#name` (`@doct-velora/core`, `renderer-react`, `transport-elysia`, `cli`) |
| `version` | `string` | Semver matching root `package.json#version` (`0.1.0`) |
| `private` | `boolean` | MUST remain `true` during Gate E (no-publish guardrail) |
| `tarballPath` | `string` | Local temp path outside repo; zero registry upload |
| `tarballBytes` | `number` | Integer `> 0` |
| `includedFiles` | `string[]` | Sorted relative paths; MUST NOT contain `.env*`, `*.lock`, `tests/**`, `node_modules/**`, or scratch artifacts |
| `forbiddenMatches` | `string[]` | MUST be empty (`[]`) for `pass` |
| `licenseCheck` | `'pass' \| 'fail'` | All direct deps MUST be MIT-compatible (`MIT`, `Apache-2.0`, `BSD`, `ISC`) |

## 2. `VerificationClosureItem`

Tracks every previously `NOT RUN` item from Gates A–D and ADR-14 to its Gate E closure state.

| Field | Type | Validation Rules |
| --- | --- | --- |
| `id` | `string` | Stable ID (e.g., `docs-dev-bun150`, `docs-preview-bun150`, `vite-hmr-bun150`, `double-signal-shutdown`, `external-cdn-sse`, `orchestrator-oom`, `gate-c-live-ablation`) |
| `sourceGate` | `'A' \| 'B' \| 'C' \| 'D' \| 'ADR-14'` | Origin of the `NOT RUN` item |
| `status` | `'PASS' \| 'FAIL' \| 'NOT RUN' \| 'INCONCLUSIVE'` | Never mark unrun items `PASS` |
| `evidencePath` | `string \| null` | Relative path under `docs/research/gate-e/raw/` when run; `null` if `NOT RUN` |
| `reason` | `string` | Required non-empty justification whenever `status` is `NOT RUN` or `INCONCLUSIVE` |
| `command` | `string \| null` | Exact reproducible command used when executed |

## 3. `DevDocsSmokeResult`

Captures single-runtime docs/dev-server verification output (`raw/us1-dev-docs.json`).

| Field | Type | Validation Rules |
| --- | --- | --- |
| `bunVersion` | `string` | Exact `bun --version` (`1.5.0`) |
| `nodeInvoked` | `false` | MUST be `false` (ADR-14) |
| `docsBuildMs` | `number` | Duration in ms, exit `0` |
| `docsPreviewStartupMs` | `number` | Time until HTTP `200`, `< 15000 ms` |
| `docsDevStartupMs` | `number` | Time until HTTP `200`, `< 15000 ms` |
| `brokenInternalLinks` | `string[]` | MUST be `[]` for `PASS` |
| `secretLeakCount` | `number` | MUST be `0` |

## 4. `GateEReport` (State Transitions)

```text
draft -> verifying -> (PASS | ADJUST | BLOCKED)
```

- Transition to **`PASS`** requires:
  - `US1`–`US4` each have all 4 pillars (`Documentation`, `Tests`, `Benchmarks` or justified `N/A`/`NOT RUN`, `Evaluation`).
  - `forbiddenMatches` empty and `private: true` preserved across all packages.
  - Zero silently dropped `NOT RUN` items from Gates A–D.
