# Quickstart: Verify Beta.3 Packed CLI & Generated Starter

Prerequisites: Bun `1.5.0`; no `node`/`npm`; no publish credentials.

## 1. Pack and install outside the monorepo

```bash
TMP=$(mktemp -d /tmp/velora-beta3-XXXXXX)
for p in core renderer-react transport-elysia cli; do
  (cd packages/$p && bun pm pack --destination "$TMP")
done
mkdir -p "$TMP/consumer"
# Write "$TMP/consumer/package.json" with file: dependencies on the four tarballs
(cd "$TMP/consumer" && bun install --no-env-file)
```

## 2. Verify Bunx executable and import purity

```bash
(cd "$TMP/consumer" && bunx --bun doct-velora diagnostics --json)
(cd "$TMP/consumer" && ./node_modules/.bin/doct-velora diagnostics --json)
(cd "$TMP/consumer" && bun -e 'import("@doct-velora/cli").then(m => console.log(typeof m.runCli))')
```

Expected: schema-v1 catalog with `17` codes, exit `0`, and library import prints only `function` with no CLI side effects.

## 3. Generate and run the starter outside the monorepo

```bash
(cd "$TMP/consumer" && bunx --bun doct-velora init "$TMP/starter" --name beta3-starter --json)
(cd "$TMP/starter" && bun install --no-env-file && bun run typecheck && bun run build:vite && bunx --bun doct-velora check --json)
(cd "$TMP/starter" && PORT=4310 bun run start &)
curl -sS http://127.0.0.1:4310/api/health
curl -sS http://127.0.0.1:4310/
curl -sS http://127.0.0.1:4310/interactive
```

Expected: `/api/health` JSON, `/` zero-JS SSR HTML with app title, `/interactive` hydrated HTML with `data-velora-hydration-boundary` and `/assets/*.js`.

## 4. Release gates

```bash
bun install --frozen-lockfile
bun run scripts/verify-publish-config.ts
bun run scripts/verify-release-readiness.ts   # expected exit 1 until 6 pre-publish items + 8 pre-publish evidence rows PASS and explicitly approved
bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json
bun run typecheck
bun run test
bun test packages/cli/tests/bin-executable.test.ts packages/cli/tests/init-starter-integration.test.ts
git diff --check
```

`bun run scripts/publish-beta.ts --dry-run` and `workflow_dispatch` stay usable while unapproved; the pre-publish gate requires `docs/guide/release-approval.json` (`approved: true`) bound to the current gating SHA-256, release version and intended tag, and can pass before the tag exists. Tag push is then a post-approval maintainer action, while the actual npm publish result is recorded in §6.1 post-publish audit (`postPublishAudit`), excluded from the pre-publish gate/hash; tag/version/HEAD remain mandatory in the tag workflow and direct publisher (see `docs/guide/releasing.md` §2, §5.1, §6, §6.1).

See [verification.md](verification.md) for exact recorded commands, statuses, environment, and raw output.
