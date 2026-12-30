# Quickstart Validation Guide: Gate E — Alpha Readiness

**Feature**: `specs/005-gate-e-alpha-readiness` | **Date**: `2026-12-30`
**Contracts**: [gate-e-verification.md](contracts/gate-e-verification.md) | **Data Model**: [data-model.md](data-model.md)

## Prerequisites

- Bun `1.5.0` installed (no `node` binary invoked per ADR-14).
- Clean frozen dependencies: `bun install --frozen-lockfile` (exit `0`).
- No public npm credentials required (Gate E never publishes).

## Validation Sequence

Run from repository root:

1. **Baseline regression & typecheck**:
   ```bash
   bun run typecheck && bun run test
   ```
   Expected: exit `0`, clean across all 8 tsconfigs, `>= 73` passing tests, `0` skipped.

2. **US1 — Docs build/dev/preview & link audit (Bun `1.5.0`)**:
   ```bash
   bun run docs:build
   bun run scripts/verify-docs-dev.ts
   ```
   Expected: exit `0`, startup/shutdown `< 15000 ms`, `brokenInternalLinks: []`, `secretLeakCount: 0`, raw output in `docs/research/gate-e/raw/us1-dev-docs.json`.

3. **US2 — Idempotent multi-signal shutdown drain**:
   ```bash
   bun run scripts/verify-signal-shutdown.ts
   ```
   Expected: exit `0`, HTTP `503` during drain, exact-once cleanup, exit `< 2000 ms`, raw output in `docs/research/gate-e/raw/us2-signal-shutdown.json`.

4. **US3 — Non-destructive packaging dry-run & standalone consumer smoke test**:
   ```bash
   bun run scripts/verify-pack-dryrun.ts
   ```
   Expected: exit `0`, `private: true` preserved on all packages, `forbiddenMatches: []`, MIT-compatible licenses only, isolated consumer passes `tsc --noEmit` and `doct-velora verify --json`, zero registry publish calls, raw output in `docs/research/gate-e/raw/us3-packaging.json`.

5. **US4 — AI-DX ablation closure rollup**:
   ```bash
   bun run scripts/verify-ablation-closure.ts
   ```
   Expected: exit `0`, deterministic harness validation passes; live cells labeled `NOT RUN` and rollup `INCONCLUSIVE` unless pinned LLM credentials are explicitly supplied; raw output in `docs/research/gate-e/raw/us4-ablation-closure.json`.

6. **Gate E exit review**:
   Verify all 4 pillars for US1–US4 in `docs/research/gate-e/evidence.md` (Constitution Principle VIII / ADR-11) with zero silently omitted `NOT RUN` items from Gates A–D.
