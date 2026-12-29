# Velora — MVP Specification (Draft)

> **Trạng thái**: Draft / Chưa implement. MọiPublic API dưới đây được đánh dấu **Draft / Unimplemented**.
> **Ngôn ngữ**: Tiếng Việt với thuật ngữ kỹ thuật tiếng Anh nhất quán với brief.
> **Mục tiêu MVP**: Chứng minh một lớp *thin integration* trên Bun 1.4 + Elysia 1.4 + React 19 + Vite 8 + Spec Kit 1.4.2, ưu tiên AI-DX (structured JSON diagnostics) và realtime có backpressure, **không** xây dựng lại các subsystem đã có.

---

## 1. In-Scope vs Out-of-Scope

| Hạng mục | In-Scope (MVP) | Out-of-Scope (MVP) | Lý do / Ranh giới |
|---|---|---|---|
| HTTP transport | Elysia 1.4 trên Bun 1.4, JSON API + Eden type bridge | **Custom HTTP router** | Elysia đã là router; Velora chỉ đăng ký route khai báo |
| SSR | Streaming HTML qua React 19 `renderToReadableStream`, route `loader`, SEO metadata | **Multi-renderer** (Vue/Svelte/Solid/HTML template) | Chỉ React 19; trừu tượng renderer bị hoãn |
| CSR | CSR Shell + opt-in hydration; no-hydration routes **0B framework JS** | **UI engine** / component library / design system | Không cạnh tranh React UI; chỉ điều phối shell |
| Build | Vite 8 Environment API (`client`, `ssr`), static boundary guard `app/` ↛ `server/` | **Custom bundler** | Vite 8 là default; `Bun.build` chỉ là control experiment ở Gate A |
| Realtime | `ws` + `sse` channels, auth/policy, schema validation, backpressure, graceful drain | **Distributed queue** / pub-sub cluster / cross-node fan-out | Single-process MVP; đo mixed-load trước khi tách |
| AI-DX | `velora check/test/verify --json`, `schemaVersion: 1`, `VELORA_*` diagnostics, context manifest | **LLM runtime** / agent framework / model hosting | Agent chạy ngoài Velora; Velora chỉ phát machine contract |
| Governance | GitHub Spec Kit (`specify` v1.4.2): Constitution → Specify → Plan → Tasks → Implement | Tuỳ biến quy trình Spec Kit | Dùng nguyên workflow để tương thích công cụ |
| Auth / Policy | Shared service hook (session verify, route + channel policy) | Built-in identity provider / OAuth server | Tích hợp qua interface, không tự triển khai IdP |
| Data | Route `loader` trả JSON/stream; không ràng buộc DB | ORM / migration engine | Để ứng dụng tự chọn |

**Nguyên tắc cắt scope**: Nếu một tính năng có thể được cung cấp chất lượng cao hơn bởi Elysia, React, Vite, TanStack Router hoặc Spec Kit, MVP **tích hợp** thay vì **triển khai lại**.

---

## 2. Draft Public API Sketches — **Draft / Unimplemented**

> Tất cả đoạn code dưới đây là **Draft / Unimplemented**, chỉ mô tả hợp đồng đề xuất cho Gate B/C. Không có file nguồn nào được tạo.

### 2.1 App entry + Elysia escape hatch — **Draft / Unimplemented**

```ts
// app.config.ts hoặc velora.config.ts — Draft / Unimplemented
import { defineConfig } from "velora";
import { authPlugin, policyPlugin } from "./server/shared-services";

export default defineConfig({
  environments: ["client", "ssr"],
  boundary: { forbid: ["app/** -> server/**"] },
  realtime: { backpressureLimit: 64 * 1024 },
  diagnostics: { schemaVersion: 1 },
});

// server/index.ts — Draft / Unimplemented
import { createVelora } from "velora/server";
import { Elysia } from "elysia";

const velora = await createVelora({ config: "./velora.config.ts" });

// Elysia escape hatch: mọi plugin/route Elysia hợp lệ đều được gắn trực tiếp
const app = new Elysia()
  .use(velora.plugin())          // route registry + shared services
  .use(authPlugin)
  .use(policyPlugin)
  .get("/healthz", () => ({ ok: true }));

export default app;
```

### 2.2 Route module — **Draft / Unimplemented**

