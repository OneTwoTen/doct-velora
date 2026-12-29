# Velora — Phase 0 Architecture Diagrams

> **Trạng thái**: Draft / Thiết kế Phase 0 — chưa có implementation.
> **Quy ước**: Tất cả nhãn chứa ký tự đặc biệt (`:`, `/`, `(`, `)`, `[`, `]`, `,`, `>`, `<`, `&`, `'`, `"`, `.`) được đặt trong dấu ngoặc kép `"..."` để đảm bảo Mermaid parse hợp lệ. Thuật ngữ kỹ thuật giữ nguyên bằng tiếng Anh.
> **Phụ thuộc ngữ cảnh**: Giả định các quyết định từ `docs/research/01-*`, `docs/research/02-*`, `docs/adr/` (đặc biệt ADR-10, Accepted: `doct-velora` / `@doct-velora/*` về naming/scoping) và `specs/` đã được phê duyệt ở các bước trước; tài liệu này không thay thế các quyết định đó.

---

## Diagram 1 — End-to-End Request Lifecycle

Luồng đi của 5 loại request qua Elysia/Bun transport vào Velora Core và Shared Services. `Auth` / `Policy` là lớp bắt buộc cho mọi entry point, kể cả realtime.

```mermaid
flowchart TD
    subgraph Clients["Client Surfaces"]
        C1["HTTP JSON API client"]
        C2["Browser / Crawler: SSR Streaming HTML"]
        C3["Browser: CSR Shell + hydration"]
        C4["WebSocket client"]
        C5["SSE client"]
    end

    subgraph Transport["Bun 1.4 + Elysia 1.4 Transport"]
        T0["Bun.serve / Elysia app"]
        T1["JSON routes + Eden type bridge"]
        T2["Streaming HTML response: renderToReadableStream"]
        T3["Static CSR Shell + asset manifest"]
        T4["ws.upgrade / ws.open"]
        T5["SSE stream response"]
    end

    subgraph Core["Velora Core (thin integration)"]
        V0["Route registry: config / loader / metadata / Page"]
        V1["Request context factory"]
        V2["Server data loader + error boundary"]
        V3["Render orchestrator: SSR stream / shell"]
        V4["Realtime channel registry: ws / sse"]
        V5["Module boundary guard: app cannot import server"]
    end

    subgraph Shared["Shared Services"]
        S0["Auth: session / token verification"]
        S1["Policy: RBAC / route + channel authorization"]
        S2["Validation: schema parser"]
        S3["Observability: logs / trace / metrics"]
        S4["Context manifest + AI diagnostics"]
    end

    C1 --> T1
    C2 --> T2
    C3 --> T3
    C4 --> T4
    C5 --> T5

    T0 --> T1
    T0 --> T2
    T0 --> T3
    T0 --> T4
    T0 --> T5

    T1 --> V1
    T2 --> V1
    T3 --> V5
    T4 --> V4
    T5 --> V4

    V1 --> V0
    V0 --> S0
    V0 --> S1
    V1 --> S2
    V0 --> V2
    V2 --> V3
    V3 --> S3
    V4 --> S0
    V4 --> S1
    V4 --> S2
    V4 --> S3
    V5 --> S4

    V3 -->|"streamed chunks"| T2
    V3 -->|"shell HTML"| T3
    V4 -->|"frames / events"| T4
    V4 -->|"text/event-stream"| T5
    V2 -->|"JSON payload"| T1
```

**Ghi chú kiến trúc**
- Không có custom HTTP router trong MVP: Elysia là router duy nhất; Velora Core chỉ đăng ký route đã khai báo vào Elysia.
- `CSR Shell` tồn tại để phục vụ no-hydration routes (**0B framework JS**) và làm khung tải cho các route có hydration.
- `Auth` và `Policy` được gọi trước `loader` và trước khi `ws.open` / `sse` được thiết lập; không có "trusted realtime" bỏ qua policy.

---

## Diagram 2 — Server/Client Build & Isolation Boundary (Vite 8 Environment API)

