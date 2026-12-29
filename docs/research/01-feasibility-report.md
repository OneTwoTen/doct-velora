# Báo cáo Khả thi Nghiên cứu Phase 0 — Velora Framework

- **Ngày kiểm chứng**: `2026-12-29` (Asia/Saigon)
- **Phạm vi**: Phase 0 Research — khảo sát tính khả thi của kiến trúc Velora trước khi mở Gate A (PoC) / Gate B (Integration)
- **Trạng thái**: Tài liệu nền tảng, không phải cam kết triển khai; mọi quyết định mang tính *Accepted (Provisional)* hoặc *Deferred to Gate A/B* được ghi trong `docs/adr/`.
- **Nguồn tham chiếu chính thức**:
  - <https://elysiajs.com/>
  - <https://bun.sh/docs>
  - <https://react.dev/reference/react-dom/server>
  - <https://vite.dev/guide/ssr>
  - <https://tanstack.com/start>
  - <https://reactrouter.com/>
  - <https://github.com/github/spec-kit>
  - <https://agents.md/>

---

## 0. Cách đọc tài liệu này

Tài liệu tách biệt nghiêm ngặt 4 lớp thông tin để tránh nhầm lẫn giữa dữ kiện và phỏng đoán:

| Lớp | Ý nghĩa | Quy tắc sử dụng |
| --- | --- | --- |
| **Yêu cầu sản phẩm** | Mục tiêu kiến trúc của brief Velora | Có thể bị hiệu chỉnh nếu mâu thuẫn với bằng chứng |
| **Bằng chứng đã kiểm chứng (Verified Facts)** | Kiểm tra trực tiếp local environment & npm registry ngày `2026-12-29` | Được phép làm cơ sở cho quyết định *Accepted (Provisional)* |
| **Giả thuyết cần kiểm chứng (Hypotheses — Gate A/B)** | Nhận định chưa có đo lường/PoC | Phải có PoC hoặc benchmark trước khi nâng cấp thành quyết định |
| **Quyết định còn mở (Open Decisions)** | Lựa chọn chưa chốt, có tác động kiến trúc | Gắn với ADR tương ứng và gate quyết định |

---

## 1. Yêu cầu sản phẩm (từ Brief)

1. Velora là framework web Full-stack chạy trên Bun, ưu tiên DX kiểu "một command", typing end-to-end không codegen, và AI-native workflow.
2. Lõi (Core) tách khỏi adapter HTTP để có native escape hatch khi cần hiệu năng/path tối ưu.
3. Hỗ trợ SSR/streaming React, realtime (WebSocket + SSE), routing file-based, và CLI phục vụ tác vụ framework/dev.
4. Một nguồn chân lý schema cho validation & type inference client/server.
5. Quản trị phát triển framework theo Spec-Driven Development (Spec Kit) với AGENTS.md / integration agent.
6. Có tên định danh npm/GitHub an toàn, không va chạm và không bị nhầm lẫn thương hiệu với package độc hại.

> **Lưu ý về trạng thái**: Các yêu cầu trên là *input* của Phase 0. Phần dưới đối chiếu từng yêu cầu với thực tế đã kiểm chứng; không có yêu cầu nào bị giả định là đã khả thi.

---

## 2. Bằng chứng đã kiểm chứng (Verified Facts — `2026-12-29`)

### 2.1 Môi trường local

| Công cụ | Phiên bản | Ghi chú |
| --- | --- | --- |
| `bun` | `1.4.5` | Runtime mục tiêu |
| `node` | `v22.23.1` | Runtime tương thích / fallback toolchain |
| `uv` | `0.13.9` | Python tooling (không bắt buộc cho core JS/TS) |
| `specify` | `1.4.2` | Spec Kit CLI |
| `git` | `2.55.0` | VCS |

### 2.2 Hệ sinh thái npm (exact version & license)

