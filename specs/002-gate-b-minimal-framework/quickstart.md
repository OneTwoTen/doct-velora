# Quickstart: Gate B — Minimal Framework Verification

Hướng dẫn chạy xác minh end-to-end cho Gate B. Đây là **validation/run guide**, không chứa implementation code; mọi hợp đồng và mô hình dữ liệu được tham chiếu thay vì sao chép.

**Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Research**: [research.md](./research.md) | **Data Model**: [data-model.md](./data-model.md)

**Hợp đồng tham chiếu**:
- [contracts/cli-json-v1.schema.json](./contracts/cli-json-v1.schema.json) — `schemaVersion: 1` JSON trên `stdout`, log người trên `stderr`, exit `0`/`1`/`2`.
- [contracts/public-api.md](./contracts/public-api.md) — app entry, Elysia plugin/escape hatch, typed API, rendering API.
- [contracts/route-module.md](./contracts/route-module.md) — `config` / `loader` / `metadata` / `Page` và route registry.
- [contracts/boundary-guard.md](./contracts/boundary-guard.md) — `VELORA_BOUNDARY_VIOLATION` và chính sách quét bí mật.
- [data-model.md](./data-model.md) — App Instance, Route Module, Route Registry, Boundary Diagnostic, CLI Verification Report, Feature Completeness Record.

## 1. Prerequisites

| Thành phần | Phiên bản chính xác | Kiểm tra |
| --- | --- | --- |
| Bun | `1.5.0` (ADR-12 / Constitution `v1.1.1`) | `bun --version` |
| Vite 8.4.6 build host | Bun `1.5.0` qua `bun --bun --no-env-file` (ADR-13; không cần Node cho Gate B+) | `bun --version` |
| Playwright Chromium | `1.66.1` (Apache-2.0), Chromium `v1260` | `bunx playwright install chromium` |
| Host tham chiếu | Darwin `DoCT-MAC` 27.2.0, arm64 (`T8132`) | `uname -a` |

Các phụ thuộc giữ nguyên từ Gate A: `elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6`, `@vitejs/plugin-react 6.4.0`, `playwright 1.66.1`; riêng `typescript` được nâng lên `7.1.2` (Apache-2.0) cho Gate B (đã smoke-test `bunx -p typescript@7.1.2 tsc --noEmit -p spikes/gate-a/tsconfig.json` → exit `0`, 0 diagnostics). Mọi benchmark phải ghi lại đúng phiên bản, `uname -a`, lệnh chạy và raw output (Constitution Principle IV).

## 2. Setup

Từ thư mục gốc repo:

```bash
bun --version && node --version && uname -a
bun install --frozen-lockfile
bunx playwright install chromium
```

Xác nhận lockfile tái lập đúng cây dependency đã pin và danh tính phân phối `doct-velora` / `@doct-velora/*` (ADR-10 Accepted). Không publish lên npm công khai khi chưa hoàn tất bước hành chính claim scope.

## 3. Validation Scenarios (T1–T8)

Chạy toàn bộ chuỗi tái lập từ gốc repo (tất cả lệnh phải exit `0`, 0 test bị skip/disable):

```bash
bash examples/gate-b-fixture/scripts/run-all.sh
```

Hoặc chạy từng nhóm độc lập dưới `examples/gate-b-fixture/`:

| ID | Trọng tâm | Lệnh xác minh (workdir `examples/gate-b-fixture/`) | Kết quả mong đợi |
| --- | --- | --- | --- |
| **T1** | Registry (`config`, `loader`, `metadata`, `Page`), determinism, thiếu export | `bun test tests/registry.test.ts` | Route map ổn định giữa các lần chạy; module thiếu `config`/`metadata` bị từ chối với diagnostic naming file + missing export ([route-module.md](./contracts/route-module.md)) |
| **T2** | Boundary guard trực tiếp + bắc cầu, secret leak | `bun test tests/boundary.test.ts` và `bun run doct-velora check --json` | `app/` → `server/` trực tiếp & qua `shared/` exit `1` + `VELORA_BOUNDARY_VIOLATION` (`file`, `line`, `hint`); `server/` → `app/` contract import exit `0`; 0 secret leaks ([boundary-guard.md](./contracts/boundary-guard.md)) |
| **T3** | CLI JSON contract (`check`, `test`, `verify`) | `bun test tests/cli-contract.test.ts` | `stdout` đúng 1 document `schemaVersion: 1` với `command`, `status`, `exitCode`, `diagnostics`, `summary`; log người chỉ ở `stderr`; exit `0`/`1`/`2` kể cả flag sai ([cli-json-v1.schema.json](./contracts/cli-json-v1.schema.json)) |
| **T4** | App entry + Elysia escape hatch + auth/policy (`app.handle()`) | `bun test tests/api.test.ts` | 401/403 với error body `VELORA_POLICY_DENIED`-compatible, 0 stack trace; request hợp lệ trả typed JSON `200` (`treaty<App>` / `typeof app`) ([public-api.md](./contracts/public-api.md)) |
| **T5** | Loader throw/timeout + SSR stream status lock-in | `bun test tests/loader-errors.test.ts` | Stable `VELORA_*` code, 0 stack/env/secret; status (4xx/5xx) chốt trước khi stream, không có `200` bị cắt cụt; `<title>`, `<meta description>`, canonical trong HTML đầu ([contracts/route-module.md](./contracts/route-module.md)) |
| **T6** | Real server: 0B framework JS + CLI runner | `bun test tests/runner.test.ts` và `bun run doct-velora verify --json` | Route `hydration: false` emit **0B framework JS** trong HTML asset references lẫn network trace; runner `stdout` sạch JSON schema v1, 0 mixed pollution |
| **T7** | Playwright SEO E2E (JS disabled) | `bun run test:e2e -- --grep T7` | Crawler thấy đủ nội dung + `<title>`/`<meta description>`/canonical khi tắt JS; 0 console/page errors |
| **T8** | Playwright opt-in hydration CSR shell | `bun run test:e2e -- --grep T8` | 0 hydration mismatch warnings, 0 console errors, control tương tác cập nhật không reload ([public-api.md](./contracts/public-api.md)) |

