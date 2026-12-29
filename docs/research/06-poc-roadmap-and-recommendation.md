# Velora — Gate-based PoC Roadmap & Final Recommendation

> **Trạng thái**: Phase 0 planning. Mọi ước lượng effort là **planning assumptions, không phải commitment**; mọi benchmark đều `NOT RUN` (xem `05-benchmark-plan.md`).
> **Governance**: GitHub Spec Kit `specify` v1.4.2 + `.specify/memory/constitution.md`; tuân thủ `AGENTS.md` (Phase 0 = Gate A spike, chưa tạo `packages/` / CLI surface trước khi Gate A pass).

---

## 1. Gate-based Roadmap

Workflow Spec Kit áp dụng **đầy đủ, không bỏ bước** cho mỗi Gate: `/speckit-constitution` (khi cần sửa governance, kèm ADR + version bump) → `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement` → `/speckit-analyze` + `/speckit-checklist` → verify evidence → Gate review.

| Gate | Spec thư mục | Mục tiêu | Entry Criteria | Exit Criteria (đo được) | Artifacts | Spec-Kit mapping |
|---|---|---|---|---|---|---|
| **A — Feasibility Spike** | `specs/001-gate-a-feasibility-spike` | Chứng minh thin integration chạy được: Bun 1.4.5 + Elysia 1.4.34 streaming HTML/JSON + React 19.3.1 SSR + Vite 8.4.6 Environment API + guardrail `app/` ↛ `server/`; so sánh `Bun.build` control | Constitution v1.0.0 ratified; versions pinned; `STATUS: NOT RUN` recorded trước khi chạy | R1/R3/R10 đo xong (>=5 runs, raw p50/p95/p99 + variance); JSON & SSR overhead **<= 5%**; guardrail chặn `app → server`; không secret leak; quyết định Vite 8 default vs `Bun.build` có evidence | Spike code (không tạo `packages/`), raw benchmark JSON, `docs/research/` spike note, ADR nếu đổi quyết định | `/speckit-specify` → `/plan` → `/tasks` → `/implement` → `/analyze` |
| **B — Minimal Framework** | `specs/002-gate-b-minimal-framework` | Public API tối thiểu: app entry + Elysia escape hatch, route module (`config`, `loader`, `metadata`, `Page`), CSR Shell + opt-in hydration, SEO, CLI JSON contract `schemaVersion: 1` | Gate A pass; ADR-10 **Accepted** (`doct-velora` / `@doct-velora/*`) | T1–T8 pass; no-hydration route **0B framework JS**; Playwright SSR/SEO/CSR green; `doct-velora check/test/verify --json` exit `0`/`1`/`2` đúng contract | `packages/` khởi tạo (`@doct-velora/*`), CLI JSON schema, acceptance tests, lockfile | Đầy đủ 5 bước + `/checklist` |
| **C — AI-DX Slice** | `specs/003-gate-c-ai-dx-slice` | Context manifest + `VELORA_*` diagnostics + agent loop tích hợp Spec Kit 1.4.2 | Gate B pass; CLI contract ổn định | T12 pass; AI-DX ablation A1/A2/A3/A4 chạy với model/prompt/budget cố định, raw traces + variance; kết luận hoặc `INCONCLUSIVE` có evidence | AI-DX benchmark artifacts, diagnostics catalog, context manifest generator | `/constitution` (nếu sửa principle, kèm ADR) → full chain |
| **D — Realtime Hardening** | `specs/004-gate-d-realtime-hardening` | `ws`/`sse` channels: `ws.open` auth → `ws.message` schema validation → `backpressureLimit` / `getBufferedAmount()` / `drain()` / `ws.pause()` → `SIGTERM` drain | Gate B pass (có thể song song C); Auth/Policy shared service sẵn sàng | T9/T10/T11 pass; R7/R8/R9 đo xong; **WS p99 dưới mixed load SSR+API+WS** nằm trong ngưỡng đã phê duyệt hoặc có quyết định tách process bằng evidence | Realtime channel module, backpressure/drain tests, R9 report, ADR nếu tách process | Full chain + `/analyze` |

**Thứ tự đề xuất**: `A → B → (C ∥ D)`; không mở C/D trước khi B đóng contract JSON và boundary guardrail.

---

## 2. Effort Estimates — Parameterized by Team Size

> **PLANNING ASSUMPTIONS ONLY — không phải commitment, không phải estimate có số liệu lịch sử.** Naming/legal đã chốt theo ADR-10 (`doct-velora` / `@doct-velora/*`); giả định các thủ tục hành chính trước publish (GitHub org/trademark/claim scope) không chặn tiến độ, AI coding agents có sẵn ở Scenario 1, và benchmark chạy trên môi trường ổn định. Đơn vị: **người-ngày (person-days)**, bao gồm viết spec/plan/tasks, implementation, test, benchmark và gate review.

