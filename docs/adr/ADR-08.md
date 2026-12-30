# ADR-08: Context manifest — AST/compiler vs runtime registration

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — chọn **Option (3): Hybrid** (runtime registration làm nguồn chân lý; AST scan chỉ phục vụ kiểm tra biên & context manifest tĩnh)
- **Liên quan**: ADR-01, ADR-03, ADR-06, ADR-07, ADR-09; Risk R6

## Context

Velora cần một "context manifest" mô tả route, schema, plugin scope và dependency để phục vụ CLI, tooling AI và SSR. Elysia `1.4.34` có plugin encapsulation `.as('scoped')` / `'global'`, và Eden `1.4.9` suy type từ `typeof app` (<https://elysiajs.com/>). Câu hỏi chưa có lời giải bằng bằng chứng: sinh manifest bằng **AST/compiler** (không cần chạy app) hay **runtime registration** (đăng ký khi app khởi tạo)? Cả hai đều là giả thuyết ở `2026-12-29`; chưa có thử nghiệm trên file-based route + scoped plugin.

Rủi ro R6: nếu auto-register mọi context thành global sẽ phá isolation của Elysia và làm manifest không đoán trước được.

## Options Considered

1. **Runtime registration**: manifest thu thập từ app instance đã assemble — khớp 100% với `typeof app`/Eden và `.as('scoped'|'global')`; nhược: phải import/execute module để lấy metadata, chậm hơn cho CLI tĩnh, có nguy cơ chạy side-effect.
2. **AST/compiler scan**: đọc source sinh manifest tĩnh, không execute; nhược: dễ lệch với dynamic import/type-level schema, phải xử lý Standard Schema/TypeBox và scope semantics chính xác.
3. **Hybrid (runtime làm nguồn chân lý, AST chỉ để index/tăng tốc)**: giảm rủi ro lệch nhưng vẫn giữ chi phí bảo trì hai đường.

## Decision / Status

**Chưa quyết định — `Deferred to Gate B`.** Gate B PoC phải so sánh trên cùng fixture có nested route, Standard Schema/TypeBox và `.as('scoped')`/`'global'`: độ chính xác manifest, chi phí type-check, khả năng hoạt động không execute code, và tương thích với ADR-07 nếu realtime bị isolate sang process riêng. Mặc định tạm thời trong Gate A: **không coi manifest là nguồn chân lý**; mọi hợp đồng đi qua runtime app/Eden (ADR-06) và CLI contract (ADR-09).
Nguyên tắc cứng: mặc định `scoped`, chỉ opt-in `global` (giảm R6), bất kể cơ chế manifest.

## Consequences

- Chọn (1): nhất quán tuyệt đối với Eden & Elysia, nhưng tooling tĩnh phải chạy app.
- Chọn (2): CLI/agent đọc nhanh không side-effect, nhưng rủi ro drift với runtime → cần kiểm tra chéo trong CI.
- Chọn (3): cân bằng nhưng tăng diện tích bảo trì; chỉ chọn nếu (1) và (2) đều không đạt tiêu chí.

## Revisit Trigger

- Gate B PoC chứng minh AST không tái tạo đúng scope/schema của Elysia;
-Cli/AI workflow (ADR-09) yêu cầu manifest không execute code;
- ADR-07 chuyển sang multi-process → manifest phải cross-process;
- Thay đổi ADR-03 làm thay đổi cách assembly route.

## Acceptance Note (2026-12-30)

Chốt **`Accepted` — chọn Option (3): Hybrid**:
- PoC Gate B (`docs/research/gate-b/raw/adr-poc.json`) xác nhận `staticSchemaFaithful: false`: AST không thể tái tạo chính xác mọi ngữ nghĩa schema/macro của Elysia, nên **runtime registration giữ vai trò nguồn chân lý** (mặc định `.as('scoped')`, chỉ opt-in `'global'`).
- Đồng thời, Gate B US4 (boundary guardrail AST với TypeScript `7.1.2`) và Gate C US1 (`doct-velora context --scope ...`, giảm `81.82%` số file, `p50 0.444 ms` macOS / `0.668 ms` Linux x64) chứng minh quét tĩnh không execute code là bắt buộc cho CI và AI agent (`docs/research/gate-c/us1-context-manifest.md`, `docs/research/gate-c/raw/us1-context.json`). Các Revisit Trigger giữ nguyên.