```ts
// app/routes/posts.$id.tsx — Draft / Unimplemented
import type { RouteModule } from "velora";

export const config = {
  path: "/posts/:id",
  method: "GET",
  hydration: false,            // no-hydration route => 0B framework JS
  seo: { title: "Post", description: "..." },
} satisfies RouteModule["config"];

export const metadata = {
  policy: "post.read",
} satisfies RouteModule["metadata"];

export const loader = async ({ params, auth, policy }) => {
  await policy.assert("post.read", { resourceId: params.id });
  return { post: await loadPost(params.id, auth.principal) };
};

export function Page({ data }: { data: Awaited<ReturnType<typeof loader>> }) {
  return <article><h1>{data.post.title}</h1></article>;
}
```

### 2.3 Realtime channel (`ws` / `sse`) — **Draft / Unimplemented**

```ts
// server/channels/chat.ts — Draft / Unimplemented
import type { ChannelModule } from "velora/server";
import { z } from "zod";

const messageIn = z.object({ type: z.literal("chat.send"), text: z.string().max(2000) });

export const channel = {
  kind: "ws",
  path: "/ws/chat",
  policy: "chat.connect",
  schema: messageIn,
  backpressureLimit: 64 * 1024,
  async open({ auth, policy }) {
    await policy.assert("chat.connect", auth.principal);
  },
  async message({ payload, send, pause, drain }) {
    // send() tuân thủ getBufferedAmount()/backpressureLimit; pause() + drain() khi quá ngưỡng
    await send({ type: "chat.ack", text: payload.text });
  },
  async close({ reason }) { /* cleanup resources */ },
} satisfies ChannelModule;

// SSE variant — Draft / Unimplemented
export const events = {
  kind: "sse",
  path: "/sse/notifications",
  policy: "notification.stream",
  async open({ auth, signal, push }) {
    const sub = subscribe(auth.principal, (e) => push(e));
    signal.addEventListener("abort", () => sub.unsubscribe(), { once: true });
  },
};
```

### 2.4 CLI JSON machine contract — **Draft / Unimplemented**

```json
{
  "schemaVersion": 1,
  "command": "velora check --json",
  "status": "fail",
  "exitCode": 1,
  "diagnostics": [
    {
      "code": "VELORA_BOUNDARY_VIOLATION",
      "severity": "error",
      "file": "app/routes/dashboard.tsx",
      "line": 4,
      "message": "Module in app/ cannot import from server/",
      "hint": "Move the server logic into shared/ contract or expose it via loader"
    }
  ],
  "summary": { "errors": 1, "warnings": 0, "durationMs": 42 }
}
```

| Trường / Quy ước | Giá trị đề xuất — **Draft / Unimplemented** |
|---|---|
| `schemaVersion` | Bắt buộc, hiện tại `1`; tăng khi breaking change |
| Exit code `0` | Pass, không error diagnostic |
| Exit code `1` | Có lỗi kiểm tra / test / verify thất bại; kèm `diagnostics` |
| Exit code `2` | Invalid invocation: sai flag, config không parse được, missing schemaVersion |
| `VELORA_*` diagnostics | `VELORA_BOUNDARY_VIOLATION`, `VELORA_SCHEMA_INVALID`, `VELORA_POLICY_DENIED`, `VELORA_BACKPRESSURE_TIMEOUT`, `VELORA_SEO_MISSING`, `VELORA_HYDRATION_MISMATCH`, `VELORA_PERF_BUDGET_EXCEEDED` |
| Output stream | JSON lên `stdout`; human-readable log lên `stderr` để không làm ô nhiễm machine parsing |

---

## 3. Acceptance Tests Matrix

