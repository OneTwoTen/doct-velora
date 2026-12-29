# Implementation Plan: Gate C — AI-DX Vertical Slice

**Branch**: `003-gate-c-ai-dx-slice` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/003-gate-c-ai-dx-slice/spec.md`

## Summary

Gate C delivers Velora's end-to-end **AI-DX vertical slice** on top of Gate B's minimal framework (`@doct-velora/core`, `@doct-velora/cli`), keeping the 100% Bun `1.5.x` toolchain (ADR-12/ADR-13) and zero mandatory LLM runtime inside user applications:

1. **Scoped Context Manifest** (`doct-velora context [--scope <path>] [--json] [--format json|ndjson]`): builds a deterministic, cycle-safe dependency slice using TypeScript 7.1.2 `typescript/ast/scanner`, returning only relevant source files, roles, boundary edges, and applicable diagnostic codes while excluding `.env`/secrets/lockfiles/build artifacts.
2. **Complete `VELORA_*` Diagnostics Catalog** (`doct-velora diagnostics [--code <code>] [--json]`): authoritative machine-readable catalog in `@doct-velora/core` covering all Gate B + Gate C codes (adding `VELORA_SEO_MISSING`, `VELORA_PERF_BUDGET_EXCEEDED`, `VELORA_CONTEXT_SCOPE_INVALID`, `VELORA_SCHEMA_INVALID`, `VELORA_BACKPRESSURE_TIMEOUT` as reserved/documented entries), verified for 100% parity with emitted diagnostics.
3. **Opt-in NDJSON Streaming Contract** (`--format ndjson`): line-delimited JSON event stream (`start` → `check`/`diagnostic` → `summary`) for multi-step CLI runs, preserving 100% backward compatibility with Gate B's single-document `schemaVersion: 1` JSON default and exit codes `0` / `1` / `2`.
4. **T12 Fixed-Harness Agent Repair Loop**: reproducible acceptance harness (`examples/gate-c-fixture/`) proving a seeded `VELORA_BOUNDARY_VIOLATION` can be localized solely from CLI JSON + context manifest, repaired strictly inside an allowed whitelist, and verified to exit `0` with zero unrelated file edits.
5. **Ablation Harness (`A1`–`A4` × `P1`–`P6`)**: declarative experiment manifest, independent acceptance/diff/tamper scorer, and variance calculation. Live LLM runs are explicitly marked `NOT RUN` (hypothesis `INCONCLUSIVE`) unless pinned provider credentials are supplied.

## Technical Context

**Language/Version**: TypeScript `7.1.2` (Apache-2.0, `typescript/ast/scanner`) on Bun `1.5.x` (`1.5.0` pinned)
**Primary Dependencies**: `@doct-velora/core`, `@doct-velora/cli` (0 new runtime dependencies; 0 LLM SDKs/runtimes)
**Storage**: N/A (stateless CLI / file-system scanning)
**Testing**: `bun test` (unit, integration, edge/error, T12 harness, ablation scorer, backward-compatibility regression against Gate B)
**Target Platform**: Linux / macOS arm64 & x64, 100% Bun toolchain (ADR-13)
**Project Type**: Framework monorepo (`packages/core`, `packages/cli`, `examples/gate-c-fixture`)
**Performance Goals**: Zero impact on HTTP/SSR/WS runtime hot paths (compile-time/CLI-only). Scoped context manifest reduces returned file set relative to full source scan; CLI latency tracked against bare Bun baseline in `docs/research/gate-c/raw/`.
**Constraints**: Backward-compatible `schemaVersion: 1` JSON default; exit codes `0` / `1` / `2`; stdout JSON/NDJSON only, stderr human logs only; strict path-traversal rejection and `.env`/secret exclusion; MIT-compatible dependencies only.
**Scale/Scope**: 5 user stories (US1–US5), 4-pillar completeness per story (ADR-11 / Constitution v1.1.1 Principle VIII).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Evidence / Justification |
| --- | --- | --- |
| I. Backend-First & Thin Boundary | PASS | All AI-DX logic stays in `@doct-velora/core` and `@doct-velora/cli`; zero frontend runtime overhead or transport abstraction added. |
| II. Realtime-Native | PASS | Gate C does not modify WS/SSE runtime. `P5` is a declarative ablation task spec only; implementation belongs to Gate D. |
| III. AI-First Developer Experience | PASS | Deterministic `context`, `diagnostics`, `--json`, `--format ndjson`, `AGENTS.md` sync, and 0 mandatory LLM runtime in user apps. |
| IV. Evidence-First & Measure Before Optimizing | PASS | Benchmarks recorded in `docs/research/gate-c/raw/`; live LLM ablation cells explicitly marked `NOT RUN` / `INCONCLUSIVE` without credentials. |
| V. Compile-Time-First & Minimal Overhead | PASS | AST scanning, manifest building, and catalog validation run strictly in CLI/build phase, never per HTTP request. |
| VI. Security, Isolation & Test-First (NON-NEGOTIABLE) | PASS | Path traversal rejected (exit `2`), `.env`/secrets/lockfiles excluded, tamper guard protects acceptance suite, 0 skipped/weakened tests. |
| VII. Spec-Driven Development via Spec Kit | PASS | Full chain: `spec.md` → `plan.md` → `tasks.md` → implement → verify under `specs/003-gate-c-ai-dx-slice/`. |
| VIII. Per-Feature Completeness (NON-NEGOTIABLE) | PASS | Every US1–US5 plans all 4 pillars (`Documentation + Tests + Benchmarks + Evaluation`) in `docs/research/gate-c/`. |

**Post-Design Re-Check**: PASS — no principle violations, no new dependencies, no Gate B contract breaks.

## Project Structure

### Documentation (this feature)

```text
specs/003-gate-c-ai-dx-slice/
├── spec.md                                     # Feature specification (US1–US5)
├── plan.md                                     # This file
├── research.md                                 # Phase 0 design decisions
├── data-model.md                               # Phase 1 entities & invariants
├── quickstart.md                               # Phase 1 validation guide
├── checklists/
│   └── requirements.md                         # Spec quality checklist
├── contracts/
│   ├── context-manifest-v1.schema.json         # Scoped context manifest JSON Schema
│   ├── diagnostics-catalog-v1.schema.json      # Diagnostics catalog JSON Schema
│   └── cli-ndjson-v1.schema.json               # Opt-in NDJSON event stream JSON Schema
└── tasks.md                                    # Generated next via /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/src/
├── errors.ts                                   # Extend VeloraErrorCode with Gate C codes
├── diagnostics-catalog.ts                      # NEW: Authoritative VELORA_* catalog + helpers
├── context-manifest.ts                         # NEW: Deterministic cycle-safe scoped context builder
└── index.ts                                    # Re-export catalog & context manifest APIs

