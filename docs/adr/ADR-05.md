# ADR-05: Minimal Renderer Interface — React 19 + Zero-JS HTML validation

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — xác nhận qua Gate A & Gate B (T5/T7/T8)
- **Liên quan**: ADR-01, ADR-04; Risk R4

## Context

Brief yêu cầu SSR streaming và khả năng kiểm chứng HTML mà không phụ thuộcHydration/JS ở phía kiểm tra. Đã kiểm chứng `react 19.3.1` & `react-dom 19.3.1` (MIT): `renderToReadableStream` + `hydrateRoot`, Suspense streaming (<https://react.dev/reference/react-dom/server>). Để tránh dính cứng vào một UI engine (đồng thời tuân guardrail "no custom UI engine"), Velora cần một interface renderer tối giản với React là implementation mặc định.

## Options Considered

1. **Minimal Renderer Interface (`render(request, ctx) → ReadableStream<Uint8Array>`) + React `19.3.1` mặc định + zero-JS HTML validation** (chọn): HTML đầu ra kiểm chứng được bằng parser/assertions tĩnh (status, tag, attribute, deferred payload), không cần chạy browser JS để xác nhận cấu trúc SSR.
2. React dính trực tiếp vào core: ít lớp nhưng mất khả năng thay renderer và khó tách lõi (mâu thuẫn ADR-01).
3. Solid/Preact/vanilla template: ngoài phạm vi phiên bản đã verify, chưa có bằng chứng Phase 0.
4. Tự xây UI engine: bị `AGENTS.md` cấm.

## Decision / Status

Chọn **(1)**, `Accepted (Provisional)`. Interface chỉ gồm hợp đồng render/stream tối thiểu; mọi chi tiết status & serialization chuyển cho ADR-04. React `19.3.1` là renderer mặc định duy nhất được kiểm chứng. Zero-JS HTML validation là tiêu chí kiểm thử bắt buộc cho output SSR (không dùng headless browser làm điều kiện tiên quyết cho contract).

## Consequences

- **Tích cực**: Lõi trung lập UI, vẫn tận dụng trọn Suspense streaming của React 19; test SSR nhanh, tái lập được trong CI.
- **Tiêu cực**: Cần định nghĩa ranh giới rõ giữa "HTML validation" và "hydration correctness" — hydration vẫn phải được PoC riêng ở Gate A (ADR-04).
- **Ràng buộc**: Không tự phát triển template/UI engine; không thêm renderer khác khi chưa có Verified Facts.

## Revisit Trigger

- React nâng cấp major làm đổi `renderToReadableStream`/`hydrateRoot`;
- Gate A chứng minh zero-JS validation bỏ sót class lỗi hydration nghiêm trọng → phải bổ sung lớp kiểm thử;
- Yêu cầu chính thức hỗ trợ renderer thứ hai (khi đó mới mở ADR mới).

## Acceptance Note (2026-12-30)

Chốt **`Accepted`**: `packages/renderer-react` thực thi minimal renderer contract trên React `19.3.1`. Đã xác nhận `0B` framework JS cho route `hydration: false` (T6/T7 với JS tắt trong Playwright) và `0` hydration mismatch cho `hydration: true` (T8) (`docs/research/gate-b/us3-rendering.md`, `docs/research/gate-b/raw/us3-rendering.json`). Các Revisit Trigger giữ nguyên.
