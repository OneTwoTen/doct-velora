# ADR-02: Vite 8 làm bundler mặc định; benchmark `Bun.build` trong Gate A

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — Vite `8.4.6` làm bundler mặc định; runtime host chuyển sang Bun `1.5.0` theo ADR-13/ADR-14
- **Liên quan**: ADR-03, ADR-05, ADR-13, ADR-14; Risk R2, R7; Hypothesis H2

## Context

Đã kiểm chứng `vite 8.4.6` (MIT): Rolldown Rust-based unified bundler (tuyên bố upstream 10x–30x faster builds — **chưa đo trên repo Velora**), Environment API trưởng thành (`RunnableDevEnvironment`, `ModuleRunner`) phù hợp SSR trên `bun 1.4.5`. Cùng lúc, caveat đã xác nhận: Bun preload `.env` vào `process.env` trước `loadEnv()` của Vite → **`.env` double-loading**; `bun --bun vite` có thể hỏng plugin dựa vào Node internals sâu. Môi trường có sẵn `node v22.23.1`. Nguồn: <https://vite.dev/guide/ssr>, <https://bun.sh/docs>.

## Options Considered

1. **Vite `8.4.6` chạy dưới `node v22.23.1`, không `bun --bun vite`** (chọn): tránh R2, giữ Environment API & hệ plugin.
2. `Bun.build` làm bundler mặc định: native Bun, nhưng thiếu Environment API tương đương; chưa có benchmark → không đủ bằng chứng để chọn ngay.
3. `bun --bun vite`: một runtime, nhưng rủi ro vỡ plugin đã kiểm chứng → loại.
4. esbuild/webpack tự cấu hình: thiếu SSR environment model, tăng glue code → loại.

## Decision / Status

Chọn **(1)**, `Accepted (Provisional)`. Dev & build mặc định dùng Vite `8.4.6` trên Node `v22.23.1`; Bun `1.4.5` là **runtime ứng dụng**, không phải process chạy Vite. Một nguồn `.env` duy nhất (không để Bun lẫn Vite cùng inject); CI kiểm tra matrix rõ ràng. `Bun.build` được benchmark trong Gate A (H2) theo cùng fixture, ghi raw output + lệnh + phần cứng/HĐH; chỉ thay đổi nếu vượt ngưỡng và không mất khả năng SSR/Environment API.

## Consequences

- **Tích cực**: SSR hook trưởng thành, tương thích router Vite-native (TanStack/React Router nếu ADR-03 chọn), build nhanh theo thiết kế Rolldown.
- **Tiêu cực**: Repo cần cả Bun và Node trong toolchain (đều đã có); developer phải tuân thủ quy tắc không dùng `bun --bun vite`.
- **Ràng buộc**: Nếu ADR-03 chọn React Router `8.5.5`, phát sinh khóa manifest (R7) — đã nằm trong đánh giá Gate A.

## Revisit Trigger

- Gate A benchmark H2 cho thấy `Bun.build` vượt Vite 8 đáng kể **và** đáp ứng SSR/hot-reload/manifest;
- Vite nâng cấp major hoặc thay đổi Environment API;
- Bun sửa hoàn toàn `.env` double-loading và tương thích plugin Node → có thể đánh giá lại `bun --bun vite`.

## Supersession Note (2026-12-29)

Clause (1) — Vite 8 chạy trên Node `v22.23.1` — chỉ còn áp dụng cho **Gate A historical artifact** (`spikes/gate-a/`). Từ **Gate B+**, [ADR-13](ADR-13.md) (**Accepted**) supersedes nó: Vite `8.4.6` chạy trực tiếp trên Bun `1.5.0` qua `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` (bỏ phụ thuộc Node; `--no-env-file` chặn `.env` double-loading; median 121.24 ms vs 198.00 ms, 0 secret leak).

## Acceptance Note (2026-12-30)

Chốt **`Accepted`**: Vite `8.4.6` giữ vai trò bundler mặc định vì cung cấp `.vite/manifest.json` và bundle nhỏ hơn (`228,205 B` vs `628,070 B` của `Bun.build` trên Gate A; `218,330 B` vs `613,975 B` trên Gate B Linux x64), dù `Bun.build` nhanh hơn về thời gian build (`docs/research/gate-b/raw/us6-build-overhead.json`, `docs/research/linux-x64-bun150/report.md`). Runtime host đã chuyển 100% sang Bun `1.5.0` theo [ADR-13](ADR-13.md) và [ADR-14](ADR-14.md). Vite dev/HMR dưới Bun `1.5.0` vẫn ghi nhận `NOT RUN`.

## Supplemental Benchmark Note (2027-01-01)

Benchmark mới trên Windows x64 / Bun `1.5.0` (`docs/research/build-perf-windows-x64/report.md`) không đổi quyết định
nhưng làm rõ trade-off: `Bun.build` với `target: 'browser'` và `minify: true` cho artifact `212,248 B` / gzip `66,325 B`
(nhỏ hơn Vite `218,330 B` / `67,895 B`) và nhanh hơn (`~65–71 ms` wall so với Vite pure `~362–402 ms`), nhưng vẫn
không tạo `.vite/manifest.json` và không tích hợp Vite Environment API/SSR. Chênh lệch dung lượng ~2.8× trong các
báo cáo trước chủ yếu do control dùng `minify: false`. Lý do giữ Vite là **manifest + hệ Environment/plugin**, không
phải kích thước artifact. Boundary scan guard overhead trên fixture giảm `117.9 → 66.2 ms` p50 nhờ directory pruning +
parse cache (`specs/011-build-scan-performance`); không ảnh hưởng quyết định bundler.
