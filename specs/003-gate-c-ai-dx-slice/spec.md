# Feature Specification: Gate C — AI-DX Vertical Slice

**Feature Branch**: `[003-gate-c-ai-dx-slice]`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "Gate C — AI-DX Slice: scoped context manifest, complete VELORA_* diagnostics catalog, deterministic machine-readable CLI contracts (JSON/NDJSON), AGENTS.md-driven agent loop end to end (T12), and controlled AI-DX ablation harness (A1–A4 across fixed tasks P1–P6) per Constitution v1.1.1 and docs/research/05-benchmark-plan.md & 06-poc-roadmap-and-recommendation.md."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Scoped Context Manifest for Coding Agents (Priority: P1)

A developer or coding agent working on a specific task inside a Velora application needs a deterministic, minimal manifest that lists only the files, route/contract references, diagnostics rules, and entry-point guidance relevant to that task. Instead of scanning the entire repository and blowing up context windows, the agent requests a scoped context manifest and receives a sorted, reproducible subset bounded by the task target and dependency graph.

**Why this priority**: Unbounded repository context is the primary failure mode for agent reliability, token cost, and unrelated file edits (Constitution Principle III). A scoped context manifest is the core capability that distinguishes Gate C from Gate B.

**Independent Test**: Run the context-manifest command against the fixture project with a target route or task scope (and without a scope for the full summary). Verify that the output is deterministic across repeated runs, includes only relevant files/contracts plus direct dependencies, excludes secrets/environment values and irrelevant directories, and returns valid machine-readable output with exit code `0` (or `2` on invalid scope/flags).

**Acceptance Scenarios**:

1. **Given** a valid project with multiple routes, shared contracts, and server modules, **When** a user or agent requests a scoped context manifest for a specific route or file target, **Then** the system emits a deterministic manifest listing the target, its direct contract/module references, applicable boundary rules, and relevant diagnostic codes—excluding unrelated routes, build artifacts, lockfiles, and secret values.
2. **Given** the same project state and target scope, **When** the manifest is generated multiple times, **Then** the semantic output (entries, ordering, counts, and scope hashes) is byte-identical across runs.
3. **Given** a target scope that does not exist or an invalid flag, **When** the manifest command is invoked, **Then** it exits with code `2` and emits a structured invalid-invocation diagnostic without partial or polluted stdout.
4. **Given** a scoped manifest generated for a client-facing route, **When** the route references server-only files across a boundary violation, **Then** the manifest flags the boundary relationship explicitly without exposing any server secret or environment value.

---

### User Story 2 - Complete `VELORA_*` Diagnostics Catalog & Machine Contract (Priority: P1)

A coding agent or CI pipeline needs a single, authoritative, machine-readable catalog of every `VELORA_*` diagnostic code—covering meaning, severity, category, source boundary, typical cause, and actionable remediation hint—so that automated repair loops can act deterministically without guessing or scraping human prose.

**Why this priority**: Gate B established the `schemaVersion: 1` CLI report and 11 core diagnostic codes. Gate C must close the loop with a complete catalog (including SEO, performance budget, and context-manifest diagnostics) and enforce 100% parity between emitted codes, documented catalog entries, and remediation hints.

**Independent Test**: Query the machine-readable diagnostics catalog, validate every entry against its schema, and cross-check that every diagnostic code emitted across all CLI checks and tests exists in the catalog with non-empty severity, description, and remediation hint.

**Acceptance Scenarios**:

1. **Given** a project configured with the CLI, **When** a user or agent queries the diagnostics catalog in machine-readable mode, **Then** the system returns a sorted, deterministic catalog containing every supported `VELORA_*` code with its severity, category, summary, and actionable hint, with exit code `0`.
2. **Given** any diagnostic emitted during `check`, `test`, `verify`, or `context`, **When** automated verification compares the emitted code against the catalog, **Then** 100% of emitted codes are registered in the catalog and carry valid `file`, `line`, `message`, and `hint` fields where applicable.
3. **Given** a route missing required SEO metadata (e.g., title/description) or violating a configured check rule, **When** verification runs, **Then** the emitted diagnostic uses the registered stable code (`VELORA_SEO_MISSING` or equivalent) without leaking secrets, environment values, or raw stack traces.
4. **Given** an unknown diagnostic code filter or malformed flag, **When** the catalog query is invoked, **Then** it exits with code `2` and emits a structured error on stdout.