| Gate | Scenario 1: **1 Senior Full-Stack Engineer + AI Coding Agents** (assumption) | Scenario 2: **2–3 Engineers** (assumption) | Ghi chú parametrization |
|---|---|---|---|
| A — Feasibility Spike | 3–5 ngày | 2–4 ngày (ngày léo giảm nhưng tăng chi phí đồng bộ quyết định) | Spike nhỏ, should không tách quá nhiều đầu việc; 1 người giảm context-switch |
| B — Minimal Framework | 10–15 ngày | 7–11 ngày | Tách song song: route/SSR vs CLI contract vs Playwright |
| C — AI-DX Slice | 6–10 ngày + thời gian chạy ablation (phụ thuộc provider quota) | 4–7 ngày + thời gian chạy ablation | Chạy 4 arms × 6 tasks × >=3 repetitions có thể tốn wall-clock không tỉ lệ thuận với số người |
| D — Realtime Hardening | 8–12 ngày | 5–8 ngày | Backpressure + SIGTERM drain dễ lỗi race; cần 1 owner duy nhất cho channel contract |
| **Tổng Phase 0→D** | **27–42 ngày** | **18–30 ngày** | Chưa bao gồm thời gian chờ phê duyệt ADR khác / thủ tục hành chính trước publish |

**Điều chỉnh theo rủi ro**: nếu R9 (mixed load) vượt ngưỡng và phải thiết kế isolated processes, cộng thêm **5–10 ngày** (Scenario 1) / **3–6 ngày** (Scenario 2) chỉ cho Gate D — đây là lý do bắt buộc đo R9 **trước** khi thiết kế kiến trúc process.

---

## 3. Blocker & Risk Register

| ID | Loại | Blocker / Risk | Tác động | Trạng thái | Hành động / Owner |
|---|---|---|---|---|---|
| B1 | **Naming / Legal** | `velora` đã tồn tại trên npm (`14.14.1-1.0.4`), trùng nhiều repo GitHub, và `@velora-dex/sdk` dính taint supply-chain malware | Đã xử lý bằng rename/scope riêng tại ADR-10 | **CLOSED (Accepted `2026-12-29`)** | `doct-velora` (CLI/root) + `@doct-velora/*`; `npm view` trả `E404` cho `doct-velora` & `@doct-velora/core`. Trước public alpha chỉ còn thủ tục hành chính: GitHub org/repo, trademark/typosquat, claim npm scope |
| B2 | **Licensing** | `playwright` là **Apache-2.0**, không phải MIT (khác nhóm core MIT); cần xác nhận "MIT-compatible" theo `AGENTS.md` | Compliance audit | **OPEN** | Ghi rõ license thực tế trong SBOM; xác nhận Apache-2.0 được chấp nhận cho dev/test dependency; nếu không, thay bằng fixture E2E tương thích |
| B3 | **Technical** | Overhead Velora > 5% vs bare Elysia/React (R1–R5) | Phá vỡ performance budget, mất lập luận "thin integration" | **OPEN (NOT RUN)** | Đo ở Gate A; tối ưu hot path hoặc thu hẹp scope trước Gate B |
| B4 | **Technical** | Vite 8.4.6 chạy trên Node `v22.23.1` (ADR-02, không `bun --bun vite`); Environment API không tách triệt để `client`/`ssr` hoặc HMR không ổn định, `.env` double-loading | Block boundary guardrail & DX | **OPEN (NOT RUN)** | Chạy R10 với control `Bun.build`; theo H2 giữ Vite 8 nếu control không hơn > 20% hoặc thiếu Environment API; nếu thất bại → ADR đổi build strategy |
| B5 | **Technical** | WS p99 suy giảm dưới mixed load SSR+API+WS (R9) | Block single-process realtime; có thể cần tách process | **OPEN (NOT RUN)** | Đo R9 ở Gate D **trước** khi thiết kế isolated processes; quyết định bằng evidence |
| B6 | **Technical** | Backpressure `ws.pause()` / `drain()` không giải phóng đúng khi client chậm hoặc abort giữa chừng | OOM / leak / treo `SIGTERM` | **OPEN** | T10/T11 bắt buộc; instrument `getBufferedAmount()` + cleanup assertions |
| B7 | **Technical** | Hydration mismatch hoặc lộ server module vào client bundle | Vi phạm Constitution Principle VI (boundary & no secret leak) | **OPEN** | T2/T8 + guardrail block build; không được skip check để xanh CI |
| B8 | **DX / Adoption** | Không chứng minh được lợi ích AI-DX so với baseline stack | Mất lý do tồn tại của framework | **OPEN (NOT RUN)** | Ablation A1–A4 ở Gate C; nếu không có signal rõ → pivot (xem mục 4) |
| B9 | **Upstream** | API của Elysia 1.4 / Vite 8 / React 19 thay đổi giữa các patch | Drift so với pinned versions | **OPEN** | Lock exact version + integrity hash; mọi bump đi qua benchmark tối thiểu R1/R3/R10 |

