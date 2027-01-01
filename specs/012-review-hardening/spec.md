# Feature Specification: Review Hardening (Boundary, Runtime, Release, Packaging & Docs)

**Feature Branch**: `012-review-hardening`
**Created**: `2027-01-01`
**Status**: Implemented / local verification
**Input**: Independent review of commit `362c7b6` (`0.0.1-beta.5`): two reproducible boundary-guard bypasses, `context --config` root bug, release-resume gap, missing package license/README, stale status docs, and low-severity runtime/Windows hardening items.
**Governance**: `.specify/memory/constitution.md` `v1.1.1` (Principles IV, VI, VIII); 100% Bun `1.5.0` toolchain, no npm publish, MIT-compatible licensing. Readiness gating hash MUST remain `85b11eb540f8aafbe86af0c00fd2012c509f542b69a56d3a2ab78f7d6430de9b`.

## Goal & Scope

Close every finding from the independent review without weakening tests or the release gate:

1. Boundary guard must fail closed on unnamed `process.env` / `Bun.env` / `import.meta.env` access (bare, destructured, aliased, optionally chained) and on named server-only access in `app/`, while keeping named client-exposed access (`import.meta.env.VITE_*`, `process.env.NODE_ENV`) allowed; it must not prune output-named directories that are inside protected source zones (`app/routes/build/...`).
2. Lazy transitive DFS must parse in-root imports through skipped output directories (not only top-level skipped dirs), excluding only `node_modules`/`.git`.
3. CLI/runtime/release correctness: `context --config` rootDir, resume planner for partial publish/missing GitHub Release/stale tag, diagnostic redaction, context `excludedCount` + CR line attribution, POSIX route diagnostic paths, SSR payload/router hardening.
4. Packaging and documentation: MIT LICENSE + README + `license` field in all publishable packages, pack-dryrun audit, status docs synchronized with published `0.0.1-beta.5` without changing the readiness hash.

## User Scenarios & Acceptance Criteria

### US1 — Secret-env access detection in `app/` (P0/P1)

**Given** an app route that reads `process.env` by bare reference, destructuring, alias, optional chaining, computed indexing, or a named server-only variable (including `Bun.env` / `import.meta.env`),
**When** `scanBoundary()` / `doct-velora check` runs,
**Then** it reports `VELORA_SECRET_LEAK` (exit `1`) with the correct line, without echoing values; comments and ordinary string literals containing `"process.env.X"` do not produce false positives, and named client-exposed reads such as `import.meta.env.VITE_PUBLIC_APP_NAME` and `process.env.NODE_ENV` stay allowed.

### US2 — Output-named directories inside source zones (P0/P1)

**Given** a route under `app/routes/build/leak.ts` importing `../../../server/secret`,
**When** default discovery scans the project,
**Then** the route is scanned and `VELORA_BOUNDARY_VIOLATION` is reported (exit `1`). Root `build/`/`dist/` and `node_modules`/`.git` remain pruned; a transitive chain through root `build/generated/` is detected on-demand.

### US3 — `context --config` respects configured project root (P1)

**Given** a config file located outside cwd whose `rootDir` points at another project,
**When** `doct-velora context --config <path> [--scope ...]` runs,
**Then** the manifest is built from that `rootDir` and scoped files resolve inside it (exit `0`), matching `check`/`build`.

### US4 — Release resume/fail-closed planning (P1)

**Given** `allPublished`/`anyPublished`, `releaseExists`, `runAttempt`, tag-at-HEAD, and approval state,
**When** `planBetaRelease()` / `collectBetaPlan()` runs,
**Then**:
- fully published beta with missing GitHub Release resumes even when the approval record is invalid/missing;
- partially published beta resumes even when the approval record is invalid/missing;
- invalid approval with no published package and tag at HEAD still bumps;
- fully published beta + missing Release + tag not at HEAD throws fail-closed instead of bumping;
- Release existence is queried for any beta regardless of approval record.

### US5 — Package license/README and pack audit (P1)

**Given** root and all four `@doct-velora/*` packages,
**When** `verify-pack-dryrun.ts` packs them,
**Then** each manifest declares `"license": "MIT"`, each tarball contains `README.md` and MIT `LICENSE` (`Copyright (c) 2027 OneTwoTen`), and the audit fails closed otherwise.

### US6 — Runtime/CLI low-severity hardening (P2)

