# Interface Contract: Bunx CLI & Generated Starter

## CLI executable contract

| Surface | Before (`0.0.1-beta.2`) | After (`0.0.1-beta.3`) |
| --- | --- | --- |
| `@doct-velora/cli` `bin.doct-velora` | `./src/index.ts` (no shebang) | `./src/bin.ts` (`#!/usr/bin/env bun`, chmod `+x`) |
| Root `doct-velora` `bin.doct-velora` | `./packages/cli/src/index.ts` | `./packages/cli/src/bin.ts` |
| `@doct-velora/cli` `main`/`types`/`exports` | `./src/index.ts` | `./src/index.ts` (no `import.meta.main`, no argv parsing) |
| `STDIN` / `STDOUT` / `STDERR` | schema-v1 JSON or NDJSON on stdout; human logs on stderr | unchanged |
| Exit codes | `0` pass, `1` fail, `2` invalid | unchanged |

Invocation forms (all Bun-only):
- `bunx --bun doct-velora diagnostics --json` (installed bin through Bunx)
- `./node_modules/.bin/doct-velora diagnostics --json` (direct installed bin)
- `bun run ./packages/cli/src/bin.ts diagnostics --json` (monorepo development)

## Generated starter HTTP contract

| Route | Config | Expected response |
| --- | --- | --- |
| `GET /` | `hydration: false`, `policy: 'public'`, `scope: 'scoped'` | `200 text/html`; `<title>` with package name; React SSR heading/link; zero Velora framework JS scripts |
| `GET /interactive` | `hydration: true`, `policy: 'public'`, `scope: 'scoped'` | `200 text/html` after `bun run build:vite`; `data-velora-hydration-boundary="true"`; rendered button; `<script type="module" src="/assets/...">` from `.vite/manifest.json`; `#velora-data` payload |
| `GET /api/health` | native Elysia route on same app | `200 application/json`; `{ ok: true, status: 'healthy', app: <packageName> }` |
| `GET /__velora/data?path=/` | Velora soft-nav endpoint | `200 application/json` schemaVersion `1` with `routeKey: 'GET:/'` |
| `GET /assets/:file` | native Elysia static route | `200` built client asset or `404` |

## Generated CLI checks (inside starter)

- `bun run typecheck` → `tsc --noEmit -p tsconfig.json`, exit `0`
- `bun run build:vite` → `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build`, writes `dist/client/.vite/manifest.json`, exit `0`
- `bunx --bun doct-velora check --json` (or `bun run check`) → exit `0`, `diagnostics: []`
- `bun run start` → listens on `127.0.0.1:${PORT ?? 3000}`; `SIGTERM`/`SIGINT` graceful stop
