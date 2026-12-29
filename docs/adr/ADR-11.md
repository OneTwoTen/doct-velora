# ADR-11: Bắt buộc 4 trụ cột hoàn thiện cho mọi đầu mục tính năng (Tài liệu, Test, Benchmark, Đánh giá)

- **Ngày**: `2026-12-29`
- **Trạng thái**: **Accepted** (`2026-12-29`, user directive; sửa đổi Constitution `v1.0.0` → `v1.1.0`)
- **Liên quan**: `.specify/memory/constitution.md` (Principle VIII, v1.1.0), `AGENTS.md`, `.specify/templates/{spec,plan,tasks}-template.md`, `specs/001-gate-a-feasibility-spike/`, ADR-09, ADR-10

## Context

Yêu cầu quản trị mới từ người dùng (`2026-12-29`): **"thêm yêu cầu các đầu mục tính năng cần có tài liệu, test, benchmark đầy đủ chi tiết và đánh giá"** — mọi đầu mục tính năng (feature item / user story / đầu mục trong `tasks.md`) phải có đủ 4 trụ cột hoàn thiện trước khi được coi là Done hoặc đi qua bất kỳ Gate nào.

Khoảng trống hiện tại trong `v1.0.0`:

- Principle IV (Evidence-First) bắt buộc benchmark có bằng chứng tái lập cho mọi *performance claim*, nhưng không bắt buộc **mỗi đầu mục tính năng** phải có benchmark + đánh giá riêng, kể cả khi không đưa ra tuyên bố hiệu năng.
- Principle VI (Test-First) và VII (Spec-Driven) bảo vệ tính toàn vẹn test/quy trình, nhưng document/evidence thường được gom chung cuối Gate (Phase 8) thay vì gắn trực tiếp với từng user story, làm khó truy vết và dễ bỏ sót.
- `tasks-template.md` ghi `Tests are OPTIONAL`, mâu thuẫn với yêu cầu hoàn thiện từng đầu mục; `spec-template.md` và `plan-template.md` chưa có ma trận bắt buộc 4 trụ cột.

Theo `AGENTS.md` và Constitution Governance, mọi sửa đổi Constitution phải đi kèm **ADR + semantic version bump**. Đây là thêm nguyên tắc mới và mở rộng đáng kể quality gate → **MINOR bump `1.0.0` → `1.1.0`**.

## Options Considered

1. **Thêm Principle VIII độc lập, NON-NEGOTIABLE + ma trận 4 trụ cột trong spec/plan/tasks template và Gate A artifacts** (chọn): truy vết rõ ràng từng đầu mục; không làm suy yếu các nguyên tắc hiện có; tự động hóa được bằng checklist và Gate review.
2. Chỉ bổ sung vào Principle IV/VI mà không bump version, không thêm ADR: vi phạm governance rule (`AGENTS.md`), thiếu truy vết và dễ bị hiểu là "chỉ khi có performance claim".
3. Cho phép ngoại lệ mặc định (bỏ benchmark/evaluation nếu story nhỏ): làm mất tính bắt buộc và tạo tiền lệ "Done nhưng thiếu trụ cột", đúng lỗi cần sửa.

## Decision / Status

**Accepted (2026-12-29, user directive).** Mọi **đầu mục tính năng** (user story, feature item, hoặc nhóm task triển khai một khả năng độc lập) PHẢI hoàn thành đủ 4 trụ cột dưới đây trước khi đánh dấu Done hoặc qua bất kỳ Gate / PR review nào:

1. **Tài liệu (Documentation)**: kiến trúc & luồng xử lý; contract/API (input/output, status, lỗi, schema); cấu hình (biến môi trường, phiên bản phụ thuộc, cờ chạy); giới hạn đã biết (known limits/risk, phạm vi local-only hay distributed); hướng dẫn chạy tái lập (lệnh chính xác, điều kiện tiên quyết, cách xác minh kết quả).
2. **Test (Testing)**: unit, integration, edge cases/error paths, và E2E/browser khi có UI/SSR/realtime; fixture cô lập; **không skip/disable/weaken/delete** test hay check (Principle VI); ghi rõ lệnh chạy + exit status, tuyệt đối không bỏ qua lỗi để xanh CI.
3. **Benchmark (Benchmarking)**: kịch bản đo tái lập (workload, số iterator/connection, warm-up); phiên bản phần mềm (Bun/Elysia/React/Vite/...), phần cứng/OS (`uname -a`), lệnh chạy; **số liệu thô** (throughput, p50/p95/p99, memory/CPU, hoặc build time/bundle size/hydration time tùy tính năng) so với **baseline**; nếu chưa chạy hoặc không áp dụng thì PHẢI ghi rõ `NOT RUN` / `N/A` kèm lý do cụ thể — không ước lượng, không bịa số (Principle IV).
4. **Đánh giá (Evaluation)**: phân tích trade-off; đối chiếu từng acceptance criterion & performance budget; rủi ro/nút thắt phát hiện được; và **kết luận khuyến nghị** theo một trong bốn mức `Pass` / `Adjust` / `Defer` / `Reject` kèm căn cứ và evidence path.

### Enforcement

- Constitution: thêm **Principle VIII. Per-Feature Completeness (NON-NEGOTIABLE)**, version `1.1.0`, Last Amended `2026-12-29`; mọi Gate review/PR kiểm tra 4 trụ cột trước khi chuyển trạng thái Done.
- Spec Kit templates: `spec-template.md`, `plan-template.md`, `tasks-template.md` đều có mục **Per-Feature Completeness Matrix (Docs / Tests / Benchmarks / Evaluation)**; `tasks-template.md` bỏ tính chất "OPTIONAL" của test và yêu cầu 4 task nhóm rõ ràng cho mỗi user story.
- Gate A: `spec.md` thêm `FR-014` + `SC-008`; `plan.md` cập nhật Constitution Check `v1.1.0` + Per-Feature Deliverable Matrix US1–US5; `tasks.md` thêm đủ 4 trụ cột cho từng US1–US5 và Phase 8.

## Consequences

- **Tích cực**: loại bỏ tình trạng "xong code nhưng thiếu bằng chứng" ở mức từng đầu mục; dễ truy vết khi audit Gate; buộc đánh giá trade-off và rủi ro được ghi lại thay vì nằm ngầm; nhất quán với Principle IV & VI.
- **Tiêu cực / chi phí**: tăng số task và artifact cho mỗi user story; với tính năng không liên quan hiệu năng vẫn phải viết benchmark dạng `N/A` có lý do + evaluation, tốn công ghi chép hơn.
- **Ràng buộc**: `NOT RUN` / `N/A` chỉ hợp lệ khi có lý do rõ ràng và được ghi trong artifact của chính đầu mục đó; không dùng `NOT RUN` để che thiếu sót có thể chạy được. Không được sửa ADR-11 để "che" kết quả PoC trái chiều — mở ADR mới hoặc amendment có ngày + phiên bản (theo ADR README).

## Revisit Trigger

- Một Gate review phát hiện đầu mục Done nhưng thiếu một trong 4 trụ cột mà không có `NOT RUN`/`N/A` hợp lệ → rà soát lại quy trình enforcement, không nới lỏng nguyên tắc.
- Chi phí tuân thủ làm chậm Gate A/B vượt mức chấp nhận được của người dùng → chỉ xem xét điều chỉnh bằng ADR amendment mới có ngày + version bump, không âm thầm bỏ trụ cột.
