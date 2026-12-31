# Tasks: Gate H — Runtime Hardening & Review Fixes

## Phase 1: Spec & Planning (DONE)

- [X] T001 Write `specs/008-gate-h-runtime-hardening/spec.md` for V01–V08 + onboarding
- [X] T002 Write `specs/008-gate-h-runtime-hardening/plan.md` with design decisions
- [X] T003 Write `specs/008-gate-h-runtime-hardening/tasks.md` with dependency order

## Phase 2: V01 — Shared Policy Evaluator (P1)

- [X] T004 [P] Add `evaluatePolicy` to `packages/core/src/policy.ts` and export from `packages/core/src/index.ts`; add unit test `packages/core/tests/policy.test.ts` (null denies, hook authoritative for authenticated & custom, no-hook defaults)
- [X] T005 Use `evaluatePolicy` in `packages/renderer-react/src/ssr.tsx` (`prepareSsr`)
- [X] T006 Use `evaluatePolicy` in `packages/transport-elysia/src/realtime.ts` (WS `open`, SSE pre-stream)
- [X] T007 Add focused policy parity tests in `packages/renderer-react/tests/ssr.test.ts`, `packages/transport-elysia/tests/realtime-ws.test.ts`, `packages/transport-elysia/tests/realtime-sse.test.ts`, and `packages/transport-elysia/tests/soft-nav.test.ts`

## Phase 3: V02 — Query Endpoint Parent Dispatch (P1)

- [X] T008 Implement parent dispatch + recursion guard in `packages/transport-elysia/src/plugin.ts` using Elysia's `getParent()`
- [X] T009 Add principal parity, target guard, and recursion regression tests in `packages/transport-elysia/tests/soft-nav.test.ts`

## Phase 4: V03 — Loader Signal Abort (P1)

- [X] T010 Wire `AbortController.signal` to async loader in `packages/renderer-react/src/ssr.tsx` with timeout/disconnect abort and cleanup
- [X] T011 Add `ctx.signal` actual-abort regression tests in `packages/renderer-react/tests/ssr.test.ts` and `packages/transport-elysia/tests/soft-nav.test.ts`

## Phase 5: V04 — SSE Bare CR (P2)

- [X] T012 [P] Normalize bare CR in `formatSseEvent` (`packages/transport-elysia/src/realtime.ts`) and add regression test in `packages/transport-elysia/tests/realtime-sse.test.ts`

## Phase 6: V05 — Sync Registry Factory Diagnostic (P2)

- [X] T013 [P] Emit diagnostic for skipped `RouteModuleFactory` in `packages/core/src/route-registry.ts` and add test in `packages/core/tests/registry.test.ts`

## Phase 7: Verification (In Scope)

- [X] T014 Run focused `bun test packages/core/tests packages/transport-elysia/tests packages/renderer-react/tests` and `bun run typecheck`; report exact commands and results

## Phase 8: Contracts, CI and onboarding

- [X] T015 [V06] Extend `specs/003-gate-c-ai-dx-slice/contracts/cli-ndjson-v1.schema.json` and validate CLI events.
- [X] T016 [V07] Compile all schemas and test CLI stdout in `packages/cli/tests/cli-schema-validation.test.ts`.
- [X] T017 [V08] Extend `.github/workflows/ci.yml` and verify scaffold and router scripts locally.
- [X] T018 Document installation in `README.md`, update architecture and release guides, and record [local evidence](verification.md).

T015 precedes T016. T017 requires the schema tests. T018 records results for T004–T017.
