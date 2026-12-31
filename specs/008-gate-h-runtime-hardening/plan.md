# Implementation Plan: Gate H — Runtime Hardening & Review Fixes

**Feature**: `specs/008-gate-h-runtime-hardening/spec.md`
**Constitution Check**: v1.1.1 — Principles I–VIII satisfied (no amendment; no new runtime,
router, bundler, or custom UI; security/test integrity preserved; 100% Bun).

## Technical Context

- Bun `1.5.0`, Elysia `1.4.34` (`getParent()` runtime hook set by `_use`), React `19.3.1`.
- Scope includes all four packages, CI and guides.
- Verification follows [the checklist](verification.md).

## Design Decisions

1. **V01**: Add `packages/core/src/policy.ts` exporting `PolicyHook`,
   `evaluatePolicy({ principal, policy, request, policyHook })`. `public` → allow;
   `principal === null` → `401`; hook present → hook result (`403` on false/throw);
   no hook → `authenticated` allows, named policies check roles for SSR/JSON and deny for realtime.
   Consume it from `prepareSsr` (SSR + soft-nav), `registerWsChannel`, and
   `registerSseChannel`. Keeps one decision point without changing public signatures.
2. **V02**: `/__velora/data` resolves Elysia's runtime `getParent()` from the plugin
   instance (typed via structural `unknown` cast, guarded by `typeof`), dispatches the
   rewritten `Request` to `parent.handle(delegated)` (full parent middleware), else
   falls back to `plugin.handle(delegated)`. An internal dispatch header plus decoded
   target-path check prevents recursion. `isUnsafeDataPath` stays in force.
3. **V03**: In `prepareSsr`, create `AbortController` before invoking an async loader,
   pass `controller.signal` to `route.loader`, wire `request.signal` abort →
   `controller.abort(reason)`, and abort `controller` with `'velora-loader-timeout'` on
   timer expiry. `clearTimeout` + `removeEventListener` in `finally`; `408` on both
   timeout and disconnect. Sync loaders allocate a controller but no timer.
4. **V04**: `formatSseEvent` splits `data` on `/\r\n|\r|\n/` and strips `[\r\n]` from
   `id`/`event`.
5. **V05**: `createRouteRegistry` pushes a deterministic `VELORA_ROUTE_INVALID`
   diagnostic for each skipped function factory with hint `createRouteRegistryAsync`.
6. **V06–V08**: Add `init` to the v1 command enum. Use [Ajv 8.20.0](https://www.npmjs.com/package/ajv/v/8.20.0) (MIT, development only) to compile all four schemas and validate actual CLI output. Run the same test in CI, then run the scaffold, router budget and browser scripts. Use Playwright's ControlOrMeta modifier on macOS and Linux.
7. **V02 routing constraint**: Limit dispatch to GET targets matched by the Velora plugin first. Track the delegated request by identity to dispatch through the outermost mounted app once. Recheck this internal Elysia integration on upgrades.

## Constitution & Completeness Check (post-design)

- Principle I/II/V: single policy evaluator and parent dispatch reuse upstream Elysia;
  lifecycle cleanup kept deterministic.
- Principle VI: null-deny and recursion/path guards explicitly tested; no test skips.
- Principle VII/VIII: spec → plan → tasks → implement; completeness matrix in `spec.md`.
