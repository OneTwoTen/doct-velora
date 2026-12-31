---
description: "Task list for feature implementation"
---

# Tasks: Release Readiness Gate Tier Policy

**Input**: Design documents from `/specs/010-release-readiness-tier-policy/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/readiness-tier-policy.md, quickstart.md

**Tests & 4-Pillar Completeness**: Tests, Documentation, Benchmarks, and Evaluation are **MANDATORY** for every user story (ADR-11, Constitution Principle VIII). Focused release tests, static validators, and all nine Bun typechecks passed. `verification.md` records exact commands and status.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Exact file paths included in descriptions.

## Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.0 Principle VIII)*

| Feature Item | (a) Documentation | (b) Tests | (c) Benchmarks + raw capture | (d) Evaluation |
| --- | --- | --- | --- | --- |
| US1 | T008, `docs/guide/releasing.md` | T005, T007 (`packages/cli/tests/release-readiness.test.ts`) | T009 (`N/A` + `NOT RUN` reason in `verification.md`) | T010 (`verification.md`) |
| US2 | T013, `contracts/readiness-tier-policy.md` | T011 (`packages/cli/tests/release-readiness.test.ts`) | T014 (`N/A` + `NOT RUN` reason in `verification.md`) | T015 (`verification.md`) |
| US3 | T018, `docs/guide/releasing.md` §5.1/§6.1 | T016 (`packages/cli/tests/release-readiness.test.ts`) | T019 (`N/A` + `NOT RUN` reason in `verification.md`) | T020 (`verification.md`) |

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Spec Kit artifacts and feature directory

- [X] T001 Create `specs/010-release-readiness-tier-policy/` spec, quality checklist, plan, research, data-model, contract, quickstart and tasks per implementation plan

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Explicit tier derivation and approval schema shared by all user stories

- [X] T002 Implement `deriveReleaseTier` (`beta` / `stable` / `null`) and tier tag regexes in `scripts/verify-release-readiness.ts` per `data-model.md` (`ReleaseTier`)
- [X] T003 Extend `ReleaseApprovalRecord` and `checkApproval` in `scripts/verify-release-readiness.ts` to require `releaseTier` matching `data-model.md` (`ReleaseApprovalRecord.releaseTier`) and tier-appropriate tag binding
- [X] T004 Add `"releaseTier": "beta"` to default unapproved `docs/guide/release-approval.json`, preserving `approved: false`, version, tag and `checklistSha256`

**Checkpoint**: Explicit tier source and approval binding ready; all user stories can build on it.

---

## Phase 3: User Story 1 - Beta release with deferred external evidence (Priority: P1) 🎯 MVP

**Goal**: Beta gate requires baseline checklist/evidence/approval while allowing the three stable-only rows to keep truthful non-`PASS` statuses.

**Independent Test**: `bun test packages/cli/tests/release-readiness.test.ts` — beta fixture with 5 baseline `PASS`, 3 stable-only non-`PASS`, explicit beta approval passes; any baseline or checklist failure fails closed.

### Tests for User Story 1 (MANDATORY — write FIRST)

- [X] T005 [P] [US1] Add beta tier fixture support and beta optional-evidence assertions in `packages/cli/tests/release-readiness.test.ts`

### Implementation for User Story 1

- [X] T006 [US1] Partition `PRE_PUBLISH_EVIDENCE_ROWS` into 5 `BASELINE_EVIDENCE_ROWS` and 3 `STABLE_ONLY_EVIDENCE_ROWS` in `scripts/verify-release-readiness.ts`; require `PASS` only for baseline rows at beta tier
- [X] T007 [US1] Report `releaseTier`, `requiredEvidenceIds`, `optionalEvidenceIds` and `checks.tier` in `ReadinessResult` and `main()` JSON output in `scripts/verify-release-readiness.ts`

### Completeness Deliverables for User Story 1 (MANDATORY — ADR-11)

- [X] T008 [P] [US1] (Documentation) Document beta tier policy, baseline vs stable-only evidence and unchanged truthful statuses in `docs/guide/releasing.md` §5.1 and §6 (without editing gating rows/checkboxes)
- [X] T009 [P] [US1] (Benchmarks) Record `N/A` (fail-closed gate; no hot-path/perf claim) and exact commands as `NOT RUN` in `specs/010-release-readiness-tier-policy/verification.md`
- [X] T010 [P] [US1] (Evaluation) Record beta trade-offs, criteria check, risks and `Pass` on design / `Defer` on runtime verification in `specs/010-release-readiness-tier-policy/verification.md`

**Checkpoint**: US1 independently specified, implemented and test-covered.

---

## Phase 4: User Story 2 - Stable release requires all external evidence (Priority: P1)

**Goal**: Stable gate requires `PASS` on all 8 canonical pre-publish evidence rows plus stable approval binding.

**Independent Test**: `bun test packages/cli/tests/release-readiness.test.ts` — stable fixture fails when any of the three stable-only rows is non-`PASS`, passes only when all three are `PASS` with matching stable approval and `v<stable-version>` tag.

### Tests for User Story 2 (MANDATORY — write FIRST)

- [X] T011 [P] [US2] Add stable tier fixtures covering each stable-only row non-`PASS` and all-`PASS` pass case in `packages/cli/tests/release-readiness.test.ts`

### Implementation for User Story 2

- [X] T012 [US2] Enforce stable-only evidence `PASS` and `STABLE_TAG` approval/tag validation in `scripts/verify-release-readiness.ts` (`checkChecklist`, `checkApproval`, `verifyReleaseReadiness`)

### Completeness Deliverables for User Story 2 (MANDATORY — ADR-11)

- [X] T013 [P] [US2] (Documentation) Document stable tier requirements, explicit tier source and unsupported-version fail-closed behavior in `docs/guide/releasing.md` §5.1 and `specs/010-release-readiness-tier-policy/contracts/readiness-tier-policy.md`
- [X] T014 [P] [US2] (Benchmarks) Record `N/A` + `NOT RUN` commands in `specs/010-release-readiness-tier-policy/verification.md` (same as T009)
- [X] T015 [P] [US2] (Evaluation) Record stable gate criteria check and verdict in `specs/010-release-readiness-tier-policy/verification.md` (same as T010)

**Checkpoint**: US1 and US2 both independently testable; tier boundary complete.

---

## Phase 5: User Story 3 - Anti-bypass evidence integrity and post-publish separation (Priority: P1)

**Goal**: Moving/duplicating canonical evidence rows cannot bypass tier requirements; post-publish audit remains non-gating and hash-excluded.

**Independent Test**: `bun test packages/cli/tests/release-readiness.test.ts` — relocated or duplicated canonical rows fail at both tiers; deleting post-publish row changes only `postPublishAudit`, leaving `pass` and `checklistSha256` unchanged.

### Tests for User Story 3 (MANDATORY — write FIRST)

- [X] T016 [P] [US3] Add anti-bypass tests for moving/duplicating stable-only and baseline rows across §6/§6.1, unsupported/missing tier, duplicate approval checks and post-publish audit isolation in `packages/cli/tests/release-readiness.test.ts`

### Implementation for User Story 3

- [X] T017 [US3] Enforce canonical evidence cardinality and section separation across parsed pre-publish and post-publish rows in `checkChecklist` of `scripts/verify-release-readiness.ts`, keeping `computeChecklistHash` and `checkPostPublishAudit` behavior

### Completeness Deliverables for User Story 3 (MANDATORY — ADR-11)

- [X] T018 [P] [US3] (Documentation) Document anti-bypass invariants and post-publish audit separation in `docs/guide/releasing.md` §5.1/§6.1 and `specs/010-release-readiness-tier-policy/contracts/readiness-tier-policy.md`
- [X] T019 [P] [US3] (Benchmarks) Record `N/A` + `NOT RUN` commands in `specs/010-release-readiness-tier-policy/verification.md` (same as T009)
- [X] T020 [P] [US3] (Evaluation) Record anti-bypass risk assessment and verdict in `specs/010-release-readiness-tier-policy/verification.md` (same as T010)

**Checkpoint**: All user stories independently functional and test-covered.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T021 [P] Verify `checkReadinessScript` static guardrail tokens in `scripts/verify-publish-config.ts` remain present in `scripts/verify-release-readiness.ts` and no gating row/checkbox status changed in `docs/guide/releasing.md`
- [X] T022 [P] Write `specs/010-release-readiness-tier-policy/verification.md` with exact command results, 4-pillar completeness summary and evaluation
- [X] T023 Perform targeted diff review of all changed files; record the Bun typecheck result and unrun full suite

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1) → Foundational (Phase 2) → US1 / US2 / US3 (Phase 3–5) → Polish (Phase 6)
- Foundational blocks all user stories; US1, US2 and US3 share `scripts/verify-release-readiness.ts` and therefore execute sequentially on that file, while their documentation/test/verification artifacts can be prepared in parallel.

### User Story Dependencies

- **US1 (P1)**: depends on Foundational only; MVP increment
- **US2 (P1)**: depends on Foundational; extends `checkChecklist`/`checkApproval` with stable requirements
- **US3 (P1)**: depends on US1 + US2 evidence partition; hardens anti-bypass invariants

### Parallel Opportunities

- Documentation, benchmark-status and evaluation tasks for each story may run in parallel with their implementation tasks (different files).
- `verification.md` and `docs/guide/releasing.md` edits may proceed in parallel with test additions provided gating rows/checkboxes are untouched.

## Implementation Strategy

1. Complete Foundational tier derivation + approval binding.
2. Deliver US1 beta policy (MVP), then US2 stable policy, then US3 anti-bypass hardening.
3. Update documentation and verification artifact; perform targeted diff review.
4. Focused runtime verification and all nine project typechecks are complete using Bun; the full suite remains unrun.

## Notes

- Task IDs T001–T023 are marked `[X]` because implementation, focused tests, Bun typecheck and targeted diff review were completed; the unrun full suite is recorded in `verification.md`.
