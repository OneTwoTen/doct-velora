# Gate E — US3: Release Packaging & Distribution Dry-Run Readiness

**Status**: **PASS** | **Date**: `2026-12-30` | **Bun**: `1.5.0` (`node: "N/A"`, ADR-14)

## 1. Documentation

- Added explicit `"files": ["src", "README.md", "LICENSE"]` allowlists to all 4 workspace packages while keeping **`"private": true`** everywhere (strict no-publish guardrail per `AGENTS.md` and `ADR-10`).
- **Real defect discovered & fixed during dry-run**: `@doct-velora/core/package.json` previously omitted `"typescript": "7.1.2"` from `dependencies`, causing `Cannot find module 'typescript/ast'` in an isolated external consumer install. Adding `"typescript": "7.1.2"` (Apache-2.0, already pinned in root `bun.lock`) resolved the defect cleanly.
- Reproduce: `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-pack-dryrun.ts` (exit `0`, zero network publish).

## 2. Tests

- Packed all 4 `@doct-velora/*` packages via `bun pm pack` into an isolated temp directory.
- Verified `rootPrivate: true`, `allPrivate: true`, `forbiddenMatches: []`, `sbomIncompatibleLicenses: []`, `publishAttempted: false`.
- Installed local tarballs into a fresh temp consumer directory outside the monorepo:
  - `consumerImportExit: 0` (`loadConfig`, `createApp`, `createReactRenderer` resolved cleanly).
  - `consumerCliExit: 0` (`doct-velora diagnostics --json` returned `schemaVersion: 1` with `17` entries).

## 3. Benchmarks (Raw: `raw/us3-packaging.json`)

| Package | Version | `private` | Tarball Size | Forbidden Files | License Check |
| --- | --- | --- | ---: | ---: | --- |
| `@doct-velora/core` | `0.1.0` | `true` | `17,825 B` | `0` | `pass` |
| `@doct-velora/renderer-react` | `0.1.0` | `true` | `5,413 B` | `0` | `pass` |
| `@doct-velora/transport-elysia` | `0.1.0` | `true` | `8,467 B` | `0` | `pass` |
| `@doct-velora/cli` | `0.1.0` | `true` | `6,410 B` | `0` | `pass` |

- `packInstallMs`: `865.76 ms` | `consumerSmokeMs`: `296.74 ms` | `totalMs`: `1,237.14 ms`.

## 4. Evaluation {#evaluation}

- **Trade-offs**: Source-only `.ts`/`.tsx` exports work cleanly for Bun-first alpha consumers without a separate `dist/` compile step. Prior to any future public npm publish (only after explicit user request), maintainers should still complete ADR-10 admin steps (npm scope claim, trademark check, and decide whether to emit compiled JS + `.d.ts` for broader tooling).
- **Verdict**: **Pass** (caught and fixed a real standalone dependency bug; all 4 tarballs clean, tiny, MIT-compatible, and strictly private).