---

### User Story 3 - Deterministic Agent Workflow & Optional NDJSON Streaming (Priority: P2)

A coding agent executing multi-step checks and repairs needs deterministic stdout/stderr separation and a structured progress/result contract (supporting both single-document JSON and line-delimited NDJSON event streams for multi-step runs) guided by `AGENTS.md`, without requiring any LLM runtime inside user applications.

**Why this priority**: Multi-step verification (manifest → check → test → verify) benefits from structured event reporting while preserving backward compatibility with Gate B's single-document `schemaVersion: 1` JSON contract.

**Independent Test**: Execute the verification workflow in both default JSON mode and NDJSON streaming mode, verifying that every line in NDJSON mode parses independently as a valid schema-versioned event ending in a final summary event, that stderr carries only human diagnostics, and that exit codes match `0` / `1` / `2`.

**Acceptance Scenarios**:

1. **Given** a valid project, **When** a user or agent runs verification in default JSON mode, **Then** stdout contains exactly one Gate-B-compatible `schemaVersion: 1` JSON document and no human log pollution.
2. **Given** a valid project, **When** a user or agent requests NDJSON output on a multi-step command, **Then** every line on stdout is a standalone valid JSON event with deterministic field ordering and a terminal summary event matching the process exit code (`0`, `1`, or `2`).
3. **Given** a user application built with Velora, **When** the application dependencies and runtime bundle are inspected, **Then** zero LLM SDKs, model runtimes, or AI provider dependencies are required inside the user app.
4. **Given** a repository with `AGENTS.md`, **When** a coding agent follows the documented workflow to inspect and fix a failing project, **Then** the documented commands, exit codes, and manifest paths match actual CLI behavior with zero drift.

---

### User Story 4 - Fixed-Harness Agent Repair Loop (T12) (Priority: P2)

A framework maintainer needs an automated, reproducible acceptance test (`T12`) that proves an isolated repair loop can start from a seeded fixture containing a deliberate `VELORA_BOUNDARY_VIOLATION` (and optionally a missing SEO diagnostic), rely solely on machine-readable CLI output and the scoped context manifest, produce a minimal fix, and achieve exit code `0` without modifying files outside the allowed scope.

**Why this priority**: `T12` is an explicit Gate C exit criterion in `04-mvp-spec.md` and `06-poc-roadmap-and-recommendation.md`. It validates that the AI-DX contract actually works end to end rather than existing only on paper.

**Independent Test**: Run the T12 harness against a fresh copy of the seeded fixture; assert that the diagnostic identifies the exact violating file and line, the scoped manifest lists only the relevant files, the fix loop leaves zero out-of-scope edits, and the final verification exits `0`.

**Acceptance Scenarios**:

1. **Given** a fresh fixture with a seeded server-to-client boundary violation, **When** the T12 harness runs the initial check and scoped context manifest, **Then** check exits `1` with `VELORA_BOUNDARY_VIOLATION` pointing to the exact file and line, and the manifest isolates the offending module and its target contract.
2. **Given** a valid fix applied to the violating file (and only files inside the allowed whitelist), **When** the independent acceptance suite re-runs `check`, `test`, and `verify`, **Then** all checks exit `0` and the diff inspector confirms zero unrelated file edits.
3. **Given** a simulated agent attempt that edits an out-of-scope file or fails to resolve the violation, **When** the independent acceptance suite runs, **Then** the harness rejects the attempt with a deterministic failure report and non-zero exit code.

---

### User Story 5 - Controlled AI-DX Ablation Harness & Gate C Exit Evidence (Priority: P3)

A framework maintainer needs a reproducible ablation benchmark harness comparing four arms—`A1` (full toolchain), `A2` (no context manifest), `A3` (human-readable logs only), and `A4` (baseline stack without Velora CLI contract)—across the six fixed tasks (`P1`–`P6`) with pinned model/prompt/budget controls, raw trace storage, and variance reporting. When live LLM provider credentials or quota are unavailable in the local/CI environment, the harness MUST still validate its dry-run/scoring pipeline and record live ablation cells explicitly as `NOT RUN` or `INCONCLUSIVE` rather than fabricating results.