Vite 8 Environment API tách biệt hai environment: `client` (browser) và `ssr` (Bun). Ranh giới tĩnh được kiểm tra bởi plugin guardrail: mọi file dưới `app/` không được import từ `server/`.

```mermaid
flowchart LR
    subgraph Sources["Source Tree"]
        APP["app/: routes / components / client entry"]
        SHARED["shared/: contracts / schemas / policy types"]
        SERVER["server/: Elysia transport / loaders / secrets / DB"]
        CONFIG["velora.config.ts: env + boundary rules"]
    end

    subgraph Vite8["Vite 8 Environment API (Node v22.23.1, ADR-02)"]
        ENV_C["Environment: client (browser target)"]
        ENV_S["Environment: ssr (Bun runtime target)"]
        GUARD["Static boundary guardrail plugin: forbid app -> server import"]
        MANIFEST["Build manifest: assets / entry chunks / route map"]
    end

    subgraph Outputs["Build Outputs"]
        OUT_C["Client bundle: CSR shell + opt-in hydration chunks"]
        OUT_S["Bun SSR bundle: Elysia app + streaming renderers"]
        DIAG["VELORA_* structured diagnostics: boundary violation JSON"]
    end

    subgraph Runtime["Runtime Isolation"]
        R_C["Browser: no server modules / no secrets"]
        R_S["Bun server: SSR + API + realtime"]
    end

    APP --> ENV_C
    APP --> ENV_S
    SHARED --> ENV_C
    SHARED --> ENV_S
    SERVER --> ENV_S
    CONFIG --> ENV_C
    CONFIG --> ENV_S
    CONFIG --> GUARD

    GUARD -->|"AST import graph check"| APP
    GUARD -->|"pass / fail"| DIAG
    GUARD -->|"fail: block build"| MANIFEST

    ENV_C --> MANIFEST
    ENV_S --> MANIFEST
    MANIFEST --> OUT_C
    MANIFEST --> OUT_S
    OUT_C --> R_C
    OUT_S --> R_S
```

**Ghi chú kiến trúc**
- Vite 8 chạy dưới **Node `v22.23.1`**, **không** dùng `bun --bun vite` (ADR-02 / R2: phá plugin phụ thuộc Node internals).
- `app/` → `server/` là vi phạm bị chặn ở build time (không chỉ cảnh báo); `server/` → `app/` được phép cho SSR render.
- `shared/` chỉ chứa contract, schema và type không chứa secret, để cả hai environment dùng chung.
- Control experiment cho Gate A: so sánh Vite 8 Environment API (default) với `Bun.build` về cold start, HMR và build time (xem `05-benchmark-plan.md`).

---

## Diagram 3 — Realtime Lifecycle, Backpressure & Graceful Shutdown

Trình tự `ws.open` auth → `ws.message` schema validation → điều tiết backpressure qua `backpressureLimit`, `getBufferedAmount()`, `drain()`, `ws.pause()` → `SIGTERM` drain.

```mermaid
sequenceDiagram
    autonumber
    participant Client as "WebSocket / SSE Client"
    participant Elysia as "Elysia 1.4 on Bun 1.4"
    participant Chan as "Velora Realtime Channel"
    participant Policy as "Shared Auth + Policy"
    participant Schema as "Schema Validator"
    participant Ops as "Process Supervisor (SIGTERM)"

    Client->>Elysia: "HTTP upgrade: ws.open"
    Elysia->>Chan: "resolve channel: ws / sse"
    Chan->>Policy: "verify session + channel policy"
    alt "unauthorized"
        Policy-->>Chan: "deny: 401 / 403"
        Chan-->>Elysia: "reject upgrade / close"
        Elysia-->>Client: "close: policy denied"
    else "authorized"
        Policy-->>Chan: "allow + principal scope"
        Chan-->>Elysia: "register connection"
        Elysia-->>Client: "ws.open acknowledged"
    end

    loop "per incoming frame"
        Client->>Elysia: "ws.message(payload)"
        Elysia->>Chan: "dispatch to channel handler"
        Chan->>Schema: "validate payload schema"
        alt "invalid schema"
            Schema-->>Chan: "validation error"
            Chan-->>Client: "structured error frame / close 1008"
        else "valid"
            Schema-->>Chan: "typed message"
            Chan->>Chan: "enqueue outbound frame"
            Chan->>Elysia: "send(backpressureLimit)"
            Elysia->>Elysia: "getBufferedAmount() vs backpressureLimit"
            alt "buffered > limit"
                Elysia-->>Chan: "high water mark"
                Chan->>Elysia: "ws.pause() + await drain()"
                Elysia-->>Client: "pause reads / apply backpressure"
                Elysia->>Elysia: "drain() until buffered < low water mark"
                Elysia-->>Chan: "resume"
            else "within limit"
                Elysia-->>Client: "frame delivered"
            end
        end
    end

    Ops->>Elysia: "SIGTERM: begin graceful shutdown"
    Elysia->>Chan: "stop accepting new upgrades / SSE"
    Chan->>Client: "close frame: draining / retry-after hint"
    Elysia->>Elysia: "drain() pending buffers + await in-flight handlers"
    Elysia-->>Ops: "all connections closed: exit 0"
    Client->>Elysia: "abort / reconnect after backoff"
```

