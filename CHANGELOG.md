# Changelog

All notable changes to **doct-velora** (`@doct-velora/*`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). All packages remain `"private": true` until public alpha readiness checks in [`docs/guide/releasing.md`](docs/guide/releasing.md) are completed and explicitly approved.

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
