# ADR-10: Chốt tên phân phối `doct-velora` (đã giải quyết release blocker)

- **Ngày**: `2026-12-29`
- **Trạng thái**: **Accepted** — resolved by user decision on `2026-12-29` (release blocker đóng)
- **Liên quan**: ADR-09; Risk R5

## Context

Kiểm chứng ngày `2026-12-29` trên npm registry & GitHub cho thấy danh tính `velora` **không còn khả dụng**:
- Package `velora` **đã tồn tại** ở dải phiên bản `14.14.1-1.0.4` (MIT).
- `@velora/core` hiện **404 (unclaimed)** — nhưng không được coi là đã sở hữu.
- `@velora-dex/sdk` (VeloraDEX) từng là mục tiêu trong một cuộc tấn công supply-chain malware nổi tiếng → **rủi ro nhầm lẫn thương hiệu / taint bảo mật** khi dùng tên gần `velora` cho package SDK/framework.
- Nhiều repo GitHub trùng tên `velora`: `get-velora/velora`, `Achronus/velora`, `aryan-salemababdi/Velora`.

Điều này mâu thuẫn trực tiếp với giả định A11 trong `01-feasibility-report.md` (**Contradicted**). Đây không phải rủi ro hiệu năng có thể hoãn tới Gate B: publish nhầm tên dẫn tới typosquat/hiểu nhầm, hoặc phát hành nhầm vào package của bên thứ ba.

## Options Considered

1. **Chốt tên/định danh mới hoặc claim npm org scope riêng (`@velora/...` nếu đủ điều kiện & được cấp) TRƯỚC public alpha; kiểm tra GitHub/org/trademark và khóa danh sách package trong constitution/CLI** (chọn): loại trừ va chạm, tạo ranh giới rõ với `@velora-dex/sdk`.
2. Giữ tên `velora` và hy vọng đàm phán chuyển nhượng: không chắc chắn, chặn mọi publish, rủi ro pháp lý/thương hiệu.
3. Publish dưới `velora-framework` / `velora-dev` không scoped: vẫn gần `@velora-dex/sdk` và dễ typosquat; không giải quyết triệt để R5.
4. Không đặt tên vội, chờ Gate B: để ngỏ khoảng trống cho bên khác chiếm `@velora/core` và làm tăng taint.

## Decision / Status

**Accepted (2026-12-29, user decision).** Tên phân phối chính thức là **`doct-velora`**:

- CLI / root package: `doct-velora`
- Các package scoped: `@doct-velora/*`, ví dụ `@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`.
- **"Velora"** có thể tiếp tục là tên gọi không chính thức / tên ngắn trong văn xuôi và tài liệu; không dùng làm tên npm package hay npm scope.

Danh tính này tách biệt hoàn toàn khỏi `velora` (đã chiếm) và `@velora-dex/sdk` (taint supply-chain), nên **xóa bỏ npm name collision làm release blocker (B1 / R5)**. Trong Gate A, mọi artifact nội bộ vẫn dùng placeholder trung tính, chưa publish public.

### Live npm availability verification — `2026-12-29` (Asia/Saigon)

| Lệnh | Kết quả | Exit |
| --- | --- | --- |
| `npm view doct-velora version` | `E404` — `404 Not Found - GET https://registry.npmjs.org/doct-velora - Not found`; `'doct-velora@*' is not in this registry.` | `1` |
| `npm view @doct-velora/core version` | `E404` — `404 Not Found - GET https://registry.npmjs.org/@doct-velora%2fcore - Not found`; `'@doct-velora/core@*' is not in this registry.` | `1` |

Cả root package lẫn scope `@doct-velora` đều **chưa được đăng ký (404 / available)** trên registry công khai tại thời điểm kiểm chứng.

**GitHub repository (đã xác nhận `2026-12-29`, user directive)**: `https://github.com/OneTwoTen/doct-velora` — remote `origin` đã cấu hình trên branch `main`; mục hành chính về repo GitHub đã **đóng** (không còn pending). Chưa `git push` cho tới khi có xác nhận riêng của người dùng.

**Pre-publish administrative steps (vẫn còn nếu phát hành công khai)**: rà soát trademark/typosquat, sau đó claim/đăng ký npm scope `@doct-velora` trước publish đầu tiên. Đây là thủ tục hành chính trước public alpha, **không còn là blocker naming/legal đang mở** cho Gate A/B.

## Consequences

- **Tích cực**: Loại bỏ R5/B1 trước khi có người dùng/agent tải nhầm; bảo vệ uy tín supply-chain; contract lỗi `VELORA_*` (ADR-09) gắn với danh tính duy nhất `doct-velora`.
- **Tiêu cực**: Có thể phải đổi tên hiển thị/đường dẫn repo/tài liệu đã dùng `Velora`; tốn chi phí nhận diện ban đầu; mọi import path trong API sketches trước đây là biểu tượng nay quy về `@doct-velora/*`.
- **Ràng buộc**: Không publish lên npm công khai cho tới khi hoàn tất các bước hành chính nêu trên (GitHub org/trademark/claim scope); mọi thay đổi tên sau alpha là breaking change.

## Revisit Trigger

- npm/GitHub/trademark tra cứu phát hiện xung đột với `doct-velora` hoặc `@doct-velora/*` trước khi claim → kích hoạt phương án rename;
- Phát hiện package typosquat mới mang tên gần `doct-velora` / Velora / VeloraDEX → rà soát lại ngay;
- Chủ sở hữu `velora` trên npm chủ động chuyển nhượng hoặc có thỏa thuận rõ ràng (kèm bằng chứng) → đánh giá lại chỉ khi muốn đổi thương hiệu (không bắt buộc).
