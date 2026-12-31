# Phát hành & Checklist Public Alpha (`doct-velora`)

> **Trạng thái hiện tại**: Toàn bộ root và 4 workspace packages (`@doct-velora/core`, `@doct-velora/transport-elysia`, `@doct-velora/renderer-react`, `@doct-velora/cli`) đang khóa `"private": true`. **Không publish lên npm** cho đến khi hoàn tất toàn bộ checklist bên dưới và được phê duyệt rõ ràng.

## 1. Thủ tục hành chính trước publish (Naming & Legal — ADR-10)

- [ ] Claim GitHub org/repo ownership nhất quán cho `doct-velora`.
- [ ] Claim npm scope `@doct-velora` và tên package root `doct-velora` (bật 2FA bắt buộc).
- [ ] Xác minh không xung đột trademark hay nhầm lẫn với `velora` / `@velora-dex/sdk`.

## 2. Cổng kiểm tra kỹ thuật trước khi gỡ `private: true`

Chạy toàn bộ bằng toolchain **100% Bun `1.5.0`** (ADR-13 / ADR-14):

```bash
PATH="$HOME/.bun/bin:$PATH" bun install --frozen-lockfile
PATH="$HOME/.bun/bin:$PATH" bun run typecheck
PATH="$HOME/.bun/bin:$PATH" bun run test
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-docs-dev.ts
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-example-hmr.ts
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-signal-shutdown.ts
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-pack-dryrun.ts
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-ablation-closure.ts
PATH="$HOME/.bun/bin:$PATH" bun run scripts/verify-init-scaffold.ts
bun test packages/cli/tests/cli-schema-validation.test.ts
bunx --bun playwright install chromium
bun run scripts/verify-client-router.ts
bun run scripts/verify-client-router-e2e.ts
```

Các script scaffold và router ghi kết quả vào `docs/research/gate-{f,g}/raw`. Chạy trong bản sao tạm nếu cần giữ nguyên số liệu đã lưu. Đối chiếu riêng RTR-B03 với mục tiêu 5% trong [báo cáo Gate G](/research/gate-g/evidence). Mã thoát của benchmark chỉ kiểm tra ngân sách bundle và trang không có JavaScript. ADR-15 vẫn ở trạng thái tạm thời.

## 3. Các mục bằng chứng cần lưu ý

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| `example-vite-hmr-bun150` | **PASS** | `docs/research/gate-e/raw/us1-example-hmr.json` |
| `pack-dryrun-consumer` | **PASS** | `docs/research/gate-e/raw/us3-packaging.json` |
| `external-managed-proxy-sse` | `NOT RUN` | Cần kiểm chứng trên Cloudflare / ALB / nginx cũ |
| `orchestrator-oom-soak` | `NOT RUN` | Cần staging cluster `k8s` / `systemd` |
| `gate-c-live-ablation` | `NOT RUN` / `INCONCLUSIVE` | Cần `VELORA_ABLATION_API_KEY` + `VELORA_ABLATION_MODEL_ID` |

## 4. Chính sách dependency & license

- Chỉ cho phép dependency **MIT-compatible** (MIT, Apache-2.0, BSD, ISC) theo Constitution Additional Constraints.
- Không được thêm LLM SDK hoặc runtime bắt buộc vào ứng dụng người dùng (Constitution Principle III).
- Cập nhật `CHANGELOG.md` trước mỗi tag phát hành (`0.1.0-alpha.0`, ...).
