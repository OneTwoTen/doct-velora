#!/usr/bin/env bash
# Reproducible Gate A end-to-end verification pipeline (Phase 8 / T052–T053).
# Runs: install, typecheck, Vite build (Bun 1.5.0, ADR-14), Bun.build, bun test,
# Playwright E2E, boundary check (built client assets + live /ssr HTML),
# and all benchmarks with raw JSON capture. Uses `--no-env-file` (never bare `bun --bun vite`).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> 01 install (frozen lockfile)"
bun install --frozen-lockfile

echo "==> 02 typecheck (tsc --noEmit)"
bun run typecheck

echo "==> 03 vite build (Bun 1.5.0, ADR-14)"
bun run build:vite

echo "==> 04 bun.build"
bun run build:bun

echo "==> 05 unit/integration tests (bun test)"
bun test tests/

echo "==> 06 playwright E2E"
bun run test:e2e

echo "==> 07 boundary check (built assets + live SSR HTML)"
PORT=0 bun run server/index.ts > /tmp/gate-a-run-all-server.log 2>&1 &
SERVER_PID=$!
cleanup() {
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT
SERVER_PORT=""
for _ in $(seq 1 100); do
  SERVER_PORT="$(sed -n 's/.*http:\/\/127\.0\.0\.1:\([0-9]*\).*/\1/p' /tmp/gate-a-run-all-server.log | head -1)"
  [ -n "$SERVER_PORT" ] && break
  sleep 0.05
done
[ -n "$SERVER_PORT" ] || { echo "server failed to start"; cat /tmp/gate-a-run-all-server.log; exit 1; }
curl -fsS "http://127.0.0.1:${SERVER_PORT}/ssr" > /tmp/gate-a-run-all-ssr.html
curl -fsS "http://127.0.0.1:${SERVER_PORT}/ssr?fail=500" > /tmp/gate-a-run-all-ssr-500.html || true
kill -TERM "$SERVER_PID"
wait "$SERVER_PID"
trap - EXIT
bun run check:boundary /tmp/gate-a-run-all-ssr.html /tmp/gate-a-run-all-ssr-500.html

echo "==> 08 build comparison benchmark (Vite 8.4.6 vs Bun.build)"
bun run bench/build-compare.ts

echo "==> 09 US1 benchmark"
bun run bench/us1-api-csr.ts

echo "==> 10 US2 benchmark"
bun run bench/us2-ssr.ts

echo "==> 11 US3 benchmark"
bun run bench/us3-ws.ts

echo "==> 12 US4 benchmark"
bun run bench/us4-sse.ts

echo "==> 13 mixed-load benchmark"
bun run bench/mixed-load.ts

echo "==> 14 SSR/WS p99 benchmark"
bun run bench/ssr-ws-p99.ts

echo "==> 15 consolidate raw results"
bun run bench/emit-results.ts

echo "==> run-all complete (exit 0)"
