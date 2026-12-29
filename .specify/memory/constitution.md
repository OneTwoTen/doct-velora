<!--
  Sync Impact Report
  Version change: 1.0.0 → 1.1.0 (ADR-11: Per-Feature Completeness)
  Modified principles: added Principle VIII. Per-Feature Completeness (NON-NEGOTIABLE);
    existing Principles I–VII unchanged
  Added sections: Principle VIII (4 mandatory pillars per feature item);
    Per-Feature Completeness check in Development Workflow & Quality Gates
  Removed sections: none
  ADR reference: docs/adr/ADR-11.md (Accepted 2026-12-29, user directive)
  Follow-up TODOs: none
-->

# Velora Framework Constitution

## Core Principles

### I. Backend-First & Thin Boundary

Velora is anchored on a Bun 1.4.x + Elysia 1.4.x backend core. The server/client
boundary MUST stay thin, explicit, and typed; shared code is limited to contracts,
schemas, and serializable payloads.

- The backend defines capabilities and contracts first; frontend code consumes them.
- A documented native escape hatch MUST exist for Bun/Elysia-specific capabilities
  (e.g., `Bun.serve` hooks, Elysia plugins) without faking portability.
- No premature transport abstraction, adapter layer, or multi-runtime compatibility
  shim is permitted before a second concrete backend is required by a ratified ADR.
- **Rationale**: abstraction built before evidence constrains the core and adds
  hot-path overhead; Velora's value is idiomatic Bun + Elysia performance and DX.

### II. Realtime-Native

WebSocket, SSE, and the event lifecycle are first-class primitives, not bolted-on
afterthoughts. Every realtime feature MUST declare its delivery semantics.

- Local (single-process) vs distributed (multi-process/multi-node) semantics MUST be
  explicit in the spec and enforced in code; silent promotion to distributed behavior
  is forbidden.
- Connection lifecycle, subscription ownership, backpressure, and cancellation
  (client abort / disconnect) MUST be designed and tested together.
- **Rationale**: realtime failures are lifecycle and semantics failures, not merely
  throughput failures; ambiguity here causes production incidents.

### III. AI-First Developer Experience

Velora's CLI and project surface MUST be machine-readable and deterministic for
coding agents, while remaining usable by humans.

- CLI commands that emit data MUST provide deterministic JSON or NDJSON contracts
  on stdout, with diagnostics on stderr and stable exit codes.
- A scoped context manifest MUST let an agent select only the files/contracts relevant
  to the current task; `AGENTS.md` is the authoritative entry point for agents.
- An LLM runtime MUST NOT be mandatory inside user applications; AI assistance is a
  development-time workflow, not a runtime dependency.
- **Rationale**: unbounded context and non-deterministic output break agent
  reliability and leak cost into user apps.

### IV. Evidence-First & Measure Before Optimizing

No performance, scalability, or compatibility claim may be published without
reproducible evidence.

- Every benchmark MUST record exact dependency versions, hardware/OS, command,
  workload, and raw results; anything unrun is explicitly labeled `NOT RUN`.
- Facts (measured, reproducible) MUST be distinguished from hypotheses (design
  expectations) in every research note, spec, and PR description.
- Optimization work MUST be preceded by a measurement that justifies it.
- **Rationale**: fabricated or unreproducible numbers destroy trust and misdirect
  architectural decisions.

### V. Compile-Time-First & Minimal Overhead

Move checks and discovery to build/startup time; keep request and event hot paths lean.

- Route scanning, context manifests, and server/client boundary checks MUST be
  resolved at build or startup time, not per request.
- Hot-path allocations, reflection, and dynamic middleware chains MUST be justified
  with measurements under Principle IV.
- **Rationale**: compile-time-first design gives strong guarantees without paying
  runtime cost on every operation.

### VI. Security, Isolation & Test-First (NON-NEGOTIABLE)

Security boundaries and test integrity are non-negotiable and cannot be traded for
speed or a green CI.

- Server/client boundary enforcement MUST be mechanically verifiable; server-only
  code, secrets, and environment values MUST NOT leak into client bundles or payloads.
- Tests and fixtures MUST be isolated: no shared mutable global state, no dependency
  on external services unless explicitly provided by a declared fixture.
- Coding agents MUST NEVER disable, skip, weaken, or delete tests or checks to make
  CI green. Fix the underlying defect or escalate with evidence.
- **Rationale**: a leaked secret or a silently disabled check invalidates every other
  guarantee in this constitution.

### VII. Spec-Driven Development via GitHub Spec Kit

Every Gate and feature follows the Spec Kit v1.4.2 lifecycle without skipping stages:
**Constitution → Specify → Plan → Tasks → Implement → Verify**.

