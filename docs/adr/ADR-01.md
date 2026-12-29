# ADR-01: Core thuần TS + Thin Elysia Adapter với native escape hatch

- **Ngày**: `2026-12-29`
- **Trạng thái**: `Accepted (Provisional)` — Gate A
- **Liên quan**: ADR-06, ADR-07, ADR-09; Risk R1/R3

## Context

Velora cần Bun-first, type-safe end-to-end, có WS/SSE và khả năng gọi local handler để SSR/phục vụ kiểm thử. Đã kiểm chứng `bun 1.4.5` và `elysia 1.4.34` (MIT): `.ws()` native (uWebSockets qua Bun), `sse()` generator/async-generator, plugin encapsulation `.as('scoped')`/`'global'`, `app.handle(Request)`, Standard Schema / TypeBox, Eden Treaty `@elysiajs/eden 1.4.9`. Nguồn: <https://elysiajs.com/>, <https://bun.sh/docs>.

Đồng thời brief yêu cầu tách lõi khỏi HTTP adapter để có native escape hatch — tránh khóa ứng dụng vào một abstraction mỏng làm mất đặc tính của Bun/Elysia.

## Options Considered

1. **Core thuần TS + thin Elysia adapter + native escape hatch** (chọn): logic lõi (schema, context, lifecycle) độc lập adapter; adapter map sang Elysia; người dùng luôn có thể lấy `Elysia` instance gốc để dùng `.ws()`, `sse()`, plugin trực tiếp.
2. Elysia monolith (mọi API Velora = Elysia app): ít lớp nhất nhưng dính adapter, khó thay đổi và unit-test lõi.
3. `Bun.serve()` tự xây HTTP layer: toàn quyền nhưng phải tự làm router/validation/WS/SSE → vi phạm MVP bound.
4. Hono / Node-compat adapter: mất uWebSockets qua Bun và mất Eden Treaty.

## Decision / Status

Chọn **(1)**, `Accepted (Provisional)`. Core không tự triển khai HTTP router hay WS/SSE; Elysia là HTTP runtime mặc định. Escape hatch là hợp đồng công khai (ví dụ `app.elysia` / `native()` trả về instance `1.4.34`), không phải undocumented hack. Tất cả plugin nội bộ mặc định `.as('scoped')`, chỉ opt-in `'global'`.

## Consequences

- **Tích cực**: Giữ nguyên 100% năng lực Elysia `1.4.34` + Eden `1.4.9`; `app.handle(Request)` cho phép local invocation phục vụ SSR/CLI/test; lõi test được không cần socket.
- **Tiêu cực**: Phải duy trì ranh giới adapter mỏng; nếu lạm dụng wrapper sẽ lặp lại rủi ro R3 (Eden inference suy yếu khi assembly động).
- **Nghĩa vụ Gate A**: PoC chứng minh `typeof app` vẫn suy đủ type qua adapter và escape hatch không phá encapsulation.

## Revisit Trigger

- Elysia nâng cấp major làm thay đổi `.as()`, `.ws()` hoặc `app.handle(Request)`;
- PoC Gate A cho thấy adapter bắt buộc phải dynamic-import route → làm Eden rơi về `any` (R3);
- Xuất hiện yêu cầu multi-runtime (Node/Cloudflare) vượt MVP Bun-first.
