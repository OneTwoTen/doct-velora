import { defineConfig } from 'vitepress'

// Unmodified docs/adr and docs/research files contain:
// 1. bare <https://...> autolinks that markdown-it's html_inline rule passes
//    through as raw HTML, which VitePress's Vue compiler rejects;
// 2. unescaped `|` inside backtick code spans in Markdown tables (e.g.
//    `specs/<NNN-feature>/spec.md|plan.md|tasks.md`), which markdown-it's
//    table rule splits into extra cells, leaving literal `<NNN-feature>` that
//    then fails Vue compilation.
// Fix both in the Markdown parser without editing the governed docs.
function compatWithExistingDocs(md: any) {
  md.core.ruler.before('block', 'velora_escape_table_pipes', (state: any) => {
    const src: string = state.src
    if (!src.includes('`') || !src.includes('|')) return
    const lines = src.split('\n')
    let inFence = false
    let fenceChar = ''
    const out: string[] = []
    for (const line of lines) {
      const fence = /^\s*(`{3,}|~{3,})/.exec(line)
      if (fence) {
        const ch = fence[1][0]
        if (!inFence) {
          inFence = true
          fenceChar = ch
        } else if (ch === fenceChar) {
          inFence = false
        }
        out.push(line)
        continue
      }
      if (!inFence && line.startsWith('|') && line.includes('`')) {
        out.push(
          line.replace(/`([^`]+)`/g, (_full: string, inner: string) =>
            '`' + inner.replace(/\|/g, '\\|') + '`'
          )
        )
      } else {
        out.push(line)
      }
    }
    state.src = out.join('\n')
  })

  md.inline.ruler.before('autolink', 'velora_bare_autolink', (state: any, silent: boolean) => {
    const pos = state.pos
    if (state.src[pos] !== '<') return false
    const match = /^<(https?:\/\/[^\s<>]+)>/.exec(state.src.slice(pos))
    if (!match) return false
    if (!silent) {
      const open = state.push('link_open', 'a', 1)
      open.attrSet('href', match[1])
      open.attrSet('target', '_blank')
      open.attrSet('rel', 'noreferrer')
      const text = state.push('text', '', 0)
      text.content = match[1]
      state.push('link_close', 'a', -1)
    }
    state.pos += match[0].length
    return true
  })
}

export default defineConfig({
  base: '/doct-velora/',
  lang: 'vi-VN',
  title: 'Velora',
  description:
    'Tài liệu kỹ thuật, quyết định kiến trúc (ADR) và nghiên cứu cho Velora Framework (doct-velora)',
  cleanUrls: true,
  lastUpdated: true,
  rewrites: {
    'adr/README.md': 'adr/index.md'
  },
  markdown: {
    config(md) {
      compatWithExistingDocs(md)
    }
  },
  srcExclude: ['**/raw/**'],
  ignoreDeadLinks: true,
  vite: {
    ssr: {
      // Bun 1.5.0 isolated linker does not hoist vue/@vue/server-renderer to root node_modules;
      // bundling them into the VitePress SSR output keeps docs:build 100% Bun (ADR-14).
      noExternal: ['vue', /^@vue\//]
    }
  },
  themeConfig: {
    nav: [
      { text: 'Hướng dẫn', link: '/guide/introduction' },
      { text: 'Kiến trúc & ADR', link: '/adr/' },
      { text: 'Nghiên cứu', link: '/research/01-feasibility-report' }
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Hướng dẫn',
          items: [
            { text: 'Giới thiệu', link: '/guide/introduction' },
            { text: 'Bắt đầu nhanh', link: '/guide/quickstart' },
            { text: 'Kiến trúc & Các gói', link: '/guide/architecture' },
            { text: 'Triển khai & Proxy', link: '/guide/deployment' },
            { text: 'Phát hành (Alpha)', link: '/guide/releasing' }
          ]
        }
      ],
      '/adr/': [
        {
          text: 'Quyết định Kiến trúc (ADR)',
          items: [
            { text: 'Tổng quan ADR', link: '/adr/' },
            {
              text: 'ADR-01 — Core thuần TS + Thin Elysia Adapter',
              link: '/adr/ADR-01'
            },
            {
              text: 'ADR-02 — Vite 8 làm bundler mặc định',
              link: '/adr/ADR-02'
            },
            {
              text: 'ADR-03 — Chiến lược Routing',
              link: '/adr/ADR-03'
            },
            {
              text: 'ADR-04 — SSR data loading & streaming serialization',
              link: '/adr/ADR-04'
            },
            {
              text: 'ADR-05 — Minimal Renderer Interface: React 19 + Zero-JS',
              link: '/adr/ADR-05'
            },
            {
              text: 'ADR-06 — Standard Schema/TypeBox + Eden Treaty',
              link: '/adr/ADR-06'
            },
            {
              text: 'ADR-07 — Realtime broker & process isolation',
              link: '/adr/ADR-07'
            },
            {
              text: 'ADR-08 — Context manifest: AST vs runtime',
              link: '/adr/ADR-08'
            },
            {
              text: 'ADR-09 — Contract CLI JSON/NDJSON & mã VELORA_*',
              link: '/adr/ADR-09'
            },
            {
              text: 'ADR-10 — Chốt tên phân phối doct-velora',
              link: '/adr/ADR-10'
            },
            {
              text: 'ADR-11 — Bắt buộc 4 trụ cột hoàn thiện',
              link: '/adr/ADR-11'
            },
            {
              text: 'ADR-12 — Nâng cấp runtime lên Bun 1.5.0',
              link: '/adr/ADR-12'
            },
            {
              text: 'ADR-13 — Toolchain 100% Bun (Vite trên Bun 1.5.0)',
              link: '/adr/ADR-13'
            },
            {
              text: 'ADR-14 — Bỏ hoàn toàn Node.js (toàn repo)',
              link: '/adr/ADR-14'
            }
          ]
        }
      ],
      '/research/': [
        {
          text: 'Nghiên cứu Phase 0',
          items: [
            { text: '01 — Báo cáo Khả thi', link: '/research/01-feasibility-report' },
            { text: '02 — Ma trận Quyết định', link: '/research/02-decision-matrix' },
            { text: '03 — Sơ đồ Kiến trúc', link: '/research/03-architecture-diagrams' },
            { text: '04 — Đặc tả MVP', link: '/research/04-mvp-spec' },
            { text: '05 — Kế hoạch Benchmark', link: '/research/05-benchmark-plan' },
            {
              text: '06 — Lộ trình PoC & Khuyến nghị',
              link: '/research/06-poc-roadmap-and-recommendation'
            }
          ]
        },
        {
          text: 'Gate A — Feasibility Spike',
          items: [
            { text: 'Bằng chứng & Báo cáo thoát Gate', link: '/research/gate-a/evidence' },
            {
              text: 'US1 — JSON API & CSR Route',
              link: '/research/gate-a/features/us1-api-csr'
            },
            {
              text: 'US2 — React 19 SSR & Hydration',
              link: '/research/gate-a/features/us2-ssr'
            },
            {
              text: 'US3 — WebSocket Echo/Broadcast',
              link: '/research/gate-a/features/us3-ws'
            },
            {
              text: 'US4 — SSE Stream & Abort',
              link: '/research/gate-a/features/us4-sse'
            },
            {
              text: 'US5 — Build, Routing & Mixed-Load',
              link: '/research/gate-a/features/us5-build-routing-mixed'
            }
          ]
        },
        {
          text: 'Gate B — Minimal Framework',
          items: [
            { text: 'Bằng chứng & Báo cáo thoát Gate', link: '/research/gate-b/evidence' },
            { text: 'US1 — App Entry & API Contract', link: '/research/gate-b/us1-app-entry' },
            {
              text: 'US2 — Route Module Registry',
              link: '/research/gate-b/us2-route-registry'
            },
            {
              text: 'US3 — Streaming SSR & Zero-JS Shell',
              link: '/research/gate-b/us3-rendering'
            },
            {
              text: 'US4 — Boundary Guardrail & Bí mật',
              link: '/research/gate-b/us4-boundary'
            },
            {
              text: 'US5 — Machine-Readable CLI Contract',
              link: '/research/gate-b/us5-cli-contract'
            },
            { text: 'US6 — Build & Đóng gói', link: '/research/gate-b/us6-packaging' }
          ]
        },
        {
          text: 'Gate C — AI-DX Slice',
          items: [
            { text: 'Bằng chứng & Báo cáo thoát Gate', link: '/research/gate-c/evidence' },
            { text: 'US1 — Scoped Context Manifest', link: '/research/gate-c/us1-context-manifest' },
            {
              text: 'US2 — VELORA_* Diagnostics Catalog',
              link: '/research/gate-c/us2-diagnostics-catalog'
            },
            {
              text: 'US3 — Deterministic NDJSON & Workflow',
              link: '/research/gate-c/us3-ndjson-workflow'
            },
            { text: 'US4 — T12 Agent Repair Loop', link: '/research/gate-c/us4-t12-loop' },
            {
              text: 'US5 — Controlled Ablation Harness',
              link: '/research/gate-c/us5-ablation'
            }
          ]
        },
        {
          text: 'Gate D — Realtime Hardening',
          items: [
            { text: 'Bằng chứng & Báo cáo thoát Gate', link: '/research/gate-d/evidence' },
            {
              text: 'US1 — WS Auth & Schema (T9)',
              link: '/research/gate-d/us1-ws-auth-schema'
            },
            {
              text: 'US2 — WS Backpressure (T10)',
              link: '/research/gate-d/us2-ws-backpressure'
            },
            {
              text: 'US3 — SSE & Abort Cleanup (R8)',
              link: '/research/gate-d/us3-sse-cancel'
            },
            {
              text: 'US4 — Graceful Shutdown Drain (T11)',
              link: '/research/gate-d/us4-shutdown-drain'
            },
            {
              text: 'US5 — Mixed Load (R9) & ADR-07',
              link: '/research/gate-d/us5-mixed-load'
            }
          ]
        },
        {
          text: 'Gate E — Alpha Readiness',
          items: [
            { text: 'Bằng chứng & Báo cáo thoát Gate', link: '/research/gate-e/evidence' },
            { text: 'US1 — Dev Server & Docs Preview', link: '/research/gate-e/us1-dev-docs' },
            { text: 'US2 — Deployment & Signal Drain', link: '/research/gate-e/us2-deployment-shutdown' },
            { text: 'US3 — Packaging Dry-Run', link: '/research/gate-e/us3-packaging' },
            { text: 'US4 — AI-DX Ablation Closure', link: '/research/gate-e/us4-ablation-closure' }
          ]
        }
      ]
    },
    search: { provider: 'local' },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/OneTwoTen/doct-velora' }
    ],
    outline: { label: 'Mục lục' },
    docFooter: {
      prev: 'Trang trước',
      next: 'Trang tiếp theo'
    },
    darkModeSwitchLabel: 'Giao diện',
    sidebarMenuLabel: 'Menu',
    returnToTopLabel: 'Về đầu trang',
    footer: {
      message: 'Phân phối theo giấy phép MIT · Velora Framework (doct-velora)',
      copyright: '© 2026 OneTwoTen · MIT License'
    }
  }
})
