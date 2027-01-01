# Implementation Plan: Release Readiness Gate Tier Policy

**Branch**: `010-release-readiness-tier-policy` | **Date**: 2026-12-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-release-readiness-tier-policy/spec.md`

## Summary

Split the canonical pre-publish evidence policy in `scripts/verify-release-readiness.ts` by an explicit release tier derived from root `package.json` version and confirmed by a new `releaseTier` field in `docs/guide/release-approval.json`. Beta keeps the 5 baseline evidence rows, all 6 checklist items, tag/approval binding and existing baseline automation mandatory; the 3 external rows remain in the canonical pre-publish table with unchanged truthful `NOT RUN` / `INCONCLUSIVE` statuses and become required `PASS` only at stable tier. Hash over canonical gating content and post-publish audit separation remain intact; anti-bypass checks reject moved or duplicated canonical rows.

## Technical Context

**Language/Version**: TypeScript on Bun `1.5.0` (pinned ADR-12 / ADR-14; 100% Bun toolchain)

**Primary Dependencies**: Bun built-ins (`node:crypto`, `node:fs`, `node:path`), `bun:test`; existing `scripts/verify-publish-config.ts` (`deriveExpectedVersion`, `checkGitTagCommit`)

**Storage**: repository files only (`docs/guide/releasing.md`, `docs/guide/release-approval.json`, root `package.json`)

**Testing**: `packages/cli/tests/release-readiness.test.ts` with temp-dir fixtures; existing `publish-config.test.ts` static guardrails and `publish-beta.test.ts` gate-failure tests must remain compatible

**Target Platform**: Bun CLI / GitHub Actions `ubuntu-latest` (offline validation, no network in gate)

**Project Type**: release-engineering gate script + documentation + tests

**Performance Goals**: `N/A` — local file parsing and SHA-256 only; no request hot path

**Constraints**: no `node`/`npm` binary, no publish, no real credentials, no remote Git/GitHub/npm writes, no edits in `docs/research/` or `docs/adr/`, no fabricated PASS statuses, no weakening of existing checks

**Scale/Scope**: 8 canonical pre-publish evidence rows (5 baseline + 3 stable-only), 6 checklist items, 1 post-publish audit row, 2 tiers (`beta`, `stable`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I / V / VI**: local-only script, no runtime/boundary/hot-path change; strengthens fail-closed test integrity instead of disabling checks; no secrets or Node/npm binary.
- **III**: `scripts/verify-release-readiness.ts` emits a deterministic JSON report with explicit `releaseTier`, `requiredEvidenceIds`, `optionalEvidenceIds` and stable `checks` keys.
- **IV**: no performance or compatibility claim without evidence; `verification.md` records the focused commands that ran, including the Bun typecheck, and labels the full suite / measurements `NOT RUN` or `N/A` with reasons.
- **VII / VIII**: full Spec Kit chain and 4-pillar completeness matrix below; spec, plan, tasks and verification artifact provided.
- **Post-design re-check**: pass; preservation of `checkReadinessScript` required tokens verified by static inspection of the planned source, and no gating row/checkbox edits in `docs/guide/releasing.md` (so `checklistSha256` stays `affe010cc0cd...`).

### Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation) *(mandatory — ADR-11 / Constitution v1.1.0 Principle VIII)*

| Feature Item | Documentation | Tests | Benchmarks (scenario, versions, HW/OS, command, raw vs baseline) | Evaluation (trade-offs, criteria/budget, risks, verdict) |
| --- | --- | --- | --- | --- |
| US1 Beta tier policy | `docs/guide/releasing.md` §5.1, §6; `docs/guide/release-approval.json`; `package.json` (`typecheck` uses Bun `bun check -p`) and `specs/010-release-readiness-tier-policy/{spec,plan,research,data-model,contracts,quickstart,verification}.md` | `packages/cli/tests/release-readiness.test.ts` | `N/A` (fail-closed gate; no hot-path/perf claim; commands and results in `verification.md`) | `verification.md` — Pass; focused tests and all nine Bun typechecks passed |
| US2 Stable tier policy | same as US1 | `packages/cli/tests/release-readiness.test.ts` | `N/A` (same reason) | same as US1 |
| US3 Anti-bypass & post-publish compatibility | `docs/guide/releasing.md` §5.1, §6, §6.1; `docs/guide/post-publish-verification.md` (read-only) | `packages/cli/tests/release-readiness.test.ts`; existing `publish-config.test.ts`, `publish-beta.test.ts` | `N/A` (same reason) | same as US1 |

## Project Structure

### Documentation (this feature)

```text
specs/010-release-readiness-tier-policy/
├── spec.md              # Feature specification
├── checklists/requirements.md  # Spec quality checklist
├── plan.md              # This file
├── research.md          # Phase 0 decisions
├── data-model.md        # Phase 1 entities/state
├── contracts/readiness-tier-policy.md  # Phase 1 gate contract
├── quickstart.md        # Phase 1 validation guide
├── tasks.md             # Phase 2 output (/speckit-tasks)
└── verification.md      # 4-pillar evidence / exact command results and NOT RUN items
```

### Source Code (repository root)

```text
scripts/verify-release-readiness.ts        # tier-aware gate, anti-bypass evidence checks
docs/guide/releasing.md                    # §5.1/§6 policy docs (gating rows untouched)
docs/guide/release-approval.json           # default approved:false + releaseTier:"beta"
packages/cli/tests/release-readiness.test.ts  # tier boundary + anti-bypass tests
```

**Structure Decision**: reuse the existing single-script readiness gate and its Bun test suite; no new package, workflow or script added.

## Complexity Tracking

> No constitution violations; section intentionally empty.
