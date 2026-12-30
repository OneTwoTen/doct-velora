# ADR-04: SSR data loading & streaming serialization

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — chọn **Option (1): Pre-flight `prepareSsr` / `app.handle(Request)` + React 19 `renderToReadableStream`**
- **Liên quan**: ADR-01, ADR-03, ADR-05, ADR-12; Risk R1, R4; Hypothesis H1, H4

## Context

Đã kiểm chứng `react 19.3.1` / `react-dom 19.3.1` (MIT) cung cấp `renderToReadableStream` + `hydrateRoot` và Suspense streaming (<https://react.dev/reference/react-dom/server>); Elysia `1.4.34` cung cấp `app.handle(Request)` để local invocation. Hai vấn đề chưa được giải quyết bằng bằng chứng:
- **R4 (status code lock-in)**: khi stream bắt đầu emit byte, HTTP status/header đã khóa; validation/server error phát sinh sau chunk không thể đổi `4xx/5xx` mà không có cơ chế dự phòng.
- **R1**: render CPU-bound có thể chặn event loop Bun, ảnh hưởng p99 WS/SSE; serialization payload trên luồng stream chưa đo.

Các giải pháp (pre-flight loader, defer stream tới `allReady`, dehydration script nhúng an toàn, error boundary) đều là **giả thuyết** ở thời điểm `2026-12-29`.

## Options Considered

1. **Pre-flight data/status trước khi mở stream + Suspense cho phần không ảnh hưởng status**: validate route & load critical data qua `app.handle(Request)` → quyết định `4xx/5xx` → mới gọi `renderToReadableStream`; lỗi sau stream bằng error boundary + telemetry.
2. **Luôn đợi `allReady` rồi flush một chunk**: status chính xác tuyệt đối nhưng đánh mất lợi ích streaming TTFB.
3. **Stream ngay, gửi lỗi trong payload/JS**: TTFB tốt nhất nhưng vi phạm semantics HTTP status, khó cho crawler/CLI/agent.
4. **Loader/action của React Router `8.5.5` / TanStack Start `1.170.3`**: phụ thuộc kết quả ADR-03, chưa chốt.

## Decision / Status

**Chưa quyết định — `Deferred to Gate A`.** Gate A phải PoC trên `bun 1.4.5` + `elysia 1.4.34` + `react-dom 19.3.1` + `vite 8.4.6` với các kịch bản: (a) validation fail → đúng 4xx trước stream; (b) suspense resolve sớm/muộn → hydration không mismatch; (c) lỗi giữa stream → error boundary; (d) đo p99 WS/SSE dưới tải SSR (H1). Không công bố con số nếu chưa có raw output (`NOT RUN`).

**Tiêu chí chấp nhận đề xuất**: H4 đạt (status đúng cho mọi lỗi pre-stream, có fallback có thể kiểm chứng cho lỗi post-stream) và H1 đạt ngưỡng p99 đã thống nhất trước khi đo.

## Consequences

- Chọn (1): cân bằng TTFB & HTTP semantics, nhưng loader phải tách rõ "critical" vs "deferred".
- Chọn (2): đơn giản, dễ debug, nhưng mất streaming — cần biện minh rõ nếu chọn.
- Chọn (3): không phù hợp contract máy-đọc được của ADR-09.

## Revisit Trigger

- Gate A đo được status lock-in không giải quyết được bằng pre-flight;
- React 19 / Bun thay đổi hành vi `renderToReadableStream` hoặc abort;
- ADR-03 chọn hệ router có data loader riêng → phải tích hợp thay vì tự thiết kế.

## Acceptance Note (2026-12-30)

Chốt **`Accepted` — chọn Option (1): Pre-flight `prepareSsr` / `app.handle(Request)` + React 19 `renderToReadableStream`** (`packages/renderer-react/src/ssr.tsx`):
- Đã kiểm chứng H4 trong Gate A & Gate B (T5/T7/T8): khóa status `404`/`500` trước khi stream, `<` → `\u003c` escape chống XSS, `0B` framework JS khi `hydration: false`, `0` hydration mismatch khi `hydration: true`, không lộ stack trace (`docs/research/gate-b/us3-rendering.md`, `docs/research/gate-b/raw/us3-rendering.json`).
- Tối ưu SSR first pull hoàn tất tại commit `6154f8d` (PR #12). Các tác động CPU-bound lên WS p99 được xử lý và theo dõi theo Revisit Trigger của [ADR-07](ADR-07.md).
