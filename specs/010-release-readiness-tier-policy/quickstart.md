# Quickstart: Validate the Tier Policy

> The focused release checks and the Bun typecheck were run successfully as recorded in [verification.md](./verification.md). The full repository test suite remains unrun.

## Prerequisites
- Bun `1.5.0` (pinned ADR-12 / ADR-14), repository checkout with root `package.json` and `docs/guide/`.
- No real `NPM_TOKEN`, no registry or remote GitHub mutations.

## Local validation scenarios

1. **Current beta repository (expected fail closed, truthful statuses preserved)**:
   ```bash
   bun run scripts/verify-release-readiness.ts
   ```
   Expected: exit `1`, `releaseTier: "beta"`, 2 unchecked checklist items, 2 non-`PASS` baseline evidence rows, 3 stable-only rows non-`PASS` but not gate failures, `approved: false`, `checklistSha256: affe010cc0cdde6cc3b744d49419dcba37d5bfcf15b05237d6467be694a6d117`, `postPublishAudit: []`.

2. **Tier boundary and anti-bypass test suite**:
   ```bash
   bun test packages/cli/tests/release-readiness.test.ts
   ```
   Expected: exit `0`; covers beta optional stable-only rows, stable requiring all three, invalid/missing tier fail-closed, moved/duplicated canonical rows, approval binding, tag consistency, post-publish audit isolation.

3. **Existing static guardrails and publisher/dry-run compatibility**:
   ```bash
   bun run scripts/verify-publish-config.ts
   bun test packages/cli/tests/publish-config.test.ts packages/cli/tests/publish-beta.test.ts packages/cli/tests/post-publish-verification.test.ts
   ```
   Expected: exit `0`; proves beta workflow, publisher gate ordering and post-publish audit remain compatible.

4. **Full repository checks (optional broader regression)**:
   ```bash
   bun run typecheck
   bun run test
   ```
   `bun run typecheck` invokes Bun's built-in checker for all nine project tsconfigs through the root `package.json` script; no standalone `tsc` binary or additional dependency is needed.

See [contracts/readiness-tier-policy.md](./contracts/readiness-tier-policy.md) and [verification.md](./verification.md) for the exact policy matrix and run status.