**Ghi chú kiến trúc**
- `backpressureLimit` là ngưỡng cấu hình được đo cùng `getBufferedAmount()`; `drain()` và `ws.pause()` là cơ chế điều tiết, không phải retry mù quáng.
- SSE cancellation phải giải phóng iterator/timer/DB subscription ngay khi client hủy kết nối; cùng chính sách auth/policy với WS.
- Trong mixed load (SSR + API + WS), p99 của WS frame phải được đo trước khi quyết định tách process (xem Gate D).

---

## Diagram 4 — AI-First Agent Loop + GitHub Spec Kit (`specify` v1.4.2) Governance Interface

Vòng lặp kiểm soát bởi Constitution và Spec Kit: `Constitution → Specify → Plan → Tasks → Implement → velora check/test/verify --json → Observe`, với khả năng feedback loop khi JSON diagnostics báo lỗi.

```mermaid
flowchart TD
    subgraph Gov["GitHub Spec Kit v1.4.2 Governance"]
        G0["Constitution: principles + non-negotiables"]
        G1["/specify: spec.md + acceptance criteria"]
        G2["/plan: plan.md + tech context + ADR links"]
        G3["/tasks: tasks.md dependency-ordered"]
        G4["/analyze + /checklist: cross-artifact consistency"]
    end

    subgraph Agent["AI Coding Agent Loop"]
        A0["Context manifest: routes / schemas / boundary map"]
        A1["/implement: scoped edit per task"]
        A2["velora check --json: boundary + static guards"]
        A3["velora test --json: unit + integration + E2E"]
        A4["velora verify --json: contract + policy + perf budget"]
        A5["Observe: structured logs / traces / diagnostics"]
    end

    subgraph Contract["Machine Contract"]
        MC0["schemaVersion: 1"]
        MC1["exit codes: 0 pass / 1 failures / 2 invalid invocation"]
        MC2["VELORA_* diagnostics: code / file / line / fix hint"]
    end

    G0 --> G1
    G1 --> G2
    G2 --> G3
    G3 --> G4
    G4 --> A0
    A0 --> A1
    A1 --> A2
    A2 --> A3
    A3 --> A4
    A4 -->|"exit 0"| A5
    A5 -->|"feedback into next spec iteration"| G1

    A2 --> MC0
    A3 --> MC0
    A4 --> MC0
    MC0 --> MC1
    MC0 --> MC2
    MC1 -->|"exit 1 / 2: deterministic repair loop"| A1
    MC2 -->|"typed diagnostics"| A1
```

**Ghi chú kiến trúc**
- `specify` v1.4.2 là lớp governance; Velora không tự phát minh quy trình đặc tả mà tích hợp output của Spec Kit vào context manifest cho agent.
- Mọi lệnh CLI hướng tới agent đều có chế độ `--json` theo `schemaVersion: 1` để agent sửa lỗi theo vòng lặp xác định thay vì đọc log tự do.
- Đây là trụ cột AI-DX được đo bằng ablation study trong `05-benchmark-plan.md`.