**Why this priority**: Constitution Principle IV strictly prohibits fabricated AI-DX claims. Delivering a verified, reproducible harness plus honest `NOT RUN` / `INCONCLUSIVE` reporting satisfies governance and prepares the project for controlled live runs whenever a pinned model provider is configured.

**Independent Test**: Validate the ablation harness manifest, task definitions (`P1`–`P6`), arm configurations (`A1`–`A4`), independent scorer, and diff-scope checker using deterministic fixture traces. Confirm that unrun live model cells are explicitly labeled `NOT RUN` and that Gate C exit evidence aggregates all 4 pillars for US1–US5.

**Acceptance Scenarios**:

1. **Given** the ablation harness configuration, **When** validated for reproducibility, **Then** every arm (`A1`–`A4`), fixed task (`P1`–`P6`), prompt template, budget limit, and whitelist is explicitly declared with no hidden hints for any arm.
2. **Given** synthetic/replay fixture traces fed to the independent scorer, **When** scoring runs, **Then** it computes success rate, first-pass rate, time-to-green, token counts, tool calls, unrelated file edits, and variance (p50/p95/stddev/CV) accurately and rejects out-of-scope edits.
3. **Given** an environment without live LLM provider credentials, **When** the Gate C exit report is generated, **Then** all live ablation cells are explicitly labeled `STATUS: NOT RUN` (and the comparative hypothesis is marked `INCONCLUSIVE` until live traces are collected)—zero fabricated numbers.
4. **Given** Gate C is evaluated for exit, **When** auditing the Per-Feature Completeness Matrix, **Then** every user story (US1–US5) has recorded Documentation, Tests, Benchmarks (or justified `NOT RUN`/`N/A`), and Evaluation with an explicit verdict.

---

### Edge Cases

- What happens when a project has circular imports between modules while generating a scoped context manifest? (Cycle detection terminates cleanly without infinite recursion or duplicate entries.)
- What happens when a requested context target is a directory, a glob with no matches, or a path traversing outside the project root (e.g., `../../etc/passwd`)? (Reject with exit `2`, `VELORA_CONFIG_INVALID` / `VELORA_CLI_INVALID_FLAG`, never read outside project root.)
- What happens when a file inside the manifest scope contains secret-like patterns or `.env` files? (`.env` files and secret values are strictly excluded from manifest contents and diagnostics.)
- What happens when a multi-step NDJSON command encounters a mid-run failure? (Emit the failure diagnostic event and a terminal summary event with `status: "fail"` and matching exit code `1`.)
- What happens when Gate C features are run on a very large fixture directory (e.g., hundreds of files)? (Manifest generation and catalog checks remain compile-time/CLI-only and do not affect HTTP/SSR request hot paths.)
- What happens when an ablation task modifies the independent acceptance suite itself? (Diff/integrity guard fails the run immediately and flags the tampered file.)

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide a deterministic scoped context manifest command that accepts an optional task/target scope and outputs only relevant source files, route/contract metadata, applicable boundary rules, and related diagnostic codes.
- **FR-002**: Context manifest output MUST be byte-deterministic for identical repository state and scope (excluding wall-clock timing fields), with entries sorted canonically and duplicates removed.
- **FR-003**: Context manifest generation MUST handle import cycles gracefully, reject path traversal outside the project root with exit code `2`, and strictly exclude `.env` files, secrets, lockfiles, and build output directories.
- **FR-004**: System MUST provide a complete, machine-readable `VELORA_*` diagnostics catalog accessible via the CLI, documenting every emitted code's stable identifier, severity, category, summary, and actionable remediation hint.
- **FR-005**: Every diagnostic emitted by any CLI command (`check`, `test`, `verify`, `context`, `diagnostics`) MUST exist in the registered diagnostics catalog and MUST NOT leak secrets, environment values, or raw stack traces.
- **FR-006**: System MUST preserve full backward compatibility with Gate B's single-document `schemaVersion: 1` JSON stdout contract, stderr-only human logging, and exit codes `0` (pass), `1` (fail), and `2` (invalid invocation).
- **FR-007**: System MUST support an opt-in NDJSON event stream mode for multi-step CLI commands where every stdout line is a valid standalone JSON record ending in a terminal summary event matching the process exit code.
- **FR-008**: System MUST NOT introduce any mandatory LLM runtime, SDK, or model dependency into user applications built with Velora.
- **FR-009**: `AGENTS.md` and project guides MUST accurately describe the Gate C CLI commands, manifest workflow, diagnostics catalog, exit codes, and verification contract with zero drift from actual behavior.
- **FR-010**: System MUST include a reproducible `T12` acceptance harness verifying the end-to-end repair loop on a seeded boundary violation (and verifying independent diff-scope enforcement against unrelated file edits).
- **FR-011**: System MUST include a reproducible ablation harness defining arms `A1`–`A4` and fixed tasks `P1`–`P6`, an independent acceptance/diff scorer, and explicit variance calculation over raw trace records.
- **FR-012**: Unrun live LLM ablation cells MUST be explicitly labeled `NOT RUN` and comparative AI-DX conclusions MUST be labeled `INCONCLUSIVE` until reproducible live traces exist with pinned model, prompt, and budget controls.
- **FR-013**: Gate C MUST NOT regress any Gate B acceptance suite (T1–T8), boundary guardrail, secret scan, 0B framework JS default, or HTTP/SSR hot-path overhead.

