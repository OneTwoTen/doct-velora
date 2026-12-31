# ADR-15: Tự viết minimal client/UI router opt-in cho route `hydration: true`

- **Ngày**: `2026-12-30`
- **Trạng thái**: **Accepted (Provisional)** — chuyển sang `Accepted` sau khi Gate G (`specs/007-gate-g-client-router/`) hoàn tất đủ 4 trụ cột (Tài liệu, Test, Benchmark, Đánh giá) theo [ADR-11](ADR-11.md).
- **Liên quan**: [ADR-01](ADR-01.md) (Elysia là HTTP router duy nhất), [ADR-03](ADR-03.md) (phân biệt HTTP router vs route/UI mapping layer), [ADR-05](ADR-05.md) (React 19 + `0B` framework JS mặc định), [ADR-08](ADR-08.md) (single source of truth route registry), [ADR-11](ADR-11.md) (4-pillar completeness), [ADR-13](ADR-13.md)/[ADR-14](ADR-14.md) (100% Bun `1.5.0`); Hiến pháp `v1.1.1`.
- **Cập nhật khuyến nghị**: Thay thế khuyến nghị ưu tiên nhúng TanStack Router trong `docs/research/06-poc-roadmap-and-recommendation.md` mục 4.2.

## Context

Sau khi Gates A–F hoàn tất (`PASS`), **doct-velora** đã có backend Elysia + realtime hardening, SSR streaming với React 19, opt-in hydration (`0B` framework JS khi `hydration: false`), `PolicyHook`, AST boundary guard và CLI cho AI agent (`doct-velora init|context|diagnostics|check|test|verify`). Tuy nhiên, mỗi lần chuyển URL hiện đều là full-page reload (chưa có soft navigation / `<Link>` / `popstate`).

Hiến pháp `v1.1.1` và `AGENTS.md` cấm tự viết **HTTP router** (để không thay thế Elysia), nhưng [ADR-03](ADR-03.md) đã phân biệt rõ rằng lớp **client/UI mapping** nằm ngoài lệnh cấm đó. Chủ dự án quyết định **tự viết một minimal client/UI router** thay vì nhúng TanStack Router.

## Options Considered

1. **Giữ nguyên SSR full-reload (no client router)**: đơn giản nhất, `0B` JS mặc định, nhưng không có soft navigation cho app có nhiều route tương tác (`hydration: true`).
2. **Nhúng TanStack Router opt-in**: đủ tính năng SPA nâng cao (nested layout sâu, search params schema, cache/SWR), nhưng thêm dependency lớn và tạo **2 mô hình routing song song** (contract `RouteRegistry` ở server vs route tree của TanStack ở client), tăng độ phức tạp cho AI agent và rủi ro tương thích Vite 8 Environment API trên Bun `1.5.0`.
3. **Tự viết minimal client/UI router opt-in (chọn)**: bám thẳng vào `RouteRegistry` làm single source of truth, chỉ nạp cho route `hydration: true`, giữ `0B` framework JS cho route `hydration: false`, và giữ Elysia là HTTP router duy nhất ở server.

## Decision / Status

Chọn **(3)**, **Accepted (Provisional)**:

- **Không thay thế HTTP router của Elysia**: mọi HTTP matching, middleware, WS/SSE và `PolicyHook` ở server vẫn do Elysia xử lý (tuân [ADR-01](ADR-01.md) và Hiến pháp `v1.1.1`).
- **Single source of truth**: bảng route client được sinh/suy ra trực tiếp từ `RouteRegistry` (`key`, `path` pattern, `hydration`, chunk manifest). Không export `loader` hay module `server/` sang client.
- **Opt-in tuyệt đối**: chỉ tải runtime router (qua subpath export riêng, ví dụ `@doct-velora/renderer-react/router`) trên route `hydration: true`. Route `hydration: false` giữ bất biến **`0B` framework JS** và khi `<Link>` trỏ tới route `hydration: false`, router **bỏ qua interception** để trình duyệt full reload.
- **Phạm vi tối giản (v1)**:
  - API: `<Link>`, `useRouter()`, `useParams()` (nếu tách hook).
  - Matching: static, dynamic params (`:id`), ưu tiên `static > param > wildcard`, chuẩn hóa trailing slash và decode Unicode khớp Elysia.
  - Navigation: `pushState`/`replaceState`, `popstate`, scroll restoration, `#hash`, cập nhật SEO (`title`, `description`, `canonical`), tải song song `data` + `chunk`, `AbortController` + `latestNavId` chống race condition.
  - Resilience: fallback `window.location.assign(url)` khi lỗi mạng, `404`, `500`, hoặc stale chunk sau deploy.
  - Security: `PolicyHook` bắt buộc trên server data endpoint, `Vary` tách JSON vs HTML, sanitize redirect (chống open redirect), escape XSS cho SSR/serialized payload.
- **Non-Goals (chủ đích không làm trong v1)**: file-based routing convention (`[id].tsx`, `layout.tsx`), nested layout sâu, SWR/cache layer phức tạp, optimistic mutation, predictive prefetching.

## Performance & Size Budgets (Targets cho Gate G)

- **Bundle size router**: mục tiêu tối giản `≤ 5 KB gzip` (chỉ đo thực tế tại Gate G, hiện `NOT RUN`).
- **`hydration: false` invariant**: `0B` framework JS (bất biến cứng).
- **Server SSR/API overhead**: `≤ 5%` so với bare Elysia trên Bun `1.5.0` (theo guardrail hiện hành).

## Consequences

- **Tích cực**: Một nguồn sự thật duy nhất (`RouteRegistry`), không kéo dependency router ngoài, thân thiện AI agent (`VELORA_*` diagnostics + AST boundary), bundle nhỏ cho route tương tác và `0B` JS cho route tĩnh.
- **Tiêu cực / Rủi ro**: Đội ngũ phải tự bảo trì matcher parity với Elysia, History API, scroll restoration, abort race và stale-chunk fallback.

## Explicit `NOT RUN`

- Toàn bộ unit tests, integration tests, Playwright E2E và benchmarks (`bundle size`, `soft-nav latency`, `overhead`) của Gate G hiện **`NOT RUN`** — ADR này chỉ ghi nhận quyết định thiết kế để triển khai `specs/007-gate-g-client-router/`.

## Revisit / Pivot Trigger

Xem xét chuyển sang nhúng TanStack Router (hoặc dùng thẳng TanStack Start + Elysia API độc lập) nếu Gate G cho thấy:
1. Bundle size client router vượt **`5 KB gzip`** mà vẫn thiếu tính năng cốt lõi;
2. Không thể duy trì URL matching parity với Elysia hoặc phát sinh race condition/hydration mismatch lặp lại;
3. Overhead SSR/API trên Bun `1.5.0` vượt **`5%`** so với bare Elysia;
4. Người dùng thực tế cần nested layout sâu, search params validation và cache/SWR phức tạp vượt quá phạm vi minimal router.
