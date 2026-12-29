# US4 — Static Server/Client Boundary Guardrail & Secret Isolation

**Spec**: `specs/002-gate-b-minimal-framework/spec.md` | **Contract**: `contracts/boundary-guard.md` | **Data Model**: `data-model.md` §5–§6

## Architecture & Flow

`@doct-velora/core` exports `scanBoundary(options): Promise<BoundaryScanResult>` implementing the immutable direction policy (`app/ ↛ server/` forbidden direct and transitive; `server/ → app/` allowed for contracts/serializable payloads; `app/ → shared/` allowed unless it reaches `server/`).

1. **Static scanner**: Uses TypeScript `7.1.2` `typescript/ast` (`SyntaxKind`) and `typescript/ast/scanner` (`createScanner`) token streams — **never executes app code** and never uses the legacy `import * as ts from 'typescript'` compiler API. Resolves relative imports, `@doct-velora/*` / configured tsconfig aliases, barrel `export ... from`, transitive chains through `shared/`, static `import('...')`, and **fail-closed computed `import(variable)`**.
2. **Attribution**: Every violation attributes `file`/`line`/`column` to the originating `app/` import, with an ordered `importChain` to the forbidden `server/` target and actionable `hint`. `VELORA_BOUNDARY_VIOLATION` is always `severity: "error"` (exit `1`).
3. **3-layer secret scanner** (shared rules across `check` and `build`):
   - `ast`: `app/` source references to server-only env prefixes (`VELORA_`, `SERVER_`, `DATABASE_`), `secretEnvNames`, and `secretValues`.
   - `bundle`: post-build client artifacts scanned for `secretValues`, server-only env markers, `server/services/` markers, and stack frames.
   - `ssr-html`: captured/live HTML and inline bootstrap payloads.
   Secret **values are never echoed** in `message`, `hint`, or `envName` (no secondary leak through reports).
4. **Integration**: `examples/gate-b-fixture/vite.config.ts` runs `assertCleanBoundary('pre')` before build and `closeBundle` → `assertCleanBoundary('post')` on client artifacts, aborting with exit `1` on any violation; `doct-velora check --json` and `verify --json` call the same scanner.

## Configuration & Known Limits

- `boundary.forbidden` (`['app/ -> server/']`) and `boundary.allowed` (`['server/ -> app/']`) are immutable policy constants; `loadConfig` rejects attempts to weaken them with `VELORA_CONFIG_INVALID` (exit `2`).
- Fully computed dynamic specifiers (`import(variable)`) cannot be resolved statically and are rejected fail-closed with `VELORA_BOUNDARY_VIOLATION`.
- Plain-text artifact scanning cannot prove absence of secrets derived at runtime; the AST layer in `app/` is the primary control (defense in depth).
- Gate B is single-process local-only; multi-process boundary propagation is deferred (ADR-07/ADR-08).

## Repro Steps

```bash
bun test packages/core/tests/boundary.test.ts examples/gate-b-fixture/tests/boundary.test.ts
cd examples/gate-b-fixture && bun run build:vite
cd examples/gate-b-fixture && bun run bench:us4-boundary
```

Raw benchmark: `docs/research/gate-b/raw/us4-boundary.json`.

## Evaluation

**Trade-offs**: Token-level TypeScript 7 AST scanning plus transitive DFS costs ~0.64 ms on 6 fixture files versus ~0.09 ms for a regex baseline, but closes the transitive `app/ → shared/ → server/` gap that regex misses, resolves aliases/barrels/static dynamic imports, and attributes `file`/`line` to the originating `app/` import. All scanning runs at check/build time (Constitution Principle V), zero per-request cost.

**Criteria & budget check** (evidence: `docs/research/gate-b/raw/us4-boundary.json`, command `cd examples/gate-b-fixture && bun run bench:us4-boundary`, Bun `1.5.0`, `node: "N/A (100% Bun per ADR-13)"`, TypeScript `7.1.2`, Darwin `27.2.0` arm64, 2 warm-up + 7 runs):

| Metric | Regex baseline | Velora AST scan | Delta |
| --- | --- | --- | --- |
| p50 | 0.0735 ms | 0.4350 ms | +492.1% |
| p95 | 0.0776 ms | 0.6704 ms | +764.1% |
| p99 | 0.0776 ms | 0.6704 ms | +764.1% |

0 secret leaks on clean `check`/`build`, exit `1` on all direct/transitive/computed violations, 0 secret values echoed in diagnostics, 0 skipped tests (9/9 boundary tests green). The `<= 5%` hot-path overhead budget does not apply to check/build scans; the added absolute cost (<1 ms on 6 files) is an intentional compile-time-first trade-off, though scanner latency scales with source tree size and should be tracked for larger apps.

**Risks / bottlenecks**: Scanner latency grows with file count; string-literal env detection has a text-level fallback for AST shape variance. Runtime-derived secrets remain out of scope of static analysis (documented limit).

**Verdict**: **Pass** — direct + transitive boundary detection, fail-closed computed imports, 3-layer secret isolation, and check/build integration verified with exact diagnostics and 0 leaks.
