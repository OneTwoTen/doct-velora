# Verification & Evaluation: Release Readiness Gate Tier Policy

**Scope**: `scripts/verify-release-readiness.ts`, `packages/cli/tests/release-readiness.test.ts`, `docs/guide/releasing.md`, `docs/guide/release-approval.json`, and Spec Kit artifacts in `specs/010-release-readiness-tier-policy/`.

> **Run status**: Focused release-gate tests, static publish configuration checks, and all nine project typechecks were run locally using Bun 1.5.0. No publish or remote command was run.

## Commands run

| Command | Result |
| --- | --- |
| `bun test packages/cli/tests/release-readiness.test.ts packages/cli/tests/publish-config.test.ts packages/cli/tests/publish-beta.test.ts packages/cli/tests/post-publish-verification.test.ts` | Exit `0`; 40 tests passed, 0 failed. Covers beta optional stable-only rows, stable requiring all three, invalid/missing tier fail-closed, moved/duplicated canonical rows, approval binding, tag consistency, publisher guardrails and post-publish audit isolation. |
| `bun run typecheck` | Exit `0`; the script uses Bun's built-in `bun check -p` for all 9 tsconfigs; all 9 completed with no type errors. |
| `bun run scripts/verify-publish-config.ts` | Exit `0`; static guardrails intact, beta workflow/publisher compatibility, offline dry-run exit `0`. |
| `bun run scripts/verify-release-readiness.ts` | Exit `1` as expected on current `0.0.1-beta.4`: 5 baseline rows required, 3 stable-only rows optional, 2 unchecked checklist items, 2 non-`PASS` baseline rows, approval remains false; stable-only statuses do not appear as failures; `checklistSha256: 6d634302b0608702f7ddbca380d2f682b66922097a1fd3fd5f8f8c81bfd28cc5` matches `docs/guide/release-approval.json`. |
| `git diff --check` | Exit `0`. |

`bun run test` (full suite): **PASS** (exit `0`; `196` pass / `0` fail, `1901` `expect()` calls across `27` files) on the `0.0.1-beta.4` alignment; baseline before the bump was `196` pass / `0` fail / `1900` `expect()` calls. `bun install --frozen-lockfile --no-env-file` reported `184` installs / `274` packages with no changes; `bun install --offline --no-env-file` updated only workspace version/pin entries in `bun.lock`, and no dependency was added. No npm/GitHub publish, tag, or external-service check was attempted.

Exact versions (from repository pins, not a measured claim): Bun `1.5.0` (ADR-12 / ADR-14), Vite `8.x`, Elysia `1.4.x`, React `19.x`. Hardware/OS: `NOT RUN` (no measurement performed).

## Per-Feature Completeness (ADR-11 / Constitution Principle VIII)

| Feature Item | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Beta tier policy | `docs/guide/releasing.md` §5.1, §6; `docs/guide/release-approval.json`; `specs/010-release-readiness-tier-policy/{spec,plan,research,data-model,contracts/readiness-tier-policy.md,quickstart.md}` | Focused suite passed (beta baseline pass + truthful stable-only non-`PASS`, all baseline non-`PASS` variants, checklist blockers) | `N/A` — fail-closed release policy, no runtime hot path | `Pass` for implemented behavior and Bun typecheck |
| US2 Stable tier policy | `docs/guide/releasing.md` §5.1; `contracts/readiness-tier-policy.md` | Focused suite passed (stable all-`PASS`, each stable-only row non-`PASS`, tier tag binding, invalid/missing tier) | `N/A` (same reason) | `Pass` for implemented behavior and Bun typecheck |
| US3 Anti-bypass & post-publish compatibility | `docs/guide/releasing.md` §5.1, §6, §6.1; `docs/guide/post-publish-verification.md` (read-only) | Focused suite passed (relocation/duplication across §6/§6.1, unexpected rows, post-publish audit isolation) | `N/A` (same reason) | `Pass` for implemented behavior and Bun typecheck |

## Design Review Findings (static inspection only)

- Release tier is derived solely from root `package.json` version and cross-bound to `releaseTier` in `docs/guide/release-approval.json`; no ambient flag can downgrade a stable release.
- `checklistSha256` computation (`JSON.stringify({ items, evidence })`) and `checkReadinessScript` required tokens in `scripts/verify-publish-config.ts` are unchanged.
- Version references in the §1–2 gating checklist items were updated for `0.0.1-beta.4` and the approval binding was recomputed (`checklistSha256: 6d634302b060...`, `releaseVersion: 0.0.1-beta.4`, `tag: v0.0.1-beta.4`, `approved: false`); no §6 evidence table row, checkbox status, or stable-only evidence status was changed, so stable-only rows stay truthfully `NOT RUN` / `INCONCLUSIVE`, and `npm-scope-claim` / `trademark-review` stay unchecked.
- Post-publish audit remains excluded from `pass` and `checklistSha256`; `.github/workflows/publish.yml`, `scripts/publish-beta.ts`, `scripts/verify-publish-config.ts`, `docs/research/` and `docs/adr/` are untouched.
- Risks/bottlenecks: (1) stable-tier publishing automation is not yet present (existing workflow is beta-only); (2) approval schema v1 now requires `releaseTier`, so any external tool constructing approval JSON must include it; (3) current beta remains blocked by the two admin checklist items, remote CI evidence, npm-beta Environment verification and maintainer approval.