### Key Entities

- **ContextManifest**: Deterministic, scoped snapshot for a coding agent task—includes `schemaVersion`, `scope`, `entries` (sorted file path, role, reason for inclusion, direct references), `boundaryRules`, `relevantDiagnosticCodes`, and `summary` (counts, exclusions, deterministic digest).
- **DiagnosticCatalogEntry**: Authoritative metadata for a single `VELORA_*` code—includes `code`, `severity`, `category`, `summary`, `cause`, `hint`, and `sinceGate`.
- **CliEvent (NDJSON)**: Standalone line-delimited JSON event emitted during opt-in streaming CLI runs—includes `schemaVersion`, `seq`, `phase`, `type` (`start` | `diagnostic` | `check` | `summary`), payload, and terminal `exitCode` on `summary`.
- **AblationArm / AblationTask**: Declarative specification for controlled experiments (`A1`–`A4`, `P1`–`P6`) recording fixed prompt/budget constraints, allowed file whitelist, independent acceptance command, and run status (`NOT RUN` | `COMPLETED` | `INCONCLUSIVE`).
- **AblationScoreRecord**: Raw and aggregated evaluation metrics for a single (arm, task, repetition) cell—success flag, first-pass flag, time-to-green, input/output tokens, tool call counts, unrelated file edits, and tamper check result.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Generating a scoped context manifest for a single route target reduces the returned file set relative to the full project source tree while including 100% of direct dependencies and contracts needed for that target.
- **SC-002**: Repeated runs of the context manifest and diagnostics catalog commands against unchanged project state produce 100% byte-identical semantic output across runs.
- **SC-003**: 100% of `VELORA_*` diagnostic codes emitted across all CLI commands and test suites are registered in the diagnostics catalog with non-empty severity, summary, and actionable hint.
- **SC-004**: Both single-document JSON mode and opt-in NDJSON streaming mode maintain 0 stdout pollution, valid JSON parsing on every line/document, and exact exit code fidelity (`0` / `1` / `2`).
- **SC-005**: The `T12` end-to-end repair loop harness passes with exit `0`, zero unrelated file edits, and rejects both unresolved violations and out-of-scope edits deterministically.
- **SC-006**: The ablation harness (`A1`–`A4` × `P1`–`P6`) passes deterministic scorer and tamper-guard tests, with unrun live provider cells explicitly labeled `NOT RUN` and comparative conclusions accurately labeled `INCONCLUSIVE` when live traces are absent.
- **SC-007**: Zero Gate B regressions: all existing T1–T8 suites pass with 0 skipped/disabled tests, and zero LLM SDKs/runtimes are added to user app dependencies.
- **SC-008**: Every user story (US1–US5) satisfies all four completeness pillars (Documentation, Tests, Benchmarks, Evaluation) with explicit evidence paths and verdict before Gate C exit.

