# Implementation Plan: Review Hardening

**Spec**: `specs/012-review-hardening/spec.md`

## Technical Approach

1. **Boundary guard (`packages/core/src/boundary-guard.ts`)**
   - Replace raw line regex env detection with token-stream detection using the existing
     TypeScript scanner: recognize `process(.|?.)env`, `Bun(.|?.)env`,
     `import.meta(.|?.)env`, and bracket forms; record the accessed name when statically
     visible, otherwise `envName: null`; ignore comments/strings. Unnamed/aliased accesses are
     fail-closed; named accesses keep the existing server-only name policy
     (`forbidInClient` / `secretEnvNames` / `serverOnlyEnvPrefixes`) so client-exposed
     `VITE_*` and `NODE_ENV` reads stay allowed. Emit `VELORA_SECRET_LEAK` for violations in `app/`.
   - Replace `ALWAYS_SKIP_DIR_NAMES` with `DEPENDENCY_DIR_NAMES` (`node_modules`, `.git` at
     any depth) and `OUTPUT_DIR_NAMES` pruned only at root or outside `protectedSourceBases`
     (`appDir`, `serverDir`, `sharedDir`, route-glob bases). Output-named dirs inside source
     zones (e.g. `app/routes/build/`) are scanned.
   - Lazy DFS parses any in-root imported source except dependency/VCS trees.
   - Handle CRLF/CR/LF in line starts; normalize default fixture filtering with `toPosix`.
   - Update `specs/011-build-scan-performance/{spec,plan,tasks}.md` to match.

2. **Core hardening**
   - `errors.ts`: redact `Authorization: Bearer/Basic`, `Bearer`, and long space-separated
     secret/token/password/api-key values; keep ordinary short prose intact.
   - `context-manifest.ts`: `excludedCount` counts files inside excluded directories
     recursively plus excluded secret/lock files; CRLF/CR-safe line starts.
   - `route-registry.ts`: POSIX-normalize diagnostic `file` paths for sync/async registries.

3. **CLI/release**
   - `commands/context.ts`: use `loaded.config.rootDir` when config is valid.
   - `release-version.ts` / `prepare-release.ts`: query GitHub Release for every beta;
     resume on retry, approved-incomplete, partially-published, or fully-published-with-missing-release;
     fail closed when fully published + missing release + tag not at HEAD; keep bump for
     unapproved never-published betas. Add planner and collector tests.

4. **Renderer/router/soft-nav**
   - `csr-shell.tsx`: `JSON.stringify(data) ?? 'null'`.
   - `ssr.tsx`: shell cache records `config` + `manifestPath` and only hits on equality.
   - `router-core.ts`: runtime-validate soft-nav 200 envelope before use; on mismatch call
     `hardNavigate`; check `navId` after JSON await.
   - `transport-elysia/src/plugin.ts`: build the soft-nav envelope with `serializePayload`
     (escapes `< > & U+2028 U+2029`) for fast and slow paths; omit `data` when `undefined`.

5. **Packaging**
   - Add MIT `LICENSE` (Copyright (c) 2027 OneTwoTen) + short `README.md` to root and four
     packages; add `"license": "MIT"` to five manifests.
   - `verify-pack-dryrun.ts`: extract `LICENSE` via `tar -xOzf`, assert declared MIT,
     `README.md`, `LICENSE` and MIT text in each tarball; emit four new audit fields; fail closed.
   - Packaging tests write audit output to a temp file (never overwrite historical evidence).

6. **Documentation**
   - Sync README, AGENTS, quickstart, architecture, releasing status/runbook (§8), sample-app
     README, CHANGELOG. Preserve gating sections 1–2 and 6 in `releasing.md`; verify hash.
   - Do not modify `docs/research/` or `docs/adr/`.

## Risks / Mitigations

- Conservative env detection may flag code that merely forwards/destructures `process.env` inside
  `app/` → intentional fail-closed; server reads belong in `server/`/loaders. Named access keeps
  the existing server-only name policy; tests cover comment/string and `VITE_*`/`NODE_ENV`
  non-false-positives.
- `excludedCount` now walks excluded directories → bounded to manifest construction, never
  follows symlinks; count is deterministic.
- Release behavior change could accidentally bump/resume wrong version → explicit planner
  tests for all state combinations and fail-closed stale-tag case.
- Editing `releasing.md` could change checklist hash → only non-gating sections edited;
  `verify-release-readiness.ts --policy-only` confirms the hash.
- Windows test environment still cannot do symlink/`mkdir`/SIGTERM/tar-mode assertions; those
  six pre-existing environment failures are reported, not hidden. Path-separator tests now pass.
