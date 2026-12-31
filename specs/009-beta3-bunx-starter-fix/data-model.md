# Phase 1 Data Model: Beta.3 Bunx & Starter Release Fix

## Entities

### CliExecutableEntry
- `path`: `packages/cli/src/bin.ts` (mapped by `@doct-velora/cli` `bin.doct-velora` and root `bin.doct-velora`)
- `shebang`: `#!/usr/bin/env bun`
- `permissions`: executable (`0755`, preserved by `bun pm pack`)
- `responsibility`: parse `process.argv.slice(2)` and call `main()` imported from `src/index.ts`
- Validation: packed tarball first line starts with the Bun shebang; Bunx and direct bin invocation exit `0` for `diagnostics --json`.

### CliLibraryEntry
- `path`: `packages/cli/src/index.ts` (`main`, `types`, `exports["."]`)
- `responsibility`: export `runCli`, command runners, report/NDJSON helpers; no `import.meta.main` execution block
- Validation: importing `@doct-velora/cli` writes zero bytes to stdout and does not call `process.exit`.

### GeneratedStarterManifest
- `name`: derived from target dir or `--name` (`VALID_PACKAGE_NAME`)
- `private`: `true`
- `dependencies`: `@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia` pinned to CLI package version; `elysia`, `react`, `react-dom`
- `devDependencies`: `@types/bun`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `typescript`, `vite`
- `scripts`: `dev`, `start`, `build:vite`, `typecheck`, `check`, `context`
- `velora.env`: `{ singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] }`

### GeneratedVeloraServer
- `config`: `loadConfig({ name, rootDir, routeGlob: 'app/routes/**/*.{ts,tsx}', env })`, resolved once at startup
- `registry`: `createRouteRegistryAsync(config, { resolvedAt: 'startup' })` / `byKey` contains `GET:/` and `GET:/interactive`
- `app`: `createApp({ config, registry })` with Velora plugin mounted, `/api/health`, `/assets/:file`
- Lifecycle: `import.meta.main` binds `PORT ?? 3000` on `127.0.0.1`; `SIGTERM`/`SIGINT` call `server.stop()` then exit `0`.

### GeneratedRouteModule
- Required exports: `config` (`path`, `method`, `hydration`, `seo`), `metadata` (`policy`, `scope`, `title`, `tags`), `loader`, `Page`
- `/` (`app/routes/home.tsx`): `hydration: false`, zero framework JS
- `/interactive` (`app/routes/interactive.tsx`): `hydration: true`, renders the same `Counter` component as `app/client/entry.tsx` for hydration parity

### ReleaseVersionBaseline
- `expectedVersion`: `0.0.1-beta.3` (from root `package.json`)
- Invariants: all four framework packages `publishConfig: { access: 'public', tag: 'beta' }`; root, `examples/*`, `spikes/gate-a` remain `private: true`; exact internal pins; `bun.lock` workspace entries aligned; no tag/release/publish actions.
