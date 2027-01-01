# Tasks: Review Hardening

- [x] T001 Boundary guard: token-based fail-closed env-object access detection (bare/destructured/aliased/optional/indexed), correct env names, no comment/string false positives
- [x] T002 Boundary guard: prune output dirs only at root/outside protected source bases; scan `app/routes/build/...`; lazy DFS parses in-root imports through skipped output dirs; CRLF/CR line starts; POSIX fixture filter
- [x] T003 Update `specs/011-build-scan-performance/{spec,plan,tasks}.md` for refined discovery/lazy-parse policy
- [x] T004 Boundary tests: env forms, source-zone output pruning, `app/routes/build` detection, lazy transitive through `build/generated`
- [x] T005 Core hardening: diagnostic redaction for Authorization/Bearer/space-separated credentials; context `excludedCount` + CR line starts; POSIX route-registry paths; tests
- [x] T006 CLI `context --config`: use configured `rootDir`; regression test with project outside cwd
- [x] T007 Release planner: always query GitHub Release for beta; resume partial/invalid-approval/missing-release; fail closed stale tag; tests
- [x] T008 Renderer/SSR/router/soft-nav hardening: `serializePayload` null, shell-cache key, envelope validation, escaped soft-nav JSON; tests
- [x] T009 Add MIT LICENSE + package READMEs + `license` field; extend `verify-pack-dryrun` audit; packaging tests (temp audit output)
- [x] T010 Sync README, AGENTS, quickstart, architecture, releasing §8/status, sample-app README, CHANGELOG; preserve checklist hash
- [x] T011 Write specs/012 spec/plan/tasks/verification; run typecheck/lint/test/docs/release gates on Bun 1.5.0 and restore test-touched fixtures
