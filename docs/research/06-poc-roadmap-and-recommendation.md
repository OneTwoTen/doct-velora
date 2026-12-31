# Velora — Gate-based PoC Roadmap & Final Recommendation

> **Trạng thái (cập nhật `2026-12-30`)**: **Gates A–F đều đã triển khai và đạt `PASS`** (`specs/001`–`006`; `private: true`, chưa publish npm), toàn bộ **ADR-01–14 đã `Accepted`** (xem `docs/adr/README.md`). Các mục còn lại trước public alpha (chỉ còn phụ thuộc hạ tầng ngoài/credentials/hành chính npm) được theo dõi tại `docs/guide/releasing.md` và `docs/research/gate-f/evidence.md`. Các ước lượng effort bên dưới là **planning assumptions lịch sử của Phase 0, không phải commitment**.
> **Governance**: GitHub Spec Kit `specify` v1.4.2 + `.specify/memory/constitution.md` (`v1.1.1`, ADR-11, ADR-12) + 100% Bun `1.5.0` toolchain (ADR-13, ADR-14).

---

## 1. Gate-based Roadmap

Workflow Spec Kit áp dụng **đầy đủ, không bỏ bước** cho mỗi Gate: `/speckit-constitution` (khi cần sửa governance, kèm ADR + version bump) → `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement` → `/speckit-analyze` + `/speckit-checklist` → verify evidence → Gate review.

