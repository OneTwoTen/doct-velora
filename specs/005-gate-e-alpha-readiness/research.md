# Gate E Research — Alpha Readiness & Verification Closure

**Feature**: `specs/005-gate-e-alpha-readiness` | **Date**: `2026-12-30`
**Constitution**: `v1.1.1` (Principles I–VIII; `ADR-01`–`ADR-14` **Accepted**)

## 1. Dev Server, Vite HMR & Docs Preview on 100% Bun `1.5.0` (US1)

- **Decision**: Verify `docs:build`, `docs:preview`, `docs:dev`, and an `examples/gate-b-fixture` Vite dev-server smoke test exclusively via `bun --bun --no-env-file ./node_modules/...`, capturing startup/shutdown latency and sentinel-secret non-exposure in `docs/research/gate-e/raw/us1-dev-docs.json`.
- **Rationale**: `package.json` already defines `docs:dev`, `docs:build`, and `docs:preview` with `bun --bun --no-env-file`, and `docs/.vitepress/config.mts` configures `ssr.noExternal: ['vue', /^@vue\//]` for Bun `1.5.0`'s isolated linker (ADR-14). However, `docs:dev`, `docs:preview`, and Vite HMR remain `NOT RUN` (`docs/research/linux-x64-bun150/report.md` §4).
- **Important finding**: `docs/.vitepress/config.mts:81` currently sets `ignoreDeadLinks: true`. Rather than blindly disabling it across unmodified historical research files, Gate E adds a dedicated link-check pass (evaluating internal `/guide/`, `/adr/`, `/research/` sidebar and markdown links) and documents any historical external/raw links explicitly.
- **Alternatives considered**:
  - Falling back to `node` for VitePress dev/HMR — rejected (violates ADR-13/ADR-14).
  - Skipping HMR verification — rejected (leaves a documented `NOT RUN` gap in `ADR-14`).

## 2. Graceful Signal Shutdown & External Proxy Checklist (US2)

- **Decision**: Add an idempotent multi-signal shutdown harness (`SIGTERM` followed immediately by `SIGINT`) spawning a real fixture server subprocess to verify HTTP `503` pre-upgrade drain rejection, exact-once SSE/WS cleanup, and bounded exit (`< 2000 ms`). Pair it with an operator-facing deployment checklist covering streaming headers (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`), `stopGracePeriod` alignment, warmup probes (mitigating cold jitter seen in sustained `R9`), and `ADR-07` process-isolation revisit triggers.
- **Rationale**: `app.shutdown()` and `attachSignalShutdown` are unit-tested (`packages/transport-elysia/tests/realtime-shutdown.test.ts`), and loopback `nginx/1.24.0` SSE streaming is verified (`supplemental-sse-nginx.json`), but real subprocess double-signal handling and managed proxy/orchestrator guidance are not yet consolidated for alpha operators.
- **Alternatives considered**:
  - Simulating `Cloudflare`/`ALB`/`k8s` results locally — rejected (violates Constitution Principle IV; external infrastructure scenarios MUST remain labeled `NOT RUN` with concrete reasons).

## 3. Non-Destructive Packaging Dry-Run & Consumer Smoke Test (US3)

- **Decision**: Keep `"private": true` on root and all 4 workspace packages (`@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `@doct-velora/cli`). Create a Bun-only packaging dry-run script using `bun pm pack --dry-run` / local tarball packing into a temporary directory, checking an explicit file allowlist (`package.json`, `src/**`, `README.md` / `LICENSE` if present; zero `.env`, secrets, lockfiles, tests, or scratch output), checking licenses against the Gate B SBOM (`MIT` / `Apache-2.0` only), and installing local tarballs into an isolated temp consumer directory to verify `import`, `tsc --noEmit`, and `doct-velora verify --json`.
- **Rationale**: Current `packages/*/package.json` manifests have `"main": "./src/index.ts"`, `"types": "./src/index.ts"`, `"private": true`, and no `"files"` allowlist yet. Testing local tarballs catches accidental leaks, broken workspace version references (`0.1.0`), and export mismatches **without** performing any network publish (strictly honoring `AGENTS.md` no-publish guardrail).
- **Alternatives considered**:
  - Removing `"private": true` or running `npm publish --dry-run` — rejected (violates no-publish guardrail and 100% Bun toolchain ADR-14).
  - Building separate `dist/` JS bundles right now — deferred; Bun consumes `.ts` exports cleanly for Bun-first alpha, and changing publish entrypoints requires a separate decision before actual public npm publish.

## 4. AI-DX Ablation Closure & Honest Reporting (US4)

- **Decision**: Retain the credential-gated ablation harness in `examples/gate-c-fixture/harness/` with zero LLM SDK dependencies inside framework/user packages. Add a Gate E closure validator script that verifies the manifest schema, scorer determinism, and outputs either raw live traces (only when explicit pinned credentials are supplied) or a canonical `NOT RUN` / `INCONCLUSIVE` rollup record.
- **Rationale**: Gate C delivered deterministic tooling (`62/62` tests), but live comparative cells (`A1–A4 × P1–P6`, 24 planned cells) remain `NOT RUN` without credentials. Alpha readiness requires transparent separation of proven tooling guarantees from unrun comparative hypotheses.
- **Alternatives considered**:
  - Dropping the ablation requirement or faking synthetic LLM traces — rejected (violates Constitution Principles IV & VI).

## 5. Open Questions / Clarifications

None blocking planning. All technical defaults align with `ADR-01`–`ADR-14` and Constitution `v1.1.1`.
