# Feature Specification: Gate F — Starter Scaffolding & Alpha DX

**Feature Branch**: `006-gate-f-starter-dx`  
**Created**: `2026-12-30`  
**Status**: `In Progress`  
**Governance**: `.specify/memory/constitution.md` (`v1.1.1`, Principles I–VIII; ADR-01–14 `Accepted`)

## User Scenarios & Testing

### US1 — Deterministic Starter Scaffolding (`doct-velora init`) (P1)

A developer or coding agent can scaffold a runnable, minimal Velora application into a target directory with zero network access, zero new runtime dependencies, and zero LLM SDK dependencies.

- **Given** a fresh or empty target directory, **when** running `doct-velora init <target-dir> [--name <pkg>] [--json] [--format json|ndjson]`, **then** it exits `0`, emits deterministic JSON/NDJSON on `stdout` (`schemaVersion: 1`, `command: "init"`), writes the canonical `app/`, `server/`, `shared/`, `velora.config.ts`, `tsconfig.json`, `package.json`, `.env.example`, and `AGENTS.md` files, and lists sorted relative `createdFiles`.
- **Given** a missing `<target-dir>`, a non-empty directory, a path traversal/invalid package name, or an unknown flag, **when** running `doct-velora init ...`, **then** it exits `2` with diagnostic code `VELORA_CLI_INVALID_FLAG` and writes **zero** files.
- **Given** a freshly scaffolded app, **when** running `doct-velora context --json` and `doct-velora check --json` inside it, **then** both exit `0` with `0` boundary violations and `0` secret leaks.

### US2 — Public Alpha Release Governance & Changelog (P2)

Maintainers and evaluators have an accurate, reproducible release guide and changelog before removing `private: true` or claiming the `@doct-velora/*` npm scope.

- **Given** root `CHANGELOG.md` and `docs/guide/releasing.md`, **when** running `docs:build` / `scripts/verify-docs-dev.ts`, **then** internal links resolve with `0` broken links and `0` secret leaks.
- **Given** all workspace `package.json` files, **then** `private: true` remains locked (no npm publish).

### US3 — Packaging, Contract & Regression Integrity (P1)

Adding `init` preserves the existing `17` `VELORA_*` diagnostic catalog count, keeps `100%` Bun toolchain (ADR-13/14), and passes full `typecheck`, `test`, and `scripts/verify-init-scaffold.ts`.

## Requirements

- **FR-001**: Extend `CliCommand` union in `@doct-velora/core` to include `'init'`.
- **FR-002**: Implement `packages/cli/src/commands/init.ts` using only `node:fs` and `node:path` (Bun built-ins), producing sorted deterministic output and refusing non-empty targets without overwriting any file.
- **FR-003**: Wire `init` into `packages/cli/src/index.ts` supporting `--dir <path>` (or positional target directory), `--name <pkg>`, `--json`, and `--format json|ndjson`.
- **FR-004**: Keep the `VELORA_*` diagnostic catalog at exactly `17` codes (reuse `VELORA_CLI_INVALID_FLAG` for exit `2` invalid invocations).
- **FR-005**: Add `CHANGELOG.md` and `docs/guide/releasing.md` (and wire `releasing.md` into `docs/.vitepress/config.mts`).
- **FR-006**: Scaffolded `package.json` pins `"private": true`, Bun 1.5.x scripts (`--no-env-file`), zero LLM SDK dependencies, and MIT-compatible dependencies only.

## Per-Feature Completeness Matrix (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 (`doct-velora init`) | `docs/research/gate-f/evidence.md` + `docs/guide/releasing.md` | `packages/cli/tests/init.test.ts` | `scripts/verify-init-scaffold.ts` → `docs/research/gate-f/raw/us1-init-scaffold.json` | Pass/Adjust verdict in `evidence.md` |
| US2 (`CHANGELOG.md` + releasing guide) | `CHANGELOG.md`, `docs/guide/releasing.md` | `scripts/verify-docs-dev.ts` link audit | `N/A` (static docs; build time measured via `verify-docs-dev.ts`) | Pass/Adjust verdict in `evidence.md` |
| US3 (Regression & packaging) | `docs/research/gate-f/evidence.md` | `bun run typecheck`, `bun run test`, `scripts/verify-pack-dryrun.ts` | Existing Gate E baselines | Pass/Adjust verdict in `evidence.md` |
