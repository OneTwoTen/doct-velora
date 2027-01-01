# Feature Specification: Release Readiness Gate Tier Policy

**Feature Branch**: `010-release-readiness-tier-policy`

**Created**: 2026-12-31

**Status**: Implemented

**Input**: User description: "Split the Release Readiness Gate policy by release tier: beta keeps baseline release safety mandatory (typecheck/tests, packaging + CLI smoke, post-publish tarball verification, explicit maintainer approval) while external proxy SSE, orchestrator OOM soak, and Gate C live ablation are optional for beta and required for stable. Keep truthful evidence statuses; never mark unrun checks PASS. Preserve scope ownership / trademark checklist semantics. Determine release tier from a robust explicit source, fail closed on invalid/missing tier, prevent bypass by moving/duplicating evidence rows, and preserve compatibility of the beta flow and post-publish audit."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Beta release with deferred external evidence (Priority: P1)

A maintainer preparing a beta release must pass the same baseline safety gates and explicit approval as before, without being blocked by external proxy SSE, orchestrator OOM soak, or Gate C live ablation checks that cannot be run without staging infrastructure or pinned LLM credentials. Unrun external evidence stays honestly labeled `NOT RUN` / `INCONCLUSIVE`; nothing is marked `PASS` without evidence, and scope ownership / trademark review remain mandatory checklist blockers.

**Why this priority**: unblocks beta releases while preserving every safety guarantee that can actually be verified locally and by maintainer approval; avoids fabricating external evidence to satisfy an all-rows-`PASS` rule.

**Independent Test**: Run the readiness gate on the current `0.0.1-beta.4` repository fixture with an explicit matching beta approval: baseline checks must require `PASS`, the three external rows may remain `NOT RUN` / `INCONCLUSIVE`, and checklist ownership/trademark items must still require `[x]`; flipping any baseline row to `NOT RUN` or any checklist item to `[ ]` must fail closed.

**Acceptance Scenarios**:

1. **Given** root version `0.0.1-beta.4` (explicit `beta` tier), all baseline checklist items `[x]`, all baseline evidence rows `PASS`, explicit matching approval with beta `releaseTier` and tag `v0.0.1-beta.4`, and the three stable-only rows still `NOT RUN` / `INCONCLUSIVE`, **When** the readiness gate runs before the tag exists, **Then** it passes while the three external statuses remain truthfully unchanged.
2. **Given** the same beta fixture, **When** any baseline evidence row (`example-vite-hmr-bun150`, `pack-dryrun-consumer`, `beta-publish-config`, `publish.yml` remote CI, `npm-beta` Environment protection) is non-`PASS`, or the scope ownership / trademark checklist item is unchecked, **Then** the gate fails closed.
3. **Given** a beta fixture whose approval omits `releaseTier`, declares `stable`, or whose root version is not a supported beta or stable semver, **When** the readiness gate runs, **Then** it fails closed.

---

### User Story 2 - Stable release requires all external evidence (Priority: P1)

A maintainer preparing a stable release must satisfy every canonical pre-publish evidence row with `PASS`, including external managed proxy SSE, orchestrator OOM soak, and Gate C live ablation, plus all baseline checks and explicit stable approval.

**Why this priority**: a stable version promises production readiness; the three checks deferred for beta exist precisely to substantiate that promise and cannot be waived at stable tier.

**Independent Test**: Use a synthetic stable-version fixture (`1.0.0`, tag `v1.0.0`, `releaseTier: "stable"`) with all baseline rows `PASS` and explicit stable approval. Leave each of the three stable-only rows non-`PASS` in turn and assert failure; set all three to `PASS` and assert pass. Repeat with a stable approval hash/tier mismatch to assert fail closed.

**Acceptance Scenarios**:

1. **Given** stable tier derived from root version `1.0.0`, **When** any of the three stable-only evidence rows is `NOT RUN`, `UNVERIFIED`, `INCONCLUSIVE`, or empty, **Then** the gate fails closed even with matching approval.
2. **Given** stable tier with all baseline and all three stable-only evidence rows `PASS`, all checklist items `[x]`, and explicit approval bound to the current hash, stable version, `v1.0.0` tag and `releaseTier: "stable"`, **When** the gate runs, **Then** it passes.
3. **Given** stable tier with a beta approval (`releaseTier: "beta"` or beta tag), **When** the gate runs, **Then** it fails closed on approval binding.

---

### User Story 3 - Anti-bypass evidence integrity and post-publish separation (Priority: P1)

