# Feature Specification: Build Scan Performance (Boundary Guard)

**Feature Branch**: `011-build-scan-performance`
**Created**: `2027-01-01`
**Status**: Implemented / local verification
**Input**: Follow-up to the build-performance research report (Windows x64, Bun `1.5.0`); implement the measured recommendations without weakening the server/client boundary.
**Governance**: `.specify/memory/constitution.md` `v1.1.1` (Principles IV, V, VI, VII, VIII). 100% Bun `1.5.0` toolchain, no Node.js invocation, no npm publish.

## Goal & Scope

Reduce compile-time boundary-scan overhead for `check`/`build` while preserving fail-closed
boundary and secret detection (including transitive imports through excluded directories).

## User Scenarios & Acceptance Criteria

### US1 — Skip non-application directories during default source discovery without hiding source-zone routes (P1)

**Given** a project root containing `app/`, `shared/`, `server/` plus top-level `tests/`,
`bench/`, `scripts/`, `spikes/`, nested `node_modules/`/`.git/`, and build output directories
such as `dist/`, `.vite/`, `build/` at the root or outside protected source zones,
**When** `scanBoundary()` discovers sources automatically,
**Then** those non-application/dependency/output directories are not scanned as entry points
and `filesScanned` excludes them. Output-named directories **inside** `appDir`/`serverDir`/
`sharedDir` or a route-glob base (for example `app/routes/build/`) are source, not output:
they are scanned and cannot hide boundary violations. Explicit `files` passed by callers are
still scanned unchanged.

### US2 — Preserve transitive boundary security through skipped directories (P1)

**Given** an `app/` module importing a helper located in a skipped directory (e.g. `tests/`)
that itself reaches `server/`,
**When** `scanBoundary()` runs default discovery,
**Then** the transitive boundary violation is still detected fail-closed by parsing imported
files on demand inside the root.

### US3 — Reuse parsed sources within a process with safe invalidation (P2)

**Given** repeated scans in one process (e.g. Vite guard pre/post, CLI build pre/post),
**When** source file `mtimeMs`/`size` and scan-relevant config are unchanged,
**Then** the parsed import/env/secret summary is reused instead of re-read and re-parsed.
**When** the file changes or scan-relevant config (`secretValues`, `secretEnvNames`,
`serverOnlyEnvPrefixes`, `forbidInClient`) changes,
**Then** the file is re-parsed and the new result is observed.

## Functional Requirements

- **FR-001**: Default discovery skips dependency/VCS directories (`node_modules`, `.git`) at
  any depth, skips top-level `tests`, `test`, `bench`, `scripts`, `spikes`, and skips output
  directories (`dist`, `.vite`, `coverage`, `.turbo`, `.next`, `.nuxt`, `.cache`, `.output`,
  `build`) at the project root or outside protected source zones. It MUST NOT skip those
  output-named directories when they are inside `appDir`/`serverDir`/`sharedDir` or a
  route-glob base (e.g. `app/routes/build/`).
- **FR-002**: Explicit `files` arrays keep existing semantics (no exclusion filtering).
- **FR-003**: Transitive DFS lazily parses imported in-root source files not in the default
  discovery set (including files under skipped output/top-level directories), excluding only
  dependency/VCS trees; fail-closed behavior and diagnostics are unchanged.
- **FR-004**: Parse cache is bounded (max 4096 entries), keyed by file path + config
  signature, validated by `mtimeMs` and `size`; no public API change.
- **FR-005**: No tests are skipped/weakened; boundary, CLI and packaging tests remain green.

## Per-Feature Completeness Matrix (ADR-11)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Directory pruning | `specs/011*/{spec,plan,tasks,verification}.md`, `docs/guide/architecture.md` | `packages/core/tests/boundary.test.ts` pruning case | `docs/research/build-perf-windows-x64/report.md` §3: fixture source scan `19.55 ms / 33 files -> 12.07 ms cold / 12 files`, warm `2.21 ms`; raw `raw/before-scan.json` + `raw/after-scan.json` | **Pass** (scan files `33 -> 12`; guard overhead `117.9 -> 66.2 ms` before/after guard cost `-43.9%`; paired overhead reduction; Vite pure drift noted) |
| US2 Lazy transitive parse | spec + guide + report §5 | `boundary.test.ts` skipped-dir transitive case (focused suite 38 pass / 0 fail) | before/after scan benchmark + synthetic scaling (`raw/after-scan.json`) | **Pass** (violation `app -> tests -> server` still detected fail-closed) |
| US3 Parse cache | spec + guide + report §5 | `boundary.test.ts` file-change + config-change invalidation | `report.md` §3 cold vs warm repeat scan (`combined 18.84 -> 3.75 ms` warm, `-80.1%`) + CLI check inner `51.6 -> 35.0 ms`; raw JSON | **Pass** (warm repeat scan faster; bounded 4096 entries; invalidates on mtime/size + config signature) |
