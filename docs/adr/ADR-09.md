# ADR-09: Contract CLI JSON/NDJSON deterministic + mã `VELORA_*` ổn định

- **Ngày**: `2026-12-29` (chốt `Accepted` ngày `2026-12-30`)
- **Trạng thái**: **Accepted** (`2026-12-30`) — xác nhận qua Gate B (`T3`) & Gate C (`US1`–`US4`, `17` mã `VELORA_*`)
- **Liên quan**: Spec Kit `1.4.2` / `--integration agy`; Risk R4; ADR-08

## Context

Velora hướng tới AI-native DX: `specify 1.4.2` (MIT) hỗ trợ `--integration agy` (Google Antigravity) cùng `claude`, `codex`, `gemini`, `copilot`, với `.specify/memory/constitution.md` và `specs/<NNN-feature>/spec.md|plan.md|tasks.md` (<https://github.com/github/spec-kit>); hướng dẫn chung tại <https://agents.md/>. Nếu CLI in text tự do, agent phải parse mềm → dễ hiểu sai lỗi/artifact. Cần khóa contract máy-đọc được **trước** khi mở bề mặt CLI (AGENTS.md: chưa xây CLI surface trước Gate A).

## Options Considered

1. **JSON (một object/lệnh) + NDJSON (stream/log) deterministic + mã lỗi/Telemetry `VELORA_*` ổn định** (chọn): tách `stdout` (dữ liệu) / `stderr` (diagnostic), exit code rõ, schema version, không prose xen lẫn.
2. Chỉ text màu/ human-readable: dễ đọc với người nhưng không ổn định cho agent & CI.
3. Tự thiết kế binary protocol: thừa thãi, khó debug, không tương thích workflow Spec Kit.
4. Để mỗi agent tự parse output tùy biến: dẫn tới drift, vi phạm P5.

## Decision / Status

Chọn **(1)**, `Accepted (Provisional)`. Mọi command tương lai phát output theo contract: `stdout` là JSON hoặc NDJSON hợp lệ (có `schemaVersion`), `stderr` dành cho diagnostic không làm ô nhiễm dữ liệu; mã định danh ổn định tiền tố `VELORA_*` (ví dụ nhóm `VELORA_E_*` cho lỗi, `VELORA_W_*` cho cảnh báo), không đổi nghĩa giữa các patch version. Contract này là input trực tiếp cho manifest (ADR-08) và báo cáo lỗi SSR stream (ADR-04). Gate A chỉ validate contract trên spike, **không** xây CLI surface đầy đủ.

## Consequences

- **Tích cực**: Agent/CI parse chính xác, truy vết lỗi về mã ổn định, dễ tích hợp Spec Kit artifacts.
- **Tiêu cực**: Cần kỷ luật giữ `stdout` sạch (kể cả khi thư viện third-party log), và duy trì bảng mã `VELORA_*` như một phần contract công khai.
- **Ràng buộc**: Không thêm log prose vào `stdout`; mọi thay đổi mã có nghĩa là breaking change phải qua ADR/new version.

## Revisit Trigger

- Spec Kit hoặc integration `agy` áp đặt format artifact khác → bổ sung adapter, không bỏ JSON/NDJSON;
- Gate A/B cho thấy cần mã mới cho lỗi stream/isolation (R1/R4/R6);
- Xuất hiện yêu cầu interactive TTY → định nghĩa chế độ riêng, vẫn giữ `--json` mặc định cho agent.

## Acceptance Note (2026-12-30)

Chốt **`Accepted`**: `doct-velora` CLI (`packages/cli`) phát JSON/NDJSON deterministic `schemaVersion: 1` trên `stdout`, human logs trên `stderr`, exit code `0`/`1`/`2` (`T3`, `docs/research/gate-b/us5-cli-contract.md`; `US3`, `docs/research/gate-c/us3-ndjson-workflow.md`), cùng catalog `17` mã `VELORA_*` ổn định (cập nhật tại commit `1e5cd8a`, PR #11). Live LLM ablation (`A1–A4 × P1–P6`) vẫn giữ trạng thái `NOT RUN` / `INCONCLUSIVE`.
