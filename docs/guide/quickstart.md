# Bắt đầu nhanh

Trang này tổng hợp các lệnh thiết lập và kiểm chứng từ `package.json`, [Quickstart Gate B](https://github.com/OneTwoTen/doct-velora/blob/main/specs/002-gate-b-minimal-framework/quickstart.md) và [ADR-02](/adr/ADR-02) / [ADR-12](/adr/ADR-12). Mọi lệnh chạy từ thư mục gốc của repo `doct-velora`.

## Yêu cầu phiên bản chính xác

| Thành phần | Phiên bản | Cách kiểm tra |
| --- | --- | --- |
| Bun | `1.5.0` (ADR-12, ADR-13, ADR-14, Hiến pháp `v1.1.1`) | `bun --version` |
| Vite | `8.4.6` (chạy trực tiếp bằng Bun qua `--bun --no-env-file`) | pin trong `bun.lock` / fixture |
| TypeScript | `7.1.2` | `bunx tsc --version` |
| Playwright Chromium | `1.66.1`, Chromium `v1260` | `bunx playwright install chromium` |

> **Lưu ý ADR-13 / ADR-14**: Velora dùng toolchain **100% Bun** — không yêu cầu cài đặt Node.js (kể cả VitePress docs và `spikes/gate-a/`). Lệnh build Vite/VitePress chạy qua `bun --bun --no-env-file ./node_modules/...` để tránh Bun tự nạp `.env` trùng lặp. Lưu ý: các import `node:*` (`node:fs`, `node:path`, ...) là API chuẩn tích hợp sẵn trong Bun. Vite dev server và HMR trên Bun `1.5.0` **đã PASS** tại Gate E (`example-vite-hmr-bun150`: `478.6 ms` startup, `54.99 ms` HMR update; [Gate E Evidence](/research/gate-e/evidence)).

## Cài đặt

```bash
bun --version && uname -a
bun install --frozen-lockfile
bunx playwright install chromium
```

## Kiểm chứng từ root `package.json`

```bash
bun run typecheck
bun run test
```

`typecheck` chạy `bun check -p` (Bun `1.5.0` built-in) trên root và 8 tsconfig workspace/fixture (`core`, `transport-elysia`, `renderer-react`, `cli`, `examples/gate-b-fixture`, `examples/gate-c-fixture`, `examples/gate-d-fixture`, `examples/sample-app`); `test` chạy `bun test` trên bốn thư mục `packages/*/tests` và `examples/gate-c-fixture/tests`.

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
bun run doct-velora build --json
bun run doct-velora verify --json
bun run build:vite
bun run build:bun
bun run sbom:audit
```

### Gate C — AI-DX CLI & Ablation

```bash
bun run doct-velora context --json
bun run doct-velora diagnostics --json
bun run doct-velora check --format ndjson
bun test examples/gate-c-fixture/tests
```

Xem chi tiết và kết quả benchmark tại [Gate C Evidence](/research/gate-c/evidence) (live LLM ablation hiện `NOT RUN` / `INCONCLUSIVE`).

### Gate D — Realtime Hardening (`T9`–`T11`, `R7`–`R9`)

```bash
bun test packages/transport-elysia/tests
bun run examples/gate-d-fixture/bench/r7-ws.ts
bun run examples/gate-d-fixture/bench/r8-sse.ts
bun run examples/gate-d-fixture/bench/r9-mixed-load.ts
```

Xem chi tiết và dữ liệu thô tại [Gate D Evidence](/research/gate-d/evidence) và `docs/research/gate-d/raw/*.json`.

### Benchmark & Quality Gate ngân sách

Các benchmark R3/R5 hỗ trợ kiểm tra ngân sách (`budgetCheck`):
- Invariant cứng (`0B` framework JS khi `hydration: false`, `0` hydration mismatch, tương tác client không reload) luôn trả exit code `1` nếu vi phạm.
- Để bật ép ngưỡng thời gian (`maxOverheadPercent: 5%`) trong CI hoặc local:

```bash
VELORA_ENFORCE_BUDGET=1 bun run bench:us3-rendering
VELORA_ENFORCE_BUDGET=1 bun run bench:us6-build-overhead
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

`doct-velora` và `@doct-velora/*` là danh tính đã chốt ([ADR-10](/adr/ADR-10)); 4 package framework `@doct-velora/*` đã publish `0.0.1-beta.5` lên npm dưới dist-tag `beta` (`latest` vẫn trỏ `0.0.1-beta.2`), trong khi root `doct-velora` và các app ví dụ vẫn giữ `"private": true`. Mọi phát hành tiếp theo chỉ qua workflow `Release Beta` / `publish.yml` (xem [Hướng dẫn phát hành](/guide/releasing)). Các package được phát hành theo giấy phép MIT.