- Each feature lives under `specs/###-name/` with `spec.md`, `plan.md`, and `tasks.md`
  derived from `.specify/templates/`.
- Scope, requirements, and acceptance criteria are defined before implementation;
  plan and tasks are generated before code is written.
- Verification checks compliance with this constitution and with the spec's own
  measurable acceptance criteria.
- **Rationale**: explicit specs make architectural tradeoffs reviewable and keep
  research, decisions, and code aligned.

### VIII. Per-Feature Completeness (NON-NEGOTIABLE)

Every feature item / user story MUST deliver all four pillars in full detail before
it is marked Done, merged, or allowed to pass any Gate:

1. **Tài liệu (Documentation)**: architecture & processing flow, contract/API,
   configuration, known limits, and reproducible run instructions.
2. **Test (Testing)**: unit, integration, edge cases/error paths, and E2E/browser
   tests when UI/SSR/realtime is involved; no skipped, disabled, or weakened tests
   or checks (Principle VI).
3. **Benchmark (Benchmarking)**: reproducible measurement scenario, exact dependency
   versions, hardware/OS, commands, and raw numbers (throughput, p50/p95/p99,
   memory/CPU, or build/bundle/hydration metrics as applicable) against a baseline.
   If unrun or not applicable, explicitly record `NOT RUN` / `N/A` with a concrete
   reason — never estimate or fabricate (Principle IV).
4. **Đánh giá (Evaluation)**: trade-off analysis, check against acceptance criteria
   and performance budget, discovered risks/bottlenecks, and an explicit
   recommendation (`Pass` / `Adjust` / `Defer` / `Reject`) with evidence paths.

- Spec Kit artifacts (`spec.md`, `plan.md`, `tasks.md`) MUST include a per-feature
  completeness matrix/check so these deliverables are planned and tracked from the
  start, not retrofitted at Gate exit.
- **Rationale**: a feature without documentation, tests, measurements, and judgment
  cannot be reproduced, trusted, or safely built upon; deferring these to the end
  of a Gate hides gaps behind an aggregate pass.

## Additional Constraints

### MVP Scope Boundaries

- Pinned baseline versions: Bun 1.4.x, Elysia 1.4.x, React 19.x, Vite 8.x. Version
  changes outside these minors require an ADR.
- The MVP MUST NOT implement: a custom HTTP router, a custom UI engine, a custom
  bundler, an LLM SDK, or a distributed queue. Integrate upstream tools instead.
- All direct dependencies MUST be MIT-compatible (MIT, Apache-2.0, BSD, ISC or
  equivalent); copyleft or source-available licenses are excluded without an ADR.
- Evidence belongs in `docs/research/`; architecture decision records belong in
  `docs/adr/`. Neither directory is a substitute for a feature spec.

## Development Workflow & Quality Gates

Progression is strictly gated; a later Gate MUST NOT start before the previous Gate's
acceptance criteria are verified and recorded.

- **Gate A (Feasibility Spike)**: prove the Bun/Elysia + React 19 SSR/CSR + WebSocket
  + SSE + Vite 8 vs Bun.build baseline is viable with reproducible evidence.
- **Gate B (Minimal Framework)**: establish the thin backend-first core, typed
  contracts, route/manifest mechanics, and server/client boundary enforcement.
- **Gate C (AI-DX Vertical Slice)**: deliver deterministic CLI JSON/NDJSON contracts,
  scoped context manifest, and `AGENTS.md`-driven agent workflow end to end.
- **Gate D (Realtime & Production Hardening)**: harden realtime lifecycle semantics,
  backpressure, cancellation, graceful shutdown, security, and production deployment.

Every PR and every Gate review MUST verify compliance with this constitution, cite
exact versions and sources for external claims, and report tests/checks as run or
`NOT RUN` without exception.
Every PR and every Gate review MUST additionally verify Principle VIII for each
feature item: Documentation, Tests, Benchmarks, and Evaluation with concrete
evidence paths (or explicit `NOT RUN` / `N/A` with reason).

## Governance

This Constitution supersedes ad-hoc practices, informal conventions, and unreviewed
shortcuts across the repository. In case of conflict, the Constitution wins.

- Amendments require an ADR in `docs/adr/` documenting rationale, impact, and
  migration, plus a semantic version bump: MAJOR for removed/redefined principles,
  MINOR for new principles or materially expanded constraints, PATCH for clarity fixes.
- The version line below is the authoritative current version; every amendment
  updates it together with `Last Amended`.
- Compliance is reviewed on every PR and at every Gate exit; exceptions are recorded
  as time-boxed ADRs, never as silent deviations.
- Runtime guidance for coding agents is maintained in `AGENTS.md`.

**Version**: 1.1.0 | **Ratified**: 2026-12-29 | **Last Amended**: 2026-12-29
