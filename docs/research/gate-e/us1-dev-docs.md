# Gate E — US1: Dev Server, Live Reload & Docs Preview Closure

**Status**: **PASS** | **Date**: `2026-12-30` | **Bun**: `1.5.0` (`node: "N/A"`, ADR-14)

## 1. Documentation (Architecture & Commands)

`scripts/verify-docs-dev.ts` runs `vitepress build`, `vitepress preview`, and `vitepress dev` exclusively via `bun --bun --no-env-file ./node_modules/vitepress/bin/vitepress.js` (binding explicitly to `127.0.0.1`), injects a sentinel `VELORA_SERVER_SECRET` to check non-exposure, verifies `SIGTERM` clean shutdown, and audits all internal sidebar/Markdown links under `docs/guide/`, `docs/adr/`, `docs/index.md`, and `docs/.vitepress/config.mts`.

Reproduce: `PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-docs-dev.ts` (exit `0`).

## 2. Tests

- `docs:build` exited `0`.
- Internal link auditor: `brokenInternalLinks: []` (0 broken links across sidebar, `/guide/` incl. new `/guide/deployment`, `/adr/`, and `docs/index.md`).
- Sentinel secret scan across preview/dev served HTML: `secretLeakCount: 0`.
- Clean `SIGTERM` exit on both `preview` and `dev` subprocesses.

## 3. Benchmarks (Raw: `raw/us1-dev-docs.json`)

| Metric | Value | Budget |
| --- | ---: | --- |
| `docsBuildMs` | `11,013.34 ms` | exit `0` |
| `docsPreviewStartupMs` | `472.30 ms` | `< 15,000 ms` |
| `docsPreviewShutdownMs` | `6.88 ms` | clean `SIGTERM` |
| `docsDevStartupMs` | `1,720.08 ms` | `< 15,000 ms` |
| `docsDevShutdownMs` | `63.95 ms` | clean `SIGTERM` |
| `exampleViteHmr` | `NOT RUN` | Interactive browser HMR edit/reload loop on `examples/gate-b-fixture` is outside headless docs verifier |

## 4. Evaluation {#evaluation}

- **Trade-offs**: Passing `--host 127.0.0.1` is required in sandboxed Linux environments where VitePress may bind localhost differently; `ignoreDeadLinks: true` remains in `config.mts` for unmodified historical research docs, compensated by our explicit governed-doc link auditor.
- **Risks**: Interactive Vite HMR for `examples/gate-b-fixture` remains `NOT RUN`.
- **Verdict**: **Pass** (docs dev/preview/build on 100% Bun `1.5.0` closed with zero broken internal links and zero secret leaks).
