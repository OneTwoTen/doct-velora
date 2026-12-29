# US5 — Controlled Ablation Harness (`A1`–`A4` × `P1`–`P6`)

**Spec**: `specs/003-gate-c-ai-dx-slice/spec.md` | **Manifest**: `examples/gate-c-fixture/harness/ablation-manifest.json`

## Architecture & Flow

`ablation-manifest.json` declares the 4 arms (`A1`–`A4`) and 6 fixed tasks (`P1`–`P6`) with pinned budgets, whitelists, and acceptance suite references. `ablation-scorer.ts` computes independent `effectivePassed`, `firstPass`, `unrelatedEdits`, `tampered` (invalidating any run that touches protected acceptance files), and variance (`p50`, `p95`, `mean`, `stddev`, `cvPercent`).

## Repro Steps

```bash
PATH="$HOME/.bun/bin:$PATH" bun test examples/gate-c-fixture/tests/ablation-scorer.test.ts
```

## Live Ablation Status (`NOT RUN`)

Raw plan snapshot: `docs/research/gate-c/raw/us5-ablation-plan.json`.
All live LLM cells across `A1`–`A4` × `P1`–`P6` are **explicitly `STATUS: NOT RUN`** because no live LLM provider credentials or pinned model snapshot are configured in this environment. Per Constitution Principle IV, no AI-DX superiority claim is made; the comparative hypothesis remains **`INCONCLUSIVE`** until reproducible live traces are collected.

## Evaluation

- Scorer math, whitelist checks, tamper guard, and honest `NOT RUN` / `INCONCLUSIVE` reporting all pass unit tests.
- Comparative hypothesis `A1 > A2/A3/A4`: **`INCONCLUSIVE` (`NOT RUN`)**.

**Verdict**: **Pass** (harness & governance compliance; live model runs deferred until credentials are supplied)
