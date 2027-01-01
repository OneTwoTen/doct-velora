# Verification & Evaluation: Build Scan Performance

**Scope**: `packages/core/src/boundary-guard.ts` (directory pruning, lazy transitive parse,
bounded parse cache), `packages/core/tests/boundary.test.ts`, `docs/guide/architecture.md`,
`docs/adr/ADR-02.md` (supplemental note only), `docs/research/build-perf-windows-x64/`.

**Environment**: Windows 11 Pro `10.0.26200` x64, AMD Ryzen 7 5700U (16 logical CPUs),
15.9 GB RAM, Bun `1.5.0` (`9749a871a`), Vite `8.4.6`, React `19.3.1`, TypeScript `7.1.2`.

## Commands run

| Command | Result |
| --- | --- |
| `bun run typecheck` | Exit `0`; 9 tsconfig projects checked, no type errors |
| `bun test packages/core/tests/boundary.test.ts packages/cli/tests/cli-contract.test.ts packages/cli/tests/packaging.test.ts examples/gate-b-fixture/tests/packaging-build.test.ts packages/core/tests/config.test.ts packages/core/tests/policy.test.ts` | Exit `0`; `38 pass / 0 fail`, `225 expect()` calls |
| `bun test examples/gate-b-fixture/tests/boundary.test.ts examples/gate-b-fixture/tests/packaging-build.test.ts` | Exit `0`; `7 pass / 0 fail`, `49 expect()` calls |
| `bun run test` (full suite) | Exit `1`; `188 pass / 11 fail` across 27 files. All 11 failures are Windows environment/pre-existing issues unrelated to `boundary-guard.ts`: symlink `EPERM` in `check-build-secrets.test.ts`; Windows path separators in `registry.test.ts` / CLI JSON contract; fake `bun.cmd`/`bun.exe` spawn `EFTYPE`/`ENOENT` in publish tests; workflow CRLF comparison; `init`/packed bunx executable assertions. No test was skipped, weakened, or deleted |
| `bun run docs/research/build-perf-windows-x64/scripts/bench-main.ts <repo> <tmp> <bun150>` | Exit `0`; raw `docs/research/build-perf-windows-x64/raw/after-main.json` |
| `bun run docs/research/build-perf-windows-x64/scripts/bench-extras.ts <repo> <tmp> <bun150>` | Exit `0`; raw `raw/after-extras.json` |
| `bun run docs/research/build-perf-windows-x64/scripts/bench-starter.ts <repo> <tmp> <bun150>` | Exit `0`; raw `raw/after-starter.json` |
| `bun run docs/research/build-perf-windows-x64/scripts/bench-scan.ts <repo> <tmp>` | Exit `0`; raw `raw/after-scan.json` |

Baseline raw JSON captured before the code change on the same host/Bun version:
`raw/before-main.json`, `raw/before-extras.json`, `raw/before-starter.json`, `raw/before-scan.json`.

## Key results (p50 unless noted)

- Fixture source scan: `19.55 ms` / `33` files → `12.07 ms` cold / `12` files, `2.21 ms` warm (`-88.7%` vs before).
- Fixture combined scan: `18.84 ms` → `14.08 ms` cold, `3.75 ms` warm (`-80.1%`).
- Vite boundary guard overhead on fixture: `117.9 ms` → `66.2 ms` (`-43.9%`).
- `doct-velora build --json` wall: `711.9 ms` → `517.6 ms`; CLI inner: `645.5 ms` → `457.4 ms`.
  (Vite pure also drifted `402.2 → 362.4 ms` between sessions without code change; paired overhead is the primary evidence.)
- `doct-velora check --json` inner: `51.6 ms` → `35.0 ms` (`-32.2%`).
- Starter-equivalent build (12 files, no pruning benefit): before/after within host run variance
  (`445.6 → 471.2 ms` wall); no regression claim beyond raw evidence.
- Artifacts unchanged: Vite `218,330 B` / gzip `67,895 B` / manifest present; `Bun.build` control
  `613,975 B` / gzip `115,762 B` / no manifest. All build variants exit `0`; CLI stdout remains
  schema-v1 JSON only (`checksRun: 3`, `checksPassed: 3`).

## Per-feature completeness (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Directory pruning | `spec.md`, `plan.md`, `docs/guide/architecture.md`, `docs/research/build-perf-windows-x64/report.md` | `boundary.test.ts` pruning case passes; focused 38/38 | Before/after fixture scan (`33 -> 12` files, `19.55 -> 12.07 ms` cold, `2.21 ms` warm) + synthetic scaling | **Pass** (no boundary coverage loss; lazy DFS covers skipped dirs) |
| US2 Lazy transitive parse | spec + guide + report §5 | skipped-dir transitive violation test passes | Synthetic cold/warm scaling in `raw/after-scan.json`; gate-b fixture tests 7/7 | **Pass** (fail-closed violation preserved) |
| US3 Parse cache | spec + guide + report §5 | invalidation test (config signature + file rewrite) passes | Warm combined `3.75 ms` vs before `18.84 ms`; CLI check inner `51.6 -> 35.0 ms`; raw JSON | **Pass** (bounded 4096 entries; mtime/size/config invalidation verified) |

## Risks / residual bottlenecks

- Cold AST parse remains ~`0.33–0.40 ms/file` (~`212 ms` at 650 synthetic files); warm still
  ~`0.16 ms/file` because walk/stat/import resolution repeats per scan.
- Vite guard and CLI build still scan sources in separate processes; pruning reduces each scan but
  does not deduplicate cross-process work.
- Full test suite has 11 Windows-only environment failures; Linux/macOS CI remains the authoritative
  full-suite gate. Peak RSS during build and Linux/macOS rerun of the new benchmark scripts are `NOT RUN`.
- ADR-02 unchanged; supplemental note records `Bun.build` minified size finding and that Vite remains
  default for `.vite/manifest.json` + Environment API/SSR integration.