| Package | Version | License | Bằng chứng tính năng đã kiểm chứng |
| --- | --- | --- | --- |
| `elysia` | `1.4.34` | MIT | Bun-first; `.ws()` native (uWebSockets qua Bun); SSE generator/async-generator qua `sse()`; plugin encapsulation `.as('scoped')` / `'global'`; `app.handle(Request)` cho local invocation; Standard Schema / TypeBox validation; Eden Treaty |
| `@elysiajs/eden` | `1.4.9` | MIT | Client typed zero-codegen dạng dot-notation từ `typeof app` |
| `react` / `react-dom` | `19.3.1` | MIT | `renderToReadableStream` + `hydrateRoot`; Suspense streaming |
| `vite` | `8.4.6` | MIT | Rolldown (Rust) unified bundler, tăng tốc build 10x–30x; Environment API trưởng thành (`RunnableDevEnvironment`, `ModuleRunner`) |
| `@tanstack/react-router` | `1.172.1` | MIT | Type safety generic mạnh; SSR chọn lọc per-route (`ssr: true/false`); Vite-native |
| `@tanstack/react-start` | `1.170.3` | MIT | Tích hợp full-stack SSR trên Vite, cùng hệ type với TanStack Router |
| `react-router` | `8.5.5` | MIT | Loader/action trưởng thành; Single Fetch; Vite plugin + `createRequestHandler`; gắn chặt với Vite manifest riêng |
| `github/spec-kit` (`specify`) | `1.4.2` | MIT | SDD CLI; `--integration agy` (Google Antigravity) native cùng `claude`, `codex`, `gemini`, `copilot`; `.specify/memory/constitution.md`; `specs/<NNN-feature>/spec.md|plan.md|tasks.md` |

### 2.3 Cảnh báo đã kiểm chứng

- **Vite 8 + Bun**: xung đột `.env` double-loading (Bun preload `.env` vào `process.env` trước `loadEnv()` của Vite); `bun --bun vite` có thể phá plugin phụ thuộc Node internals sâu. Nguồn: <https://vite.dev/guide/ssr>, <https://bun.sh/docs>.
- **Va chạm tên (xem ADR-10)**:
  - `velora` **đã tồn tại** trên npm ở các phiên bản `14.14.1-1.0.4` (MIT).
  - `@velora/core` hiện **404 (chưa đăng ký)**; ADR-10 **không** chọn scope này.
  - `@velora-dex/sdk` (VeloraDEX) từng là mục tiêu trong cuộc tấn công supply-chain malware nổi tiếng → rủi ro nhầm lẫn thương hiệu / taint nhận thức bảo mật.
  - Nhiều repo GitHub cùng tên `velora`: `get-velora/velora`, `Achronus/velora`, `aryan-salemababdi/Velora`.
  - **Resolved (`2026-12-29`, ADR-10 Accepted)**: tên phân phối chính thức là `doct-velora` (CLI/root), `@doct-velora/*` (scoped, e.g. `@doct-velora/core`); `npm view doct-velora version` và `npm view @doct-velora/core version` đều trả `E404` (available). "Velora" chỉ còn là tên ngắn không chính thức trong văn xuôi.

---

## 3. Assumption Audit (Đối chiếu giả định trong Brief)

