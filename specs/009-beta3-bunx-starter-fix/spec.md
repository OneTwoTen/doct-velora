# Feature Specification: Beta.3 Bunx & Starter Release Fix

**Feature Branch**: `009-beta3-bunx-starter-fix`

**Created**: `2026-12-31`

**Status**: Draft (implementation and local verification recorded in [verification.md](verification.md))

**Input**: User description: "Implement the user's requested next Velora CLI release fix as a reviewable PR, without npm publishing or creating a GitHub Release/tag. User's requested scope: (1) published `doct-velora` binary must execute through Bunx, (2) `init` must generate a real Velora starter with working React SSR routes, not just `/api/health`, and (3) verify the packed CLI and generated app outside the monorepo. Target version is `0.0.1-beta.3`."

**Governance**: `.specify/memory/constitution.md` (Principles I–VIII; no amendment, no ADR change). 100% Bun `1.5.0` toolchain (ADR-13 / ADR-14).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Published CLI executes through Bunx (Priority: P1)

A developer outside the repository installs the published CLI package and invokes its `doct-velora` executable through Bunx. The command prints a deterministic JSON/NDJSON contract on stdout, writes human diagnostics only to stderr, and returns the documented exit code. Importing the package as a library must never run the CLI or print to stdout.

**Why this priority**: A package whose binary fails to launch cannot be used at all by downstream consumers; this is the blocking defect of the beta release.

**Independent Test**: Pack the four framework packages locally (no publish), install them in an isolated temporary directory outside the monorepo, and invoke the packed CLI binary through Bunx (`bunx --bun ...`) plus direct installed-bin invocation. Assert `diagnostics --json` returns exit `0` and the authoritative catalog; assert library import produces no stdout and no process exit.

**Acceptance Scenarios**:

1. **Given** the packed `@doct-velora/cli` tarball installed in a fresh consumer outside the monorepo, **When** the `doct-velora` binary is invoked through Bunx, **Then** it executes without a shebang/permission/module-resolution error and emits valid schema-v1 JSON on stdout with exit `0` for `diagnostics --json`.
2. **Given** any CLI entrypoint file inspected in the packed tarball, **When** its first line and file mode are read, **Then** it declares a Bun shebang executable and is included in the package `bin` mapping.
3. **Given** a consumer imports the CLI library entry (`runCli`, `runInit`) rather than executing the binary, **When** the module is loaded, **Then** no CLI arguments are parsed, no stdout is written, and no `process.exit()` is called.
4. **Given** an invalid CLI invocation through the packed binary, **When** executed, **Then** exit code `2` and a schema-v1 `invalid` report are emitted on stdout.

---

### User Story 2 - `init` generates a real Velora starter with working React SSR routes (Priority: P1)

A developer runs `doct-velora init <dir>` in an empty directory outside the monorepo. The generated project declares the Velora framework packages, wires the Velora server integration, and serves `/` (zero-JS SSR), `/interactive` (opt-in hydrated SSR), and `/api/health` through the same app. The generated project can be installed with Bun, typechecked, built for client assets, and started.

**Why this priority**: The current starter only creates a bare Elysia `/api/health` endpoint while leaving declared route files unserved; users following `init` get a broken Velora app.

**Independent Test**: Generate a starter in a temporary directory outside the monorepo, install dependencies from the packed framework tarballs, run `typecheck`, `build:vite`, `check`, and `start`, then fetch `/`, `/interactive`, and `/api/health` from the live server and assert HTML/SSR content, hydration boundary + client script, and health JSON respectively.

**Acceptance Scenarios**:

