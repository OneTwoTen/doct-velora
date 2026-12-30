# Gate F — Evidence & Exit Report (Starter Scaffolding & Alpha DX)

**Branch**: `006-gate-f-starter-dx` | **Date**: `2026-12-30`  
**Constitution**: `v1.1.1` (Principles I–VIII; `ADR-01`–`ADR-14` **Accepted**)  
**Runtime**: Bun `1.5.0` (`100%` Bun toolchain, `nodeInvoked: false`)

## 1. Verification Commands & Results (Facts)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| Typecheck + full tests | `PATH="$HOME/.bun/bin:$PATH" bun run typecheck && PATH="$HOME/.bun/bin:$PATH" bun run test` | `0` | Clean across all 8 tsconfigs; **77 pass / 0 fail / 0 skipped** (`594` `expect()` calls, `17` files, `818 ms`) |
| US1 init scaffold benchmark | `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-init-scaffold.ts` | `0` | [`raw/us1-init-scaffold.json`](raw/us1-init-scaffold.json): `5` runs, `min: 0.51 ms`, `median: 0.66 ms`, `max: 1.19 ms`, `fileCount: 9`, `deterministic: true`, downstream `context` + `check` exit `0` |
| Gate E HMR closure | `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-example-hmr.ts` | `0` | [`../gate-e/raw/us1-example-hmr.json`](../gate-e/raw/us1-example-hmr.json): `devStartupMs: 478.6 ms`, `hmrUpdateMs: 54.99 ms`, `hmrRevertMs: 42.89 ms`, `reactStatePreserved: true`, `0` console/page errors, `0` secret leaks |
| US2/US3 docs & packaging verification | `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-docs-dev.ts && PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-pack-dryrun.ts` | `0` | Docs: build `11,550.2 ms`, preview `321.59 ms`, dev `1,580.71 ms`, `0` broken links, `0` secret leaks. Pack: `allPrivate: true`, `0` incompatible licenses, `consumerImportExit: 0`, `consumerCliExit: 0`, `17` codes, `init.ts` packed cleanly |

## 2. Per-Feature Completeness Matrix (`FeatureCompletenessRecord`, ADR-11)

| featureId | documentation | tests | benchmarks | evaluation verdict |
| --- | --- | --- | --- | --- |
| US1 (`doct-velora init`) | [`evidence.md`](evidence.md), [`specs/006-gate-f-starter-dx/spec.md`](../../../specs/006-gate-f-starter-dx/spec.md) | [`packages/cli/tests/init.test.ts`](../../../packages/cli/tests/init.test.ts) | [`raw/us1-init-scaffold.json`](raw/us1-init-scaffold.json) | **Pass** |
| US2 (`CHANGELOG.md` + releasing guide) | [`CHANGELOG.md`](../../../CHANGELOG.md), [`docs/guide/releasing.md`](../../guide/releasing.md) | `scripts/verify-docs-dev.ts` | `N/A` (static docs; build time via `verify-docs-dev.ts`) | **Pass** |
| US3 (Regression & packaging) | [`evidence.md`](evidence.md) | `typecheck`, `test`, `scripts/verify-pack-dryrun.ts` | Gate E/F raw JSON | **Pass** |

## 3. Real Defect Caught & Fixed During Gate F

- **`packages/core/src/config.ts` (`NAME_PATTERN`)**: previously restricted `config.name` strictly to `/^(?:doct-velora|@doct-velora\/[a-z0-9][a-z0-9-]*)$/`, which caused `doct-velora check` to fail with `VELORA_CONFIG_INVALID` for any user application outside the `@doct-velora/*` npm scope. Widened to accept standard lowercase npm package names (`/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/`).

## 4. Remaining Open / `NOT RUN` Items

- `external-managed-proxy-sse` (Gate D): `NOT RUN` — requires Cloudflare / ALB / older-nginx environment.
- `orchestrator-oom-soak` (Gate D): `NOT RUN` — requires `k8s` / `systemd` staging cluster.
- `gate-c-live-ablation` (Gate C): `NOT RUN` / `INCONCLUSIVE` — requires pinned `VELORA_ABLATION_API_KEY` and `VELORA_ABLATION_MODEL_ID`.
- Public npm publish / scope claim: `private: true` locked until `docs/guide/releasing.md` checklist is completed and explicitly approved.