| # | Tầng | Kịch bản | Cách chạy | Tiêu chí đạt (Acceptance) |
|---|---|---|---|---|
| T1 | Unit | Route registry parse `config` / `loader` / `metadata` / `Page` | `bun test` | Từ chối route thiếu `config` hoặc `metadata`; trả về route map xác định |
| T2 | Unit | Static boundary guard `app/` ↛ `server/` | `velora check --json` | Exit `1` + `VELORA_BOUNDARY_VIOLATION` kèm `file`/`line`/`hint`; `server/` → `app/` hợp lệ |
| T3 | Unit | CLI contract `schemaVersion: 1`, exit `0`/`1`/`2` | `velora check/test/verify --json` | Mọi output parse được JSON schema v1; sai flag → exit `2` |
| T4 | Integration (in-process) | Elysia `app.handle()` cho JSON API + Auth/Policy | `bun test` + Eden client | Unauthorized → 401/403; authorized → typed JSON qua Eden |
| T5 | Integration (in-process) | Route `loader` + SSR stream render | `bun test` | Stream emit đúng HTML + SEO meta; lỗi loader → structured error, không leak stack |
| T6 | Integration (real server) | `Bun.serve` thật: JSON API + SSR + CSR Shell | `velora test --json` | No-hydration route trả **0B framework JS**; SSR TTFB đo được |
| T7 | E2E Playwright | SSR + SEO crawlability | `playwright test` | `<title>`, `<meta description>`, canonical, HTML content có sẵn trước JS; crawl bot không cần hydration |
| T8 | E2E Playwright | CSR Shell + opt-in hydration | `playwright test` | Không hydration mismatch; console error = 0; interactive route hoạt động |
| T9 | Integration (real server) | WS auth + schema validation | `bun test` / WS client | `ws.open` không auth → reject; message sai schema → lỗi có cấu trúc / close 1008 |
| T10 | Integration (real server) | WS backpressure `backpressureLimit` / `getBufferedAmount()` / `drain()` / `ws.pause()` | Load generator + instrumentation | Khi vượt ngưỡng: `ws.pause()` kích hoạt, `drain()` hoàn tất, không drop frame, không OOM |
| T11 | Integration (real server) | SSE cancellation + `SIGTERM` drain | `bun test` + process supervisor | Client abort → unsubscribe + clear timer; `SIGTERM` → drain connections rồi exit `0` |
| T12 | AI-DX agent loop | Agent sửa `VELORA_BOUNDARY_VIOLATION` chỉ dùng `--json` | Fixed harness (xem `05-benchmark-plan.md`) | Agent đọc diagnostics, sửa đúng file, `velora check/test/verify --json` → exit `0`, không sửa file ngoài phạm vi |

**Definition of Done cho MVP**: T1–T12 pass liên tục; không có custom router / UI engine / bundler / LLM runtime / multi-renderer / distributed queue trong diff.

---

## 4. Pinned Candidate Dependency List (Phiên bản đã xác minh, giấy phép MIT)

| Package / Runtime | Version pinned | License | Vai trò trong MVP | Ghi chú |
|---|---|---|---|---|
| `bun` | `1.4.5` | MIT | Runtime, HTTP server, test runner, profiler | Nền tảng transport |
| `elysia` | `1.4.34` | MIT | HTTP router, WS upgrade, SSE response | Không viết lại router |
| `@elysiajs/eden` | `1.4.9` | MIT | End-to-end typed client cho JSON API | Type bridge server↔client |
| `react` | `19.3.1` | MIT | UI + SSR primitives | Single renderer |
| `react-dom` | `19.3.1` | MIT | `renderToReadableStream` / hydration | Dùng cho SSR streaming & opt-in CSR |
| `vite` | `8.4.6` | MIT | Build & dev server, Environment API | Chạy dưới Node `v22.23.1` (ADR-02), **không** `bun --bun vite`; `Bun.build` là control ở Gate A |
| `playwright` | Pin tại Gate B (latest stable tương thích Node/Bun CI) | Apache-2.0* | E2E SSR/CSR/SEO | *Xem lưu ý licensing bên dưới |
| `specify` (`spec-kit`) | `1.4.2` | MIT | Governance workflow CLI | Constitution → Specify → Plan → Tasks |

**Lưu ý licensing & pinning**:
- Bảng trên tuân theo yêu cầu "verified versions & MIT licenses" cho nhóm core runtime/framework. `playwright` thực tế phân phối dưới **Apache-2.0** (không phải MIT) — cần ghi nhận rõ trong risk register tại `06-poc-roadmap-and-recommendation.md` thay vì gán sai license; phiên bản sẽ được pin cụ thể tại Gate B để reproducibility.
- **Tên/package (ADR-10 Accepted, `2026-12-29`)**: CLI/root package `doct-velora`, scoped packages `@doct-velora/*` (e.g. `@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`); `npm view doct-velora version` và `npm view @doct-velora/core version` đều trả `E404` (chưa có trên registry). `velora` (`14.14.1-1.0.4`) đã bị chiếm và `@velora-dex/sdk` mang taint supply-chain; "Velora" chỉ là tên ngắn không chính thức. Mọi import path trong API sketches trên là **biểu tượng**, quy về `@doct-velora/*` khi tạo `packages/` ở Gate B (xem `01-feasibility-report.md` R5, `06-poc-roadmap-and-recommendation.md` B1).
- Mọi benchmark và CI phải lock exact version (không dùng `^` / `latest`) và lưu lockfile + hash trong artifact của từng Gate.