---

## 4. Final Recommendation

### **Proceed with Adjusted Scope (Conditional on Gate A Pass)**

**Why viable (Tại sao khả thi)**: Bun 1.4.5 + Elysia 1.4.34 đã cung cấp HTTP router, streaming, WS upgrade và SSE với hiệu năng nền tảng tốt; React 19.3.1 cung cấp `renderToReadableStream` và hydration; Vite 8.4.6 Environment API cho phép tách `client` / `ssr` mà không tự viết bundler; Spec Kit 1.4.2 cung cấp sẵn governance cho agent. Vì vậy Velora **không cần xây lại engine**, chỉ cần một lớp *thin integration* (route registry, loader/metadata contract, boundary guardrail) cộng với **AI-DX toolchain** (`--json`, `schemaVersion: 1`, `VELORA_*` diagnostics, context manifest) — đây là phần giá trị gia tăng có thể kiểm chứng được bằng ablation, không phải lời hứa hiệu năng.

**What must be adjusted (Những gì phải điều chỉnh ngay)**:

1. **Dùng tên đã chốt theo ADR-10** (B1 đã đóng): `doct-velora` (CLI/root) + `@doct-velora/*` (`@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`), thay cho `velora` đã bị chiếm và `@velora-dex/sdk` mang taint supply-chain; "Velora" chỉ là tên ngắn trong văn xuôi. Áp dụng nhất quán khi tạo `packages/` ở Gate B; trước public alpha hoàn tất GitHub org/trademark/claim scope.
2. **Không tự xây full client router nếu TanStack Router embed được sạch**: ưu tiên nhúng TanStack Router làm client routing layer thay vì phát triển router từ đầu; nếu tích hợp phát sinh ràng buộc xấu với Vite 8 Environment API hoặc boundary guardrail, ghi ADR và giữ scope tối thiểu (CSR Shell + opt-in hydration) theo `04-mvp-spec.md`.
3. **Giữ Vite 8 Environment API làm default (chạy trên Node `v22.23.1`, không `bun --bun vite` — ADR-02), test `Bun.build` làm control** (R10): không đổi mặc định khi chưa có raw evidence >=5 runs; theo H2 chỉ đảo nếu control vượt **> 20%** mà vẫn đáp ứng environment model/boundary.
4. **Validate mixed-load WS p99 under SSR trước khi thiết kế isolated processes** (R9/Gate D): không tách process theo phán đoán; chỉ tách khi R9 cho thấy p99 vượt ngưỡng và có raw traces làm bằng chứng.
5. **Tuân thủ tuyệt đối ngân sách & guardrails**: <=5% overhead vs bare Elysia/React (R1–R5), 0B framework JS cho no-hydration routes, không custom router / UI engine / bundler / LLM runtime / multi-renderer / distributed queue, và không bao giờ skip check để CI xanh.

**When to pivot (Thời điểm chuyển hướng)**: Pivot sang **adopting TanStack Start + standalone Elysia API** nếu Gate A hoặc Gate B cho thấy một trong các tín hiệu sau:

- R1/R3/R5 overhead vượt **> 5%** sau khi đã tối ưu hot path hợp lý, hoặc không đạt 0B framework JS cho no-hydration route;
- Vite 8 Environment API + static boundary guardrail không tách được `client`/`ssr` ổn định trên Bun 1.4.5 mà `Bun.build` control cũng không cứu được;
- Chi phí tích hợp router/SSR vượt quá lợi ích (phải vá nhiều vào Elysia/React/Vite để mô phỏng hành vi có sẵn);
- Gate C ablation không cho thấy cải thiện có ý nghĩa của toolchain JSON/diagnostics so với baseline stack (A1 ≈ A4), tức là không còn lý do duy trì framework riêng;
- R9 bắt buộc phải tách process ngay từ đầu khiến "thin integration" trở thành distributed orchestration — lúc đó dùng TanStack Start cho UI/SSR và Elysia độc lập cho API/realtime là phương án thấp rủi ro hơn.

**Decision rule tóm tắt**: Gate A pass + B1 (naming/legal) đã đóng bởi ADR-10 + R1/R3 <=5% + boundary chặn chắc chắn → **tiếp tục theo Adjusted Scope**; ngược lại → **pivot sang TanStack Start + standalone Elysia API** và lưu toàn bộ raw evidence để làm ADR.