| # | Giả định từ Brief | Phân loại | Bằng chứng / Lý do | Hệ quả |
| --- | --- | --- | --- | --- |
| A1 | Bun `1.4.5` là runtime khả thi cho Velora | **Verified** | Local có `bun 1.4.5`; Elysia `1.4.34` Bun-first | Chọn Bun làm runtime mặc định (ADR-01) |
| A2 | Elysia cung cấp HTTP + WS + SSE + validation trên cùng một app | **Verified** | `.ws()`, `sse()`, Standard Schema/TypeBox, `app.handle(Request)` trên `elysia@1.4.34` | Core + thin adapter khả thi (ADR-01, ADR-06) |
| A3 | Eden Treaty cho client typed không codegen | **Verified** | `@elysiajs/eden@1.4.9` dùng `typeof app` | Giữ nguyên Eden Treaty làm clients contract (ADR-06) |
| A4 | React 19 hỗ trợ streaming SSR trên Bun | **Verified (API)** / **Needs Gate A PoC (tích hợp)** | `react-dom@19.3.1` có `renderToReadableStream` + `hydrateRoot`; chưa đo trên Bun `1.4.5` + Elysia `1.4.34` | Chấp nhận renderer interface, đo tích hợp ở Gate A (ADR-05, ADR-04) |
| A5 | Vite 8 nhanh hơn đáng kể nhờ Rolldown | **Verified (tuyên bố/tooling)** / **Needs Gate A PoC (đo thực tế)** | `vite@8.4.6` Rolldown 10x–30x theo tài liệu upstream; chưa benchmark trên repo Velora | Chọn Vite 8 mặc định, benchmark `Bun.build` ở Gate A (ADR-02) |
| A6 | Vite + Bun chạy mượt, không cần workaround | **Contradicted** | `.env` double-loading; `bun --bun vite` rủi ro với plugin Node-internals | Bắt buộc run Vite qua Node `v22.23.1` hoặc chuẩn hóa cấu hình env; ghi rõ caveat (ADR-02) |
| A7 | File-based router tự build là đường ngắn nhất | **Partially True** | Đơn giản cho scope nhỏ, nhưng TanStack `1.172.1`/Start `1.170.3` và React Router `8.5.5` đã có type-safety & SSR trưởng thành | Chưa chốt; PoC so sánh ở Gate A (ADR-03) |
| A8 | Một schema duy nhất phục vụ cả validation lẫn type client | **Verified** | Elysia `1.4.34` hỗ trợ Standard Schema / TypeBox, Eden suy ra type từ app | Chọn Standard Schema/TypeBox làm single source of truth (ADR-06) |
| A9 | Spec Kit hỗ trợ AI workflow của Velora | **Verified** | `specify@1.4.2` có `--integration agy` + 4 agent khác, constitution & feature artifacts | Chọn Spec Kit làm khung quản trị (xem §5) |
| A10 | CLI có thể trả output máy-đọc được ổn định | **Verified (khả thi)** / **Needs Gate A PoC (định dạng)** | Không có ràng buộc từ dependency; cần khóa contract sớm để agent không parse tự do | Chấp nhận JSON/NDJSON + mã `VELORA_*` (ADR-09) |
| A11 | Tên `velora` khả dụng trên npm & GitHub | **Contradicted → Resolved via ADR-10 (Accepted)** | `velora` npm `14.14.1-1.0.4` đã tồn tại; nhiều repo GitHub trùng tên; `@velora-dex/sdk` dính taint supply-chain | Chốt `doct-velora` / `@doct-velora/*` (ADR-10, `2026-12-29`); npm 404 cho cả root & scope; không còn blocker naming |
| A12 | Realtime WS + SSE có thể chạy chung process với SSR mà không ảnh hưởng p99 | **Needs Gate A PoC** | Chưa có đo lường tải/cpu; SSR CPU-bound có thể chặn event loop Bun | Đo p99 & thiết kế isolation ở Gate A/B (ADR-07) |
| A13 | Context manifest có thể sinh tự động từ AST mà không cần runtime registration | **Needs Gate A PoC** | Chưa thử nghiệm compiler/AST trên cấu trúc file-based route + plugin scoped của Elysia | So sánh AST vs runtime registration ở Gate B (ADR-08) |

---

## 4. Technical Risk Register

