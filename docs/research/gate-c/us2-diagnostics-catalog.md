# US2 — Complete `VELORA_*` Diagnostics Catalog

**Spec**: `specs/003-gate-c-ai-dx-slice/spec.md` | **Contract**: `specs/003-gate-c-ai-dx-slice/contracts/diagnostics-catalog-v1.schema.json`

## Architecture & Flow

`DIAGNOSTIC_CATALOG` (`packages/core/src/diagnostics-catalog.ts`) is typed as `Readonly<Record<VeloraErrorCode, DiagnosticCatalogEntry>>`, guaranteeing compile-time 100% parity between `errors.ts` (16 codes: 11 Gate B + 5 Gate C/D codes) and the machine-readable catalog exposed by `doct-velora diagnostics [--code <code>] [--json]`.

## Repro Steps

```bash
PATH="$HOME/.bun/bin:$PATH" bun test packages/cli/tests/diagnostics-catalog.test.ts
PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us2-diagnostics.ts
```

Raw benchmark: `docs/research/gate-c/raw/us2-diagnostics.json`.

## Evaluation

**Criteria & measured facts** (`raw/us2-diagnostics.json`, Bun `1.5.0`, Linux x64, 1 warm-up + 7 runs):
- **16/16** `VeloraErrorCode` entries registered with non-empty `severity`, `category`, `summary`, `cause`, `hint`, and `sinceGate`.
- Query latency p50 / p95 / p99: `0.0054 / 0.2033 / 0.2033 ms`.
- Unknown `--code` returns exit `2` with `VELORA_CLI_INVALID_FLAG`.

**Verdict**: **Pass**
