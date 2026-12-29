# Data Model: Gate C — AI-DX Vertical Slice

**Date**: 2026-12-29 | **Feature**: `003-gate-c-ai-dx-slice`

## 1. ContextManifest

Produced by `buildContextManifest(options)` and `doct-velora context [--scope <path>]`.

| Field | Type | Validation / Invariant |
| --- | --- | --- |
| `schemaVersion` | `1` | Fixed literal `1` |
| `command` | `'context'` | Fixed literal |
| `status` | `'pass' \| 'invalid'` | `'pass'` → exit `0`; `'invalid'` → exit `2` |
| `exitCode` | `0 \| 2` | Derived from `status` |
| `scope` | `string \| null` | Normalized project-relative POSIX path, or `null` for full summary |
| `entries` | `readonly ContextManifestEntry[]` | Sorted canonically by `file`, deduplicated |
| `boundaryRules` | `readonly string[]` | Sorted active rules from immutable boundary policy |
| `relevantDiagnosticCodes` | `readonly VeloraErrorCode[]` | Sorted, deduplicated registered codes relevant to included roles/edges |
| `boundaryFlags` | `readonly ContextBoundaryFlag[]` | Any direct/transitive boundary crossings detected within the slice |
| `excludedCount` | `number` | Non-negative integer count of excluded files (`.env`, `node_modules`, `dist`, etc.) |
| `digest` | `string` | Lowercase hex SHA-256 of canonical manifest payload (excludes `durationMs`) |
| `summary` | `{ totalFiles: number; includedFiles: number; reductionRatio: number; durationMs?: number }` | `reductionRatio = totalFiles === 0 ? 0 : 1 - (includedFiles / totalFiles)` |

### ContextManifestEntry

| Field | Type | Notes |
| --- | --- | --- |
| `file` | `string` | Normalized project-relative POSIX path |
| `role` | `'route' \| 'server' \| 'shared' \| 'app' \| 'config' \| 'entry'` | Classified by path convention |
| `reason` | `'target' \| 'dependency' \| 'config' \| 'entry'` | Why this file was included |
| `imports` | `readonly string[]` | Sorted resolved project-relative dependency paths |

### ContextBoundaryFlag

| Field | Type | Notes |
| --- | --- | --- |
| `from` | `string` | Source file (e.g., `app/routes/bad.tsx`) |
| `to` | `string` | Forbidden target file (e.g., `server/db.ts`) |
| `line` | `number` | 1-based line number of import |
| `code` | `'VELORA_BOUNDARY_VIOLATION'` | Always matches catalog entry |

## 2. DiagnosticCatalogEntry

Authoritative record in `DIAGNOSTIC_CATALOG` (`packages/core/src/diagnostics-catalog.ts`).

| Field | Type | Validation / Invariant |
| --- | --- | --- |
| `code` | `VeloraErrorCode` | Unique, starts with `VELORA_` |
| `severity` | `'error' \| 'warning'` | Default severity |
| `category` | `'boundary' \| 'security' \| 'route' \| 'loader' \| 'policy' \| 'config' \| 'cli' \| 'hydration' \| 'build' \| 'test' \| 'seo' \| 'validation' \| 'realtime' \| 'performance' \| 'context'` | Logical grouping |
| `summary` | `string` | Non-empty concise description |
| `cause` | `string` | Non-empty typical root cause |
| `hint` | `string` | Non-empty actionable remediation step |
| `sinceGate` | `'B' \| 'C' \| 'D'` | Gate introducing/owning emission |

## 3. CliEvent (NDJSON)

Each line printed in `--format ndjson` mode is one standalone JSON object conforming to `cli-ndjson-v1.schema.json`.

| Field | Type | Notes |
| --- | --- | --- |
| `schemaVersion` | `1` | Fixed literal `1` |
| `seq` | `number` | Strictly increasing 1-based sequence number |
| `command` | `CliCommand` | `'check' \| 'test' \| 'verify' \| 'context' \| 'diagnostics'` |
| `type` | `'start' \| 'check' \| 'diagnostic' \| 'summary'` | Event kind |
| `phase` | `string` | Step name (e.g., `config`, `registry`, `boundary`, `tests`, `artifacts`) |
| `data` | `Record<string, unknown>` | Structured event payload; no secrets or stack traces |
| `exitCode` | `0 \| 1 \| 2` (required on `type: 'summary'`) | Must match process exit code |

## 4. AblationManifest & AblationScoreRecord

Used by `examples/gate-c-fixture/harness/ablation-manifest.json` and `ablation-scorer.ts`.

- **AblationArm**: `{ id: 'A1' | 'A2' | 'A3' | 'A4'; label: string; features: { specKit: boolean; contextManifest: boolean; structuredJson: boolean; veloraCli: boolean } }`
- **AblationTask**: `{ id: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6'; title: string; whitelist: readonly string[]; acceptanceSuite: string; promptTemplate: string; liveStatus: 'NOT RUN' | 'COMPLETED' }`
- **AblationTraceInput**: `{ arm: ArmId; task: TaskId; repetition: number; passed: boolean; firstPass: boolean; timeToGreenMs: number; inputTokens: number; outputTokens: number; toolCalls: { verify: number; edit: number; read: number }; changedFiles: readonly string[]; touchedProtectedFiles: readonly string[] }`
- **AblationAggregateStats**: `{ count: number; p50: number; p95: number; mean: number; stddev: number; cvPercent: number }`
- **AblationCellSummary**: `{ arm: ArmId; task: TaskId; status: 'NOT RUN' | 'COMPLETED' | 'INCONCLUSIVE'; successRate: number; firstPassRate: number; unrelatedEdits: number; tampered: boolean; timeToGreen: AblationAggregateStats; tokensTotal: AblationAggregateStats }`
