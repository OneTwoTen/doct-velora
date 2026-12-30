# Contract: Gate E Verification & Alpha Packaging Dry-Run

**Feature**: `specs/005-gate-e-alpha-readiness` | **Date**: `2026-12-30`

## 1. CLI & Script Contracts (100% Bun `1.5.0`, ADR-14)

All verification scripts MUST run under Bun `1.5.0` with `--no-env-file` where Vite/VitePress are invoked, MUST NOT invoke `node`, and MUST NOT publish to npm.

| Script / Command | Purpose | Exit Codes | Output Artifact |
| --- | --- | --- | --- |
| `bun run docs:build` | Build VitePress site on Bun `1.5.0` | `0` pass, non-zero fail | `docs/.vitepress/dist/` |
| `bun run scripts/verify-docs-dev.ts` | Smoke-test `docs:preview` + `docs:dev` startup/shutdown, internal links, and sentinel-secret non-exposure | `0` pass, `1` fail | `docs/research/gate-e/raw/us1-dev-docs.json` |
| `bun run scripts/verify-signal-shutdown.ts` | Subprocess `SIGTERM` + `SIGINT` idempotent shutdown drain test under active HTTP/SSE/WS load | `0` pass, `1` fail | `docs/research/gate-e/raw/us2-signal-shutdown.json` |
| `bun run scripts/verify-pack-dryrun.ts` | Local tarball pack (`bun pm pack`), file allowlist + SBOM license audit, standalone consumer install + `tsc --noEmit` + `doct-velora verify --json` | `0` pass, `1` fail | `docs/research/gate-e/raw/us3-packaging.json` |
| `bun run scripts/verify-ablation-closure.ts` | Validate Gate C ablation manifest & scorer; emit explicit `NOT RUN` / `INCONCLUSIVE` rollup when live LLM creds are absent | `0` pass (valid rollup), `1` invalid harness | `docs/research/gate-e/raw/us4-ablation-closure.json` |

## 2. Package Archive Allowlist Contract (US3)

Every `@doct-velora/*` archive generated during dry-run MUST satisfy:

- **Allowed**: `package.json`, `src/**/*.ts`, `src/**/*.tsx`, `README.md`, `LICENSE`.
- **Forbidden (fail closed)**: `.env*`, `*.lock`, `tests/**`, `bench/**`, `node_modules/**`, `dist/**` (unless explicitly approved in future publish ADR), `*.log`, scratch files.
- **Registry safety**: `private: true` MUST remain set in `package.json` and all `packages/*/package.json`; zero `npm publish` or `bun publish` invocations.

## 3. Deployment Checklist Contract (US2)

`docs/guide/deployment.md` MUST document:

1. Exact streaming headers emitted by Velora (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`) and proxy buffering test commands.
2. Graceful drain sequence (`SIGTERM` → HTTP `503` pre-upgrade rejection → active WS/SSE exact-once cleanup → bounded exit) and `stopGracePeriod` recommendation.
3. Cold-start / JIT warmup probe strategy referencing `docs/research/linux-x64-bun150/raw/supplemental-r9-sustained.json`.
4. Explicit `ADR-07` process-isolation revisit triggers (no silent claim of multi-node/distributed support).
5. Explicit `NOT RUN` matrix for external managed proxies (`Cloudflare`, `ALB`, older `nginx`) and orchestrators (`k8s`, `systemd`).
