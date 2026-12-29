# Gate C — Evidence & Exit Report

**Branch**: `003-gate-c-ai-dx-slice` | **Date**: 2026-12-29
**Constitution**: `v1.1.1` (ADR-10, ADR-11, ADR-12, ADR-13)
**Environment baseline**: `docs/research/gate-c/raw/env-baseline.json` (Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, Linux x64 `6.18.65`, TypeScript `7.1.2`)

> **Evidence discipline (Constitution Principle IV)**: All numbers below come from raw JSON and test outputs captured on this machine. Live LLM ablation cells are explicitly labeled `NOT RUN` / `INCONCLUSIVE` — zero fabricated results.

## 1. Verification Results (Facts)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Frozen install | `~/.bun/bin/bun install --frozen-lockfile` | `0` | 168 packages installed |
| Full tests (Gate B core/transport/renderer/cli + Gate C) | `PATH="$HOME/.bun/bin:$PATH" bun test packages/core/tests packages/transport-elysia/tests packages/renderer-react/tests packages/cli/tests examples/gate-c-fixture/tests` | `0` | **62 pass / 0 fail / 0 skipped** (461 `expect()` calls, 13 files) |
| TypeScript `7.1.2` typecheck | `PATH="$HOME/.bun/bin:$PATH" bun run typecheck` | `0` | Clean across all 6 tsconfigs |
| US1 benchmark | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us1-context.ts` | `0` | `raw/us1-context.json` (scoped 2 vs full 12 files, reduction `0.818182`, p50 `0.444 ms`) |
| US2 benchmark | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us2-diagnostics.ts` | `0` | `raw/us2-diagnostics.json` (16 codes, p50 `0.0054 ms`) |
| US3 benchmark | `PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us3-ndjson.ts` | `0` | `raw/us3-ndjson.json` (JSON `5775 B` p50 `0.0102 ms`, NDJSON `418 B` p50 `0.0049 ms`) |
| Zero LLM SDK deps | Manual audit of root & `examples/gate-c-fixture/package.json` | `0` | 0 LLM SDK/runtime dependencies |

## 2. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11)

| featureId | documentation | tests | benchmarks | evaluation verdict |
| --- | --- | --- | --- | --- |
| US1 | `us1-context-manifest.md`, `contracts/context-manifest-v1.schema.json` | `packages/cli/tests/context-manifest.test.ts` (5 pass) | `raw/us1-context.json` | **Pass** |
| US2 | `us2-diagnostics-catalog.md`, `contracts/diagnostics-catalog-v1.schema.json` | `packages/cli/tests/diagnostics-catalog.test.ts` (3 pass) | `raw/us2-diagnostics.json` | **Pass** |
| US3 | `us3-ndjson-workflow.md`, `contracts/cli-ndjson-v1.schema.json`, `AGENTS.md` | `packages/cli/tests/ndjson-contract.test.ts` (3 pass) | `raw/us3-ndjson.json` | **Pass** |
| US4 | `us4-t12-loop.md` | `examples/gate-c-fixture/tests/t12-loop.test.ts` (3 pass) | `N/A` (correctness & diff-scope gate) | **Pass** |
| US5 | `us5-ablation.md`, `examples/gate-c-fixture/harness/ablation-manifest.json` | `examples/gate-c-fixture/tests/ablation-scorer.test.ts` (4 pass) | `raw/us5-ablation-plan.json` (live LLM `NOT RUN`) | **Pass** (`INCONCLUSIVE` for live hypothesis) |

## 3. Explicit `NOT RUN` Inventory

- Live LLM ablation runs (`A1`–`A4` × `P1`–`P6`, 24 planned cells): `STATUS: NOT RUN` (no pinned LLM provider credentials configured). Comparative AI-DX hypothesis remains `INCONCLUSIVE`.
- Note on VM default PATH: `/usr/local/bun/bin/bun` is `1.2.14`; all Gate C commands ran with exact pinned Bun `1.5.0` installed at `~/.bun/bin/bun` (ADR-12/ADR-13).

## 4. Gate C Conclusion

**Verdict: PASS (with live LLM ablation explicitly `NOT RUN` / `INCONCLUSIVE`).** Ready to plan and implement **Gate D — Realtime & Production Hardening** (`specs/004-gate-d-realtime-hardening`).
