# ADR-14: Bỏ hoàn toàn runtime Node.js — chuyển toàn bộ CI, VitePress docs và `spikes/gate-a/` sang Bun 1.5.0

- **Ngày**: `2026-12-30`
- **Trạng thái**: **Accepted** — mở rộng [ADR-13](ADR-13.md) lên toàn repository, thay thế ràng buộc giữ `spikes/gate-a/` trên Node `v22.23.1` của ADR-13 và phần Node-hosted Vite của [ADR-02](ADR-02.md).
- **Liên quan**: ADR-02 (Vite 8 default), ADR-12 (Bun 1.5.0), ADR-13 (100% Bun cho Gate B+); Hiến pháp `v1.1.1` Principle IV (Evidence-First).
- **Nguồn chính thức**: <https://bun.sh/docs/cli/run#--no-env-file>, <https://vite.dev/guide/ssr>, <https://vitepress.dev/guide/cli>.

## Context

Sau [ADR-13](ADR-13.md), toàn bộ Gate B–D (`packages/*`, `examples/gate-b/c/d-fixture`, job `gate-b-verify` trên CI) đã chạy 100% trên Bun `1.5.0`. Tuy nhiên, repository vẫn còn yêu cầu runtime Node.js (`v22.23.1`) ở ba vị trí:

1. `spikes/gate-a/` (`build:vite`, probe `loadEnv` trong `tests/routing-shutdown.test.ts`, và các lời gọi `node --version` / `node --input-type=module` trong `bench/*.ts`).
2. Job `gate-a-verify` và `docs-build` trong `.github/workflows/ci.yml` (`actions/setup-node@v4`).
3. Workflow `.github/workflows/deploy-docs.yml` (`actions/setup-node@v4`) và scripts `docs:dev` / `docs:build` / `docs:preview` gọi `vitepress` qua shebang `#!/usr/bin/env node`.

Chủ dự án yêu cầu **bỏ hoàn toàn runtime Node.js** trên toàn repository (bao gồm cả `spikes/gate-a/` và toàn bộ workflow CI/deploy).

> **Phân biệt kỹ thuật**: Các import `node:fs`, `node:path`, `node:module`, `node:child_process`, `node:fs/promises` trong `packages/*` và `spikes/*` là **module chuẩn tương thích Node tích hợp sẵn trong runtime Bun** — không cần cài đặt hay gọi binary `node`.

## Options Considered

1. **Chuyển toàn bộ repository sang Bun `1.5.0` với `--bun --no-env-file` (chọn)**: loại bỏ mọi `actions/setup-node@v4` và mọi lệnh gọi binary `node` trong scripts, tests, benchmarks và CI; dùng một runtime duy nhất cho cả phát triển, build Vite, VitePress docs và kiểm thử Gate A–D.
2. Giữ `spikes/gate-a/` trên Node `v22.23.1` (ADR-13): vẫn buộc CI phải cài Node `22.23.1` và không đáp ứng yêu cầu loại bỏ hoàn toàn Node.

## Decision / Status

Chọn **(1)**, **Accepted**:

- **Root `package.json`**: `docs:dev`, `docs:build`, `docs:preview` gọi trực tiếp `bun --bun --no-env-file ./node_modules/vitepress/bin/vitepress.js <dev|build|preview> docs`.
- **CI & Deploy workflows**: xóa toàn bộ `actions/setup-node@v4` và `node --version` khỏi `.github/workflows/ci.yml` (`gate-a-verify`, `docs-build`) và `.github/workflows/deploy-docs.yml`.
- **`spikes/gate-a/`**:
  - `package.json`: `"build:vite": "bun --bun --no-env-file ./node_modules/vite/bin/vite.js build"`.
  - `tests/routing-shutdown.test.ts` và `bench/build-compare.ts`: chạy probe `vite.loadEnv()` qua `bun --bun --no-env-file -e ...` thay cho `node --input-type=module -e ...`.
  - `bench/{us1-api-csr,us2-ssr,us3-ws,us4-sse,mixed-load,ssr-ws-p99,build-compare}.ts`: ghi `node: 'N/A (100% Bun per ADR-14)'` thay cho gọi `node --version`.
  - `.env.example`: cập nhật hợp đồng gọi `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build`, giữ cảnh báo cấm gọi trần `bun --bun vite` thiếu `--no-env-file`.
- **Bảo toàn dữ liệu lịch sử (Constitution Principle IV)**: giữ nguyên các file raw JSON lịch sử tại `docs/research/gate-a/raw/*.json` (chúng ghi lại các lần đo trước đây trên Node `v22.23.1` + Bun `1.5.0`); không sửa hay giả mạo số liệu benchmark cũ.

## Consequences

- **Tích cực**: Không còn bước `setup-node` hay lệnh gọi binary `node` nào trong repo, CI hoặc quy trình deploy docs; một runtime duy nhất (Bun `1.5.0`).
- **Tiêu cực / Rủi ro**: `vitepress` `1.6.4` phụ thuộc nội bộ vào `vite@^5.4.14` — cần xác nhận `docs:build` xanh trên Bun `1.5.0` qua CI. Nếu có nâng cấp Bun/VitePress gây lỗi, xem Rollback Trigger.
- **Lưu ý**: `spikes/gate-a/tests/routing-shutdown.test.ts` kiểm chứng hợp đồng `.env` khi chạy probe `vite.loadEnv` dưới `bun --bun --no-env-file`.

## Explicit `NOT RUN`

- **Re-benchmark `docs/research/gate-a/raw/*.json` trên 100% Bun**: `NOT RUN` — số liệu raw Gate A hiện hữu vẫn giữ nguyên làm bằng chứng lịch sử; không ghi đè khi chưa có lượt đo lại riêng.
- **VitePress `docs:dev` / `docs:preview` và Vite HMR dưới Bun `1.5.0`**: `NOT RUN` — phạm vi kiểm chứng CI hiện tại là `docs:build` và `gate-a-verify` (`build:vite`, unit tests, Playwright E2E).

## Rollback Trigger

Quay về chạy `vitepress` hoặc `spikes/gate-a` trên Node nếu có bằng chứng raw cho thấy:
1. `docs:build` hoặc `deploy-docs.yml` thất bại trên Bun `1.5.0` do plugin nội bộ của VitePress `1.6.4` / Vite `5.x` phụ thuộc Node internals không tương thích Bun;
2. `gate-a-verify` (`build:vite`, `tests/routing-shutdown.test.ts`, hoặc `test:e2e`) thất bại hoặc làm lộ biến môi trường server vào `loadEnv()` trên Bun `1.5.0`.
