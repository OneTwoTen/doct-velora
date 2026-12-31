# Tasks: Gate G — Minimal Client/UI Router (Opt-in)

**Spec**: [`spec.md`](spec.md) | **Plan**: [`plan.md`](plan.md) | **ADR**: [`ADR-15.md`](../../docs/adr/ADR-15.md)

**Exit review** — Adjust. ADR-15 remains provisional pending RTR-B03. See [Gate G evidence](../../docs/research/gate-g/evidence.md).

## Phase 0–1: Governance & Design
- [x] **T001** Write `docs/adr/ADR-15.md` and register in `docs/adr/README.md` + roadmap note.
- [x] **T002** Write `specs/007-gate-g-client-router/spec.md` with full `RTR-*` test matrix.
- [x] **T003** Write `specs/007-gate-g-client-router/plan.md` and `tasks.md`.

## Phase 2: Core Contract & Server Integration
- [x] **T004** Add duplicate/invalid route param validation (`VELORA_ROUTE_INVALID`) and `buildClientRouteManifest()` in `packages/core/src/route-registry.ts` + export from `packages/core/src/index.ts`.
- [x] **T005** Forward optional `params` in `PrepareSsrContext` (`packages/renderer-react/src/ssr.tsx`) and add `Vary: x-velora-data, Accept` header helper.
- [x] **T006** Add soft-nav JSON negotiation (`x-velora-data: 1`), `Vary` header, `/__velora/data` endpoint (with traversal + method guards), and `ctx.params` forwarding in `packages/transport-elysia/src/plugin.ts`.

## Phase 3: Client Router Runtime (Opt-in Subpath)
- [x] **T007** Implement `packages/renderer-react/src/router-core.ts` (matcher, priority sort, URL normalizer/decoder, redirect sanitizer, `shouldInterceptLinkClick`, `RouterController` with `AbortController`, `latestNavId`, scroll restoration, `#hash`, SEO sync, parallel `fetchData` + `loadChunk`, stale-chunk fallback).
- [x] **T008** Implement `packages/renderer-react/src/router.tsx` (`RouterProvider`, `<Link>`, `useRouter`, `useParams`) and add `"./router"` export to `packages/renderer-react/package.json`.

## Phase 4: Verification Tests
- [x] **T009** Add unit tests `packages/renderer-react/tests/router.test.ts` covering `RTR-U01..U11`, `RTR-L01..L11`, `RTR-N01..N08`, `RTR-S01..S03`.
- [x] **T010** Add integration tests `packages/transport-elysia/tests/soft-nav.test.ts` covering `RTR-I01..I10`, `RTR-S04..S05`.
- [x] **T011** Add `scripts/verify-client-router.ts` (`RTR-B01..B04`) and `scripts/verify-client-router-e2e.ts` (**12/12 pass**, `0` `pageErrors` on Playwright Chromium `v1260`).

## Phase 5: Benchmarks, Evidence & Docs Sync
- [x] **T012** Run `bun run typecheck`, `bun run test` (**113/113 pass**), `scripts/verify-client-router.ts`, and `scripts/verify-client-router-e2e.ts`; save raw JSON to `docs/research/gate-g/raw/`.
- [x] **T013** Write `docs/research/gate-g/evidence.md` (4-pillar ADR-11 report) and sync `CHANGELOG.md`.
