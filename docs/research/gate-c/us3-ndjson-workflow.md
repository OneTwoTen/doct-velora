# US3 — Deterministic NDJSON & Agent Workflow

**Spec**: `specs/003-gate-c-ai-dx-slice/spec.md` | **Contract**: `specs/003-gate-c-ai-dx-slice/contracts/cli-ndjson-v1.schema.json`

## Architecture & Flow

`packages/cli/src/ndjson.ts` adds opt-in `--format ndjson` while preserving Gate B's single-document `schemaVersion: 1` JSON default. Each stdout line is a standalone event (`start`, `check`, `diagnostic`, `summary`) with monotonic `seq` starting at `1`; the terminal `summary` carries the exact process `exitCode` (`0`, `1`, or `2`). `AGENTS.md` documents the exact commands with zero drift.

## Repro Steps

```bash
PATH="$HOME/.bun/bin:$PATH" bun test packages/cli/tests/ndjson-contract.test.ts
PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us3-ndjson.ts
```

Raw benchmark: `docs/research/gate-c/raw/us3-ndjson.json`.

## Evaluation

**Criteria & measured facts** (`raw/us3-ndjson.json`, Bun `1.5.0`, Linux x64, 1 warm-up + 7 runs):
- Single-document JSON: `5775 B`, p50 `0.0102 ms` / p95 `0.0148 ms` / p99 `0.0148 ms`.
- NDJSON summary stream: `418 B`, p50 `0.0049 ms` / p95 `0.0531 ms` / p99 `0.0531 ms`.
- Default JSON backward compatibility preserved; unknown `--format` rejected with exit `2`. Zero LLM SDK/runtime dependencies added.

**Verdict**: **Pass**
