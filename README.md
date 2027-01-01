# Velora

Velora là framework TypeScript cho ứng dụng chạy trên Bun. Elysia xử lý HTTP, WebSocket và SSE. React render HTML trên server. Mỗi route có thể bật hydration và điều hướng phía client khi cần tương tác.

**Trạng thái** — `0.0.1-beta.5` đã được publish lên npm cho cả 4 package `@doct-velora/*` dưới dist-tag `beta` (`latest` vẫn trỏ tới `0.0.1-beta.2`); root `doct-velora` và các ví dụ vẫn `private: true`. Phát hành tiếp theo chỉ chạy qua workflow `Release Beta`/`publish.yml`. Realtime chỉ phân phối trong một tiến trình. Router phía client đang được đánh giá theo ngân sách hiệu năng của [Gate G](docs/research/gate-g/evidence.md). MIT license ([LICENSE](LICENSE)).

## Bắt đầu với Bun 1.5.0

Chạy trong thư mục gốc của repo. Chọn một thư mục đích mới hoặc trống cho lệnh `init`.

```sh
bun install --frozen-lockfile
bun run doct-velora init ../my-velora-app --json
```

Lệnh trên tạo mã nguồn starter. Xem [hướng dẫn bắt đầu](docs/guide/quickstart.md), [ứng dụng mẫu](examples/sample-app/README.md) và [gate-b-fixture](examples/gate-b-fixture) để chạy thử với các package trong workspace trước khi chúng được phát hành.

## Luồng xử lý một route

Một module route xuất `config`, `metadata`, `loader` và `Page`. Server kiểm tra quyền trước khi chạy loader. Dùng `ctx.signal` cho các tác vụ có thể hủy. Khi điều hướng bằng router, cùng URL sẽ trả dữ liệu JSON nếu request gửi `x-velora-data: 1`.

- [Kiến trúc, phân quyền và realtime](docs/guide/architecture.md)
- [Triển khai](docs/guide/deployment.md)
- [Quy trình phát hành](docs/guide/releasing.md)

## Phát triển framework

```sh
bun run typecheck
bun run test
bun run docs:build
```

CLI hỗ trợ JSON và NDJSON để công cụ tự động có thể đọc kết quả (gồm `build` với AST boundary guard trước/sau bản dựng và Vite chạy thuần Bun). Ví dụ `bun run doct-velora diagnostics --format ndjson` in từng sự kiện ra stdout. Mã thoát 0 biểu thị thành công, 1 là kiểm tra thất bại và 2 là đầu vào không hợp lệ.

Đọc [AGENTS.md](AGENTS.md) và [quy tắc dự án](.specify/memory/constitution.md) trước khi thay đổi framework.
