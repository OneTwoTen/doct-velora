# Tasks: Gate F — Starter Scaffolding & Alpha DX

- [x] **T1** Update `CliCommand` union in `packages/core/src/types.ts` to include `'init'` (keep diagnostic catalog at 17 codes).
- [x] **T2** Implement `packages/cli/src/commands/init.ts` with deterministic sorted template generation, empty-dir guard, and package-name validation.
- [x] **T3** Wire `init` subcommand and flags (`[targetDir]`, `--dir`, `--name`) into `packages/cli/src/index.ts`.
- [x] **T4** Write `packages/cli/tests/init.test.ts` covering US1 happy path, determinism, error paths (exit `2`), and downstream `context` + `check` exit `0`.
- [x] **T5** Create `CHANGELOG.md` and `docs/guide/releasing.md`, and link `releasing` in `docs/.vitepress/config.mts`.
- [x] **T6** Add and run `scripts/verify-init-scaffold.ts` capturing `docs/research/gate-f/raw/us1-init-scaffold.json`.
- [x] **T7** Run full verification (`typecheck`, `test`, `verify-docs-dev.ts`, `verify-pack-dryrun.ts`) and write `docs/research/gate-f/evidence.md`.
- [x] **T8** Sync `AGENTS.md` and `docs/research/06-poc-roadmap-and-recommendation.md` with Gate F status.
