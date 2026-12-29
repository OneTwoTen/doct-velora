# ADR-07: Realtime broker & process isolation

- **Ngày**: `2026-12-29`
- **Trạng thái**: `Deferred to Gate A/B` (đo p99 ở Gate A, chốt ở Gate B)
- **Liên quan**: ADR-01, ADR-04; Risk R1; Hypothesis H1, H6

## Context

`elysia 1.4.34` (MIT) trên `bun 1.4.5` có `.ws()` native (uWebSockets qua Bun) và `sse()` generator/async-generator, dùng chung schema/context với HTTP (<https://elysiajs.com/>, <https://bun.sh/docs>). Tuy nhiên **chưa có đo lường** mức độ ảnh hưởng của React 19 SSR CPU-bound lên p99 frame WS/SSE khi chạy cùng process (R1). Giả thuyết H6 (tách broker sang worker/process riêng giảm p99) cũng chưa được kiểm chứng. Không được khẳng định số liệu p99 khi chưa có raw output.

## Options Considered

1. **Single-process Elysia `.ws()` + `sse()` trước, có đo p99 dưới tải SSR** (đề xuất làm baseline Gate A): đơn giản nhất, chung auth/schema, không thêm IPC.
2. **Tách realtime broker sang worker/process riêng**: cô lập CPU SSR khỏi event loop realtime; đổi lại thêm IPC, bridge auth, độ phức tạp deploy.
3. **SSE-only**: bỏ bidirectional; không đáp ứng đầy đủ realtime.
4. **Redis/pub-sub hoặc distributed queue**: nằm ngoài MVP bound của `AGENTS.md` → loại ở Phase 0.

## Decision / Status

**Chưa quyết định — `Deferred to Gate A/B`.** Gate A: đo p99 WS/SSE khi SSR tải nặng trên cùng process (ghi lệnh, raw output, phần cứng/HĐH; nếu chưa chạy ghi `NOT RUN`). Gate B: nếu p99 vượt ngưỡng đã định trước và H6 được chứng minh bằng đo so sánh, chuyển sang (2); ngược lại giữ (1). Mọi option phải dùng `.ws()`/`sse()` của Elysia, không tự xây giao thức.
Lưu ý thêm từ ADR-04: nếu thiết kế pre-flight/streaming làm tăng thời gian giữ CPU, phải đo lại R1 sau khi ADR-04 chốt.

## Consequences

- Nếu giữ (1): vận hành một process, DX "một command" trọn vẹn, nhưng chấp nhận rủi ro R1 nếu ngưỡng p99 không đạt.
- Nếu chuyển (2): p99 ổn định hơn (giả thuyết), nhưng phải định nghĩa lại auth/context manifest (ADR-08) qua ranh giới process.
- Không được dùng distributed queue ở Phase 0.

## Revisit Trigger

- Gate A p99 WS/SSE vượt ngưỡng dưới tải SSR;
- Gate B đo so sánh (1) vs (2) cho thấy H6 đúng;
- ADR-04 chọn chiến lược streaming làm thay đổi đáng kể tải CPU;
- Elysia/Bun nâng cấp thay đổi `.ws()` hoặc `sse()`.
