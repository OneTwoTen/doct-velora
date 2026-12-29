#!/usr/bin/env bash
set -euo pipefail

# Reproducible Gate B verification sequence (T1–T8, builds, CLI JSON, SBOM, R1–R5).
# Run from the repository root: bash examples/gate-b-fixture/scripts/run-all.sh
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
FIXTURE_ROOT="$REPO_ROOT/examples/gate-b-fixture"

cd "$REPO_ROOT"
echo "[gate-b] environment: bun=$(bun --version) (100% Bun toolchain per ADR-13)"
echo "[gate-b] uname: $(uname -a)"

bun install --frozen-lockfile
bun run typecheck

echo "[gate-b] package unit/integration suites (T1/T2/T3/T5/T089)"
bun test packages/core packages/transport-elysia packages/renderer-react packages/cli

cd "$FIXTURE_ROOT"
echo "[gate-b] builds (before CLI contract & Playwright E2E so fresh CI checkouts have dist/client/.vite/manifest.json)"
bun run build:vite
bun run build:bun
echo "[gate-b] T1 registry"
bun test tests/registry.test.ts
echo "[gate-b] T2 boundary"
bun test tests/boundary.test.ts
echo "[gate-b] T3 CLI contract"
bun test tests/cli-contract.test.ts
echo "[gate-b] T4 API + auth/policy"
bun test tests/api.test.ts
echo "[gate-b] T5 loader errors + SSR status lock-in"
bun test tests/loader-errors.test.ts tests/ssr.test.ts
echo "[gate-b] T6 runner"
bun test tests/runner.test.ts
echo "[gate-b] T7/T8 Playwright E2E"
bun run test:e2e

echo "[gate-b] US6 packaging/build tests"
bun test ../../packages/cli/tests/packaging.test.ts tests/packaging-build.test.ts

echo "[gate-b] CLI JSON contract"
bun run doct-velora check --json
bun run doct-velora verify --json

echo "[gate-b] SBOM audit"
bun run sbom:audit

echo "[gate-b] benchmarks R1–R5 + ADR PoC"
bun run bench:us1-api
bun run bench:us2-registry
bun run bench:us3-rendering
bun run bench:us4-boundary
bun run bench:us5-cli
bun run bench:us6-build-overhead
bun run bench:adr-poc

echo "[gate-b] all steps completed"
