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

**Gate B — Minimal Framework implemented; ready for Gate C & D planning.**
Gate A (`specs/001-gate-a-feasibility-spike/`, `docs/research/gate-a/evidence.md`) **PASS**.
The four `packages/*`, `doct-velora` CLI (`schemaVersion: 1`), streaming SSR with 0B
framework JS default and opt-in hydration, static server/client boundary guard, reproducible
packaging/SBOM, and Gate B CI (`gate-b-verify` in `.github/workflows/ci.yml`) are implemented
under `specs/002-gate-b-minimal-framework/spec.md` with evidence in `docs/research/gate-b/`.
Gate C (AI-DX vertical slice) and Gate D (realtime hardening) are not yet implemented.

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

## Verification Expectations

Every change MUST report:

- Exact commands run and their exit status (or `NOT RUN` with reason).
- Test/lint/typecheck results — no silent skips.
- Compliance with the relevant principles in `.specify/memory/constitution.md`.
- Evidence paths for any performance or compatibility claim.
- The 4-pillar Feature Completeness status for each changed feature item
  (`Documentation + Tests + Benchmarks + Evaluation`, ADR-11 / Constitution v1.1.1).

Gate exit requires all spec acceptance criteria verified and recorded before advancing.
