# Changelog

All notable changes to **doct-velora** (`@doct-velora/*`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The four `@doct-velora/*` framework packages declare `publishConfig: { "access": "public", "tag": "beta" }` for beta distribution; the root `doct-velora` and all examples/spikes remain `"private": true`. Public npm publishing is gated by the checklist in [`docs/guide/releasing.md`](docs/guide/releasing.md).

## [Unreleased]

### Added
- MIT `LICENSE` and short `README.md` plus `"license": "MIT"` in root and all four `@doct-velora/*` packages; `verify-pack-dryrun.ts` now audits the published package license/README/LICENSE tarball contents.

### Fixed
- Boundary guard now fails closed on bare, destructured, aliased, optional, and indexed `process.env`/`Bun.env`/`import.meta.env` access in `app/`, and no longer prunes output-named directories inside protected source zones (e.g. `app/routes/build/`); lazy transitive parsing covers imports through skipped output directories. Fixes two reproducible `check` false-passes that exposed server secrets in SSR HTML.
- `doct-velora context --config` now builds the manifest from the config's declared `rootDir` instead of cwd.
- Beta release planner queries GitHub Release state for every beta, resumes partial publishes/missing Releases even with an invalid approval record, and fails closed instead of bumping when a fully published beta's Release is missing and the tag is not at HEAD.
- Diagnostic redaction covers `Authorization: Bearer/Basic`, `Bearer`, and long space-separated credential forms; context `excludedCount` counts files inside excluded directories; CRLF/bare-CR line attribution is correct; route diagnostic paths are POSIX-normalized on Windows.
- Hydrated SSR payload serializes `undefined`/function/symbol loader data as JSON `null`; shell cache keys include config and manifest path; the client router validates soft-nav envelopes and falls back to hard navigation on malformed 200 JSON; soft-nav JSON escapes `< > & U+2028 U+2029`.

### Changed
- Synchronized README, AGENTS, guides, sample-app README, and architecture docs with the published `0.0.1-beta.5` beta state, `bun check -p` typecheck, Gate E HMR closure, and corrected boundary discovery behavior (`specs/012-review-hardening`).

## [0.0.1-beta.5] — 2027-01-01

> Automated beta release prepared by the `Release Beta` workflow. Approval binding is recorded after explicit GitHub Environment approval.

### Changed
- Synchronized root and workspace manifests, internal `@doct-velora/*` pins, and `bun.lock` to `0.0.1-beta.5`.
- Approval binding recorded after explicit GitHub Environment approval.
## [0.0.1-beta.4] — 2026-12-31

> Beta release preparation. Aligns root `package.json`, all four `@doct-velora/*` framework packages, workspace example manifests, all internal `@doct-velora/*` pins, and `bun.lock` to `0.0.1-beta.4`; updates `CHANGELOG.md`, `docs/guide/releasing.md`, `docs/guide/release-approval.json` (still `approved: false`), and directly affected release verification artifacts. Preserves the tiered pre-publish readiness gate (`specs/010-release-readiness-tier-policy`), the Bun `bun check -p` typecheck script, and the existing privacy/publish matrix. No npm publish, Git tag/Release creation or mutation, or GitHub Environment/secret change was performed; `v0.0.1-beta.1`, `v0.0.1-beta.2`, and `v0.0.1-beta.3` remain untouched.

### Changed
- Aligned root, `@doct-velora/*`, workspace example manifests, `bun.lock`, and all internal `@doct-velora/*` dependency pins to **`0.0.1-beta.4`**; updated `CHANGELOG.md`, `docs/guide/releasing.md`, and approval version/tag/checklist hash binding for beta.4. Root/examples/spikes stay `private: true`; the four framework packages keep `publishConfig: { "access": "public", "tag": "beta" }`.
- Updated release-facing test assertions (`packages/cli/tests/publish-config.test.ts`, `packages/cli/tests/packaging.test.ts`, `packages/cli/tests/release-readiness.test.ts`) and `specs/010-release-readiness-tier-policy/verification.md` for the `0.0.1-beta.4` release baseline without weakening the tiered readiness gate or Bun typecheck script.

## [0.0.1-beta.3] — 2026-12-31

> Beta release fix. Aligns root, all four `@doct-velora/*` packages, workspace example manifests, internal dependency pins, and `bun.lock` to `0.0.1-beta.3`; fixes the published `doct-velora` executable for Bunx and upgrades `doct-velora init` to generate a real Velora starter with working `/`, `/interactive`, and `/api/health` routes. Verified from packed tarballs outside the monorepo. No npm publish, GitHub Release/tag creation or mutation, or GitHub Environment/secret change was performed; v0.0.1-beta.1 and v0.0.1-beta.2 tags remain untouched.

### Fixed
- **Bunx executable (`specs/009-beta3-bunx-starter-fix`)**: added Bun-shebang executable `packages/cli/src/bin.ts` (`chmod +x`) mapped by `bin.doct-velora` in `@doct-velora/cli` and root `doct-velora`; `packages/cli/src/index.ts` now exports the library/CLI runner without `import.meta.main` side effects, so importing the package never parses argv or calls `process.exit`. Packed `doct-velora` now runs through `bunx --bun doct-velora` and direct installed-bin invocation.
- **`doct-velora init` real Velora starter**: generated projects now pin `@doct-velora/core`, `@doct-velora/renderer-react`, and `@doct-velora/transport-elysia` (version derived from the installed CLI package), include Vite 8 client build config and Bun-only scripts (`dev`, `start`, `build:vite`, `typecheck`, `check`, `context`), and boot through `loadConfig` + `createRouteRegistryAsync` + `createApp(...).plugin()`. Serves `/` (zero-JS React SSR), `/interactive` (opt-in hydrated SSR via `dist/client/.vite/manifest.json`), `/api/health`, `/__velora/data?path=`, and `/assets/:file`.

### Changed
- Aligned root, `@doct-velora/*`, workspace example manifests, `bun.lock`, and all internal `@doct-velora/*` dependency pins to **`0.0.1-beta.3`**; updated `CHANGELOG.md` and `docs/guide/releasing.md` for beta.3 verification. Privacy gates unchanged: root/examples/spikes stay `private: true`, four framework packages keep `publishConfig: { "access": "public", "tag": "beta" }`.
- Added executable, init-template, and packed external regression tests (`packages/cli/tests/bin-executable.test.ts`, `packages/cli/tests/init-starter-integration.test.ts`) and extended pack smoke to invoke the packed CLI executable.

## [0.0.1-beta.2] — 2026-12-31

> Beta release preparation. Root `doct-velora`, all four `@doct-velora/*` packages, and workspace example manifests are aligned to `0.0.1-beta.2`; `bun.lock` workspace entries and every internal `@doct-velora/*` dependency pin are updated to match. No npm publish, git tag creation/move/push, or GitHub Environment/secret change was performed. The existing `v0.0.1-beta.1` tag at `60a835f` remains untouched; `v0.0.1-beta.2` is the first candidate tag for the beta publish workflow after merge.

### Added
- **Beta publish enablement (`#20`)**:
  - Configured `publishConfig: { "access": "public", "tag": "beta" }` on `@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, and `@doct-velora/cli`; root `doct-velora`, `examples/*`, and `spikes/gate-a` remain `"private": true`.
  - Added Bun-only `.github/workflows/publish.yml` (`v*beta*` tag trigger; `workflow_dispatch` dry-run only), `scripts/publish-beta.ts` (resumable sequential publish with exact-version registry checks and fail-closed errors), `scripts/verify-publish-config.ts`, and `scripts/verify-pack-dryrun.ts --out` support.
  - Documented `npm-beta` Environment required reviewers and `NPM_TOKEN` setup in [`docs/guide/releasing.md`](docs/guide/releasing.md); those GitHub-side settings remain unverified.

### Changed
- Aligned root, `@doct-velora/*`, workspace example manifests, `bun.lock`, and all internal dependency pins to **`0.0.1-beta.2`**; updated `CHANGELOG.md` and the release checklist for beta.2 preparation.

## [0.0.1-beta.1] — 2026-12-31 (`private: true`)

> Local beta release preparation. Root `doct-velora`, all four `@doct-velora/*` packages, and workspace example manifests are aligned to `0.0.1-beta.1`; `bun.lock` workspace entries and internal dependency specs are updated to match. All packages remain `"private": true` because the public alpha checklist in [`docs/guide/releasing.md`](docs/guide/releasing.md) is not complete. No npm publish, git tag, or other external action was performed. This section supersedes the previously unreleased `0.1.0-alpha.0` placeholder.

### Added
- **Sample app (`examples/sample-app`)**:
  - Added a runnable Velora sample application with typed routes, auth/policy plugins, Vite dev script, double-signal-safe dev reload, and unit tests.
- **Gate H (`008-gate-h-runtime-hardening`)**:
  - Added Bun-only `doct-velora build` with pre-build AST boundary guard and post-build client artifact scan, plus `--format json|ndjson` on `check|test|verify`.
  - Added shared policy evaluator (`createPolicyEvaluator`), `createRouteRegistryAsync`, `/__velora/data?path=` parent-app dispatch with recursion guard, `AbortController.signal` propagation to async SSR loaders (`408` on timeout/abort), and bare-CR-safe SSE framing.
  - Added authoritative CLI JSON/NDJSON draft 2020-12 schema validation (`packages/cli/tests/cli-schema-validation.test.ts`) and expanded CI branch coverage.
- **Gate G (`007-gate-g-client-router`, `ADR-15` `Accepted (Provisional)`)**:
  - Added opt-in minimal client/UI router subpath `@doct-velora/renderer-react/router` (`router-core.ts` `2.58 KB` gzip, `router.tsx` `3.14 KB` gzip excl. React) with `<Link>`, `useRouter()`, `useParams()`, `AbortController` + `latestNavId` race safety, scroll restoration, `#hash`, SEO sync, redirect sanitization, and stale-chunk hard-reload fallback.
  - Added `buildClientRouteManifest()`, `ClientRouteEntry`, `SoftNavPayload`, and duplicate/invalid param validation (`VELORA_ROUTE_INVALID`) in `@doct-velora/core`.
  - Added `x-velora-data: 1` soft-nav JSON negotiation, `Vary: x-velora-data, Accept` headers, `ctx.params` forwarding, and guarded `/__velora/data` endpoint in `@doct-velora/transport-elysia`.
  - Added unit (`packages/renderer-react/tests/router.test.ts`), integration (`packages/transport-elysia/tests/soft-nav.test.ts`), and benchmark (`scripts/verify-client-router.ts`) suites.
- **Gate F (`006-gate-f-starter-dx`)**:
  - Added deterministic, dependency-free `doct-velora init [target-dir] [--name <pkg>] [--json|--format ndjson]` scaffolder (`packages/cli/src/commands/init.ts`).
  - Added `CHANGELOG.md` and `docs/guide/releasing.md` alpha release governance checklist.
  - Added `scripts/verify-init-scaffold.ts` benchmark and `packages/cli/tests/init.test.ts`.
- **Gate E (`005-gate-e-alpha-readiness`)**:
  - Verified VitePress `docs:build`, `docs:preview`, and `docs:dev` on Bun `1.5.0` with `0` broken internal links and `0` secret leaks (`scripts/verify-docs-dev.ts`).
  - Closed `example-vite-hmr-bun150` via headless Chrome + Vite `8.4.6` HMR verification on Bun `1.5.0` (`scripts/verify-example-hmr.ts`).
  - Added deployment checklist (`docs/guide/deployment.md`) and double-signal shutdown verifier (`scripts/verify-signal-shutdown.ts`).
  - Added packaging dry-run & isolated consumer smoke test (`scripts/verify-pack-dryrun.ts`) and caught/fixed missing `typescript: 7.1.2` runtime dependency in `@doct-velora/core`.
  - Added offline ablation closure validator (`scripts/verify-ablation-closure.ts`).
- **Gate D (`004-gate-d-realtime-hardening`)**:
  - Hardened local-only WebSocket (`ws.open` policy, `ws.message` schema validation, bounded backpressure, `drain()`, close `1013`), SSE pre-stream auth + exact-once abort cleanup, and graceful shutdown (`app.shutdown()`, `RealtimeRegistry`, `attachSignalShutdown`).
- **Gate C (`003-gate-c-ai-dx-slice`)**:
  - Added deterministic `doct-velora context`, authoritative `17`-code `VELORA_*` `doct-velora diagnostics`, and NDJSON streaming output (`--format ndjson`).
- **Gate B (`002-gate-b-minimal-framework`)**:
  - Created `@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, and `@doct-velora/cli` packages with CSR shell, opt-in hydration (`0B` framework JS when `hydration: false`), AST boundary guard, and 3-layer secret scan.
- **Gate A (`001-gate-a-feasibility-spike`)**:
  - Verified Bun + Elysia + React 19 SSR + Vite 8 Environment API feasibility spike (`spikes/gate-a/`).

### Changed
- Standardized the entire repository toolchain on **100% Bun `1.5.0`** (`ADR-12`, `ADR-13`, `ADR-14`); removed Node.js runtime dependency from CI, docs, and scripts.
- Finalized **ADR-01–14** as `Accepted` (`docs/adr/README.md`).
- Aligned root, `@doct-velora/*`, workspace example manifests, and `bun.lock` to **`0.0.1-beta.1`** while retaining `"private": true` (no publish).
