# Implementation Plan: Gate F — Starter Scaffolding & Alpha DX

**Spec**: [`spec.md`](spec.md)  
**Branch**: `006-gate-f-starter-dx`  
**Date**: `2026-12-30`

## Constitution Check

- **Principle I (Backend-First & Thin Boundary)**: Scaffolded app enforces `app/ -> server/` prohibition with `server/index.ts` as primary entry and `shared/contracts.ts` for shared types.
- **Principle II (Realtime-Native)**: Scaffolded app uses `attachSignalShutdown` / `app.shutdown()` lifecycle hook ready for local-only WS/SSE routes.
- **Principle III (AI-First DX)**: Deterministic JSON/NDJSON stdout, stderr human logs, exit codes `0`/`2`, generated `AGENTS.md` for user apps, zero LLM runtime deps.
- **Principle IV (Evidence-First)**: Raw scaffold latency and determinism captured via `scripts/verify-init-scaffold.ts` on Bun `1.5.0`.
- **Principle VI (Security & Test-First)**: Non-empty dir refusal, package name validation, `private: true`, zero secret values committed, no skipped tests.
- **Principle VIII (Per-Feature Completeness)**: All 4 pillars planned per US1–US3.
- **ADR-13 / ADR-14**: 100% Bun toolchain; zero `node` binary invocations.

## Files to Create / Modify

1. `packages/core/src/types.ts` — add `'init'` to `CliCommand`.
2. `packages/cli/src/commands/init.ts` — deterministic scaffolder + validation.
3. `packages/cli/src/index.ts` — parse `init` positional dir / `--dir` / `--name` flags, route to `runInit`.
4. `packages/cli/tests/init.test.ts` — unit & integration tests (fresh scaffold, determinism, non-empty refusal, invalid name/flag, downstream `context` + `check` pass).
5. `CHANGELOG.md` — Gates A–F summary (`0.1.0-alpha.0`, unreleased, `private: true`).
6. `docs/guide/releasing.md` — public alpha release & npm scope claim checklist.
7. `docs/.vitepress/config.mts` — add Releasing link to Guide sidebar.
8. `scripts/verify-init-scaffold.ts` — reproducible scaffold latency/determinism benchmark -> `docs/research/gate-f/raw/us1-init-scaffold.json`.
9. `docs/research/gate-f/evidence.md` — Gate F 4-pillar evidence report.
