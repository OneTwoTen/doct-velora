# Feature Specification: Gate E — Alpha Readiness & Verification Closure

**Feature Branch**: `005-gate-e-alpha-readiness`

**Created**: 2026-12-30

**Status**: Draft

**Input**: User description: "Gate E / chuẩn bị public alpha theo Spec-Kit: `/speckit-specify` — đóng các khoảng trống còn lại sau khi Gates A–D đã PASS và ADR-01–14 đã Accepted."

**Governance**: Constitution `v1.1.1` (Principles I–VIII; ADR-01 through ADR-14 **Accepted**). No public npm publish may occur during this Gate until explicitly requested by the user.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Dev Server, Live Reload & Docs Preview Closure (Priority: P1)

As a framework contributor or early adopter evaluating Velora, I want the local development server, documentation preview, and live-reload loop to run cleanly and reproducibly on the single-runtime toolchain without falling back to a secondary JavaScript runtime, with any remaining unverified live-reload behavior explicitly tested and recorded.

**Why this priority**: Production build paths are already verified, but developers judge an alpha framework by how reliably local development and documentation preview work out of the box. Leaving dev-server and live-reload verification unrun creates immediate onboarding friction.

**Independent Test**: Start the documentation preview and example development server using only the repository's primary runtime, verify pages render with zero runtime errors, verify a source edit triggers an update without manual restart, and capture structured verification output.

**Acceptance Scenarios**:

1. **Given** a clean checkout with frozen dependencies installed, **When** a developer launches the documentation dev server and preview server, **Then** both start cleanly, serve valid HTML/assets with zero console or server errors, and shut down cleanly on interrupt.
2. **Given** a running example development server, **When** a developer edits a client component or route copy, **Then** the change is reflected cleanly without leaking server-only values into client responses.
3. **Given** any optional environment file containing sentinel secrets, **When** the dev server starts, **Then** no secret values are exposed in client-served payloads or logs.

---

### User Story 2 - External Deployment & Proxy Verification Checklist (Priority: P1)

As an application operator preparing to run a Velora app behind production infrastructure, I want a concrete, reproducible verification guide and automated local checks for graceful shutdown, streaming responses behind reverse proxies, and cold-start warmup behavior so I can deploy safely without relying on unverified assumptions.

**Why this priority**: Local loopback benchmarks passed across Gates A–D, but production deployments face proxy buffering, container termination signals, and cold-start jitter on lower-clock CPUs. Operators need clear pre-deployment pass/fail gates and explicit labels for scenarios that require external cloud infrastructure.

**Independent Test**: Execute the local container/signal shutdown test harness and streaming-proxy checklist against a running app instance; verify bounded drain duration, clean `503` rejection during drain, and explicit `NOT RUN` labeling for external managed proxies/CDNs not available in CI.

**Acceptance Scenarios**:

1. **Given** an active application handling in-flight HTTP, streaming, and bidirectional connections, **When** a termination signal arrives, **Then** new connections are rejected with a transient unavailable status, existing streams clean up exactly once, and the process exits within the configured drain budget.
2. **Given** an operator preparing to deploy behind a managed proxy or CDN, **When** they follow the Gate E deployment checklist, **Then** every required streaming header, timeout, and warmup probe is documented with exact verification commands and expected outcomes.
3. **Given** an environment without access to external managed proxies or container orchestrators, **When** Gate E evidence is generated, **Then** those external scenarios are explicitly marked `NOT RUN` with the exact reason rather than claimed as passed.

---

### User Story 3 - Release Packaging & Distribution Dry-Run Readiness (Priority: P2)

As a maintainer preparing for a future public alpha release, I want every publishable package checked via non-destructive dry-run packaging, license/SBOM auditing, and clean external consumer installation from local tarballs so that publishing later is low-risk and reversible — without publishing anything to the public registry now.

**Why this priority**: Packaging defects (missing entry points, leaked dev files, bad exports, broken CLI bin, license surprises) are far cheaper to catch in a local tarball install test before any public release exists.

**Independent Test**: Pack all framework packages to local archives in a temporary directory, inspect included file manifests and licenses, install those archives into a fresh standalone consumer directory, run typecheck + CLI verification + smoke start, and confirm zero writes occur to any public package registry.

**Acceptance Scenarios**:

