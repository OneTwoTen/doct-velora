# ADR-13: Chạy Vite 8.4.6 trực tiếp trên Bun 1.5.0 với `--no-env-file` (bỏ phụ thuộc Node cho Gate B+)

- **Ngày**: `2026-12-29`
- **Trạng thái**: **Accepted** — supersedes the Node-hosted Vite clause of [ADR-02](ADR-02.md) for Gate B+ (ADR-02 remains historical Gate A evidence under `spikes/gate-a/`).
- **Liên quan**: ADR-02 (Vite 8 default), ADR-12 (Bun 1.5.0), R-02 (single `.env` source); Constitution `v1.1.1` Principle IV (Evidence-First) and Additional Constraints (MVP bounds).
- **Nguồn chính thức**: <https://bun.sh/docs/cli/run#--no-env-file>, <https://vite.dev/guide/ssr>, <https://bun.sh/docs>.

## Context

ADR-02 selected Vite `8.4.6` on Node `v22.23.1` for Gate A because `bun --bun vite` at the time risked `.env` double-loading (Bun preloads `.env` into `process.env` before Vite `loadEnv()`) and plugin incompatibilities with Node internals. Gate B requires a 100% Bun toolchain to remove Node from CI and local builds, while keeping Vite's Environment API and `.vite/manifest.json` for opt-in hydration (FR-009 / R-03).

Bun `1.5.0` exposes `--no-env-file` (`bun --help`: `--no-env-file  Disable automatic loading of .env files`), which blocks Bun's `.env` preload while `env.singleSource: 'bun'` stays declared for the application runtime. `vite.js` has `#!/usr/bin/env node`, but explicit `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` executes Bun `1.5.0` directly (verified via `process.execPath` / `typeof Bun`).

## Options Considered

1. **Chạy `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` (chọn)**: một runtime duy nhất (Bun `1.5.0`), `.env` do Bun nạp đúng một lần cho ứng dụng và không bị preload vào tiến trình build của Vite; giữ nguyên Vite 8 Environment API + `.vite/manifest.json`.
2. Giữ Node `v22.23.1` cho Vite (ADR-02): yêu cầu cả Bun lẫn Node trong CI/local; đo median 198.00 ms/build.
3. `Bun.build` làm default: nhanh hơn nhưng không có `.vite/manifest.json` và Environment API tương đương (ADR-02 / R-02); giữ làm control experiment.
4. `bun --bun vite` không có `--no-env-file`: `.env` bị preload (`VELORA_SERVER_SECRET=bun-vite-sentinel-123` lộ vào `process.env`), vi phạm R-02 → loại.

## Decision / Status

Chọn **(1)**, **Accepted**, supersedes the Node-hosted Vite clause of ADR-02 for Gate B+:

- Default build command: `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` (`DEFAULT_BUILD_CONFIG.viteCommand`, `examples/gate-b-fixture/package.json` `build:vite`, `.github/workflows/ci.yml` `gate-b-verify`).
- Gate B bỏ `actions/setup-node@v4` và mọi lệnh gọi bắt buộc tới `node` binary; `spikes/gate-a/` giữ nguyên làm historical artifact với Node `v22.23.1`.
- `env.singleSource: 'bun'` vẫn bắt buộc; `--no-env-file` ngăn `.env` preload trong tiến trình Vite để tránh double-loading và rò rỉ secret.
- `Bun.build` vẫn là control experiment (không phải default).

### Measured Facts (Bun 1.5.0 experiment, 2026-12-29, Darwin 27.2.0 arm64 `RELEASE_ARM64_T8132`)

| Check | Command | Exit | Result |
| --- | --- | --- | --- |
| `--no-env-file` supported | `bun --help` / `bun --no-env-file -e 'console.log("no-env-file ok", Bun.version)'` | `0` | `--no-env-file` listed; `no-env-file ok 1.5.0` |
| `.env` preload isolated | temp `.env` with `VELORA_SERVER_SECRET=bun-vite-sentinel-123`: `bun -e ...` vs `bun --no-env-file -e ...` vs `bun --bun --no-env-file -e ...` | `0` | `bun-vite-sentinel-123` vs `<undefined>` vs `<undefined>` |
| Runtime identity | probe `.mjs` + `vite` API import under `bun --no-env-file` and `bun --bun --no-env-file` | `0` | `process.execPath=/Users/sapo/.bun/bin/bun`, `isBun=true`, Bun `1.5.0` in both modes |
| Build & manifest parity | `node`, `bun --no-env-file`, `bun --bun --no-env-file` `.../vite.js build` | `0` (all) | identical `.vite/manifest.json` (`151 B`, `assets/entry-Bw1XgvBX.js`) + `218,179 B` bundle (`218.17 kB │ gzip: 68.29 kB`), `13 modules transformed` |
| Secret leak | `grep -rn "bun-vite-sentinel-123" dist/` + build logs | `0` matches | 0 sentinel leaks |
| Build speed (5 timed runs incl. spawn) | `bun --bun --no-env-file ... build` vs `node ... build` | `0` (all) | Bun `136.28 / 121.83 / 121.20 / 120.78 / 121.24` → **median 121.24 ms**; Node `197.80 / 198.00 / 198.38 / 196.21 / 198.24` → **median 198.00 ms** (**~38.8% faster**) |
| Downstream checks on Bun-built output | `bun run test:e2e`, `doct-velora check --json`, `doct-velora verify --json` | `0` (all) | 6/6 E2E pass; 0 diagnostics, `status: pass` |

## Consequences

- **Tích cực**: 100% Bun toolchain cho Gate B+, không cần Node trên máy dev hoặc CI Gate B; build Vite nhanh hơn ~38.8%; một nguồn `.env` duy nhất được đảm bảo bởi `--no-env-file`; vẫn giữ Vite Environment API và manifest cho hydration.
- **Tiêu cực**: phụ thuộc vào `--no-env-file` của Bun `1.5.x` (ADR-12 pinned); cần kiểm thử lại nếu nâng Bun hoặc thêm plugin Vite dùng Node internals sâu.
- **Ràng buộc**: không đụng vào `spikes/gate-a/` (historical Gate A evidence dùng Node `v22.23.1`); Gate B raw evidence ghi Bun `1.5.0` và `node: "N/A (100% Bun per ADR-13)"`.

## Explicit `NOT RUN`

- **Linux CI (`ubuntu-latest`)**: `gate-b-verify` cập nhật trong `.github/workflows/ci.yml`, nhưng chưa chạy trên GitHub Actions PR run — `NOT RUN` (sẽ xác nhận khi mở PR).
- **Vite dev/HMR server dưới Bun**: Gate B chỉ dùng `vite build`; dev mode chưa được introducing — `NOT RUN` (revisit khi thêm dev server).

## Rollback Trigger

Quay về ADR-02 (Node-hosted Vite) nếu bất kỳ điều kiện nào xuất hiện với raw evidence:
1. Bun nâng cấp làm `--no-env-file` không còn chặn `.env` preload hoặc Vite `8.4.6` build thất bại/lệch manifest trên Bun;
2. Plugin Vite mới (Environment API / SSR / React) phụ thuộc Node internals không chạy được trên Bun;
3. Sentinel/secret leak xuất hiện trong `dist/` hoặc `process.env` của tiến trình build;
4. E2E hoặc CLI check/verify thất bại trên Bun-built output.
