---
layout: home

hero:
  name: Velora
  text: "Framework web Bun-first, kiểm chứng bằng bằng chứng"
  tagline: "Tài liệu kỹ thuật, quyết định kiến trúc (ADR) và nghiên cứu cho doct-velora — xây dựng trên Bun 1.5 + Elysia 1.4 + React 19 + Vite 8."
  actions:
    - theme: brand
      text: "Bắt đầu nhanh"
      link: /guide/quickstart
    - theme: alt
      text: "Giới thiệu"
      link: /guide/introduction
    - theme: alt
      text: "Kiến trúc & ADR"
      link: /adr/

features:
  - title: "Bun 1.5 + Elysia 1.4"
    details: "Lõi backend thuần TypeScript với thin Elysia adapter và native escape hatch; WebSocket `.ws()`, SSE `sse()` và Eden Treaty `typeof app` giữ nguyên type end-to-end (ADR-01, ADR-06, ADR-12)."
  - title: "React 19 SSR & Zero-JS Shell"
    details: "`renderToReadableStream` với SEO crawlable, status chốt trước khi stream và route `hydration: false` phát 0B framework JS; hydration chỉ bật theo lựa chọn từng route (ADR-05, Gate B US3)."
  - title: "Server/Client Boundary Guardrail"
    details: "Quét tĩnh ranh giới `app/ ↛ server/` (trực tiếp và bắc cầu), ngăn rò rỉ bí mật vào client artifact, kèm diagnostic `VELORA_BOUNDARY_VIOLATION` ổn định (Gate B US4, ADR-09)."
  - title: "Spec-Driven + 4 Trụ cột Bằng chứng"
    details: "Mọi đầu mục tính năng đều bắt buộc có Documentation, Tests, Benchmarks (raw output, không bịa số) và Evaluation trước khi thoát Gate (Hiến pháp v1.1.1, ADR-11)."
---
