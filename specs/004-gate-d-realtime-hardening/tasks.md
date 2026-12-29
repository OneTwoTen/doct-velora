# Tasks: Gate D — Realtime & Production Hardening

- [x] T001 Write `specs/004-gate-d-realtime-hardening/spec.md`, `plan.md`, and `tasks.md`
- [x] T002 Implement `packages/transport-elysia/src/realtime.ts` (`RealtimeRegistry`, `defineWsChannel`, `registerWsChannel`, `defineSseChannel`, `registerSseChannel`, `sendWithBackpressure`, `attachSignalShutdown`)
- [x] T003 Integrate `RealtimeRegistry` and `shutdown({ timeoutMs })` into `packages/transport-elysia/src/app.ts` and export from `packages/transport-elysia/src/index.ts`
- [x] T004 Add `T9` & `T10` tests in `packages/transport-elysia/tests/realtime-ws.test.ts`
- [x] T005 Add SSE auth & exact-once abort tests in `packages/transport-elysia/tests/realtime-sse.test.ts`
- [x] T006 Add `T11` graceful shutdown drain tests in `packages/transport-elysia/tests/realtime-shutdown.test.ts`
- [x] T007 Implement & run `examples/gate-d-fixture/bench/r7-ws.ts`, `r8-sse.ts`, `r9-mixed-load.ts` on Bun `1.5.0`; save raw JSON to `docs/research/gate-d/raw/`
- [x] T008 Write 4-pillar docs (`docs/research/gate-d/us1-*.md` … `us5-*.md` and `evidence.md`) with ADR-07 evaluation
- [x] T009 Run full monorepo `typecheck` and `bun test` (0 skips) and update `AGENTS.md`
