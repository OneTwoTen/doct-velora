# Tasks: Build Scan Performance

- [x] T001 Capture before-change benchmark raw JSON on Windows x64 / Bun `1.5.0`
- [x] T002 Implement directory pruning (`ALWAYS_SKIP_DIR_NAMES`, `TOP_LEVEL_SKIP_DIRS`) in `walkSourceFiles`
- [x] T003 Implement bounded in-process parse cache with `mtimeMs`/`size` + config signature
- [x] T004 Implement lazy on-demand parse for transitive imports inside root (fail-closed)
- [x] T005 Add boundary unit tests: pruning, skipped-dir transitive violation, cache invalidation
- [x] T006 Run boundary/CLI/packaging tests with Bun `1.5.0`; verify no skips/regressions
- [x] T007 Re-run build/scan benchmarks and record before/after raw JSON + research note
- [x] T008 Update `docs/guide/architecture.md` and ADR-02 supplemental benchmark note
