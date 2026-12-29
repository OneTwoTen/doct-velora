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
- **Ranh giới server/client**: `app/ ↛ server/` (trực tiếp lẫn bắc cầu qua `shared/`), `server/ → app/` chỉ cho contract/payload tuần tự hóa; `scanBoundary` phát `VELORA_BOUNDARY_VIOLATION` kèm `file`, `line`, `hint` ([Gate B US4](/research/gate-b/us4-boundary)).
- **CLI & AI-DX**: `doct-velora check|test|verify` xuất JSON `schemaVersion: 1` trên `stdout`, log người trên `stderr`, exit `0`/`1`/`2` ([ADR-09](/adr/ADR-09), [Gate B US5](/research/gate-b/us5-cli-contract)).
- **Build**: Vite `8.4.6` trên Node `v22.23.1` là đường mặc định; `Bun.build` là thí nghiệm đối chứng ([ADR-02](/adr/ADR-02), [Gate B US6](/research/gate-b/us6-packaging)). Không dùng `bun --bun vite`.
- **Realtime**: `.ws()` native và `sse()` của Elysia; ngữ nghĩa local, backpressure và cancellation được kiểm chứng tại [Gate A US3](/research/gate-a/features/us3-ws) và [US4](/research/gate-a/features/us4-sse), nhưng cô lập process ([ADR-07](/adr/ADR-07)) vẫn chờ đánh giá có bằng chứng.

## Các gói workspace

| Gói | Phụ thuộc nội bộ | Trách nhiệm chính |
| --- | --- | --- |
| `@doct-velora/core` | none | Route registry, renderer interface, boundary scanner, contract lõi |
| `@doct-velora/transport-elysia` | `core` | Elysia adapter + escape hatch |
| `@doct-velora/renderer-react` | `core` | React 19 streaming SSR / Zero-JS shell |
| `@doct-velora/cli` | `core`, `transport-elysia`, `renderer-react` | `check`, `test`, `verify` với JSON contract |

Mọi dependency trực tiếp được pin chính xác (không `^`/`~`); `bun install --frozen-lockfile` tái lập đúng cây, và license/SBOM được ghi tại `docs/research/gate-b/sbom.json` (tất cả direct dependency MIT-compatible; Playwright `1.66.1` Apache-2.0 được ghi rõ).

## Liên kết quyết định

- [ADR-01](/adr/ADR-01) — Core thuần TS + thin Elysia adapter
- [ADR-05](/adr/ADR-05) — Minimal Renderer Interface & Zero-JS HTML
- [ADR-06](/adr/ADR-06) — Standard Schema/TypeBox + Eden Treaty
- [ADR-08](/adr/ADR-08) — Context manifest: AST/compiler vs runtime registration (đang mở)
- [ADR-11](/adr/ADR-11) — 4 trụ cột hoàn thiện cho mọi đầu mục tính năng