| Gate | Spec thư mục | Trạng thái (`2026-12-30`) | Mục tiêu | Exit Criteria / Bằng chứng chính | Artifacts |
| --- | --- | --- | --- | --- | --- |
| **A — Feasibility Spike** | `specs/001-gate-a-feasibility-spike` | **PASS** | Chứng minh thin integration chạy được: Bun `1.5.0` + Elysia `1.4.34` + React `19.3.1` SSR + Vite `8.4.6` vs `Bun.build` control; guardrail `app/` ↛ `server/` | 23/23 unit + 3/3 E2E; 0 leak; R1/R3/R10 & 4-pillar US1–US5 hoàn tất; Linux x64 100% Bun re-run ở PR #10 | `spikes/gate-a/`, `docs/research/gate-a/evidence.md` |
| **B — Minimal Framework** | `specs/002-gate-b-minimal-framework` | **PASS** | Public API tối thiểu: app entry + Elysia escape hatch, route module, CSR Shell + opt-in hydration, SEO, CLI JSON contract `schemaVersion: 1` | T1–T8 **122/122 pass**; `hydration: false` = `0B` framework JS; SBOM MIT-compatible; ADR-13 (100% Bun) | `packages/*`, `examples/gate-b-fixture/`, `docs/research/gate-b/evidence.md` |
| **C — AI-DX Slice** | `specs/003-gate-c-ai-dx-slice` | **PASS** (live LLM `NOT RUN`) | Scoped context manifest (`doct-velora context`) + `VELORA_*` diagnostics + NDJSON workflow + T12 loop | **62/62 pass**; 0 LLM SDK runtime deps; live ablation `A1–A4 × P1–P6` giữ `NOT RUN` / `INCONCLUSIVE` | `packages/cli/`, `examples/gate-c-fixture/`, `docs/research/gate-c/evidence.md` |
| **D — Realtime Hardening** | `specs/004-gate-d-realtime-hardening` | **PASS** | `ws`/`sse` channels: `ws.open` auth, `ws.message` schema, backpressure/`1013`, SSE abort exact-once, `app.shutdown()` + `503` pre-upgrade | T9/T10/T11 **73/73 pass** (sau polish #11); `17` mã `VELORA_*`; `R7`/`R8`/`R9` + TCP slow-reader soak + `nginx/1.24.0` SSE + `wrk 4.1.0` | `packages/transport-elysia/`, `docs/research/gate-d/evidence.md`, `docs/research/linux-x64-bun150/report.md` |
| **E — Alpha Readiness** | `specs/005-gate-e-alpha-readiness` | **PASS** (`private: true`) | Đóng các khoảng trống trước public alpha: `docs:dev`/`preview` + Vite HMR trên Bun `1.5.0`, deployment checklist + `SIGTERM`+`SIGINT`, packaging dry-run, AI-DX closure | **4/4 US `PASS`**; `docs:dev` `1.58s`/`0` dead links; `example-vite-hmr-bun150` **PASS** (`478.6ms`/`54.99ms`); double-signal drain `10.61ms`; live LLM/proxy/k8s `NOT RUN` | `scripts/verify-*.ts`, `docs/guide/deployment.md`, `docs/research/gate-e/evidence.md` |
| **F — Starter Scaffolding & Alpha DX** | `specs/006-gate-f-starter-dx` | **PASS** (`private: true`) | Scaffolder `doct-velora init` deterministic, sửa `NAME_PATTERN` cho user apps, `CHANGELOG.md` + `docs/guide/releasing.md` | **77/77 tests pass**; `init` median `0.66ms` (`9` files, deterministic); downstream `context`+`check` exit `0`; pack dry-run `PASS` (`17` codes) | `packages/cli/src/commands/init.ts`, `CHANGELOG.md`, `docs/guide/releasing.md`, `docs/research/gate-f/evidence.md` |

**Thứ tự thực tế**: `A → B → C → D → E → F (PASS)`. Toàn bộ `ADR-01`–`ADR-14` đã chuyển sang **Accepted** ngày `2026-12-30`.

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

| ID | Loại | Blocker / Risk | Tác động | Trạng thái (`2026-12-30`) | Hành động / Owner |
|---|---|---|---|---|---|
| B1 | **Naming / Legal** | `velora` đã tồn tại trên npm (`14.14.1-1.0.4`), trùng nhiều repo GitHub, và `@velora-dex/sdk` dính taint supply-chain malware | Đã xử lý bằng rename/scope riêng tại ADR-10 | **CLOSED (`Accepted 2026-12-29`)** | `doct-velora` (CLI/root) + `@doct-velora/*`; trước public alpha hoàn tất claim npm scope & trademark (xem Gate E) |
| B2 | **Licensing** | `playwright` là **Apache-2.0**, không phải MIT | Compliance audit | **MITIGATED (Gate B SBOM)** | `docs/research/gate-b/sbom.json` ghi rõ `9 MIT, 2 Apache-2.0`, 0 copyleft; Constitution cho phép MIT-compatible (gồm Apache-2.0) |
| B3 | **Technical** | Overhead Velora > 5% vs bare Elysia/React (R1–R5) | Phá vỡ performance budget | **CLOSED (Gate A/B/D + `wrk`)** | `wrk 4.1.0` Linux x64: JSON API `+2.74%` RPS, SSR `+0.79%` RPS vs bare Elysia (`docs/research/linux-x64-bun150/report.md`) |
| B4 | **Technical** | Vite `8.4.6` Environment API, `.env` double-loading, Bun host | Block boundary guardrail & DX | **CLOSED (build + dev HMR)** | ADR-13/14 chạy Vite build + dev HMR 100% trên Bun `1.5.0` (`--no-env-file`), 0 leak; `example-vite-hmr-bun150` **PASS** (`478.6 ms` startup, `54.99 ms` HMR update, React state preserved, `docs/research/gate-e/raw/us1-example-hmr.json`) |
| B5 | **Technical** | WS p99 suy giảm dưới mixed load SSR+API+WS (R9) | Block single-process realtime | **MONITORED (`ADR-07 Accepted`)** | `R9` đạt `2.852 ms` / `4.4462 ms` (`≤ 5 ms`), warmed sustained `2.68–3.90 ms`. Cold/warmup jitter & CPU-bound SSR là revisit trigger đã ghi nhận |
| B6 | **Technical** | Backpressure `ws.pause()` / `drain()` khi client chậm hoặc abort giữa chừng | OOM / leak / treo `SIGTERM` | **CLOSED (Gate D `T10`/`T11` + soak)** | `25/25` `1013` evictions, peak `68,105 B`, `0` leaks (`supplemental-ws-slow-reader.json`), `73/73` pass |
| B7 | **Technical** | Hydration mismatch hoặc lộ server module vào client bundle | Vi phạm Constitution Principle VI | **CLOSED (Gate B `T2`/`T7`/`T8`)** | AST boundary scan + 3-layer secret scan + Playwright `0` hydration mismatch, `0B` JS khi `hydration: false` |
| B8 | **DX / Adoption** | Không chứng minh được lợi ích AI-DX so với baseline stack | Mất lý do tồn tại của framework | **OPEN (`INCONCLUSIVE`)** | Gate C toolchain đã `PASS` (`62/62`), nhưng live LLM ablation `A1–A4 × P1–P6` vẫn `NOT RUN` (đưa vào Gate E) |
| B9 | **Upstream** | API của Elysia 1.4 / Vite 8 / React 19 thay đổi giữa các patch | Drift so với pinned versions | **MITIGATED (ongoing)** | Lock exact pins + root `bun.lock` + CI frozen install; mọi bump đi qua benchmark tối thiểu R1/R3/R10 |

---

## 4. Final Recommendation

### **Proceed with Adjusted Scope (Conditional on Gate A Pass)**

**Why viable (Tại sao khả thi)**: Bun `1.5.0` (nâng từ `1.4.5` theo ADR-12) + Elysia `1.4.34` đã cung cấp HTTP router, streaming, WS upgrade và SSE với hiệu năng nền tảng tốt; React `19.3.1` cung cấp `renderToReadableStream` và hydration; Vite `8.4.6` Environment API cho phép tách `client` / `ssr` mà không tự viết bundler; Spec Kit `1.4.2` cung cấp sẵn governance cho agent. Vì vậy Velora **không cần xây lại engine**, chỉ cần một lớp *thin integration* (route registry, loader/metadata contract, boundary guardrail) cộng với **AI-DX toolchain** (`--json`, `schemaVersion: 1`, `VELORA_*` diagnostics, context manifest) — đây là phần giá trị gia tăng có thể kiểm chứng được bằng ablation, không phải lời hứa hiệu năng.

**What must be adjusted (Những gì phải điều chỉnh ngay)**:

1. **Dùng tên đã chốt theo ADR-10** (B1 đã đóng): `doct-velora` (CLI/root) + `@doct-velora/*` (`@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`), thay cho `velora` đã bị chiếm và `@velora-dex/sdk` mang taint supply-chain; "Velora" chỉ là tên ngắn trong văn xuôi. Áp dụng nhất quán khi tạo `packages/` ở Gate B; trước public alpha hoàn tất GitHub org/trademark/claim scope.
2. **Không tự xây full client router nếu TanStack Router embed được sạch**: ưu tiên nhúng TanStack Router làm client routing layer thay vì phát triển router từ đầu; nếu tích hợp phát sinh ràng buộc xấu với Vite 8 Environment API hoặc boundary guardrail, ghi ADR và giữ scope tối thiểu (CSR Shell + opt-in hydration) theo `04-mvp-spec.md`. *(Cập nhật `2026-12-30`: [ADR-15](../adr/ADR-15.md) **Accepted (Provisional)** chốt tự viết **minimal client/UI router opt-in** cho route `hydration: true`, giữ Elysia là HTTP router duy nhất và không làm full router — theo dõi tại `specs/007-gate-g-client-router/`.)*
3. **Giữ Vite 8 Environment API làm default (chạy 100% trên Bun `1.5.0` với `--no-env-file` theo ADR-13/14, đã thay thế giả định lịch sử Node `v22.23.1` ở Phase 0), test `Bun.build` làm control** (R10): không đổi mặc định khi chưa có raw evidence >=5 runs; theo H2 chỉ đảo nếu control vượt **> 20%** mà vẫn đáp ứng environment model/boundary.
4. **Validate mixed-load WS p99 under SSR trước khi thiết kế isolated processes** (R9/Gate D): không tách process theo phán đoán; chỉ tách khi R9 cho thấy p99 vượt ngưỡng và có raw traces làm bằng chứng.
5. **Tuân thủ tuyệt đối ngân sách & guardrails**: <=5% overhead vs bare Elysia/React (R1–R5), 0B framework JS cho no-hydration routes, không custom router / UI engine / bundler / LLM runtime / multi-renderer / distributed queue, và không bao giờ skip check để CI xanh.

**When to pivot (Thời điểm chuyển hướng)**: Pivot sang **adopting TanStack Start + standalone Elysia API** nếu Gate A hoặc Gate B cho thấy một trong các tín hiệu sau:

- R1/R3/R5 overhead vượt **> 5%** sau khi đã tối ưu hot path hợp lý, hoặc không đạt 0B framework JS cho no-hydration route;
- Vite 8 Environment API + static boundary guardrail không tách được `client`/`ssr` ổn định trên Bun `1.5.0` mà `Bun.build` control cũng không cứu được;
- Chi phí tích hợp router/SSR vượt quá lợi ích (phải vá nhiều vào Elysia/React/Vite để mô phỏng hành vi có sẵn);
- Gate C ablation không cho thấy cải thiện có ý nghĩa của toolchain JSON/diagnostics so với baseline stack (A1 ≈ A4), tức là không còn lý do duy trì framework riêng;
- R9 bắt buộc phải tách process ngay từ đầu khiến "thin integration" trở thành distributed orchestration — lúc đó dùng TanStack Start cho UI/SSR và Elysia độc lập cho API/realtime là phương án thấp rủi ro hơn.

**Decision rule tóm tắt**: Gate A pass + B1 (naming/legal) đã đóng bởi ADR-10 + R1/R3 <=5% + boundary chặn chắc chắn → **tiếp tục theo Adjusted Scope**; ngược lại → **pivot sang TanStack Start + standalone Elysia API** và lưu toàn bộ raw evidence để làm ADR.
