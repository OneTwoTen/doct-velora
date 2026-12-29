# Bắt đầu nhanh

Trang này tổng hợp các lệnh thiết lập và kiểm chứng từ `package.json`, [Quickstart Gate B](https://github.com/OneTwoTen/doct-velora/blob/main/specs/002-gate-b-minimal-framework/quickstart.md) và [ADR-02](/adr/ADR-02) / [ADR-12](/adr/ADR-12). Mọi lệnh chạy từ thư mục gốc của repo `doct-velora`.

## Yêu cầu phiên bản chính xác

| Thành phần | Phiên bản | Cách kiểm tra |
| --- | --- | --- |
| Bun | `1.5.0` (ADR-12, Hiến pháp `v1.1.1`) | `bun --version` |
| Node | `v22.23.1` (dùng cho Vite CLI/build) | `node --version` |
| Vite | `8.4.6` | pin trong `bun.lock` / fixture |
| TypeScript | `7.1.2` | `bunx tsc --version` |
| Playwright Chromium | `1.66.1`, Chromium `v1260` | `bunx playwright install chromium` |

> **Lưu ý ADR-02**: không dùng `bun --bun vite`; Vite phải chạy trên Node `v22.23.1` để tránh hỏng plugin phụ thuộc Node internals và `.env` double-loading.

## Cài đặt

```bash
bun --version && node --version && uname -a
bun install --frozen-lockfile
bunx playwright install chromium
```

## Kiểm chứng từ root `package.json`

```bash
bun run typecheck
bun run test
```

`typecheck` chạy `tsc --noEmit` cho root và từng workspace (`core`, `transport-elysia`, `renderer-react`, `cli`, `examples/gate-b-fixture`); `test` chạy `bun test` trên bốn thư mục `packages/*/tests`.

## Kiểm chứng end-to-end Gate B (T1–T8)

Chạy toàn bộ chuỗi từ gốc repo:

```bash
bash examples/gate-b-fixture/scripts/run-all.sh
```

Hoặc chạy riêng lẻ trong `examples/gate-b-fixture/` theo bảng T1–T8 của `specs/002-gate-b-minimal-framework/quickstart.md`, ví dụ:

```bash
bun test tests/registry.test.ts
bun test tests/boundary.test.ts
bun run doct-velora check --json
bun run doct-velora verify --json
bun run build:vite
bun run build:bun
bun run sbom:audit
```

Kết quả mong đợi: mọi lệnh exit `0`, 0 test bị skip/disable, `stdout` của CLI là đúng một document JSON `schemaVersion: 1`, và route `hydration: false` phát `0B` framework JS. Chi tiết số liệu thô tại [Gate B Evidence](/research/gate-b/evidence) và `docs/research/gate-b/raw/*.json`.

## Chạy tài liệu VitePress

```bash
bun run docs:dev      # vitepress dev docs
bun run docs:build    # vitepress build docs
bun run docs:preview  # vitepress preview docs
```

Bản dựng tĩnh phục vụ GitHub Pages tại `https://onetwoten.github.io/doct-velora/` với `base: '/doct-velora/'`, đầu ra mặc định `docs/.vitepress/dist`.

## Phân phối & giới hạn

`doct-velora` và `@doct-velora/*` là danh tính đã chốt ([ADR-10](/adr/ADR-10)); **chưa publish lên npm công khai** cho tới khi hoàn tất các bước hành chính claim scope. Không tạo thêm abstraction hay CLI surface ngoài phạm vi Gate B.
