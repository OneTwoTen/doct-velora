# Verification & Evaluation: Review Hardening

**Scope**: `packages/core/src/{boundary-guard,errors,context-manifest,route-registry}.ts`,
`packages/cli/src/commands/context.ts`, `scripts/{release-version,prepare-release,verify-pack-dryrun}.ts`,
`packages/renderer-react/src/{csr-shell,ssr,router-core}.ts`, `packages/transport-elysia/src/plugin.ts`,
licenses/READMEs/manifests, docs (`README`, `AGENTS`, `quickstart`, `architecture`, `releasing`,
sample-app README, `CHANGELOG`), and the accompanying tests.

**Environment**: Windows 11 Pro `10.0.26200` x64; Bun `1.5.0` (`9749a871a`), installed to a
temporary directory for verification because the machine PATH only had Bun `1.4.2` (which cannot run
`bun check -p`). Default shell PATH for commands below prepends the Bun `1.5.0` directory.
Working tree reviewed from commit `362c7b6`.

## Commands run (final state)

| Command | Exit | Result |
| --- | --- | --- |
| `bun run typecheck` | `0` | 9 tsconfig projects, no type errors: `111 / 14 / 26 / 19 / 52 / 54 / 22 / 24 / 34` files |
| `bun run lint` | `0` | 240 files; hygiene/json/workflows/secrets/git-tracked all pass |
| `bun run test` | `1` | **297 pass / 6 fail**, 303 tests across 33 files, 50.34 s |
| `bun run docs:build` | `0` | VitePress build completed (8.05 s in earlier run; final run exit 0) |
| `bun run scripts/verify-release-readiness.ts --policy-only` | `0` | pass; `checklistSha256` unchanged `85b11eb540f8aafbe86af0c00fd2012c509f542b69a56d3a2ab78f7d6430de9b` |
| `bun run scripts/verify-publish-config.ts` | `0` | manifests/lock/workflows/publisher/readiness/dry-run all pass |
| `bun run scripts/verify-pack-dryrun.ts --out <temp>/pack.json` | `0` | 4/4 packages MIT + README + LICENSE audit pass; consumer smoke pass |
| `doct-velora check --config <env-bypass-fixture> --json` | `1` | `VELORA_SECRET_LEAK` at `app/routes/home.ts` (was pass before fix) |
| `doct-velora check --config <app/routes/build-fixture> --json` | `1` | `VELORA_BOUNDARY_VIOLATION` at `app/routes/build/leak.ts` (was pass before fix) |

Targeted suites during implementation (all Bun `1.5.0`):
- `bun test packages/core/tests` → **42 pass / 0 fail**.
- `bun test packages/renderer-react/tests/ssr.test.ts packages/renderer-react/tests/router.test.ts packages/transport-elysia/tests/soft-nav.test.ts` → **63 pass / 0 fail**.
- `bun test packages/cli/tests/release-version.test.ts packages/cli/tests/context-manifest.test.ts` → **32 pass / 0 fail**.
- `bun test packages/cli/tests/packaging.test.ts` → **5 pass / 0 fail**.

## Remaining 6 test failures (Windows environment, pre-existing)

| Test | Cause |
| --- | --- |
| `bin-executable.test.ts` (shebang) | Working tree has CRLF (`Bun`/Git checkout on Windows); assertion expects exact LF shebang line |
| `bin-executable.test.ts` (tar mode) | Windows `tar` reports `-rwxrwxrwx`; test expects `-rwxr-xr-x` |
| `check-build-secrets.test.ts` | Symlink creation `EPERM` (no Windows privilege) |
| `init-starter-integration.test.ts` | Child killed with SIGTERM exits `143` on Windows instead of running graceful handler |
| `init.test.ts` (`mkdir`) | Test calls POSIX `mkdir -p`, absent on Windows |
| `init.test.ts` (starter) | Symlink creation `EPERM` |

The two previously failing Windows path-separator tests (`cli-schema-validation.test.ts:203`,
`registry.test.ts:147`) now **pass** after normalizing route diagnostic paths to POSIX. No test was
skipped, weakened, or removed. Linux CI rerun is `NOT RUN` in this session.

## Four-pillar completeness (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| Boundary env fail-closed | `specs/012`, `docs/guide/architecture.md` | `boundary.test.ts` env-forms case (unnamed/aliased/optional/named server-only positives; comment/string/`VITE_*`/`NODE_ENV` negatives) | `N/A` — correctness/security fix; no new perf claim | **Pass** (fixture now exit `1`) |
| Source-zone pruning + lazy DFS | `specs/011` updated FR-001/US1/plan/tasks + architecture | boundary pruning, `app/routes/build`, lazy `build/generated` cases | `N/A` — gate-b fixture has no source-zone output dirs; no new timing claim | **Pass** (fixture now exit `1`) |
| `context --config` root | `specs/012`, CLI guide | external-root full + scoped `runCli` case | `N/A` | **Pass** |
| Release resume/fail-closed | `docs/guide/releasing.md` §8 | partial+invalid approval, missing Release+invalid approval, stale tag throw, collector lookup case | `N/A` — release logic | **Pass** (32/32 targeted) |
| LICENSE/README/pack audit | `LICENSE`, package READMEs, README, CHANGELOG | packaging tests + pack dry-run audit | `N/A` — packaging metadata | **Pass** (4/4) |
| Runtime/CLI hardening | `specs/012`, architecture | core config/context, renderer ssr/router, soft-nav, registry/CLI schema tests | `N/A` | **Pass** |
| Docs sync | README, AGENTS, quickstart, architecture, releasing, sample README, CHANGELOG | readiness `--policy-only` + lint | `N/A` | **Pass** (hash unchanged) |

## Risks / residual notes

- **Conservative env detection:** unnamed/aliased object access (including forwarding or destructuring
  `process.env`) in `app/` is now a hard failure, as is named access matching the configured
  server-only names/prefixes. Named client-exposed reads such as `import.meta.env.VITE_*` and
  `process.env.NODE_ENV` remain allowed to avoid breaking the documented `VITE_` exposure policy.
  Server-side reads must live in `server/` or route loaders. Comments and string literals do not trigger it.
- **License choice:** the repository had no root LICENSE/license field and four public beta packages
  had `license: null` and no README on npm. This fix adds MIT (`Copyright (c) 2027 OneTwoTen`) based on
  the GitHub owner and the project's MIT-compatible policy; the owner should confirm the copyright
  holder/year if different before the next publish.
- **Release planner behavior:** `Release Beta` now queries GitHub Release state for every beta; in
  workflows `GITHUB_REPOSITORY` is always present. Local/offline planning without a repository keeps
  the previous conservative bump when Release state is unknown. A fully published beta whose tag is
  not at HEAD and whose Release is missing now fails closed instead of bumping.
- **`excludedCount`:** now traverses excluded directories to count files; symlinks inside excluded
  trees are not followed. This adds bounded work to `context` manifest construction.
- **Historical evidence untouched:** `docs/research/` and `docs/adr/` were not modified; packaging tests
  write audit output to a temp file instead of overwriting
  `docs/research/gate-e/raw/us3-packaging.json`. Running `boundary.test.ts` recreates tracked
  `examples/gate-b-fixture/tests/fixtures/boundary-unit/*`; the worktree was restored after tests.
- **Windows test failures:** six environment-only failures remain as documented above; they do not
  exercise changed logic. Full Linux/macOS CI is still required before claiming a green multi-OS suite.
- **No npm publish** was performed in this task; beta.5 remains the published version. Next release
  still requires the `Release Beta` workflow plus Environment `npm-beta` approval and fresh approval
  for the new version.