1. **Given** the framework monorepo, **When** the maintainer runs packaging dry-run verification, **Then** every package produces a clean archive containing only intended runtime/type/documentation files, with zero secrets, lockfiles, tests, or scratch artifacts leaked.
2. **Given** a fresh standalone directory outside the monorepo, **When** a consumer installs the local package archives and runs the CLI verification command, **Then** imports resolve cleanly, type definitions match runtime exports, and the CLI returns valid deterministic machine-readable output with exit code `0`.
3. **Given** the no-publish guardrail, **When** Gate E checks execute in CI or locally, **Then** zero network publish operations are attempted and package visibility remains protected until explicit maintainer approval.

---

### User Story 4 - AI-DX Hypothesis Closure & Honest Reporting (Priority: P2)

As a framework evaluator deciding whether the AI-native workflow provides measurable value, I want a repeatable, credential-gated execution procedure for the pending AI-DX ablation study alongside deterministic offline harness verification so that the project reports either reproducible comparative evidence or an unambiguous `INCONCLUSIVE` status with no fabricated claims.

**Why this priority**: Gate C delivered the deterministic tooling, but the core comparative AI-DX hypothesis remains `INCONCLUSIVE`. Alpha users and reviewers need honest, reproducible evidence boundaries separating proven tooling guarantees from unrun live experiments.

**Independent Test**: Run the offline ablation harness validation and confirm every planned cell either records valid raw trace output (when pinned credentials are explicitly provided) or stays labeled `NOT RUN` with an explicit `INCONCLUSIVE` rollup verdict.

**Acceptance Scenarios**:

1. **Given** no pinned external LLM credentials in the environment, **When** the Gate E evidence report is generated, **Then** the offline harness checks pass while live comparative cells are explicitly labeled `NOT RUN` and the comparative claim stays `INCONCLUSIVE`.
2. **Given** explicitly supplied pinned credentials and fixed prompt/budget configuration, **When** the maintainer runs the ablation procedure, **Then** raw run traces, variance, and scoring results are captured verbatim without modifying task inputs or scoring rules.

---

### Edge Cases

- What happens when a local consumer directory contains a `.env` file with private keys while running the CLI or dev server? Sentinel secrets must never appear in client output, logs, or package archives.
- What happens when a packaging archive accidentally includes workspace-only paths, build caches, or test fixtures? Dry-run verification must fail with a non-zero exit code identifying the unexpected file.
- What happens when a process receives repeated termination signals (`SIGTERM` followed immediately by `SIGINT`) during graceful drain? Shutdown must remain idempotent and never throw or hang past the deadline.
- What happens when the docs preview server encounters a broken internal link or missing ADR reference after ADR finalization? Verification must fail and report the exact broken path.
- What happens when live AI-DX ablation credentials are partially missing or rate-limited mid-run? Incomplete cells must be marked `NOT RUN` or failed with raw error context — never interpolated or dropped silently.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST provide reproducible single-runtime verification commands for documentation dev server, documentation build, documentation preview, and example dev-server smoke checks without invoking any secondary JavaScript runtime.
- **FR-002**: The documentation build and preview MUST resolve all internal navigation, guide, ADR, and research links with zero broken links.
- **FR-003**: The project MUST provide a non-destructive packaging dry-run workflow that builds local package archives, validates exported entry points and file allowlists, updates/checks the dependency license SBOM, and never performs a public registry publish.
- **FR-004**: A standalone consumer smoke test MUST install the local package archives into an isolated directory outside the monorepo and verify imports, typechecking, and deterministic machine-readable CLI execution.
- **FR-005**: The repository MUST provide a production deployment and proxy verification checklist documenting streaming headers, graceful drain timing, cold-start warmup mitigation, and explicit revisit triggers for separating realtime workloads from CPU-bound server rendering.
- **FR-006**: Signal-driven shutdown verification MUST confirm idempotent handling of termination signals, clean `503` pre-upgrade rejection for incoming realtime requests during drain, exact-once cleanup of active streams, and bounded exit within the configured timeout.
- **FR-007**: The AI-DX ablation runner MUST remain strictly credential-gated with zero mandatory LLM runtime dependencies inside framework or user application packages, and MUST emit explicit `NOT RUN` / `INCONCLUSIVE` states whenever live cells are not executed.
- **FR-008**: Every Gate E feature item (US1–US4) MUST record all four completeness pillars (`Documentation`, `Tests`, `Benchmarks`, `Evaluation`) per Constitution Principle VIII before Gate E can be marked `PASS`.

