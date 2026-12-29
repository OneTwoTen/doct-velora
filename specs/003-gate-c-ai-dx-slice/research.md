# Phase 0 Research: Gate C — AI-DX Vertical Slice

**Date**: 2026-12-29 | **Feature**: `003-gate-c-ai-dx-slice`

## R1. Scoped Context Manifest Extraction Strategy

- **Decision**: Reuse TypeScript 7.1.2 `typescript/ast/scanner` (already used by `packages/core/src/boundary-guard.ts`) to extract static import/export-from/dynamic-import edges and build a deterministic BFS dependency slice from the requested `--scope` target.
- **Rationale**: Zero new dependencies, zero execution of app code (safe against side effects and secret leaks), exact 1-based line attribution, fast (~0.5 ms in Gate B R4 benchmark), and 100% consistent with Gate B's boundary rules.
- **Alternatives considered**:
  - Full TypeScript program / `tsc` language service: too slow and heavy for a CLI manifest slice; Gate B already adopted `typescript/ast/scanner` on TS `7.1.2`.
  - Regex-based import scanning: fragile on comments, multiline imports, and re-exports.
  - LLM-based file selection: violates Constitution Principle III (no mandatory LLM runtime) and non-deterministic.

## R2. Deterministic Digest & Secret Exclusion Rules

- **Decision**: Compute a deterministic SHA-256 `digest` (`Bun.CryptoHasher('sha256')`) over the canonical JSON of `{ scope, entries, boundaryRules, relevantDiagnosticCodes }` (excluding wall-clock timing). Explicitly exclude `.env`, `.env.*`, `node_modules`, `dist`, `.git`, `.vite`, lockfiles, and binary/non-source files. Reject any `--scope` that resolves outside the project root via `path.resolve` containment check (`exitCode: 2`).
- **Rationale**: Gives agents and CI a single byte-stable hash to detect manifest drift while guaranteeing no secrets or out-of-root files ever leak.
- **Alternatives considered**:
  - Timestamp-based versioning: breaks byte-determinism (SC-002).
  - Content embedding in manifest: risks leaking secret literals and bloats agent context windows; listing paths + roles + reasons + edges keeps manifests lean and safe.

## R3. Authoritative Diagnostics Catalog Structure

- **Decision**: Define `DIAGNOSTIC_CATALOG: Readonly<Record<VeloraErrorCode, DiagnosticCatalogEntry>>` in `packages/core/src/diagnostics-catalog.ts` as the single source of truth. Extend `VeloraErrorCode` additively with:
  - `VELORA_SEO_MISSING` (`warning`, `seo`)
  - `VELORA_SCHEMA_INVALID` (`error`, `validation`)
  - `VELORA_BACKPRESSURE_TIMEOUT` (`error`, `realtime`, reserved for Gate D)
  - `VELORA_PERF_BUDGET_EXCEEDED` (`warning`, `performance`)
  - `VELORA_CONTEXT_SCOPE_INVALID` (`error`, `context`)
- **Rationale**: Aligns directly with `docs/research/04-mvp-spec.md` §2.4 and Gate B's existing 11 codes (total 16 registered codes). Compile-time `Record<VeloraErrorCode, ...>` makes missing catalog entries a type error.
- **Alternatives considered**:
  - Separate JSON file maintained manually: risks drift from TypeScript union types.
  - Removing unused Gate D reserved codes: documenting `sinceGate: 'D'` cleanly tracks the contract without breaking `04-mvp-spec.md`.

## R4. Opt-in NDJSON Streaming vs Default JSON Compatibility

- **Decision**: Keep single-document `schemaVersion: 1` JSON as the default stdout output for every CLI command. Add opt-in `--format ndjson` (while rejecting unknown `--format` values with exit `2`). In NDJSON mode, emit deterministic newline-delimited events (`start`, `check`, `diagnostic`, `summary`) with monotonic `seq` starting at `1`; `summary` is always last and carries the exact `exitCode` (`0` | `1` | `2`).
- **Rationale**: Preserves 100% backward compatibility with Gate B tests and existing consumers while enabling streaming progress observation for multi-step agent loops (Constitution Principle III).
- **Alternatives considered**:
  - Replacing single-document JSON with NDJSON: breaking change violating backward compatibility.
  - Human-readable progress lines on stdout: violates stdout machine-contract cleanliness.

## R5. T12 Harness & Ablation Scorer Without Live LLM Credentials

- **Decision**:
  - `T12` runs deterministically against a temporary copy of a seeded boundary-violation fixture, asserting: (a) initial `check` fails with `1` + `VELORA_BOUNDARY_VIOLATION` at exact file/line, (b) `context --scope` isolates the violating module and contract, (c) applying the minimal fix inside the whitelist yields exit `0` across `check`/`test`/`verify` with 0 unrelated edits, and (d) an out-of-scope edit or unresolved violation fails the independent checker.
  - The ablation harness (`A1`–`A4` × `P1`–`P6`) declares all prompts, budgets, whitelists, and acceptance commands in `ablation-manifest.json`, with a pure, unit-tested `ablation-scorer.ts` supporting variance (p50, p95, stddev, CV%) and tamper detection. Without pinned live LLM credentials, all live cells are recorded explicitly as `STATUS: NOT RUN` and comparative claims as `INCONCLUSIVE`.
- **Rationale**: Enforces Constitution Principle IV (no fabricated benchmarks) and Principle VI (no mocked claims presented as real evidence).
- **Alternatives considered**:
  - Simulating LLM responses and claiming `A1 > A4`: strictly prohibited by Principle IV and `docs/research/05-benchmark-plan.md` §2.4.
