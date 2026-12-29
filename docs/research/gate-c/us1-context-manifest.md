# US1 — Scoped Context Manifest

**Spec**: `specs/003-gate-c-ai-dx-slice/spec.md` | **Contract**: `specs/003-gate-c-ai-dx-slice/contracts/context-manifest-v1.schema.json`

## Architecture & Flow

`buildContextManifest` (`packages/core/src/context-manifest.ts`) uses TypeScript `7.1.2` `typescript/ast/scanner` to perform a deterministic, cycle-safe BFS dependency slice from `--scope <path>` (or full project summary when omitted):

1. Rejects path traversal outside `rootDir` and `.env`/secret target files (`status: "invalid"`, `exitCode: 2`, `VELORA_CONTEXT_SCOPE_INVALID`).
2. Excludes `node_modules`, `dist`, `.git`, `.vite`, `coverage`, lockfiles, and `.env*` / `*.pem` / `*.key`.
3. Flags any direct `app/ -> server/` edge inside `boundaryFlags` without reading or embedding secret values.
4. Emits canonically sorted `entries`, `boundaryRules`, `relevantDiagnosticCodes`, and a SHA-256 `digest` (`Bun.CryptoHasher`).

## Repro Steps

```bash
PATH="$HOME/.bun/bin:$PATH" bun test packages/cli/tests/context-manifest.test.ts
PATH="$HOME/.bun/bin:$PATH" bun run examples/gate-c-fixture/bench/us1-context.ts
```

Raw benchmark: `docs/research/gate-c/raw/us1-context.json`.

## Evaluation

**Criteria & measured facts** (`raw/us1-context.json`, Bun `1.5.0`, Linux x64 `6.18.65`, 1 warm-up + 7 runs):
- Scoped (`app/routes/home.tsx`): **2 included files** (vs **12 full scan**), **reduction ratio 0.818182 (~81.8%)**.
- Latency p50 / p95 / p99: scoped `0.444 / 0.7732 / 0.7732 ms` vs full `4.0961 / 5.4065 / 5.4065 ms`.
- Byte-identical digest across repeated runs; cycles handled cleanly; path traversal and `.env` rejected with exit `2`.

**Trade-offs & limits**: Static relative import scanning does not execute app code or follow runtime-computed specifiers.

**Verdict**: **Pass**
