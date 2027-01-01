# Kiến trúc & Các gói

Velora là lớp *thin integration* trên các thành phần đã có (`Bun 1.5.0`, `Elysia 1.4.34`, `React 19.3.1`, `Vite 8.4.6`), không xây lại HTTP router, UI engine hay bundler. Nguyên tắc nền tảng nằm trong `.specify/memory/constitution.md` (`v1.1.1`); xem [Sơ đồ Kiến trúc Phase 0](/research/03-architecture-diagrams) cho Mermaid diagrams và [Chỉ mục ADR](/adr/) cho toàn bộ quyết định.

## Luồng request & thành phần

```text
Request → @doct-velora/transport-elysia (elysia 1.4.34 + native escape hatch)
        → @doct-velora/core (route registry, config/loader/metadata/Page, boundary guard)
        → @doct-velora/renderer-react (renderToReadableStream, Zero-JS hoặc opt-in hydration)
        → HTML/JSON/WS/SSE response
```

- **Route module** (`app/routes/`) xuất bắt buộc bốn symbol: `config`, `metadata`, `loader`, `Page` ([Gate B US2](/research/gate-b/us2-route-registry)). Status HTTP được chốt trước khi stream để tránh lỗi khóa status sau chunk đầu ([ADR-04](/adr/ADR-04), [Gate B US3](/research/gate-b/us3-rendering)).
- **Phân quyền** — SSR, điều hướng JSON, WebSocket và SSE dùng chung `evaluatePolicy`. Route `public` bỏ qua hook. Với các policy khác, thiếu principal trả `401`. Khi có principal và hook, chỉ kết quả `true` mới cho phép truy cập, kể cả với `authenticated`. Hook từ chối hoặc phát sinh lỗi trả `403`. WebSocket bị từ chối sẽ đóng với mã `1008`. Khi không có hook, `authenticated` yêu cầu principal, SSR và JSON kiểm tra role trùng tên cho các policy còn lại, còn WS và SSE yêu cầu hook tường minh.
- **Điều hướng** — Ưu tiên gửi `x-velora-data: 1` trực tiếp tới URL đích. Với `/__velora/data?path=/users/1`, Elysia khớp route Velora trước khi chuyển tiếp qua app cha để chạy middleware của URL đích. Middleware toàn cục có thể chạy cho cả hai URL. Tạo một plugin riêng cho mỗi app. Việc tìm app cha dùng `getParent()` nội bộ của [Elysia 1.4.34](https://www.npmjs.com/package/elysia/v/1.4.34), cần chạy lại test khi nâng phiên bản.
- **Hủy loader** — `loaderTimeoutMs` của route ưu tiên hơn cấu hình app, mặc định 5.000 ms. Hết hạn hoặc client ngắt kết nối sẽ hủy `ctx.signal` và kết thúc chờ với mã `408`. Truyền signal vào `fetch` và dọn timer khi nhận sự kiện abort. Tác vụ bỏ qua signal có thể tiếp tục chạy.
- **Registry và SSE** — Dùng `await createRouteRegistryAsync(config)` khi cấu hình chứa factory. Bản đồng bộ báo `VELORA_ROUTE_INVALID` cho mỗi factory bị bỏ qua. SSE chuẩn hóa CR, LF và CRLF thành các dòng dữ liệu riêng có tiền tố `data:`.
- **Streaming backpressure & cancellation**: `createReactRenderer()` sử dụng `pull(controller)` và `cancel(reason)` trên `ReadableStream<Uint8Array>`, truyền `request.signal` xuống `renderToReadableStream(...)` để hủy reader khi client ngắt kết nối.
- **Manifest theo route**: `resolveClientAssets()` hỗ trợ tùy chọn `entryKey` và thu thập CSS đệ quy từ các `imports` bắc cầu trong `.vite/manifest.json` (vẫn giữ nguyên fallback single-entry mặc định).
- **Ranh giới server/client**: `app/ ↛ server/` (trực tiếp lẫn bắc cầu qua `shared/`), `server/ → app/` chỉ cho contract/payload tuần tự hóa; `scanBoundary` phát hiện `process.env`, `Bun.env`, `import.meta.env`, hỗ trợ giải alias `compilerOptions.paths` / `baseUrl` từ `tsconfig.json`, và phát `VELORA_BOUNDARY_VIOLATION` / `VELORA_SECRET_LEAK` kèm `file`, `line`, `hint` ([Gate B US4](/research/gate-b/us4-boundary)). Mặc định discovery bỏ qua `node_modules`/`.git` ở mọi độ sâu, top-level `tests/test/bench/scripts/spikes`, và các thư mục output build/tool (`dist`, `.vite`, `coverage`, `.turbo`, `.next`, `.nuxt`, `.cache`, `.output`, `build`) ở root hoặc ngoài protected source zone (`app/`, `server/`, `shared/` và base của `routeGlob`); thư mục con trong app/route zone **không** bị prune dù trùng tên output (ví dụ `app/routes/build/...` vẫn được quét). Import bắc cầu qua thư mục bị bỏ vẫn được parse on-demand fail-closed; cache AST trong process (tối đa 4096 entry, invalidate theo `mtimeMs`/`size` + config) tái dùng cho scan lặp ([scan perf report](/research/build-perf-windows-x64/report)).
- **CLI & AI-DX**: `doct-velora context`, `diagnostics`, `build` và `check|test|verify` xuất JSON/NDJSON `schemaVersion: 1` trên `stdout`, log người trên `stderr`, exit `0`/`1`/`2` ([ADR-09](/adr/ADR-09), [Gate B US5](/research/gate-b/us5-cli-contract), [Gate C Evidence](/research/gate-c/evidence)). `doct-velora build` chạy AST boundary guard trước build, gọi Vite thuần Bun (`bun --bun --no-env-file ...`) rồi quét artifact sau build; `runTest()` tự dò monorepo root (hoạt động cả trên project ngoài); `runVerify()` kiểm tra thực tế sự tồn tại artifact trên đĩa và phát mã `VELORA_TEST_FAILED` nếu thiếu. Không có LLM SDK hay runtime bắt buộc trong ứng dụng người dùng.
- **Build**: Toolchain **100% Bun** ([ADR-13](/adr/ADR-13), [ADR-14](/adr/ADR-14)) — chạy Vite `8.4.6` và VitePress `1.6.4` trực tiếp bằng `bun --bun --no-env-file ./node_modules/...` (`--no-env-file` tránh nạp `.env` trùng lặp); không còn phụ thuộc runtime Node.js trong toàn repo và CI. `Bun.build` là thí nghiệm đối chứng ([ADR-02](/adr/ADR-02), [Gate B US6](/research/gate-b/us6-packaging)).
- **Realtime (Gate D)**: `defineWsChannel`/`registerWsChannel` (`delivery: 'local'`, `ws.open` policy → `1008`, `ws.message` schema validation → `VELORA_SCHEMA_INVALID`, `sendWithBackpressure` + `drain()` + close `1013`), `defineSseChannel`/`registerSseChannel` (pre-stream auth + exact-once `AbortSignal` cleanup), và graceful shutdown drain (`RealtimeRegistry`, `app.shutdown()`, `attachSignalShutdown` → `503`/`1001`). Xem [Gate D Evidence](/research/gate-d/evidence) và đánh giá single-process `R9` (`2.852 ms` ≤ `5 ms`, [ADR-07](/adr/ADR-07)).

## Các gói workspace

| Gói | Phụ thuộc nội bộ | Trách nhiệm chính |
| --- | --- | --- |
| `@doct-velora/core` | none | Route registry, renderer interface, boundary scanner (`process.env`/`Bun.env`/`import.meta.env` + `tsconfig.json` paths), context manifest, diagnostics catalog (`VELORA_*`), contract lõi |
| `@doct-velora/transport-elysia` | `core` | Elysia adapter, chuyển tiếp `PolicyHook`, WS/SSE local-only channels (`T9`–`T11`), `RealtimeRegistry`, `app.shutdown()`, native escape hatch |
| `@doct-velora/renderer-react` | `core` | React 19 streaming SSR (pull backpressure, cancel propagation, hard timeout), Zero-JS shell, manifest `entryKey` resolver |
| `@doct-velora/cli` | `core`, `transport-elysia`, `renderer-react` | `init`, `context`, `diagnostics`, `build`, `check`, `test`, `verify` tổng quát hóa với JSON/NDJSON contract (`schemaVersion: 1`) |

Mọi dependency trực tiếp được pin chính xác (không `^`/`~`); `bun install --frozen-lockfile` tái lập đúng cây, và license/SBOM được ghi tại `docs/research/gate-b/sbom.json` (tất cả direct dependency MIT-compatible; Playwright `1.66.1` Apache-2.0 được ghi rõ).

## Liên kết quyết định

- [ADR-01](/adr/ADR-01) — Core thuần TS + thin Elysia adapter
- [ADR-05](/adr/ADR-05) — Minimal Renderer Interface & Zero-JS HTML
- [ADR-06](/adr/ADR-06) — Standard Schema/TypeBox + Eden Treaty
- [ADR-08](/adr/ADR-08) — Context manifest: AST/compiler vs runtime registration (đang mở)
- [ADR-11](/adr/ADR-11) — 4 trụ cột hoàn thiện cho mọi đầu mục tính năng
- [ADR-13](/adr/ADR-13) — Toolchain 100% Bun (Vite 8 trên Bun 1.5.0 với `--no-env-file`)
- [ADR-14](/adr/ADR-14) — Bỏ hoàn toàn runtime Node.js (toàn repo & CI)