### Key Entities

- **AlphaReleaseCandidate**: Set of version-aligned framework packages, validated archive manifests, license/SBOM summary, and standalone consumer smoke-test status.
- **VerificationClosureRecord**: Record mapping each previously `NOT RUN` item (dev/HMR, external proxy/CDN, orchestrator shutdown, live AI-DX ablation) to its verified result, raw evidence path, or justified `NOT RUN` status.
- **DeploymentChecklist**: Operator-facing pre-flight checklist covering streaming headers, drain timeout alignment, warmup strategy, and performance revisit triggers.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of documentation internal links resolve cleanly during build, and both documentation dev and preview servers start, serve valid pages with zero runtime errors, and stop cleanly in under 15 seconds each.
- **SC-002**: 100% of framework packages pass non-destructive archive inspection with zero unintended files (no `.env`, secrets, lockfiles, tests, or scratch artifacts), zero copyleft/incompatible licenses, and zero public registry publish attempts.
- **SC-003**: A fresh standalone consumer outside the monorepo installs the local package archives, passes strict typechecking, and executes machine-readable CLI verification with exit code `0` and valid structured output.
- **SC-004**: Signal-driven graceful shutdown completes idempotently under active load within the configured drain budget (under 2 seconds in the local fixture) with zero leaked connections or duplicate cleanups.
- **SC-005**: Zero previously unrun items remain silently omitted: every item from Gates A–D's `NOT RUN` inventory is either verified with raw evidence or explicitly carried forward with a concrete reason and owner action.
- **SC-006**: 4/4 user stories deliver complete 4-pillar records (`Documentation`, `Tests`, `Benchmarks` or justified `N/A`/`NOT RUN`, and `Evaluation` with explicit verdict).

## Per-Feature Completeness Matrix (Constitution Principle VIII / ADR-11)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| **US1** Dev Server & Docs Preview Closure | Run commands, single-runtime constraint, known limits | Smoke tests for docs build/dev/preview, broken-link check, secret-non-exposure check | Startup/shutdown latency & reload timing (raw JSON; or `NOT RUN` if headless HMR blocked) | Trade-offs, error audit, explicit `Pass` / `Adjust` / `Defer` verdict |
| **US2** External Deployment & Proxy Checklist | Operator checklist (proxy headers, drain timing, warmup, ADR-07 revisit triggers) | Idempotent signal shutdown test + `503` drain test + exact-once cleanup assertions | Drain latency under load (raw JSON); external managed proxy/orchestrator marked `NOT RUN` with reason | Deployment risk review + explicit verdict |
| **US3** Packaging Dry-Run Readiness | Release checklist (no-publish guardrail, naming/scope steps per ADR-10) | Archive allowlist check, SBOM license check, isolated external consumer smoke install | Archive sizes & install/check duration (raw JSON) | Readiness gap check + explicit verdict |
| **US4** AI-DX Hypothesis Closure | Execution protocol for live ablation & honest reporting guidelines | Offline harness & schema/scorer validation tests (no live credentials required) | Live ablation cells raw traces if credentials provided, else `NOT RUN` / `INCONCLUSIVE` | Honest evidence verdict on AI-DX hypothesis |

## Assumptions & Explicit Exclusions

- **No public npm publish**: Packages remain private until the user explicitly requests publishing after administrative scope-claim/trademark checks (`ADR-10`).
- **Single-runtime toolchain**: All scripts, docs commands, builds, tests, and CI continue to use the project's primary runtime exclusively (`ADR-13`, `ADR-14`).
- **Out of scope for Gate E**: Distributed multi-node realtime brokers/queues, custom HTTP routers, custom bundlers, new UI engines, mandatory LLM runtime dependencies, and changing the pinned minor version bounds (`Bun 1.5.x`, `Elysia 1.4.x`, `React 19.x`, `Vite 8.x`).
- **Existing baseline**: Gates A–D are verified `PASS`, and `ADR-01` through `ADR-14` are `Accepted` as of `2026-12-30`.