packages/cli/src/
├── index.ts                                    # Extend commands (context, diagnostics) + --format json|ndjson
├── ndjson.ts                                   # NEW: Deterministic NDJSON event emitter
└── commands/
    ├── context.ts                              # NEW: doct-velora context
    ├── diagnostics.ts                          # NEW: doct-velora diagnostics
    └── check.ts                                # Emit SEO metadata warning check (VELORA_SEO_MISSING) if applicable

examples/gate-c-fixture/
├── package.json                                # Fixture workspace package (0 LLM deps)
├── app/routes/                                 # Sample routes (clean + seeded SEO/boundary cases)
├── server/                                     # Server-only modules
├── shared/                                     # Shared contracts
├── harness/
│   ├── t12-loop.ts                             # T12 end-to-end repair loop harness
│   ├── ablation-manifest.json                  # A1–A4 × P1–P6 declarative spec
│   └── ablation-scorer.ts                      # Independent acceptance + diff + tamper + variance scorer
├── bench/
│   ├── us1-context.ts                          # Manifest latency & scope-reduction benchmark
│   ├── us2-diagnostics.ts                      # Catalog query latency benchmark
│   └── us3-ndjson.ts                           # JSON vs NDJSON overhead benchmark
└── tests/
    ├── t12-loop.test.ts                        # US4 tests
    └── ablation-scorer.test.ts                 # US5 tests

docs/research/gate-c/
├── evidence.md                                 # Gate C exit report & 4-pillar matrix
├── us1-context-manifest.md
├── us2-diagnostics-catalog.md
├── us3-ndjson-workflow.md
├── us4-t12-loop.md
├── us5-ablation.md
└── raw/                                        # Raw benchmark JSONs + env-baseline.json
```

**Structure Decision**: Reuse `@doct-velora/core` and `@doct-velora/cli` directly; keep `examples/gate-c-fixture/` isolated from `examples/gate-b-fixture/` so Gate B T1–T8 evidence and fixtures remain untouched.

## Complexity Tracking

No constitution exceptions or unjustified complexity. Zero new packages, zero new runtime dependencies, and zero changes to HTTP/SSR/WS runtime paths.