1. **Given** an empty target directory, **When** `doct-velora init <dir> [--name <pkg>]` succeeds with exit `0`, **Then** the generated manifest pins `@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `elysia`, `react`, `react-dom`, Vite tooling, and scripts for dev/start/typecheck/check/client build, with `private: true` and zero LLM dependencies.
2. **Given** the generated project, **When** its server entry is loaded and the server is started, **Then** Velora config and startup-time route registry resolution are used, the Velora Elysia plugin is mounted, and `/`, `/interactive`, and `/api/health` all return HTTP `200`.
3. **Given** `GET /` on the running starter, **When** the response body is inspected, **Then** it is `text/html` containing the generated app title/heading and rendered React markup, with no Velora framework JS script (`hydration: false`).
4. **Given** `GET /interactive` after the documented client build step, **When** the response body is inspected, **Then** it is `text/html` containing `data-velora-hydration-boundary="true"`, rendered interactive markup, and a manifest-resolved client script tag.
5. **Given** `GET /api/health` on the running starter, **When** the response body is inspected, **Then** it returns JSON `{ ok: true, status: 'healthy', app: <packageName> }`.
6. **Given** `doct-velora check --json` is run inside the generated project after install, **When** it completes, **Then** exit `0` and zero diagnostics (boundary guard clean, all route modules resolvable).
7. **Given** an existing non-empty directory, missing target, or invalid package name, **When** `init` is invoked, **Then** exit `2`, zero files created/modified, and existing files untouched (existing contract preserved).

---

### User Story 3 - Packed CLI and generated app verified outside the monorepo at `0.0.1-beta.3` (Priority: P2)

A maintainer prepares the next beta version and verifies the actual published artifact shape — packed tarballs plus generated consumer app — completely outside the monorepo, with no npm publish, no Git tag, and no GitHub Release. All manifests, internal pins, lockfile entries, changelog, and release documentation consistently identify `0.0.1-beta.3`, while private/publish gates remain intact.

**Why this priority**: Version drift or unverified packaging would repeat the beta.2 failure for downstream users even if source-level tests pass.

**Independent Test**: Run the publish-config validator, offline publish dry-run, packaging dry-run with external consumer smoke, and the packed-CLI + generated-starter regression suite from a temp directory outside the monorepo; assert all versions equal the root version `0.0.1-beta.3`, privacy matrix unchanged, no `node`/`npm` binary invoked, and no publish/tag side effects.

**Acceptance Scenarios**:

1. **Given** root `package.json` version `0.0.1-beta.3`, **When** manifests, internal `@doct-velora/*` dependency pins, `bun.lock`, `CHANGELOG.md`, and `docs/guide/releasing.md` are inspected, **Then** all release-facing version references agree on `0.0.1-beta.3` and root + examples + spikes stay `private: true` while the four framework packages keep `publishConfig: { access: 'public', tag: 'beta' }`.
2. **Given** the packed tarballs, **When** a regression test runs the packed CLI binary from a temp directory outside the monorepo to generate and validate a starter app, **Then** all assertions pass without referencing `bun src/index.ts` or monorepo `node_modules` symlinks.
3. **Given** the release gates, **When** `scripts/verify-publish-config.ts`, `bun publish --offline --dry-run`, `scripts/verify-pack-dryrun.ts --out <temp>`, `bun run typecheck`, `bun run test`, and `git diff --check` are run, **Then** each exits `0`, with no npm publish, no Git tag/Release creation, and no `node`/`npm` invocation.

---

### User Story 4 - Fail-closed release checklist evidence and approval gate (Priority: P1)

A maintainer must not be able to publish `0.0.1-beta.3` (or any later beta) until every checklist item and evidence row in `docs/guide/releasing.md` is complete and an explicit, versioned approval record is bound to that exact checklist content, the release version and the tag. Offline validation and manual dry-run remain usable while the release is still unapproved.

**Why this priority**: technical manifests can be consistent while administrative/evidence blockers (scope claim, trademark review, Environment protection, remote CI) remain unresolved; the publish path must fail closed rather than relying on human checklist discipline.

**Independent Test**: Run `bun run scripts/verify-release-readiness.ts` on the current guide (must exit `1` with 3 unchecked items, 6 non-`PASS` evidence rows and default `approved: false`), then on a synthetic fully approved temporary fixture (must exit `0`), and on tampered/unchecked/missing/non-`PASS` fixtures (must exit `1`). Invoke the resumable publisher with a failing gate and assert zero registry checks and zero publish calls; invoke `--dry-run` with no approval and assert exit `0`.

**Acceptance Scenarios**:

1. **Given** the current `docs/guide/releasing.md` (7 items, 3 unchecked; 9 evidence rows, 6 not `PASS`) and default `docs/guide/release-approval.json` with `approved: false`, **When** the readiness gate runs, **Then** it exits `1` with explicit failures and does not modify the guide or approval record.
2. **Given** all 7 items `[x]` and all 9 evidence rows `PASS`, **When** an explicit `approvalVersion: 1` record with `approved: true`, `approvedBy`, ISO-8601 `approvedAt`, matching SHA-256 `checklistSha256`, `releaseVersion` and beta `tag` is present, **Then** the readiness gate exits `0`.
3. **Given** any unchecked/missing/duplicate checklist item or evidence row, any non-`PASS` evidence status, any edited checklist text after approval, or any mismatched approval field, **When** the readiness gate runs, **Then** it exits `1` (fail closed).
4. **Given** a tag workflow (`GITHUB_REF`), **When** the tag ref, root version or tag commit vs `HEAD` disagree, **Then** the gate exits `1`; the conditional workflow step is restricted to tag pushes and precedes the real publish step, while `workflow_dispatch` and offline dry-run remain allowed.
5. **Given** a failing readiness gate passed to the publisher, **When** `runResumablePublish` runs, **Then** zero registry checks and zero `bun publish` calls occur.

---

### Edge Cases

- Missing or non-empty target directory, invalid package name, null byte in path: `init` exits `2` with `VELORA_CLI_INVALID_FLAG` and writes nothing.
- `--name` containing scoped npm naming (`@scope/app`) is reflected consistently in manifest name, route SEO title, `/api/health` app field, and `.env.example`.
- Generated project installed without running `build:vite`: `/` and `/api/health` still work; `/interactive` requires the documented client build step because `hydration: true` resolves client assets from the Vite manifest.
- CLI library import (`import { runCli } from '@doct-velora/cli'`) must not trigger `main()` or parse `process.argv`.
- Non-Bunx direct invocation of the installed `doct-velora` binary must also execute cleanly on Bun.
- Generated app started on a port already in use or terminated with `SIGTERM`/`SIGINT` must shut down cleanly.
- Checklist item missing/duplicated/unchecked, evidence row missing/duplicated/non-`PASS` (including `NOT RUN`, `UNVERIFIED`, `INCONCLUSIVE`), missing or stale `docs/guide/release-approval.json`, wrong `approvalVersion`/version/tag, or tag push whose tag commit differs from `HEAD`: readiness fails closed with exit `1` and zero registry/publish calls.
- `workflow_dispatch` and `--dry-run` must remain usable while the release is unapproved (no gate invocation on those paths).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The published CLI package MUST expose a Bun-shebang executable entry mapped by `bin.doct-velora`; the library entry (`main`/`types`/`exports`) MUST remain side-effect-free on import.
- **FR-002**: The CLI MUST keep its deterministic schema-v1 JSON/NDJSON stdout, stderr human-log separation, and `0`/`1`/`2` exit-code contract for all seven commands.
- **FR-003**: `init` MUST generate a Velora application whose manifest declares pinned `@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `elysia`, `react`, `react-dom`, `@vitejs/plugin-react`, `vite`, TypeScript, and Bun type packages, with dev/start/typecheck/check/build:vite scripts and `velora.env.singleSource = 'bun'`.
- **FR-004**: The generated server entry MUST load Velora config once at startup, resolve the route registry once with `createRouteRegistryAsync`, mount the Velora Elysia plugin, register `/api/health`, serve Vite-built client assets, and handle graceful shutdown.
- **FR-005**: The generated route modules MUST export `config`, `metadata`, `loader`, and `Page` with typed Velora contracts; `/` has `hydration: false` and `/interactive` has `hydration: true` plus a client hydration entry.
- **FR-006**: The generated project MUST pass `bun install`, `bun run typecheck`, `bun run build:vite`, `doct-velora check --json`, and live HTTP checks for `/`, `/interactive`, `/api/health` when installed from packed framework tarballs outside the monorepo.
- **FR-007**: Regression tests MUST exercise executable invocation and starter route integration through the packed CLI binary (not `bun src/index.ts`), from a temporary directory outside the monorepo, using Bun only.
- **FR-008**: Root, four framework packages, workspace example manifests, all internal `@doct-velora/*` dependency specs, `bun.lock`, `CHANGELOG.md`, and `docs/guide/releasing.md` MUST consistently target `0.0.1-beta.3` while preserving private/publish gates per `scripts/verify-publish-config.ts`.
- **FR-009**: No npm publish, GitHub Release/tag creation or mutation, `node` binary invocation, `npm` CLI usage, or weakening/disabling of existing tests or checks is permitted.
- **FR-010**: A shared fail-closed `scripts/verify-release-readiness.ts` MUST require all 7 canonical checklist items in `docs/guide/releasing.md` to be present exactly once and `[x]`, and all 9 canonical evidence rows to be present exactly once and `PASS`.
- **FR-011**: The readiness gate MUST compute a SHA-256 hash over the canonical checklist + evidence content and require an explicit versioned approval record `docs/guide/release-approval.json` (`approvalVersion: 1`, default `approved: false`) with `approved: true`, `approvedBy`, ISO-8601 `approvedAt`, matching `checklistSha256`, root-derived `releaseVersion` and matching beta `tag`.
- **FR-012**: On a tag workflow, the readiness gate MUST enforce `GITHUB_REF == refs/tags/v<root-version>` and tag commit equals `HEAD`; the conditional workflow step MUST run only on real tag pushes, after the offline dry-run and before the publish step.
- **FR-013**: `scripts/publish-beta.ts` MUST enforce the readiness guard before any registry check or `bun publish`, while `--dry-run` remains allowed unapproved.
- **FR-014**: `scripts/verify-publish-config.ts` MUST assert the workflow gate presence/condition/order and the publisher gate enforcement; current checklist statuses and the default `approved: false` record MUST NOT be flipped to pass.

### Key Entities

- **Packed CLI binary**: executable Bun entry inside the `@doct-velora/cli` tarball, resolved by Bunx or an installed `bin` shim/symlink.
- **Generated starter manifest**: private app manifest declaring exact framework pins, Bun scripts, and `velora.env` policy.
- **Generated Velora server**: startup-time config + route registry, mounted Elysia plugin, `/api/health` route, client asset serving, and signal shutdown.
- **Generated route module**: typed `config`, `metadata`, `loader`, `Page` exports discovered by the glob `app/routes/**/*.{ts,tsx}`.
- **Release version baseline**: single source of truth in root `package.json` (`0.0.1-beta.3`) propagated to all manifests, pins, lockfile, changelog, and release guide.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of packed-CLI Bunx invocations in the regression suite emit schema-v1 JSON/NDJSON with the documented exit codes and zero stderr leakage into stdout.
- **SC-002**: 100% of generated starter routes (`/`, `/interactive`, `/api/health`) return HTTP `200` with expected content from a live server started outside the monorepo, after `typecheck` and `build:vite` exit `0`.
- **SC-003**: Zero version mismatches across root, 4 framework packages, 3 workspace examples, `bun.lock`, changelog, and release guide when checked against root version `0.0.1-beta.3`.
- **SC-004**: Zero npm publish actions, zero Git tag/Release writes, and zero `node`/`npm` binary invocations during verification.
- **SC-009**: The readiness gate exits `1` on the current unapproved release (3 unchecked items, 6 non-`PASS` evidence rows, `approved: false`), exits `0` only on a synthetic fully approved checklist bound by hash/version/tag, rejects every tampered/unchecked/missing/non-`PASS` variant, and a failing publisher gate produces zero registry/publish calls while offline dry-run still exits `0`.

### Per-Feature Completeness Requirements *(mandatory — ADR-11 / Constitution Principle VIII)*

Every user story / feature item below MUST define all four deliverables; none may be marked Done or pass a Gate with a pillar missing:

- **SC-005**: For each feature item, **Documentation** MUST cover architecture/flow, contract/API, configuration, known limits, and reproducible run instructions.
- **SC-006**: For each feature item, **Tests** MUST cover unit, integration, edge/error paths, and E2E/browser where UI/SSR/realtime applies, with no skipped/disabled checks.
- **SC-007**: For each feature item, **Benchmarks** MUST record a reproducible scenario, exact versions, hardware/OS, commands, and raw metrics vs baseline — or explicit `NOT RUN` / `N/A` with reason.
- **SC-008**: For each feature item, **Evaluation** MUST record trade-offs, acceptance criteria & performance budget check, risks/bottlenecks, and a `Pass` / `Adjust` / `Defer` / `Reject` recommendation.

### Per-Feature Completeness Matrix *(mandatory)*

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Bunx executable | `specs/009*/{spec,plan,tasks,verification}.md`, `docs/guide/releasing.md` | `packages/cli/tests/bin-executable.test.ts`, `packages/cli/tests/packaging.test.ts`, packed regression suite | `N/A` (packaging/executability fix, no perf claim; exact commands in verification.md) | `verification.md` — Pass on packed Bunx exit 0 + import purity |
| US2 Real starter | `specs/009*/{spec,plan,tasks,verification}.md`, generated `AGENTS.md`/README | `packages/cli/tests/init.test.ts`, `init-starter-integration.test.ts`, packed generated-app HTTP suite | `N/A` (correctness/DX fix; route build/typecheck timings in verification.md without performance claims) | `verification.md` — Pass on `/`, `/interactive`, `/api/health`, typecheck, check |
| US3 Packed external verification & beta.3 | `CHANGELOG.md`, `docs/guide/releasing.md`, `specs/009*/verification.md` | `scripts/verify-publish-config.ts`, `scripts/verify-pack-dryrun.ts`, packed regression suite, `bun run test` | `N/A` (release validation; no hot-path change) | `verification.md` — Pass on version alignment, privacy matrix, offline dry-run |
| US4 Release readiness gate | `docs/guide/releasing.md` §5.1, `docs/guide/release-approval.json`, `scripts/verify-release-readiness.ts`, `.github/workflows/publish.yml` | `packages/cli/tests/release-readiness.test.ts`, `publish-beta.test.ts`, `publish-config.test.ts` | `N/A` (fail-closed gate; no hot-path change, commands/statuses in `verification.md`) | `verification.md` — Pass on gate enforcement; actual publish Defer until explicit approval |

## Assumptions

- Published artifact shape is driven by `bun pm pack` / `bun publish` from the four framework packages; root `doct-velora` remains private and is not published.
- Bun `1.5.0` is the pinned runtime/toolchain (ADR-12 / ADR-14) and Bunx is invoked with `--bun` so TypeScript entries execute under Bun.
- External verification uses local tarballs (`file:` dependencies) only; no public registry download or publish is attempted.
- The generated starter intentionally keeps `private: true`, deterministic file output, and zero LLM SDK dependencies (Constitution Principle III).
- `docs/research/` and `docs/adr/` are read-only for this feature; reproducible verification notes live in `specs/009-beta3-bunx-starter-fix/verification.md` and test output.
