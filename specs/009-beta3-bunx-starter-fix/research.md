# Phase 0 Research: Beta.3 Bunx & Starter Release Fix

**Environment**: Bun `1.5.0` (`9749a871a`), macOS `27.2.1` arm64 / Apple M4; date `2026-12-31`. No `node`/`npm` binary used. No publish or tag side effects.

## R1 — Why the published binary fails through Bunx

**Decision**: Add a dedicated Bun-shebang executable (`packages/cli/src/bin.ts`, `chmod +x`) mapped by `bin.doct-velora` in `@doct-velora/cli` and root `doct-velora`; keep `src/index.ts` side-effect-free on import by removing its `import.meta.main` block.

**Evidence (baseline, before fix)**: Packed current beta.2 tarballs into `/tmp/velora-baseline-pack`, installed via `file:` into `/tmp/velora-baseline-consumer` outside the monorepo. `bun install` created `node_modules/.bin/doct-velora -> ../@doct-velora/cli/src/index.ts` with no shebang. Observed:

- `bunx --bun doct-velora diagnostics --json` → exit `1`, empty stdout and stderr.
- `./node_modules/.bin/doct-velora diagnostics --json` → exit `2`, shell errors (`import: command not found`, `export: ... not a valid identifier`), because the OS shell tried to interpret TypeScript.

**Control probe**: A standalone packed package with `bin: { "velora-probe": "./bin/probe.ts" }` where `probe.ts` starts with `#!/usr/bin/env bun` and is `chmod +x` produced `node_modules/.bin/velora-probe -> ../velora-bunx-probe/bin/probe.ts`; both `bunx --bun velora-probe hello` and `bunx velora-probe hello` returned `{"ok":true,"argv":["hello"]}` with exit `0`.

**Rationale**: Bun's package installer symlinks the declared `bin` file; a Bun shebang plus executable mode lets both `bunx` and direct execution dispatch to Bun without a Node shim (ADR-13/14). Keeping `main`, `types`, and `exports` on `src/index.ts` with no `import.meta.main` prevents library imports from parsing `process.argv` or calling `process.exit`.

**Alternatives considered**: (a) compiled JS bundle with `dist/` bin — rejected because `@doct-velora/*` ships TypeScript sources and `files` allowlists `src`; (b) wrapper shell script — rejected for Bun-only toolchain purity and extra indirection.

## R2 — Why `init`-generated `/` and `/interactive` do not work

**Decision**: Generate a self-contained Velora starter modeled on `examples/sample-app`: pinned `@doct-velora/*` dependencies (version derived from the installed CLI's `package.json`), Velora `loadConfig` + `createRouteRegistryAsync` + `createApp(...).plugin()` in `server/index.ts`, typed route modules with `config`/`metadata`/`loader`/`Page`, Vite 8 client entry + `vite.config.ts` producing `dist/client/.vite/manifest.json`, `/api/health`, and `/assets/:file` static serving.

**Evidence (inspection)**: Current `packages/cli/src/commands/init.ts` generates `package.json` with only `elysia`, `react`, `react-dom` and a `server/index.ts` that mounts a bare `new Elysia().get('/api/health', ...)`; `app/routes/{home,interactive}.tsx` exist on disk but are never registered. `packages/renderer-react/src/vite-environment.ts` requires `dist/client/.vite/manifest.json` for any `hydration: true` route; `resolveClientAssets` throws if the manifest is missing. `packages/core/src/boundary-guard.ts` permits only type-only imports of `@doct-velora/core` from `app/`. `examples/sample-app` demonstrates the working integration pattern.

**Known limit**: `/` (`hydration: false`) and `/api/health` work immediately after `bun install`; `/interactive` (`hydration: true`) requires `bun run build:vite` first. This is documented in generated `README.md` and asserted in tests.

**Alternatives considered**: (a) set `/interactive` to `hydration: false` to avoid Vite build — rejected because the starter should demonstrate opt-in hydration like the sample app; (b) ship prebuilt client assets in `init` — rejected because generated output must be deterministic text with no binary blobs.

## R3 — Version and release alignment

**Decision**: Root `package.json` is the single version source (`0.0.1-beta.3`). Propagate to four `packages/*/package.json`, three `examples/*/package.json`, all exact internal `@doct-velora/*` pins, `bun.lock`, `CHANGELOG.md`, and `docs/guide/releasing.md`; regenerate `bun.lock` via `bun install` and verify with `scripts/verify-publish-config.ts` + offline publish dry-run. `init` derives its generated framework pins from its own installed `package.json` version.

**Alternatives considered**: hardcoding `0.0.1-beta.3` in `init.ts` — rejected because future version bumps would silently drift generated starters.

## R4 — Benchmarks applicability

**Decision**: `N/A` with reason for all three stories. This release fixes executability, starter wiring, and version alignment; no request/event hot path is changed and no performance target or baseline comparison is claimed. Exact commands and exit statuses are recorded in `verification.md` (Constitution Principle IV / ADR-11).
