# Architecture Decision Records (ADR) — Velora Framework

- **Ngày kiểm chứng nền tảng**: `2026-12-29` (Asia/Saigon)
- **Quy ước**: Mỗi ADR ghi rõ bối cảnh, phương án đã xét, quyết định + trạng thái, hệ quả và điều kiện xem lại. Không gộp nhiều quyết định độc lập vào một ADR.
- **Trạng thái**:
  - `Accepted` — đã chốt dứt khoát (ví dụ ADR-10 sau user decision ngày `2026-12-29`).
  - `Accepted (Provisional)` — chấp nhận cho Gate A dựa trên Verified Facts; có thể đảo nếu PoC phản biện.
  - `Deferred to Gate A` / `Deferred to Gate B` — chưa chốt, bắt buộc có PoC/benchmark trước khi quyết định.
- **Liên kết**: `docs/research/01-feasibility-report.md` (Assumption Audit, Risk Register), `docs/research/02-decision-matrix.md` (trọng số & loại bỏ), `.specify/memory/constitution.md` (governance), `AGENTS.md` (entry point).
- **Nguồn chính thức**: <https://elysiajs.com/>, <https://bun.sh/docs>, <https://react.dev/reference/react-dom/server>, <https://vite.dev/guide/ssr>, <https://tanstack.com/start>, <https://reactrouter.com/>, <https://github.com/github/spec-kit>, <https://agents.md/>.

## Chỉ mục

| ADR | Tiêu đề | Trạng thái | Gate |
| --- | --- | --- | --- |
| [ADR-01](ADR-01.md) | Core thuần TS + Thin Elysia Adapter với native escape hatch | **Accepted** (`2026-12-30`) — xác nhận qua Gate A, B, D & Linux x64 `wrk` | Gate A → D |
| [ADR-02](ADR-02.md) | Vite 8 làm bundler mặc định; benchmark `Bun.build` | **Accepted** (`2026-12-30`) — Vite `8.4.6` mặc định; host Bun `1.5.0` theo ADR-13/14 | Gate A → B+ |
| [ADR-03](ADR-03.md) | Chiến lược Routing: thin file-based vs TanStack vs React Router v8 | **Accepted** (`2026-12-30`) — Option (1): thin static route registry trên Elysia (PoC ngoài `NOT RUN`) | Gate A → B |
| [ADR-04](ADR-04.md) | SSR data loading & streaming serialization | **Accepted** (`2026-12-30`) — Option (1): pre-flight `prepareSsr` + `renderToReadableStream` | Gate A → B |
| [ADR-05](ADR-05.md) | Minimal Renderer Interface: React 19 + Zero-JS HTML validation | **Accepted** (`2026-12-30`) — xác nhận qua Gate A & B (`0B` JS mặc định) | Gate A → B |
| [ADR-06](ADR-06.md) | Standard Schema/TypeBox single source of truth + bảo toàn Eden Treaty | **Accepted** (`2026-12-30`) — xác nhận qua Gate A, B (`T4`) & D (`T9`) | Gate A → D |
| [ADR-07](ADR-07.md) | Realtime broker & process isolation | **Accepted** (`2026-12-30`) — giữ single-process Elysia `.ws()` + SSE cho local-only MVP | Gate D |
| [ADR-08](ADR-08.md) | Context manifest: AST/compiler vs runtime registration | **Accepted** (`2026-12-30`) — Option (3): Hybrid (runtime truth + AST scan tĩnh) | Gate B → C |
| [ADR-09](ADR-09.md) | Contract CLI JSON/NDJSON deterministic + mã `VELORA_*` ổn định | **Accepted** (`2026-12-30`) — `schemaVersion: 1`, `17` mã `VELORA_*` | Gate A → D |
| [ADR-10](ADR-10.md) | Chốt tên phân phối `doct-velora` (`@doct-velora/*`) | **Accepted** (`2026-12-29`) — naming blocker đóng | Ngay |
| [ADR-11](ADR-11.md) | Bắt buộc 4 trụ cột hoàn thiện cho mọi đầu mục tính năng (Tài liệu, Test, Benchmark, Đánh giá) | **Accepted** (`2026-12-29`) — Constitution `v1.0.0` → `v1.1.0` | Ngay |
| [ADR-12](ADR-12.md) | Nâng cấp runtime nền tảng từ Bun 1.4.x lên Bun 1.5.x (1.5.0) | **Accepted** (`2026-12-29`) — Constitution `v1.1.0` → `v1.1.1` | Gate A → B |
| [ADR-13](ADR-13.md) | Chạy Vite 8.4.6 trực tiếp trên Bun 1.5.0 với `--no-env-file` (bỏ phụ thuộc Node cho Gate B+) | **Accepted** (`2026-12-29`) — supersedes Node-hosted Vite clause of ADR-02 for Gate B+ | Gate B+ |
| [ADR-14](ADR-14.md) | Bỏ hoàn toàn runtime Node.js — chuyển toàn bộ CI, VitePress docs và `spikes/gate-a/` sang Bun 1.5.0 | **Accepted** (`2026-12-30`) — extends ADR-13 across entire repo | Toàn repo |
| [ADR-15](ADR-15.md) | Tự viết minimal client/UI router opt-in cho route `hydration: true` | **Accepted (Provisional)** (`2026-12-30`) — chờ Gate G (`specs/007-gate-g-client-router/`) | Gate G |

## Nguyên tắc cập nhật

- Không sửa ADR đã chốt để "che" kết quả PoC trái chiều; ghi rõ **Revisit Trigger** và mở ADR mới hoặc ghi chú amendment có ngày + phiên bản.
- Mọi thay đổi ADR liên quan tới governance phải đi kèm ADR amendment + bump `constitution.md` theo `AGENTS.md`.
- Không ghi nhận số liệu hiệu năng nếu chưa có raw output, lệnh chạy, phần cứng/HĐH và ngày đo (`NOT RUN` nếu chưa chạy).
