# Runtime hardening verification

Local run on 2026-12-31, Apple M4, macOS 27.2.1 arm64, Bun 1.5.0,
Elysia 1.4.34, React 19.3.1, Playwright 1.66.1 (Chromium v1260),
TypeScript 7.1.2, VitePress 1.6.4 and Ajv 8.20.0. Dependency versions are pinned in
[the lockfile](../../bun.lock).

## Local checks

All commands below exited 0 on the final run of each check.

| Command | Result |
| --- | --- |
| `bun install --frozen-lockfile --ignore-scripts` | Initial install |
| `bun add -d --exact ajv@8.20.0` | MIT, test tooling only |
| `bun install --frozen-lockfile` | Reproducible install |
| `bun test packages/core/tests packages/transport-elysia/tests packages/renderer-react/tests` | Initial runtime regression suite passed |
| `bun test packages/core/tests/policy.test.ts packages/core/tests/registry.test.ts packages/core/tests/config.test.ts packages/transport-elysia/tests packages/renderer-react/tests` | Passed |
| `bun test packages/core/tests/policy.test.ts packages/core/tests/registry.test.ts packages/transport-elysia/tests packages/renderer-react/tests` | Passed |
| `bun test packages/transport-elysia/tests/soft-nav.test.ts packages/transport-elysia/tests/realtime-sse.test.ts` | 19 passed |
| `bun test packages/cli/tests` | Passed |
| `bun test packages/cli/tests/cli-schema-validation.test.ts` | 7 passed |
| `bun run typecheck` | All eight TypeScript configurations |
| `bun run test` | 136 passed, 0 failed, 1,054 assertions across 21 files |
| `bun run docs:build` | VitePress built successfully |
| `git diff --check` | No whitespace errors |

The first macOS browser run exited 1 waiting for a new tab under Control-click.
ControlOrMeta retains the new-tab assertion on macOS and Linux. An initial docs command
wrapper also exited 1 assigning zsh's read-only status variable. The direct rerun passed.
Standalone lint was **NOT RUN** (no lint script). Hosted CI was **NOT RUN** (local changes only).

## Reproduce without replacing the historical research files

From the repository root after installing dependencies and Chromium, the three Bun commands below
each exited 0. The temporary directory keeps output separate from the earlier Gate F/G reports.

```sh
dir=$(mktemp -d)
mkdir -p "$dir/scripts" "$dir/docs/research/gate-f/raw"
ln -s "$PWD/packages" "$dir/packages"
ln -s "$PWD/node_modules" "$dir/node_modules"
cp scripts/verify-init-scaffold.ts scripts/verify-client-router.ts scripts/verify-client-router-e2e.ts "$dir/scripts/"
cd "$dir"
bun run scripts/verify-init-scaffold.ts
bun run scripts/verify-client-router.ts
bun run scripts/verify-client-router-e2e.ts
```

- [Scaffold](raw/us1-init-scaffold.json) — Five runs yielded the same nine files. Downstream context and check succeeded.
- [Router](raw/router-bench.json) — 3,212 bytes gzip excluding React against 5,120 bytes. Zero static scripts. Median soft navigation overhead was 2.27% over bare Elysia in this local run. This microbenchmark covers the direct header path. It does not establish a general improvement or supersede the [Gate G Linux result](../../docs/research/gate-g/evidence.md).
- [Browser](raw/router-e2e.json) — 12/12, zero page errors. The intentional 401 and 500 responses produced the expected console messages.

## Evaluation

See the [per-item matrix](spec.md) and [runtime guide](../../docs/guide/architecture.md).
V01–V05 pass the local correctness scenarios. Explicit hooks govern authenticated routes.
Named realtime policies retain default denial without a hook. Query dispatch depends on
Elysia 1.4.34's internal parent lookup and one plugin instance per app. Loaders must cooperate
with cancellation. V06–V08 pass locally, with hosted CI pending. No new performance
claim is made for individual fixes. Gate G remains Adjust pending a comparable RTR-B03 run.
