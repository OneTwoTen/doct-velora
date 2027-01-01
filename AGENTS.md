# AGENTS.md — Velora Framework Repository

Entry point for coding agents working on **Velora itself** (not user apps built with Velora).
Authoritative governance: `.specify/memory/constitution.md` (v1.1.1; ADR-11, ADR-12).

## Repo Layout

- `.specify/` — Spec Kit v1.4.2 config, templates, scripts, and `memory/constitution.md`.
- `specs/###-feature-name/` — feature specs (`spec.md`), plans (`plan.md`), tasks (`tasks.md`).
- `docs/research/` — reproducible experiments, benchmarks, spikes, and findings.
- `docs/adr/` — architecture decision records (including constitution amendments).
- `packages/` — active `@doct-velora/*` framework packages (`core`, `transport-elysia`, `renderer-react`, `cli`) created in Gate B; root `doct-velora` bin.

## Spec-Kit Workflow

Follow the full chain; never skip a stage:

1. `/speckit-constitution` — consult/amend governance (requires ADR + version bump).
2. `/speckit-specify` — write `spec.md` (what & why, scenarios, acceptance criteria).
3. `/speckit-plan` — produce `plan.md` and design decisions.
4. `/speckit-tasks` — generate dependency-ordered `tasks.md`.
5. `/speckit-implement` — execute tasks, keeping tests and checks green.

Read `.specify/memory/constitution.md` and the relevant `specs/*/spec.md` before editing code.

## Current Phase

**Gates A–G implemented (`specs/001`–`007`). All ADR-01–14 are `Accepted`.**
Gate A (`specs/001-gate-a-feasibility-spike/`, `docs/research/gate-a/evidence.md`) **PASS**.
Gate B (`specs/002-gate-b-minimal-framework/`, `docs/research/gate-b/evidence.md`) **PASS**.
Gate C (`specs/003-gate-c-ai-dx-slice/`, `docs/research/gate-c/evidence.md`) **PASS**
(live LLM runs marked `NOT RUN` / `INCONCLUSIVE` without pinned credentials).
Gate D (`specs/004-gate-d-realtime-hardening/`, `docs/research/gate-d/evidence.md`) **PASS**:
hardened local-only WebSocket (`T9`/`T10`: `ws.open` policy, `ws.message` schema validation,
bounded backpressure + `drain()` + close `1013`), SSE (`R8`: pre-stream auth + exact-once
abort cleanup), graceful shutdown drain (`T11`: `app.shutdown()`, `RealtimeRegistry`,
`attachSignalShutdown`), and `R7`/`R8`/`R9` benchmarks on Bun `1.5.0`.
Gate E (`specs/005-gate-e-alpha-readiness/`, `docs/research/gate-e/evidence.md`) **PASS**
(`private: true`, no npm publish): `docs:build`/`preview`/`dev` on Bun `1.5.0`, `example-vite-hmr-bun150`
headless browser HMR closure (`478.6 ms` startup, `54.99 ms` HMR update), double-signal
shutdown verification (`SIGTERM`+`SIGINT`), packaging dry-run & consumer smoke, and ablation closure validator.
Gate F (`specs/006-gate-f-starter-dx/`, `docs/research/gate-f/evidence.md`) **PASS**
(`private: true`): deterministic `doct-velora init` scaffolder (`0.66 ms` median, `9` files),
`NAME_PATTERN` widened in `@doct-velora/core` for user apps, `CHANGELOG.md`, and `docs/guide/releasing.md`.

Gate G (`specs/007-gate-g-client-router/`, `docs/research/gate-g/evidence.md`) **Adjust**.
The opt-in client router is implemented. ADR-15 remains provisional pending the
RTR-B03 overhead target. Review fixes are tracked in `specs/008-gate-h-runtime-hardening/`.
These fixes do not change the Gate G exit decision.

### Agent CLI Workflow (`doct-velora`)

