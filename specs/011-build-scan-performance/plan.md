# Implementation Plan: Build Scan Performance

**Spec**: `specs/011-build-scan-performance/spec.md`

## Technical Approach

- **`packages/core/src/boundary-guard.ts`** (only production file changed):
  - Replace flat `skip` set in `walkSourceFiles()` with `ALWAYS_SKIP_DIR_NAMES` (matched at
    any depth) + `TOP_LEVEL_SKIP_DIRS` (matched at walk depth 0).
  - Add module-level bounded `parseCache` (`Map<string, { mtimeMs, size, parsed }>`) keyed
    by `configSignature` + file path. `configSignature` serializes the only config fields
    `parseSource()` reads: `serverOnlyEnvPrefixes`, `secretEnvNames`, `secretValues`, and
    `env.forbidInClient`.
  - `ensureParsed(file)` uses `statSync` (mtimeMs/size) to avoid re-reading unchanged files;
    initial explicit/discovered sources go through it, and transitive DFS calls it lazily for
    in-root source imports not in default discovery. Lazy parse excludes only
    `ALWAYS_SKIP_DIR_NAMES` segments (e.g. `node_modules`) so `tests/`/`scripts/` imports
    remain fail-closed.
- **Tests** (`packages/core/tests/boundary.test.ts`): add cases for pruning, lazy transitive
  detection through `tests/`, and cache invalidation on file rewrite + config signature change.
- **Docs**: update `docs/guide/architecture.md` boundary bullet; append ADR-02 benchmark
  addendum only (decision unchanged); add research note under
  `docs/research/build-perf-windows-x64/` with raw before/after JSON and scripts.
- **Benchmarks**: re-run existing temporary benchmark suite on Bun `1.5.0` (Windows x64),
  compare before/after; no fabricated numbers.

## Risks / Mitigations

- Skipping directories could hide transitive leaks -> lazy parse in DFS + regression test.
- Cache staleness after rapid edits -> validate `mtimeMs` + `size`; config signature covers
  all parse-affecting config; tests rewrite file with different size and change config.
- Cache memory growth -> capped at 4096 entries (FIFO eviction).
- Explicit `files` callers/tests depend on fixture files under `tests/fixtures` -> explicit
  list path bypasses discovery exclusions.