| ID | Rủi ro | Mức | Bằng chứng / Cơ chế | Giảm thiểu | Gate |
| --- | --- | --- | --- | --- | --- |
| R1 | **SSR CPU blocking WS p99** | Cao | React `renderToReadableStream` (`19.3.1`) render CPU-bound trên cùng event loop Bun với `.ws()`/`sse()` của Elysia `1.4.34`; burst render có thể đẩy độ trễ frame WS | Đo p99 WS/SSE dưới tải SSR trong Gate A; cân nhắc worker/process isolation, chunked streaming, backpressure; xem ADR-07 | Gate A → B |
| R2 | **Vite 8 + Bun `.env` double-loading** | Cao | Bun `1.4.5` preload `.env` vào `process.env` trước `loadEnv()` của Vite `8.4.6`; `bun --bun vite` có thể hỏng plugin Node-internals | Chạy Vite dưới `node v22.23.1`, không dùng `bun --bun vite` làm mặc định; một nguồn env duy nhất; test CI matrix Bun+Node | Gate A (ADR-02) |
| R3 | **Eden type inference qua file-based codegen** | Trung bình | `@elysiajs/eden@1.4.9` suy type từ `typeof app`; nếu router/file-scan sinh route động hoặc tách assembly khỏi static import, inference có thể suy yếu hoặc rơi về `any` | Giữ app assembly tĩnh (import rõ ràng, không dynamic magic) để `typeof app` đầy đủ; kiểm tra `tsc --noEmit` + type test trong PoC (ADR-03, ADR-06) | Gate A |
| R4 | **React streaming HTTP status code lock-in** | Cao | `renderToReadableStream` bắt đầu emit byte trước khi mọi suspense boundary hoàn tất → status/header phải quyết định trước khi stream; lỗi sau chunk không đổi được `4xx/5xx` | Thiết kế contract status trước stream (pre-flight data/validation), fallback error boundary + `allReady` cho route cần status chính xác; đo với Elysia `app.handle(Request)` (ADR-04) | Gate A |
| R5 | **npm name collision & `@velora-dex/sdk` taint** | Cao → **Mitigated (Closed)** | `velora` `14.14.1-1.0.4` đã chiếm; `@velora-dex/sdk` dính malware supply-chain; trùng repo GitHub | ADR-10 **Accepted**: `doct-velora` + `@doct-velora/*` (cả hai `E404` ngày `2026-12-29`); GitHub org/repo & trademark/claim scope là thủ tục hành chính trước public alpha | Đã đóng (ADR-10) |
| R6 | **Plugin encapsulation vs global context** | Trung bình | Elysia `1.4.34` `.as('scoped')`/`'global'`; nếu Velora auto-register mọi context thành global sẽ phá isolation và làm manifest không đoán trước | Giữ mặc định scoped, chỉ opt-in global; đo chi phí type-level khi nhiều plugin (ADR-08) | Gate B |
| R7 | ** coupling Vite manifest của React Router v8** | Trung bình | `react-router@8.5.5` gắn chặt với Vite manifest riêng; khó tích hợp nếu Velora muốn trung lập bundler/router | Nếu chọn React Router, chấp nhận khóa Vite; nếu chọn TanStack/thin router, giữ quyền thay bundler (ADR-02, ADR-03) | Gate A |

---

## 5. Phân tích Spec-Kit Fit

| Tiêu chí | Bằng chứng `github/spec-kit` (`specify@1.4.2`, MIT) | Đánh giá cho Velora |
| --- | --- | --- |
| AI-native DX | `--integration agy` (Google Antigravity) + `claude`, `codex`, `gemini`, `copilot` | **Khớp trực tiếp** yêu cầu AI-DX; không phải tự xây agent protocol |
| Quản trị đặc tả | `.specify/memory/constitution.md`; `specs/<NNN-feature>/spec.md|plan.md|tasks.md` | Cung cấp vòng lặp Specify → Plan → Tasks → Implement, truy vết được quyết định |
| Khả năng tích hợp repo hiện tại | Repo đã có `.specify/`, `.agents/skills/speckit-*`, `integration.json`, manifest `agy` | Đã bootstrap sẵn; không cần khởi tạo lại |
| Tính trung lập runtime | CLI độc lập Bun/Node, chạy được dưới `node v22.23.1` | Không thêm rủi ro runtime |
| Điểm cần lưu ý | Spec Kit quản lý *đặc tả tính năng*, không thay thế ADR kiến trúc nền tảng; cần quy ước rõ khi nào ghi ADR vs spec | Dùng song song: ADR cho quyết định kiến trúc (docs/adr/), Spec Kit cho feature delivery (specs/) |
| Chuẩn agent chung | <https://agents.md/> bổ trợ cho hướng dẫn agent tại repo | Nên giữ `AGENTS.md` là entry point ngắn, trỏ tới constitution + ADR |

