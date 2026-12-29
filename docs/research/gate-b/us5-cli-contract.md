# US5 — Machine-Readable CLI Verification Contract

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contract**: `contracts/cli-json-v1.schema.json`, `contracts/public-api.md` §4 | **Data Model**: `data-model.md` §7

## Architecture & Flow

`@doct-velora/cli` implements bin `doct-velora` (`check`, `test`, `verify`), exported via `runCli(invocation)`:

1. **Single-document stdout**: `stdout` contains exactly one deterministic `schemaVersion: 1` JSON document for **every** exit path (`pass` → `0`, `fail` → `1`, `invalid` → `2`). Human logs and child-runner stdout are written only to `stderr` (0 mixed stdout pollution).
2. **Deterministic report** (`packages/cli/src/report.ts`): stable field order (`schemaVersion`, `command`, `status`, `exitCode`, `diagnostics`, `summary`), diagnostics sorted by `(code, file, line)`, `errors`/`warnings` counts derived from `severity`, `checksRun`/`checksPassed` bounded.
3. **Stable codes**: `VELORA_BOUNDARY_VIOLATION`, `VELORA_SECRET_LEAK`, `VELORA_ROUTE_INVALID`, `VELORA_LOADER_ERROR`, `VELORA_LOADER_TIMEOUT`, `VELORA_POLICY_DENIED`, `VELORA_CONFIG_INVALID`, `VELORA_CLI_INVALID_FLAG`, `VELORA_HYDRATION_MISMATCH`, `VELORA_BUILD_FAILED`, `VELORA_TEST_FAILED` (ADR-09).
4. **Commands**:
   - `check`: `loadCliConfig` + `createRouteRegistryAsync` + `scanBoundary` (AST transitive + 3-layer secret scan) over source and `dist/client` artifacts.
   - `test`: spawns `bun test` over workspace suites with runner stdout redirected to `stderr`; carries a hard `VELORA_CLI_SUBTEST=1` recursion guard so nested `doct-velora test` invocations are rejected cleanly and never spawn `bun test` recursively.
   - `verify`: combines `check` + `test` + artifact presence (`docs/research/gate-b/raw/env-baseline.json`).
5. **Invalid invocation**: unknown flags or missing/unparseable config produce `status: "invalid"`, `exitCode: 2`, and `VELORA_CLI_INVALID_FLAG` / `VELORA_CONFIG_INVALID` in valid schema v1 JSON on stdout.

## Configuration & Known Limits

- `--json` is the default and sole stdout contract; `--config <path>` overrides config discovery (`@doct-velora/*` package.json or fixture `package.json` with a `velora` block).
- `durationMs` is wall-clock timing and therefore excluded from byte-identity checks; all semantic fields are byte-deterministic for identical inputs.
- Gate B treats runtime registration as source of truth for app contracts (ADR-08 deferred); `check` does not execute app code for boundary validation.

## Repro Steps

```bash
bun test packages/cli/tests
cd examples/gate-b-fixture && bun run doct-velora check --json
cd examples/gate-b-fixture && bun run doct-velora test --json
cd examples/gate-b-fixture && bun run doct-velora verify --json
cd examples/gate-b-fixture && bun run bench:us5-cli
```

Raw benchmark: `docs/research/gate-b/raw/us5-cli.json`.

## Evaluation

**Trade-offs**: Emitting one complete JSON document per invocation (rather than NDJSON) gives agents a single parseable result with 0 stdout scraping. The `VELORA_CLI_SUBTEST=1` guard plus explicit suite targets cleanly separates outer CLI contract tests from the runner's `bun test` subprocess without skipping any tests. Deterministic sorted diagnostics and stable field order make reports diffable in CI.

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us5-cli.json`, command `cd examples/gate-b-fixture && bun run bench:us5-cli`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, Darwin `27.2.0` arm64, 2 warm-up + 7 runs):

| Metric | Bare JSON-print baseline | `doct-velora check --json` | Delta |
| --- | --- | --- | --- |
| p50 | 9.49 ms | 30.76 ms | +224.1% |
| p95 | 9.54 ms | 31.20 ms | +227.0% |
| p99 | 9.54 ms | 31.20 ms | +227.0% |
| stdout bytes | 151 B | 183 B | +32 B |

100% schema v1 compliance on `pass` (`0`), `fail` (`1`), and `invalid` (`2`), 0 stdout pollution, 0 secret values echoed in diagnostics, 0 skipped tests (23/23 Phase 6–7 tests green). The `<= 5%` hot-path overhead budget applies to request latency, not CLI startup; `check` spends ~21 ms above bare Bun startup doing config validation, registry resolution, and AST boundary scanning. CLI latency is acceptable for compile-time-first verification but should be tracked as the source tree grows.

**Risks / bottlenecks**: `verify` includes full `bun test` execution (~2.2 s) plus Playwright Chromium; `test` recursion guard intentionally rejects nested `doct-velora test` calls (documented limit).

**Verdict**: **Pass** — deterministic `schemaVersion: 1` contract, stdout/stderr separation, exit codes `0`/`1`/`2`, and recursion-free runner verified with real raw measurements.
