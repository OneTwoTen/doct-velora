# Ma trận Quyết định Kiến trúc — Phase 0 Velora

- **Ngày kiểm chứng**: `2026-12-29` (Asia/Saigon)
- **Cách dùng**: Trọng số (1–5, tổng 100%) phản ánh ưu tiên Phase 0/Gate A của Velora, **không** phải đánh giá chung chung về hệ sinh thái. Điểm = `∑(trọng số × điểm phương án)` trên thang 1–5. Không có số liệu benchmark nào được bịa; mọi nhận định hiệu năng chưa đo được gắn nhãn `Giả thuyết (Gate A/B)` hoặc `NOT RUN`.
- **Tài liệu liên quan**: `01-feasibility-report.md`, `docs/adr/ADR-01.md` … `ADR-10.md`.
- **Nguồn chính thức**: <https://elysiajs.com/>, <https://bun.sh/docs>, <https://react.dev/reference/react-dom/server>, <https://vite.dev/guide/ssr>, <https://tanstack.com/start>, <https://reactrouter.com/>, <https://github.com/github/spec-kit>, <https://agents.md/>.

---

## Yêu cầu sản phẩm (đại diện cho trọng số)

| Mã | Yêu cầu | Trọng tâm |
| --- | --- | --- |
| P1 | Bun-first, DX "một command", ít glue code | Tốc độ phát triển & vận hành |
| P2 | Type-safety end-to-end không codegen | Tin cậy hợp đồng client/server |
| P3 | SSR streaming + realtime trên cùng runtime mà không đánh đổi p99 | Hiệu năng & ổn định |
| P4 | Tính mở / native escape hatch, không khóa nhà cung cấp | Tránh dead-end kiến trúc |
| P5 | AI-native, máy-đọc được, truy vết được | Spec Kit + CLI contract |

---

## Bảng tóm tắt quyết định

| # | Lĩnh vực | Phương án chọn | Trạng thái | ADR |
| --- | --- | --- | --- | --- |
| 1 | HTTP Integration | Core thuần TS + thin Elysia `1.4.34` adapter, native escape hatch | Accepted (Provisional) | ADR-01 |
| 2 | Frontend Renderer | Minimal Renderer Interface; React `19.3.1` + zero-JS HTML validation | Accepted (Provisional) | ADR-05 |
| 3 | Routing | Chưa chốt — PoC thin file-based vs TanStack vs React Router v8 | Deferred to Gate A | ADR-03 |
| 4 | Bundler | Vite `8.4.6` mặc định (chạy dưới Node `v22.23.1`); benchmark `Bun.build` | Accepted (Provisional) | ADR-02 |
| 5 | Realtime | Elysia `.ws()` + `sse()`; isolation chưa chốt | Deferred to Gate A/B | ADR-07 |
| 6 | AI-DX Tooling | Spec Kit `1.4.2` (`--integration agy`) + `AGENTS.md` + CLI JSON/NDJSON `VELORA_*` | Accepted (Provisional) | ADR-09 |
| 7 | Framework Dev Management | Spec Kit SDD + ADR, không ad-hoc docs/issues | Accepted (Provisional) | §7 |

---

## 1. HTTP Integration

**Tiêu chí & trọng số**: Bun/Elysia native fit 25% | Type inference end-to-end 25% | Escape hatch & encapsulation 20% | Realtime (WS/SSE) 15% | Tách lõi kiểm thử được (`app.handle(Request)`) 15%.

| Phương án | Bun fit | Type E2E | Escape hatch | Realtime | Local invoke | Tổng | Ưu điểm | Nhược điểm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Core + thin Elysia `1.4.34` adapter** ✅ | 5 | 5 | 5 | 5 | 5 | **5.00** | `.ws()` native, `sse()`, `.as('scoped'/'global')`, `app.handle(Request)`, Standard Schema/TypeBox, Eden Treaty `1.4.9` | Core phải giữ interface tối giản để không thành thin wrapper vô nghĩa |
| Elysia monolith (không tách core) | 5 | 5 | 3 | 5 | 5 | 4.60 | Ít lớp nhất, mọi tính năng sẵn | Khó thay HTTP layer, business logic dính adapter, khó unit-test độc lập |
| `Bun.serve()` thuần tự xây | 5 | 1 | 5 | 3 | 3 | 3.40 | Toàn quyền kiểm soát | Tự làm validation/WS/SSE/schema → vi phạm guardrails "no custom HTTP router" |
| Hono / Node-compat adapter | 2 | 3 | 4 | 2 | 4 | 3.05 | Quen thuộc, đa runtime | Mất uWebSockets qua Bun, mất Eden Treaty, đi ngược Bun-first |

**Loại bỏ**: `Bun.serve()` tự xây (vi phạm MVP bound & tốn công vô ích); Hono/Node-compat (đánh đổi P1/P2/P3). Monolith bị loại theo **ADR-01** để bảo toàn P4.