- `doct-velora init [target-dir] [--name <pkg>] [--json] [--format json|ndjson]` — deterministic starter app scaffolder (refuses non-empty dirs, `private: true`, zero LLM deps; exit `0` pass, `2` invalid).
- `doct-velora context [--scope <path>] [--json]` — deterministic scoped context manifest (excludes `.env`/secrets/lockfiles/build output; exit `0` pass, `2` invalid scope).
- `doct-velora diagnostics [--code <code>] [--json]` — authoritative `VELORA_*` catalog (`17` codes; exit `0` pass, `2` unknown code).
- `doct-velora build [--json] [--format json|ndjson] [--config <path>]` — AST boundary guard before build, Bun-only Vite build (`bun --bun --no-env-file ...`), and post-build client artifact scan (`stdout` JSON/NDJSON only, `stderr` human logs; exit `0` pass, `1` fail, `2` invalid).
- `doct-velora check|test|verify [--json] [--format json|ndjson] [--config <path>]` — Gate B/C verification (`stdout` JSON/NDJSON only, `stderr` human logs only; exit `0` pass, `1` fail, `2` invalid).
- Zero mandatory LLM runtime or SDK inside user applications (Constitution Principle III).

## Non-Negotiable Guardrails

- **No fabricated benchmarks or performance claims.** Record exact versions, hardware/OS,
  commands, and raw output; label anything unrun as `NOT RUN`. Separate facts from hypotheses.
- **Never disable, skip, weaken, or delete tests or checks to make CI green.** Fix the defect.
- **Cite exact versions and URLs** for upstream behavior, dependencies, and external claims.
- Respect MVP bounds: Bun 1.5.x, Elysia 1.4.x, React 19.x, Vite 8.x; no custom HTTP router,
  UI engine, bundler, LLM SDK, or distributed queue; MIT-compatible dependencies only.
- Server/client boundary enforcement and no secret leaks (Constitution Principle VI).
- **Per-Feature Completeness (Constitution Principle VIII, ADR-11, NON-NEGOTIABLE)**:
  every feature item / user story MUST produce all 4 pillars before Done or Gate exit:
  `Documentation` (architecture/flow, contract/API, config, known limits, repro steps),
  `Tests` (unit, integration, edge/error paths, E2E/browser when UI/SSR/realtime;
  never skip/disable), `Benchmarks` (reproducible scenario, exact versions, hardware/OS,
  commands, raw numbers vs baseline; `NOT RUN` / `N/A` with reason if unrun/inapplicable),
  and `Evaluation` (trade-offs, acceptance criteria & budget check, risks/bottlenecks,
  explicit `Pass` / `Adjust` / `Defer` / `Reject` conclusion).
- Do not modify `docs/research/` or `docs/adr/` unless a task explicitly calls for a
  research note or ADR.
- **Release policy**: `0.0.1-beta.5` của 4 package `@doct-velora/*` đã được publish lên npm dưới dist-tag `beta`; root `doct-velora` và ví dụ vẫn `private: true`. Không publish thủ công từ local — mọi phát hành chỉ đi qua workflow `Release Beta` / `publish.yml` với Environment `npm-beta` và readiness gate (`docs/guide/releasing.md`).
- **100% Bun toolchain (ADR-13 / ADR-14)**: Do NOT add `actions/setup-node` or invoke the
  `node` binary anywhere in scripts, tests, docs, or CI; run Vite/VitePress via
  `bun --bun --no-env-file ./node_modules/...`. (`node:*` imports are Bun built-in APIs.)

## Verification Expectations

Every change MUST report:

- Exact commands run and their exit status (or `NOT RUN` with reason).
- Test/lint/typecheck results — no silent skips.
- Compliance with the relevant principles in `.specify/memory/constitution.md`.
- Evidence paths for any performance or compatibility claim.
- The 4-pillar Feature Completeness status for each changed feature item
  (`Documentation + Tests + Benchmarks + Evaluation`, ADR-11 / Constitution v1.1.1).

Gate exit requires all spec acceptance criteria verified and recorded before advancing.
