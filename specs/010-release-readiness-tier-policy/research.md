# Research: Release Readiness Gate Tier Policy

## Decision 1: Tier source of truth
- **Decision**: derive tier from root `package.json` version (`X.Y.Z-beta.N` → `beta`, `X.Y.Z` → `stable`), and require an identical `releaseTier` in `docs/guide/release-approval.json`; any other version or missing/mismatched `releaseTier` fails closed.
- **Rationale**: root version is already the sole authority for `deriveExpectedVersion` and tag naming; adding a second explicit approval binding prevents a stale or downgraded approval from reducing requirements, without introducing ambient environment variables or CLI flags that could be set accidentally in CI.
- **Alternatives considered**: (a) infer tier from `GITHUB_REF` only — rejected because the gate must be openable *before* tag push; (b) CLI `--tier` override — rejected because an operator or workflow could downgrade stable to beta; (c) `approval.releaseTier` alone — rejected because approval could label a stable version as beta and weaken checks.

## Decision 2: Evidence classification
- **Decision**: keep all 8 canonical pre-publish evidence rows in `## 6` with existing labels and statuses; baseline 5 rows required `PASS` at both tiers; `external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation` required `PASS` only at stable tier and optional at beta tier.
- **Rationale**: preserves truthful `NOT RUN` / `INCONCLUSIVE` statuses and avoids deleting/reordering canonical rows or invalidating the existing checklist hash.
- **Alternatives considered**: (a) move stable-only rows to a separate section — rejected because it changes the canonical hash and breaks `checkPostPublishAudit` section assumptions; (b) mark unrun rows `PASS` for beta — rejected as evidence fabrication (Constitution IV/VI).

## Decision 3: Hash and anti-bypass scope
- **Decision**: keep `computeChecklistHash` as SHA-256 over `JSON.stringify({ items, evidence })` (all parsed checklist items + all 8 canonical pre-publish evidence rows including stable-only statuses; `## 6.1` excluded). In `checkChecklist`, enforce canonical-row integrity across both sections: no canonical pre-publish row may appear in `## 6.1`, and no canonical pre-publish row may be duplicated in `## 6`.
- **Rationale**: status edits on stable-only rows still invalidate approval (preventing silent evidence rewriting for a future stable release), post-publish audit remains non-gating as before, and moving/duplicating any canonical row can no longer bypass stable `PASS` requirements.
- **Alternatives considered**: hash only tier-required rows — rejected because optional-row status tampering would not invalidate approval and could seed a false stable checklist.

## Decision 4: Approval schema evolution
- **Decision**: keep `APPROVAL_VERSION = 1` and add required `releaseTier`; enforce tier-appropriate tag pattern (`^v\d+\.\d+\.\d+-beta\.\d+$` for beta, `^v\d+\.\d+\.\d+$` for stable) while keeping `approved !== true` fail-closed check and default `approved: false`.
- **Rationale**: no approved record exists yet, so tightening v1 breaks no live approval and avoids changing the static guardrails in `scripts/verify-publish-config.ts` / `publish-config.test.ts`.
- **Alternatives considered**: bump to `approvalVersion: 2` — rejected as unnecessary churn outside the requested scope; keeping beta-only regex for stable — rejected because stable tags would never match.