Evidence-row layout must not be used to bypass tier requirements: moving a canonical pre-publish row into the post-publish audit section, duplicating canonical rows, adding unexpected rows to the pre-publish sections, or adding post-approval checkboxes must fail closed where required, while post-publish audit remains non-gating for approval and excluded from the checklist hash.

**Why this priority**: a tier-optional row could otherwise be relocated or duplicated to evade the stable `PASS` rule, or post-publish audit outcomes could be used to poison or relax the pre-publish gate.

**Independent Test**: On stable and beta fixtures with matching approval, move each stable-only row into `## 6.1`, duplicate each canonical row, duplicate a required row, and move a post-publish row into `## 6` — assert explicit gate failures. On a beta fixture, delete the post-publish audit row — assert the pre-publish gate and hash are unaffected while `postPublishAudit` reports the missing row.

**Acceptance Scenarios**:

1. **Given** stable tier, **When** a stable-only row is moved to the post-publish section or duplicated in the pre-publish section, **Then** the gate fails with explicit missing/duplicate/misplaced-row errors and `checks.evidence` is `fail`.
2. **Given** beta tier, **When** any canonical pre-publish evidence row is moved to `## 6.1` or duplicated in `## 6`, **Then** the gate fails closed on evidence integrity even though the three stable-only rows are optional.
3. **Given** any tier, **When** the post-publish audit row is deleted or its status changes, **Then** the pre-publish pass/fail decision and `checklistSha256` are unaffected, while `postPublishAudit` reports the drift.

---

### Edge Cases

- Root version with an unsupported prerelease (`0.0.1-rc.1`), empty version, or non-semver string: tier cannot be derived → fail closed at both checklist/evidence and approval binding.
- Approval record missing `releaseTier`, or `releaseTier` disagreeing with the version-derived tier → fail closed.
- Approval binding to a checklist hash must still detect edits to stable-only row statuses (e.g., changing `NOT RUN` to `PASS`) so evidence cannot be silently rewritten without re-approval.
- Tag push (`GITHUB_REF`) or direct publisher on stable tier must still require `refs/tags/v<root-version>` and tag commit equal to `HEAD`; the three external rows cannot be waived by tag choice.
- Offline dry-run and `workflow_dispatch` remain non-gating and usable while unapproved; no publish, credential use, or remote GitHub/npm mutation occurs.
- Beta publish workflow and post-publish tarball verification remain compatible with the existing beta flow; stable publishing automation is out of scope of this feature.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The gate MUST derive the release tier explicitly from the root `package.json` version: `X.Y.Z-beta.N` → `beta`, `X.Y.Z` → `stable`; any other version MUST fail closed.
- **FR-002**: `docs/guide/release-approval.json` MUST declare `releaseTier` (`"beta"` or `"stable"`) matching the derived tier, in addition to `approvalVersion: 1`, `approved: true`, `approvedBy`, ISO-8601 `approvedAt`, matching `checklistSha256`, `releaseVersion` and tier-appropriate `tag`; default `approved: false` and missing/invalid `releaseTier` MUST fail closed.
- **FR-003**: Baseline pre-publish evidence rows (`example-vite-hmr-bun150`, `pack-dryrun-consumer`, `beta-publish-config`, `publish.yml` remote CI, `npm-beta` Environment protection) MUST be present exactly once and `PASS` at both tiers; stable-only rows (`external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation`) MUST be `PASS` at stable tier and MAY remain non-`PASS` at beta tier.
- **FR-004**: The gate MUST NOT alter evidence statuses; unrun external checks MUST stay `NOT RUN` / `INCONCLUSIVE` in `docs/guide/releasing.md` unless real evidence exists, and scope ownership / trademark checklist items MUST remain required `[x]` at both tiers.
- **FR-005**: The gate MUST reject any canonical pre-publish evidence row moved into the post-publish audit section, any duplicated canonical evidence row, any unexpected pre-publish row, and any post-approval checkbox in the gating checklist sections.
- **FR-006**: `checklistSha256` MUST continue to cover all canonical gating checklist items and all pre-publish evidence rows (including stable-only statuses) while excluding the post-publish audit section, so approval drift and evidence tampering fail closed while post-publish audit remains non-gating.
- **FR-007**: Tag consistency (`GITHUB_REF` equals `refs/tags/v<root-version>` and tag commit equals `HEAD`) MUST remain mandatory on tag workflow / direct publisher paths for both tiers, with no `node` or `npm` binary invocation and no publish or remote mutation.
- **FR-008**: Beta release automation (typecheck/tests, packaging + CLI smoke, offline dry-run, readiness gate, resumable publisher, post-publish tarball verification) MUST remain compatible; the existing beta approval default stays `approved: false` with truthful unrun statuses.