### Per-Feature Completeness Requirements *(mandatory — ADR-11 / Constitution v1.1.0 Principle VIII)*

Every user story / feature item below MUST define all four deliverables; none may be
marked Done or pass a Gate with a pillar missing:

- **SC-009**: For each feature item, **Documentation** MUST cover architecture/flow,
  contract/API, configuration, known limits, and reproducible run instructions.
- **SC-010**: For each feature item, **Tests** MUST cover unit, integration, edge/error
  paths, and E2E/browser where UI/SSR/realtime applies, with no skipped/disabled checks.
- **SC-011**: For each feature item, **Benchmarks** MUST record a reproducible scenario,
  exact versions, hardware/OS, commands, and raw metrics vs baseline — or explicit
  `NOT RUN` / `N/A` with reason.
- **SC-012**: For each feature item, **Evaluation** MUST record trade-offs, acceptance
  criteria & performance budget check, risks/bottlenecks, and a `Pass` / `Adjust` /
  `Defer` / `Reject` recommendation.

### Per-Feature Completeness Matrix *(mandatory)*

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 — Context Manifest | `docs/research/gate-c/us1-context-manifest.md` + contract | `packages/cli/tests/context-manifest.test.ts` + fixture tests | `docs/research/gate-c/raw/us1-context.json` (manifest latency & scope-reduction ratio vs full scan) | `us1-context-manifest.md#evaluation` |
| US2 — Diagnostics Catalog | `docs/research/gate-c/us2-diagnostics-catalog.md` + contract | `packages/cli/tests/diagnostics-catalog.test.ts` + parity check | `docs/research/gate-c/raw/us2-diagnostics.json` (catalog query latency) | `us2-diagnostics-catalog.md#evaluation` |
| US3 — NDJSON & Agent Workflow | `docs/research/gate-c/us3-ndjson-workflow.md` + `AGENTS.md` | `packages/cli/tests/ndjson-contract.test.ts` + backward-compat tests | `docs/research/gate-c/raw/us3-ndjson.json` (JSON vs NDJSON overhead) | `us3-ndjson-workflow.md#evaluation` |
| US4 — T12 Agent Loop Harness | `docs/research/gate-c/us4-t12-loop.md` | `examples/gate-c-fixture/tests/t12-loop.test.ts` | `N/A` (functional correctness & diff-scope gate; documented in report) | `us4-t12-loop.md#evaluation` |
| US5 — Ablation Harness (A1–A4) | `docs/research/gate-c/us5-ablation.md` + `evidence.md` | `examples/gate-c-fixture/tests/ablation-scorer.test.ts` | `docs/research/gate-c/raw/us5-ablation-plan.json` (live LLM runs `NOT RUN` without pinned provider credentials) | `us5-ablation.md#evaluation` |

## Assumptions

- **Single-process, 100% Bun toolchain**: Gate C inherits ADR-12 (Bun `1.5.x`) and ADR-13 (100% Bun toolchain; no Node required).
- **Backward compatibility**: Gate B's `schemaVersion: 1` CLI contract remains authoritative; Gate C extends it additively with new subcommands (`context`, `diagnostics`) and optional `--format ndjson` without breaking existing JSON consumers.
- **No live LLM requirement for Gate C build/CI**: No external LLM API key is assumed to exist in CI or this dev environment. Live ablation runs across `A1`–`A4` × `P1`–`P6` are designed and harnessed for reproducible execution when credentials are supplied, and honestly labeled `NOT RUN` / `INCONCLUSIVE` otherwise.
- **Zero app-runtime AI dependency**: AI-DX tooling lives exclusively in the CLI / developer tooling layer (`@doct-velora/cli` and `@doct-velora/core`), never in runtime server/client app bundles.
- **Scope boundary**: Realtime channels (`ws`/`sse`), backpressure, and `SIGTERM` drain belong to Gate D (`specs/004-gate-d-realtime-hardening`) and are out of scope for Gate C (except as a declarative task definition `P5` inside the ablation harness manifest).
