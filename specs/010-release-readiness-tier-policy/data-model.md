# Data Model: Release Readiness Gate Tier Policy

## Entities

### ReleaseTier
- `type ReleaseTier = 'beta' | 'stable'`
- Derived by `deriveReleaseTier(version: string): ReleaseTier | null`:
  - `^\d+\.\d+\.\d+-beta\.\d+$` → `'beta'`
  - `^\d+\.\d+\.\d+$` → `'stable'`
  - anything else → `null` (fail closed; evidence check uses the strictest set, i.e. all 8 rows)

### EvidenceRowPolicy
| Field | Rule |
| --- | --- |
| `id` | canonical identifier from `PRE_PUBLISH_EVIDENCE_ROWS` or `POST_PUBLISH_EVIDENCE_ROWS` |
| `label` | exact guide table label used for canonical matching |
| `tierScope` | `'baseline'` (5 rows) or `'stable-only'` (3 rows) or `'post-publish'` (1 row) |
| `cardinality` | canonical pre-publish row must appear exactly once in `## 6`; 0 in `## 6.1` |
| `requiredAt` | baseline: `beta` + `stable`; stable-only: `stable`; post-publish: audit only (never gating) |
| `requiredStatus` | `PASS` for required rows at the active tier; optional rows keep their truthful status |

### ReleaseApprovalRecord (v1, tightened)
| Field | Constraint |
| --- | --- |
| `approvalVersion` | `1` |
| `approved` | `true` (`approved !== true` fails closed) |
| `approvedBy` | non-empty maintainer identifier |
| `approvedAt` | ISO-8601 timestamp |
| `releaseTier` | must equal derived `ReleaseTier` (`'beta'` or `'stable'`) |
| `checklistSha256` | lowercase 64-char SHA-256 equal to `computeChecklistHash(guide)` |
| `releaseVersion` | equal to root `package.json` version |
| `tag` | equal to `v<releaseVersion>` and matching tier tag pattern |

### ReadinessResult
- Existing fields plus `releaseTier: ReleaseTier | null`, `requiredEvidenceIds: string[]`, `optionalEvidenceIds: string[]`, and `checks.tier: 'pass' | 'fail'`.
- `checklistSha256` and `postPublishAudit` semantics unchanged.

## State Transitions

1. `version` derived → `releaseTier` derived (`null` ⇒ immediate `tier: 'fail'` plus full-row strictness).
2. `guide` parsed → `{ items, evidence, postPublishEvidence }` → hash computed over `{ items, evidence }`.
3. `checkChecklist(guide, releaseTier)` evaluates 6 checklist items, tier-required evidence rows, canonical-row layout integrity, and section separation.
4. `checkApproval(record, hash, version, tag, releaseTier)` evaluates versioned approval binding including `releaseTier` and tier tag.
5. On tag workflow / direct publisher, `GITHUB_REF` and tag commit vs `HEAD` are checked against `refs/tags/v<releaseVersion>` (tier-independent).
6. `pass` is true only when all failures are empty; `postPublishAudit` is reported but never contributes to `pass` or hash.