Ngoài ra chạy typecheck strict: `bun run typecheck` (`tsc --noEmit`) → exit `0`.

## 4. Build Comparison, License/SBOM & Overhead Benchmarks

Từ `examples/gate-b-fixture/`:

```bash
# Default build path (Vite 8.4.6 trên Bun 1.5.0 với --no-env-file, Environment API — ADR-13)
bun run build:vite

# Control experiment (Bun.build)
bun run build:bun

# Kiểm tra bí mật trên client artifacts + license/SBOM audit
bun run doct-velora check --json
bun run sbom:audit

# R1–R5 + overhead vs bare Elysia/React baseline (≥5 runs + warm-up)
bun run bench:us1-api
bun run bench:us2-registry
bun run bench:us3-rendering
bun run bench:us4-boundary
bun run bench:us5-cli
bun run bench:us6-build-overhead
bun run bench:adr-poc
```

**Expected outcomes**:
- Cả hai build (Vite 8 default và `Bun.build` control) đều exit `0`; ghi lại thời gian, kích thước artifact, `.vite/manifest.json` và mọi caveat một cách thực tế (ADR-02); không được suy luận thay đo lường.
- `docs/research/gate-b/sbom.json` liệt kê đúng phiên bản + license của toàn bộ cây dependency; mọi direct dependency MIT-compatible, Playwright `1.66.1` Apache-2.0 được ghi rõ; 0 copyleft/source-available.
- Raw JSON cho R1–R5 và ADR-08/ADR-07 PoC được lưu tại `docs/research/gate-b/raw/*.json` kèm exact versions, `uname -a`, lệnh, workload và số liệu p50/p95/p99 thô so với bare Elysia `1.4.34` / bare React `19.3.1`. Ngưỡng ngân sách: overhead `<= 5%`; nếu vượt hoặc không đo được, ghi rõ raw evidence + `Pass` / `Adjust` / `Defer` / `Reject` thay vì che giấu (SC-007, SC-011, SC-012).
- ADR-08 (AST vs runtime manifest) và ADR-07 (process isolation) được ghi dưới dạng evaluation criteria + Gate B pivot signals có bằng chứng tại `docs/research/gate-b/us6-packaging.md` và `docs/research/gate-b/evidence.md`; mọi hạng mục chưa chạy phải gắn nhãn `NOT RUN` / `N/A` kèm lý do.

## 5. Gate Exit Checklist

Trước khi thoát Gate B, xác minh đủ 4 trụ cột cho **US1–US6** theo ma trận trong [plan.md#per-feature-completeness-matrix-docs--tests--benchmarks--evaluation](./plan.md) và [spec.md#per-feature-completeness-matrix-mandatory](./spec.md):

- **Documentation**: `docs/research/gate-b/us1-app-entry.md` … `us6-packaging.md` + `evidence.md` + `sbom.json` + `contracts/*`.
- **Tests**: T1–T8, 0 skipped/disabled, mọi lệnh exit `0`.
- **Benchmarks**: `docs/research/gate-b/raw/*.json` với số liệu thô vs baseline hoặc `NOT RUN` / `N/A` có lý do.
- **Evaluation**: mục `## Evaluation` trong từng feature doc với verdict `Pass` / `Adjust` / `Defer` / `Reject` và evidence path.

Mọi performance/compatibility claim phải trỏ tới `docs/research/gate-b/evidence.md` và raw output tương ứng; không được đưa con số ước lượng hoặc chưa đo (Constitution v1.1.1 Principles IV & VIII, ADR-11).
