# ADR-03: Thin file-based router vs TanStack Router vs React Router v8

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — chọn **Option (1): Thin static route registry trên Elysia** (TanStack/React Router PoC giữ trạng thái `NOT RUN`)
- **Liên quan**: ADR-01, ADR-02, ADR-06; Risk R3, R7; Hypothesis H3

## Context

Cần chiến lược routing cho SSR + client hydration, tương thích Vite `8.4.6` và không làm suy yếu Eden Treaty `@elysiajs/eden 1.4.9` (`typeof app`). Đã kiểm chứng:
- `@tanstack/react-router 1.172.1` + `@tanstack/react-start 1.170.3` (MIT): generic type safety mạnh, SSR chọn lọc per-route (`ssr: true/false`), Vite-native. Nguồn: <https://tanstack.com/start>.
- `react-router 8.5.5` (MIT): loader/action trưởng thành, Single Fetch, Vite plugin + `createRequestHandler`, nhưng gắn chặt với Vite manifest riêng. Nguồn: <https://reactrouter.com/>.
- Một router mỏng tự xây theo file-system là khả thi về mặt kỹ thuật nhưng **chưa có bằng chứng** giữ nguyên type inference khi assembly route động (R3).

Guardrail `AGENTS.md` cấm "custom HTTP router"; phạm vi được xét ở đây là **route/UI mapping layer**, không thay thế HTTP router của Elysia `1.4.34`.

## Options Considered

1. **Thin file-based router** (đề xuất PoC trước): assembly tĩnh, ưu tiên `typeof app` đầy đủ, trung lập bundler; tự làm param/search types & nested layout.
2. **TanStack Router `1.172.1` + Start `1.170.3`**: type safety & SSR per-route tốt nhất; cần kiểm tra bridge với Eden không gây đụng hệ type.
3. **React Router `8.5.5`**: loader/action chín; khóa Vite manifest (R7), kém trung lập hơn.
4. Không routing (single handler): chỉ đủ cho spike, không đáp ứng sản phẩm.

## Decision / Status

**Chưa quyết định — `Deferred to Gate A`.** Không chọn mặc định vì tiêu chí quyết định là R3/H3 chỉ có thể đo bằng PoC. Gate A phải chạy ít nhất: `tsc --noEmit` + type-level assertion trên params/body/search, SSR per-route, và kiểm tra manifest Vite.

**Tiêu chí chấp nhận đề xuất**: Không có `any` ở hợp đồng route; `typeof app` của Eden suy đủ; không phát sinh khóa manifest ngoài ADR-02; tổng glue code nhỏ hơn ngưỡng thỏa thuận.

## Consequences

- Nếu chọn (1): kiểm soát tối đa type & assembly, nhưng đội phải bảo trì nested layout/param parsing.
- Nếu chọn (2): giảm code tự làm, nhưng chấp nhận hai hệ type song song (Eden + TanStack) cần bridge rõ ràng.
- Nếu chọn (3): tận dụng loader/action, nhưng chấp nhận R7 và khả năng phải review ADR-02.

## Revisit Trigger

- PoC Gate A chứng minh (1) làm Eden rơi về `any` hoặc tốn quá nhiều type utilities;
- Một trong hai thư viện nâng cấp major làm đổi API Vite/SSR;
- Yêu cầu nested layout + search-param validation vượt khả năng router mỏng.

## Acceptance Note (2026-12-30)

Chốt **`Accepted` — chọn Option (1): Thin static route registry trên Elysia** (`packages/core` registry + `packages/transport-elysia`):
- Đáp ứng T1/T4 trong Gate B (`docs/research/gate-b/us2-route-registry.md`, `docs/research/gate-b/raw/us2-registry.json`, startup `p50 0.047 ms` trên macOS / `0.199 ms` trên Linux x64), giữ nguyên `typeof app` / `treaty<App>` inference không dùng `as any`, và không khóa Vite manifest ngoài ADR-02.
- **Minh bạch `NOT RUN`**: PoC so sánh trực tiếp với `@tanstack/react-router` / `@tanstack/react-start` và `react-router 8.5.5` vẫn giữ trạng thái `NOT RUN`; không tuyên bố vượt trội về tính năng so với hai router đó. Các Revisit Trigger giữ nguyên.
