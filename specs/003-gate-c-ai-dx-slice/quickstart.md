# Quickstart Validation Guide: Gate C — AI-DX Vertical Slice

**Date**: 2026-12-29 | **Feature**: `003-gate-c-ai-dx-slice`

## Prerequisites

- Bun `1.5.x` (`1.5.0` pinned; 100% Bun toolchain per ADR-13, no Node required)
- Workspace dependencies installed via `bun install --frozen-lockfile`

## Validation Scenarios

### 1. Scoped Context Manifest (US1)

```bash
bun packages/cli/src/index.ts context --scope app/routes/home.tsx --json
# Expect: exit 0, valid context-manifest-v1 JSON, deterministic digest, .env/dist excluded

bun packages/cli/src/index.ts context --scope ../../etc/passwd --json
# Expect: exit 2, VELORA_CONTEXT_SCOPE_INVALID
```

### 2. Diagnostics Catalog & Parity (US2)

```bash
bun packages/cli/src/index.ts diagnostics --json
# Expect: exit 0, sorted entries covering all 16 VeloraErrorCode values

bun packages/cli/src/index.ts diagnostics --code VELORA_BOUNDARY_VIOLATION --json
# Expect: exit 0, single matching catalog entry

bun packages/cli/src/index.ts diagnostics --code UNKNOWN_CODE --json
# Expect: exit 2, VELORA_CLI_INVALID_FLAG
```

### 3. Opt-in NDJSON Streaming & Backward Compatibility (US3)

```bash
bun packages/cli/src/index.ts check --json --config examples/gate-c-fixture/package.json
# Expect: single schemaVersion: 1 JSON document on stdout, exit 0

bun packages/cli/src/index.ts check --format ndjson --config examples/gate-c-fixture/package.json
# Expect: valid standalone JSON event per line ending in type="summary" with matching exitCode
```

### 4. T12 Agent Repair Loop Harness (US4)

```bash
bun test examples/gate-c-fixture/tests/t12-loop.test.ts
# Expect: seeded violation detected -> scoped manifest isolates files -> minimal fix exits 0
#         -> out-of-scope edit and unresolved violation rejected
```

### 5. Ablation Scorer & Tamper Guard (US5)

```bash
bun test examples/gate-c-fixture/tests/ablation-scorer.test.ts
# Expect: A1-A4 x P1-P6 manifest valid, variance math verified, tamper guard rejects protected edits,
#         live LLM cells recorded as NOT RUN / INCONCLUSIVE
```

### 6. Full Regression (Gate B + Gate C)

```bash
bun test packages/core/tests packages/cli/tests examples/gate-c-fixture/tests
# Expect: 0 fail, 0 skipped
```

See contracts in [contracts/](./contracts/) and entities in [data-model.md](./data-model.md).
