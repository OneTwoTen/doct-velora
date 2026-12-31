# Contract: Release Readiness Tier Policy

## Inputs
- Root `package.json` `version` via `deriveExpectedVersion(root)`.
- `docs/guide/releasing.md` parsed by `parseChecklist` (`## 1.`, `## 2.`, `## 6.`, `## 6.1`).
- `docs/guide/release-approval.json` v1 record with explicit `releaseTier`.
- Optional `tagRef` / `requireTagRef` / `resolveGitCommit` (tag workflow, direct publisher).

## Tier & Evidence Matrix

| Evidence id | beta | stable |
| --- | --- | --- |
| `example-vite-hmr-bun150` | `PASS` required | `PASS` required |
| `pack-dryrun-consumer` | `PASS` required | `PASS` required |
| `beta-publish-config` | `PASS` required | `PASS` required |
| `publish-yml-remote-ci` | `PASS` required | `PASS` required |
| `npm-beta-environment` | `PASS` required | `PASS` required |
| `external-managed-proxy-sse` | optional (truthful status preserved) | `PASS` required |
| `orchestrator-oom-soak` | optional (truthful status preserved) | `PASS` required |
| `gate-c-live-ablation` | optional (truthful status preserved) | `PASS` required |
| `real-npm-publish` (`## 6.1`) | audit only | audit only |

All 6 canonical checklist items (including `npm-scope-claim` and `trademark-review`) are `[x]`-required at both tiers.

## Failure Rules (all fail closed → exit `1`)
- Unsupported root version or missing/mismatched approval `releaseTier` or wrong tier tag.
- Any missing, duplicated, unchecked or non-`PASS` tier-required evidence/checklist item.
- Any canonical pre-publish evidence row duplicated in `## 6` or moved into `## 6.1`, any unexpected row in `## 6`, any post-publish row in `## 6`, any post-approval checkbox in `## 1–2`.
- `checklistSha256` mismatch, `approved !== true`, missing maintainer/timestamp, `approvalVersion !== 1`.
- On tag push / direct publisher: `tagRef !== refs/tags/v<root-version>` or tag commit `!= HEAD`.

## Output
Deterministic JSON on stdout with `releaseTier`, `releaseVersion`, `expectedTag`, `requiredEvidenceIds`, `optionalEvidenceIds`, `checklistSha256`, `tagRef`, `checks` (including `tier`), `postPublishAudit`, `failures`, `pass`. Exit `0` iff `pass === true`, else `1`.
