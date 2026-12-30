# ADR-06: Standard Schema / TypeBox single source of truth + bảo toàn Eden Treaty

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — xác nhận qua Gate A, B & D (`T4`, `T9`)
- **Liên quan**: ADR-01, ADR-03, ADR-09; Risk R3

## Context

Đã kiểm chứng `elysia 1.4.34` (MIT) hỗ trợ **Standard Schema / TypeBox** cho validation và `@elysiajs/eden 1.4.9` (MIT) suy type client zero-codegen từ `typeof app` (<https://elysiajs.com/>). Đây là nền tảng trực tiếp cho yêu cầu "một nguồn chân lý schema" của brief; không cần tự xây DSL schema hay codegen client. Nguồn rủi ro là R3: nếu assembly route động/phân tán làm `typeof app` suy yếu, Eden mất type.

## Options Considered

1. **Standard Schema / TypeBox làm single source of truth + giữ nguyên Eden Treaty** (chọn): schema khai báo một lần, Elysia validate runtime, Eden suy type compile-time.
2. Zod/Valibot làm schema chính + bridge sang Elysia: khả thi qua Standard Schema nhưng thêm lớp chuyển đổi, dễ lệch type runtime/compile.
3. Tự sinh OpenAPI → codegen client: vi phạm "zero-codegen", tăng độ trễ DX.
4. Không validation, chỉ TS type: mất bảo vệ runtime & contract agent (ADR-09).

## Decision / Status

Chọn **(1)**, `Accepted (Provisional)`. Mọi route/command tiếp xúc dữ liệu dùng Standard Schema/TypeBox làm nguồn duy nhất; **không** sinh client bằng codegen; `@elysiajs/eden@1.4.9` là hợp đồng client mặc định. Assembly app phải giữ tĩnh (import rõ, không dynamic route magic) để bảo toàn `typeof app`; rule này ràng buộc trực tiếp ADR-03 và Gate A type test.

## Consequences

- **Tích cực**: Một định nghĩa cho runtime validation lẫn static type; type-safe end-to-end không bước sinh mã; tương thích hệ sinh thái Standard Schema.
- **Tiêu cực**: Phụ thuộc khả năng suy type của TypeScript qua nhiều plugin/route; cần type-level test trong CI ngay từ Gate A.
- **Ràng buộc**: Không chấp nhận giải pháp "ép type" (`as any`) để làm im lặng lỗi inference.

## Revisit Trigger

- Gate A/R3 cho thấy Eden `1.4.9` không suy được type qua thin adapter hoặc router đã chọn;
- Elysia đổi mô hình Standard Schema/TypeBox ở major mới;
- Xuất hiện yêu cầu client ngoài TS (ví dụ OpenAPI cho bên thứ ba) → cân nhắc ADR mới, không thay Eden.

## Acceptance Note (2026-12-30)

Chốt **`Accepted`**: Standard Schema / TypeBox làm nguồn chân lý duy nhất và `treaty<App>` inference được bảo toàn qua `packages/transport-elysia` (`T4`, `docs/research/gate-b/us1-app-entry.md`) cũng như `ws.message` validation trong Gate D (`T9`, `docs/research/gate-d/us1-ws-auth-schema.md`). Các Revisit Trigger giữ nguyên.