**Bằng chứng**: `elysia@1.4.34` MIT, `@elysiajs/eden@1.4.9` MIT, `bun 1.4.5` (<https://elysiajs.com/>, <https://bun.sh/docs>).

---

## 2. Frontend Renderer

**Tiêu chí & trọng số**: SSR streaming API 30% | Hydration & Suspense 25% | Tách biệt khỏi lõi (renderer-agnostic interface) 20% | Chi phí JS client & zero-JS HTML validation 15% | Trưởng thành type/ecosystem 10%.

| Phương án | Streaming | Hydration | Tách lõi | Zero-JS check | Hệ sinh thái | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Minimal Renderer Interface + React `19.3.1` mặc định** ✅ | 5 | 5 | 5 | 5 | 5 | **5.00** | `renderToReadableStream` + `hydrateRoot`, Suspense; HTML验收 không cần JS trước khi hydrate; giữ quyền thay renderer. Nhược: hợp đồng stream/status phải khóa sớm (R4) |
| React thuần (dính trực tiếp vào core) | 5 | 5 | 2 | 4 | 5 | 4.35 | Ít glue | Không thể thay renderer; core dính UI |
| Solid / Preact / vanilla HTML | 3 | 3 | 5 | 5 | 3 | 3.85 | Nhẹ | Không có bằng chứng kiểm chứng trong Phase 0; ngoài MVP bound (`react 19.x`) |
| Self-built template engine | 1 | 1 | 5 | 5 | 1 | 2.45 | Toàn quyền | Vi phạm guardrails "no custom UI engine" |

**Loại bỏ**: Self-built UI engine (bị cấm); Solid/Preact (chưa kiểm chứng, nằm ngoài phiên bản đã verify). Chọn **ADR-05**.

---

## 3. Routing

**Tiêu chí & trọng số**: Type safety route params/search 25% | Tương thích Eden `typeof app` (R3) 25% | SSR chọn lọc per-route 20% | Vite-native & không khóa manifest 15% | Độ phức tạp bảo trì 15%.

| Phương án | Type | Eden fit | SSR per-route | Bundler neutral | Đơn giản | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Thin file-based router (đề xuất PoC)** | 3 | 5 | 4 | 5 | 5 | **4.40** | Assembly tĩnh giúp `typeof app` đầy đủ; không khóa manifest. Nhược: tự làm param/search types & nested layout → rủi ro R3 |
| `@tanstack/react-router@1.172.1` + `@tanstack/react-start@1.170.3` | 5 | 3 | 5 | 4 | 3 | **4.10** | Generic type safety mạnh, `ssr: true/false`, Vite-native. Nhược: hệ type riêng có thể làm phai Eden inference nếu bridge không cẩn thận |
| `react-router@8.5.5` | 4 | 3 | 4 | 2 | 4 | **3.45** | Loader/action trưởng thành, Single Fetch, `createRequestHandler`. Nhược: gắn chặt Vite manifest riêng (R7) |
| Không routing (single handler) | 1 | 5 | 2 | 5 | 5 | 3.20 | Tối giản cho spike | Không đáp ứng sản phẩm đa route |

**Quyết định**: **Deferred to Gate A (ADR-03)**. Chưa chốt vì R3 (Eden inference) chỉ giải quyết được bằng PoC `tsc --noEmit` + type assertion. Tiêu chí chấp nhận: không có `any` ở route params/body, SSR per-route hoạt động, assembly tĩnh.

---

## 4. Bundler

**Tiêu chí & trọng số**: Tốc độ build/dev 25% | Environment API / SSR hook 25% | Tương thích Bun 1.4.5 (R2) 20% | Hệ sinh thái plugin/type 15% | Không khóa router 15%.

| Phương án | Tốc độ | Env API | Bun compat | Hệ sinh thái | Trung lập | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Vite `8.4.6` (Node `v22.23.1`) mặc định** ✅ | 5 | 5 | 3 | 5 | 5 | **4.60** | Rolldown 10x–30x (tuyên bố upstream, chưa đo); `RunnableDevEnvironment`, `ModuleRunner`. Nhược: `.env` double-loading; `bun --bun vite` rủi ro (R2) |
| `Bun.build` | 4 | 2 | 5 | 2 | 5 | 3.60 | Native Bun, không needed Node. Nhược: chưa có Environment API tương đương; benchmark `NOT RUN` |
| Vite 8 chạy bằng `bun --bun vite` | 5 | 5 | 1 | 2 | 5 | 3.75 | Một runtime duy nhất | Phá plugin依赖 Node internals (đã kiểm chứng caveat) → loại |
| esbuild / webpack thủ công | 3 | 1 | 4 | 3 | 4 | 2.90 | Đơn giản/quen | Thiếu SSR environment model của Vite 8 |

**Quyết định**: **Accepted (Provisional) — ADR-02**. Chạy Vite dưới Node `v22.23.1`, không `bun --bun vite`; benchmark `Bun.build` trong Gate A (H2).

---

## 5. Realtime

**Tiêu chí & trọng số**: Native WS/SSE trên Bun 30% | Ảnh hưởng p99 khi SSR CPU-bound (R1) 30% | Tích hợp auth/schema với Elysia 20% | Đơn giản vận hành 10% | Khả năng isolate sau này 10%.

| Phương án | Native | p99 isolation | Auth/schema | Đơn giản | Isolate | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Elysia `.ws()` + `sse()` (single-process trước, đo rồi quyết)** | 5 | 2 | 5 | 5 | 3 | **4.10** | Không thêm dependency, chung schema/context. Nhược: SSR CPU có thể block WS p99 → phải đo |
| Tách broker/worker process riêng | 4 | 5 | 3 | 2 | 5 | **3.80** | Isolation p99 tốt nhất (giả thuyết H6) | Thêm IPC, deploy phức tạp, auth bridge |
| SSE-only (bỏ WS) | 4 | 3 | 5 | 5 | 3 | 3.95 | Đơn giản, generator `sse()` | Không đáp ứng bidirectional realtime |
| Redis/pub-sub ngoài | 3 | 4 | 2 | 1 | 5 | 2.95 | Scale ngang | Vi phạm "no distributed queue" trong MVP bound |

**Quyết định**: **Deferred to Gate A/B (ADR-07)**. Gate A đo p99 WS/SSE dưới tải SSR; Gate B mới quyết định process isolation nếu H6 được chứng minh. Không đưa distributed queue vào Phase 0.

---

## 6. AI-DX Tooling

**Tiêu chí & trọng số**: Agent integration sẵn 30% | Machine-readable CLI contract 25% | Truy vết spec↔code 20% | Chuẩn mở / cộng đồng 15% | Chi phí tự xây 10%.

| Phương án | Agent | CLI contract | Truy vết | Mở | Chi phí | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Spec Kit `1.4.2` + CLI JSON/NDJSON + `VELORA_*` + `AGENTS.md`** ✅ | 5 | 5 | 5 | 5 | 5 | **5.00** | `--integration agy`/`claude`/`codex`/`gemini`/`copilot`; constitution và `specs/<NNN>/`; output ổn định cho agent parse |
| Tự xây agent prompt + ad-hoc scripts | 1 | 3 | 2 | 3 | 1 | 2.05 | Linh hoạt ban đầu | Lặp lại công việc, không truy vết, dễ drift |
| Chỉ `AGENTS.md` không Spec Kit | 2 | 3 | 1 | 5 | 4 | 2.75 | Tối giản | Thiếu vòng Specify→Plan→Tasks→Implement |

**Quyết định**: **Accepted (Provisional) — ADR-09** cho CLI contract; Spec Kit chấp nhận theo §5 báo cáo khả thi. <https://agents.md/>.

---

## 7. Framework Dev Management (Spec Kit vs ad-hoc docs/issues)

**Tiêu chí & trọng số**: Kỷ luật đặc tả trước code 25% | Tích hợp agent AI 25% | Truy vết quyết định (ADR + constitution) 20% | Tự động hóa script/template 15% | Chi phí duy trì 15%.

| Phương án | Đặc tả | Agent | Truy vết | Tự động | Chi phí | Tổng | Ưu / Nhược |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Spec Kit SDD + ADR (hiện đã bootstrap)** ✅ | 5 | 5 | 5 | 5 | 4 | **4.85** | `.specify/` + `.agents/skills/speckit-*`, `constitution.md`, `specs/`; ADR bổ trợ quyết định nền tảng. Nhược: cần kỷ luật không bỏ stage |
| Ad-hoc docs + GitHub Issues | 2 | 2 | 2 | 1 | 5 | 2.35 | Thấp ngưỡng nhất | Spec rời rạc, agent không có nguồn chân lý, dễ "implement trước specify" |
| Chỉ ADR, không spec feature | 3 | 1 | 5 | 1 | 5 | 2.95 | Tốt cho kiến trúc | Thiếu acceptance criteria cho từng tính năng |

**Quyết định**: **Accepted**. Spec Kit là khung quản trị mặc định; không thay bằng ad-hoc docs/issues. AGENTS.md là entry point ngắn trỏ tới constitution + ADR (<https://github.com/github/spec-kit>, <https://agents.md/>).

---

## 8. Ma trận Rủi ro ↔ Quyết định (đối chiếu nhanh)

| Rủi ro | ADR xử lý | Gate |
| --- | --- | --- |
| R1 SSR CPU blocking WS p99 | ADR-07 | Gate A → B |
| R2 Vite+Bun `.env` conflict | ADR-02 | Gate A |
| R3 Eden type inference qua codegen | ADR-03, ADR-06 | Gate A |
| R4 React streaming status lock-in | ADR-04 | Gate A |
| R5 npm collision & `@velora-dex/sdk` taint | ADR-10 (Accepted: `doct-velora` / `@doct-velora/*`) | Đã đóng (2026-12-29) |

---

## 9. Tuyên bố phạm vi bằng chứng

Mọi điểm số trên là **đánh giá kiến trúc có luận cứ dựa trên Verified Facts ngày `2026-12-29`**, không phải kết quả benchmark. Các mục `10x–30x`, `p99`, `type inference trong assembly động` đều là **Giả thuyết cần kiểm chứng (Gate A/B)** hoặc `NOT RUN` cho đến khi có raw output được lưu trong `docs/research/` theo đúng guardrail của `AGENTS.md`.