- `sanitizeDiagnosticText` redacts `Authorization: Bearer/Basic ...`, `Bearer ...`, and `secret/token/password/api-key <long-value>` without mangling ordinary short prose; `VeloraConfigError` inherits redaction.
- `excludedCount` counts actual files inside excluded directories (including nested excluded dirs) plus excluded secret/lock files; CR-only/CRLF line attribution is correct.
- Route registry `file` fields are POSIX on Windows; previously failing path-separator contract tests pass.
- `serializePayload(undefined|function|symbol)` returns valid JSON `null`; hydrated inline payload never emits `undefined`.
- SSR shell cache keys on `(route, ctx.config, manifestPath)`.
- Router validates soft-nav envelope (`schemaVersion`, `status`, matching `routeKey`, `seo`, optional string `redirect`) and hard-navigates on malformed 200 JSON.
- Soft-nav JSON escapes `<`, `>`, `&`, U+2028, U+2029 in `routeKey`, data, SEO and redirect while parsing to identical values; `undefined` data remains omitted.

### US7 — Documentation and status sync (P2)

README, AGENTS, quickstart, architecture, releasing status block/runbook, sample-app README, and CHANGELOG reflect: beta.5 published under `beta`, `latest` = beta.2, root/examples private, MIT license, `bun check -p` typecheck, Gate E HMR PASS, new boundary pruning semantics, and new resume behavior. Gating sections 1–2 and 6 of `docs/guide/releasing.md` are untouched; `checklistSha256` is unchanged.

### US8 — Regression coverage

Every behavior above has a unit/integration test; no existing test is deleted, skipped, or weakened. The two boundary fixtures reproduced during review (`env destructuring`, `app/routes/build/*`) now fail closed in `doct-velora check`.

## Functional Requirements

- **FR-001**: Env-object detection is token-based (TypeScript scanner). Unnamed/aliased access (bare, destructured, optional) is fail-closed; named access (including bracket access) is flagged when the name matches `env.forbidInClient`, `boundary.secretEnvNames`, or `boundary.serverOnlyEnvPrefixes`; named client-exposed reads such as `VITE_*` and `NODE_ENV` remain allowed. Comments/strings do not trigger detection.
- **FR-002**: Default discovery skips `node_modules`/`.git` at any depth; top-level non-app dirs; output dirs at root/outside protected source bases (`appDir`, `serverDir`, `sharedDir`, route-glob bases). Output dirs inside protected bases are scanned. Lazy DFS excludes only dependency/VCS segments.
- **FR-003**: `runContext` uses `loaded.config.rootDir` when config is valid.
- **FR-004**: Release planner rules in US4; release state lookup no longer gated on approval structure.
- **FR-005**: MIT `LICENSE` + short `README.md` at root and four packages; `"license": "MIT"` in five manifests; pack audit enforces tarball contents.
- **FR-006**: Redaction, context counts/CR, POSIX paths, renderer/router/soft-nav hardening as in US6.
- **FR-007**: Docs sync as in US7; zero edits to `docs/research/` or `docs/adr/`; gating hash preserved.
- **FR-008**: No npm publish; no Node invocation; Bun `1.5.0` only.

## Per-Feature Completeness Matrix (ADR-11)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Env fail-closed | `specs/011`/`012`, architecture boundary bullet | `packages/core/tests/boundary.test.ts` env-forms case | N/A (correctness/security; no perf claim) | See `verification.md` |
| US2 Source-zone pruning + lazy DFS | `specs/011` FR-001/US1/plan/tasks, architecture | boundary pruning + build-route + lazy-build cases | N/A (fixture scan counts unchanged; no new timing claim) | See `verification.md` |
| US3 `context --config` | CLI guide/spec | `packages/cli/tests/context-manifest.test.ts` external-root case | N/A | See `verification.md` |
| US4 Release resume | `docs/guide/releasing.md` §8 note | `packages/cli/tests/release-version.test.ts` new cases | N/A (release logic) | See `verification.md` |
| US5 License/README/pack audit | package READMEs, LICENSE, README, CHANGELOG | `packages/cli/tests/packaging.test.ts` | N/A (metadata) | See `verification.md` |
| US6 Runtime hardening | README/architecture/guides, specs/012 | core config/context tests, renderer ssr/router tests, transport soft-nav tests, registry/CLI schema tests | N/A | See `verification.md` |
| US7 Docs sync | README, AGENTS, guides, sample README, CHANGELOG | readiness `--policy-only`, lint | N/A | See `verification.md` |
