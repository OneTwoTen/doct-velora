# Giới thiệu Velora

**Velora** (tên phân phối `doct-velora`, theo [ADR-10](/adr/ADR-10)) là một framework web Bun-first lấy backend làm nền tảng, ưu tiên type-safety end-to-end, realtime nguyên bản và trải nghiệm phát triển hướng tới tác nhân AI (AI-DX). Trang này là cổng tài liệu kỹ thuật của kho `doct-velora`: gồm hướng dẫn, [Quyết định Kiến trúc (ADR)](/adr/), và [Nghiên cứu / bằng chứng Gate](/research/01-feasibility-report).

## Định hướng cốt lõi

Hiến pháp Velora (`v1.1.1`, `.specify/memory/constitution.md`) thiết lập các nguyên tắc không đổi:

- **Backend-First & Thin Boundary**: lõi Bun `1.5.x` + Elysia `1.4.x`, có native escape hatch thay vì lớp abstraction giả tính di đa nền tảng.
- **Realtime-Native**: WebSocket và SSE là primitive hạng nhất, phải khai báo rõ ngữ nghĩa local/phân tán, backpressure và hủy kết nối.
- **AI-First DX**: CLI phát JSON/NDJSON xác định trên `stdout`, log người trên `stderr`, mã lỗi `VELORA_*` ổn định.
- **Evidence-First**: không công bố số liệu hiệu năng khi chưa có raw output, phiên bản chính xác, lệnh chạy và môi trường; cái gì chưa chạy ghi `NOT RUN`.
- **Compile-Time-First & Minimal Overhead**: quét route, manifest và kiểm tra ranh giới tại build/startup, không ở hot path request.
- **4 trụ cột hoàn thiện (ADR-11)**: Documentation + Tests + Benchmarks + Evaluation cho mọi đầu mục tính năng trước khi được coi là Done hoặc thoát Gate.

## Các gói trong monorepo

Dưới Bun workspaces (`packages/*`, `examples/gate-b-fixture`), danh tính phân phối là `doct-velora` (bin `doct-velora`) cùng bốn gói mỏng `@doct-velora/*`; chiều phụ thuộc không chu trình (`cli → {core, transport-elysia, renderer-react}`, `transport-elysia → core`, `renderer-react → core`, `core → none`):

| Gói | Vai trò |
| --- | --- |
| `@doct-velora/core` | Registry route module, renderer interface, quét ranh giới server/client (`scanBoundary`), contract lõi — không phụ thuộc gói nội bộ nào khác. |
| `@doct-velora/transport-elysia` | Thin adapter bao `elysia@1.4.34`, giữ nguyên escape hatch native của Bun/Elysia. |
| `@doct-velora/renderer-react` | `VeloraRenderer` trên `react@19.3.1` / `react-dom@19.3.1` với `renderToReadableStream`, SSR streaming & Zero-JS shell. |
| `@doct-velora/cli` | Bin `doct-velora` với `context`, `diagnostics`, `check`, `test`, `verify` theo contract JSON/NDJSON `schemaVersion: 1`. |

Chi tiết xem [Kiến trúc & Các gói](/guide/architecture) và [Gate B US6 — Build & Đóng gói](/research/gate-b/us6-packaging).

## Lộ trình theo Gate

- **Phase 0 — Nghiên cứu & Kiến trúc**: khảo sát tính khả thi, ma trận quyết định, sơ đồ kiến trúc, kế hoạch benchmark (`docs/research/01-*` … `06-*`).
- **Gate A — Feasibility Spike**: đã `PASS` sau khi chạy lại trên Bun `1.5.0` (T001–T060); 5 user story US1–US5 có đủ 4 trụ cột, xem [Gate A Evidence](/research/gate-a/evidence).
- **Gate B — Minimal Framework**: `PASS` (đã tối ưu SSR hot path, chuyển sang toolchain 100% Bun theo [ADR-13](/adr/ADR-13) và hardening P0/P1: `PolicyHook`, hard loader timeout, streaming backpressure/cancel, `Bun.env`/`import.meta.env`/`tsconfig.json` boundary guard, CLI `test`/`verify` tổng quát hóa, benchmark budget gate); xem [Gate B Evidence](/research/gate-b/evidence).
- **Gate C — AI-DX Slice**: `PASS` (scoped `context` manifest, catalog `VELORA_*` đầy đủ 16 mã, `--format json|ndjson`, T12 loop, ablation scorer; live LLM ablation `NOT RUN` / `INCONCLUSIVE`); xem [Gate C Evidence](/research/gate-c/evidence).
- **Gate D — Realtime Hardening**: `PASS` (WS `T9`/`T10`: `ws.open` policy, `ws.message` schema validation, bounded backpressure + `drain()` + close `1013`; SSE `R8`: pre-stream auth + exact-once abort cleanup; `T11`: `app.shutdown()`, `RealtimeRegistry`, `attachSignalShutdown`; benchmark `R7`/`R8`/`R9`); xem [Gate D Evidence](/research/gate-d/evidence).

Các quyết định còn mở (ví dụ [ADR-07](/adr/ADR-07), [ADR-08](/adr/ADR-08)) chỉ được chốt khi có PoC/đo lường thực tế. Xem [Bắt đầu nhanh](/guide/quickstart) để chạy bộ kiểm chứng tại local.