**Kết luận fit**: **Phù hợp (Accepted, không cần PoC)**. Spec Kit là lựa chọn mặc định cho quy trình phát triển framework; không đưa vào danh sách rủi ro kỹ thuật runtime. Chi tiết so sánh với ad-hoc docs/issues xem `02-decision-matrix.md` mục 7.

---

## 6. Giả thuyết cần kiểm chứng (Hypotheses — Gate A/B)

| ID | Giả thuyết | Gate | Tiêu chí chấp nhận (đề xuất) |
| --- | --- | --- | --- |
| H1 | React 19 `renderToReadableStream` trên Bun 1.4.5 + Elysia 1.4.34 stream ổn định với Suspense, không làm WS p99 vượt ngưỡng | Gate A | p99 WS < 50ms dưới tải SSR mô phỏng; không có manifest leak |
| H2 | `Bun.build` có thể nhanh hơn Vite 8 cho production bundle trong scope Velora | Gate A | Benchmark cùng fixture; nếu < 20% khác biệt hoặc thiếu Environment API → giữ Vite 8 |
| H3 | Router mỏng file-based giữ nguyên `typeof app` đầy đủ cho `@elysiajs/eden@1.4.9` | Gate A | `tsc --noEmit` + type-level assertion không có `any` ở route params/body |
| H4 | Có thể khóa HTTP status trước khi bắt đầu React stream mà không mất lợi ích streaming | Gate A | Route validation fail trả đúng 4xx; lỗi sau stream có error boundary + telemetry |
| H5 | AST/compiler sinh context manifest chính xác hơn runtime registration | Gate B | Không cần import runtime cho metadata; delta type-check < ngưỡng thỏa thuận; xử lý được `.as('scoped')` |
| H6 | Tách realtime broker sang process/worker riêng giảm p99 đáng kể so với cùng process | Gate B | Đo p99 R1 trước/sau; nếu không cải thiện → giữ single-process đơn giản |

---

## 7. Quyết định còn mở (Open Decisions)

| # | Quyết định | ADR | Gate / Thời điểm | Người chốt |
| --- | --- | --- | --- | --- |
| OD-1 | Chiến lược router: thin file-based vs TanStack Router/Start vs React Router v8 | ADR-03 | Gate A PoC | Core team |
| OD-2 | Chiến lược SSR data loading & serialization stream | ADR-04 | Gate A PoC | Core team |
| OD-3 | Mô hình realtime broker & mức độ process isolation | ADR-07 | Gate A đo → Gate B chốt | Core team |
| OD-4 | Context manifest: AST/compiler vs runtime registration | ADR-08 | Gate B PoC | Core team |
| OD-5 | Tên chính thức & npm scope trước public alpha | ADR-10 | **Resolved (`2026-12-29`)**: `doct-velora` / `@doct-velora/*` | Maintainers (GitHub org/trademark/claim scope trước publish) |
| OD-6 | Mức độ ưu tiên benchmark `Bun.build` so với Vite 8 | ADR-02 | Gate A | Core team |

---

## 8. Đề xuất tiến trình Phase 0 → Gate A

1. **Ngay**: danh tính package/scope đã chốt theo ADR-10 (`doct-velora` / `@doct-velora/*`); cố định contract CLI (ADR-09); thiết lập env policy Vite-on-Node (ADR-02).
2. **Gate A PoC tối thiểu**: Elysia app + `app.handle(Request)` + React `renderToReadableStream` + Vite 8 `RunnableDevEnvironment` + Eden type test + benchmark WS p99 dưới tải SSR.
3. **Gate B**: manifest/context registration, realtime isolation, tối ưu bundler sau khi có số liệu Gate A.

> Mọi kết luận ở trên chỉ có giá trị với phiên bản đã kiểm chứng ngày `2026-12-29`; khi nâng cấp bất kỳ dependency nào, phải chạy lại Assumption Audit tương ứng.