### Key Entities

- **Release tier**: explicit `beta` or `stable` classification derived from root version and confirmed by approval `releaseTier`.
- **Baseline evidence row**: canonical pre-publish row required `PASS` at every tier.
- **Stable-only evidence row**: canonical pre-publish row optional for beta and required `PASS` for stable; status must stay truthful.
- **Approval record**: versioned maintainer authorization bound to tier, checklist hash, root-derived version and tag.
- **Post-publish audit row**: outcome recorded after publishing; excluded from the pre-publish gate and hash.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Beta gate reports `pass: true` with all three stable-only rows non-`PASS` when baseline checks and explicit beta approval are satisfied, and reports `pass: false` on any baseline or checklist failure.
- **SC-002**: Stable gate reports `pass: false` for each of the three stable-only rows individually set to a non-`PASS` status, and `pass: true` only when all three are `PASS` with matching stable approval.
- **SC-003**: 100% of invalid/missing-tier variants (unsupported version, missing/mismatched approval `releaseTier`, wrong tier tag) fail closed with explicit tier/approval failures.
- **SC-004**: 100% of evidence-row relocation/duplication variants fail closed, while post-publish audit deletion/status change changes only `postPublishAudit` and leaves `pass` and `checklistSha256` unchanged.
- **SC-005**: Zero evidence statuses are fabricated, zero `node`/`npm` invocations, zero npm publishes, zero Git tag/Release writes, and zero GitHub Environment/secret changes.

### Per-Feature Completeness Requirements *(mandatory — ADR-11 / Constitution v1.1.0 Principle VIII)*

- **SC-006**: For each feature item, **Documentation** MUST cover architecture/flow, contract/API, configuration, known limits, and reproducible run instructions.
- **SC-007**: For each feature item, **Tests** MUST cover unit, integration, edge/error paths, and E2E/browser where UI/SSR/realtime applies, with no skipped/disabled checks.
- **SC-008**: For each feature item, **Benchmarks** MUST record a reproducible scenario, exact versions, hardware/OS, commands, and raw metrics vs baseline — or explicit `NOT RUN` / `N/A` with reason.
- **SC-009**: For each feature item, **Evaluation** MUST record trade-offs, acceptance criteria & performance budget check, risks/bottlenecks, and a `Pass` / `Adjust` / `Defer` / `Reject` recommendation.

### Per-Feature Completeness Matrix *(mandatory)*

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Beta tier policy | `docs/guide/releasing.md` §5.1, §6; `docs/guide/release-approval.json`; root `package.json` Bun typecheck script; `specs/010-release-readiness-tier-policy/{spec,plan,contracts,quickstart,verification}.md` | `packages/cli/tests/release-readiness.test.ts` | `N/A` (fail-closed release policy; no hot-path change; see `verification.md`) | `specs/010-release-readiness-tier-policy/verification.md` — Pass; focused tests and all nine Bun typechecks passed |
| US2 Stable tier policy | same as US1 | `packages/cli/tests/release-readiness.test.ts` | `N/A` (same reason) | same as US1 |
| US3 Anti-bypass & post-publish compatibility | `docs/guide/releasing.md` §5.1, §6, §6.1; `docs/guide/post-publish-verification.md` (read-only) | `packages/cli/tests/release-readiness.test.ts`, existing `publish-config.test.ts` / `publish-beta.test.ts` | `N/A` (same reason) | same as US1 |

## Assumptions

- Root `package.json` version is the single explicit source of the release tier, matching the existing version-authority rule (`deriveExpectedVersion`); the approval record's `releaseTier` is a second explicit binding that must agree, so no ambient environment variable or CLI flag can downgrade a tier.
- Only two tiers are supported: semver `X.Y.Z-beta.N` (beta) and `X.Y.Z` (stable); other prerelease forms (`-alpha`, `-rc`) fail closed until explicitly specified by a future policy.
- `APPROVAL_VERSION` stays `1`; adding required `releaseTier` tightens the v1 schema while preserving the default `approved: false` record and beta workflow compatibility (no approved release record exists yet).
- Baseline technical safety (typecheck/tests, packaging + CLI smoke) is enforced by `.github/workflows/publish.yml` and post-publish tarball/CLI verification is enforced by `scripts/verify-post-publish.ts` as audit-only; this feature neither weakens nor adds new pre-publish technical gates.
- `.github/workflows/publish.yml`, `scripts/publish-beta.ts`, `scripts/verify-publish-config.ts`, `docs/research/`, and `docs/adr/` are unchanged; stable-tier publishing automation is a separate future feature.
