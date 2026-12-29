# ADR-12: Nâng cấp runtime nền tảng từ Bun 1.4.x lên Bun 1.5.x (1.5.0)

- **Ngày**: `2026-12-29` (Asia/Saigon)
- **Trạng thái**: **Accepted** — user directive `2026-12-29`; amends Constitution `v1.1.0` → `v1.1.1`
- **Liên quan**: ADR-11, `.specify/memory/constitution.md`, `AGENTS.md`, `spikes/gate-a/`, `docs/research/gate-a/evidence.md`

## Context

Gate A feasibility spike ban đầu được xác minh trên Bun `1.4.5` (A10 trong `01-feasibility-report.md`, MVP scope bound `Bun 1.4.x`). Người dùng đã chỉ định nâng cấp runtime nền tảng lên **Bun `1.5.0`** (`bun-v1.5.0`) và yêu cầu chạy lại toàn bộVerification Gate A trên phiên bản mới trước khi đóng Gate A / tiến tới Gate B.

Theo Principle IV (Evidence-First) và Principle VIII (Per-Feature Completeness, ADR-11), thay đổi runtime là thay đổi nền tảng có ảnh hưởng tới Elysia `1.4.34`, `Bun.build`, WebSocket backpressure, SSE abort, SSR streaming, và shutdown — không được suy luận tương thích mà phải đo lại thực tế. Mọi số liệu từ lần chạy `1.4.5` bị **superseded** bởi lần chạy `1.5.0`; không trộn số liệu hai runtime trong cùng một bảng kết luận.

## Options Considered

1. **Nâng cấp lên Bun `1.5.0` và chạy lại toàn bộ pipeline Gate A** (chọn): đáp ứng user directive, cập nhật MVP bound lên `Bun 1.5.x`, giữ nguyên các pinned dependency khác (`elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `vite 8.4.6`), có raw evidence mới 100% nhất quán.
2. Giữ `Bun 1.4.5` cho Gate A, nâng ở Gate B: vi phạm user directive, để lại governance và evidence lệch phiên bản runtime.
3. Nâng Bun cùng lúc với nâng Elysia/React/Vite: mở rộng biến số, phá vỡ nguyên tắc "measure before optimizing" và khó quy lỗi nếu có regression.

## Decision / Status

**Accepted (`2026-12-29`, user directive).**

- Runtime nền tảng: **Bun `1.5.0`** (`bun-v1.5.0`), thay thế `Bun 1.4.5`.
- Constitution: `v1.1.0` → **`v1.1.1`**; MVP runtime bound `Bun 1.4.x` → **`Bun 1.5.x`**; Sync Impact Report cite ADR-12.
- `AGENTS.md` cập nhật `v1.1.1; ADR-11, ADR-12` và `Bun 1.5.x`.
- **Bắt buộc**: chạy lại toàn bộ `bash spikes/gate-a/scripts/run-all.sh` trên Bun `1.5.0` (typecheck, Vite build, Bun.build, 23/23 `bun test`, 3/3 Playwright E2E, `check:boundary`, 7 benchmark + raw capture) và ghi kết quả vào `docs/research/gate-a/evidence.md`; các số liệu `1.4.5` ghi rõ là **superseded**.

## Consequences

- **Tích cực**: Runtime mới được kiểm chứng đầy đủ trên cùng một spike trước Gate B; governance, ADR, evidence và raw JSON đồng nhất một phiên bản Bun duy nhất; GitHub repo `https://github.com/OneTwoTen/doct-velora` đã được xác nhận (ADR-10).
- **Tiêu cực / ràng buộc**: Mọi bảng benchmark `1.4.5` trước đó không còn là con số hiện hành (vẫn lưu trong lịch sử git); `bun.lock` và artifact locally regenerated trên `1.5.0`; không được `git push` khi chưa có xác nhận riêng.
- **Giả thuyết (chưa đo)**: tương thích dài hạn của Bun `1.5.x` với Elysia `1.4.x` ngoài phạm vi local Gate A — cần re-check ở Gate B/D khi nâng dependency hoặc chuyển môi trường.

## Revisit Trigger

- Bun `1.5.x` patch/minor mới phát hành có breaking change ảnh hưởng Elysia/Bun.build/WS/SSE → chạy lại `run-all.sh` và cân nhắc ADR mới;
- Phiên bản `1.5.0` gây regression không khắc phục được trên mục tiêu macOS arm64 / Node `v22.23.1` → mở ADR amendment trước khirollback runtime bound.
