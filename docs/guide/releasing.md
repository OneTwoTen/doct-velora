# Phát hành & Checklist Public Beta (`doct-velora`)

> **Trạng thái hiện tại (`0.0.1-beta.1`)**: 4 package framework (`@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `@doct-velora/cli`) đã **gỡ `"private": true`** và khai báo `publishConfig: { "access": "public", "tag": "beta" }`. Root `doct-velora`, toàn bộ `examples/*` và `spikes/gate-a` **vẫn khóa `"private": true`**. Workflow `.github/workflows/publish.yml` đã sẵn sàng nhưng **chưa push tag, chưa publish lên npm, chưa truy cập secret**. Publish thực tế chỉ xảy ra sau khi maintainer hoàn tất mục 1 và push tag beta mới. **Blocker tag**: `v0.0.1-beta.1` đã tồn tại ở local và `origin` trỏ tới commit `60a835f` (khác HEAD `c9df832`), nên không thể push lại cùng tên tag này; cần chọn tag beta khác (ví dụ `v0.0.1-beta.2` sau khi đồng bộ version) hoặc chủ động dời tag.

## 1. Thủ tục hành chính trước publish thực tế (Naming & Legal — ADR-10)

- [x] Chốt danh tính phân phối `doct-velora` / `@doct-velora/*` và repo GitHub `OneTwoTen/doct-velora` ([ADR-10](/adr/ADR-10), xác nhận `2026-12-29`).
- [ ] Claim npm scope `@doct-velora` (bật 2FA bắt buộc) trên registry công khai — **bắt buộc trước tag đầu tiên**. ADR-10 ghi nhận `E404` (chưa đăng ký) ngày `2026-12-29`; workspace này không có bằng chứng claim thành công, nên không đánh dấu hoàn tất.
- [ ] Rà soát lại trademark / typosquat với `velora` và `@velora-dex/sdk` ngay trước publish đầu tiên (ADR-10 Revisit Trigger).

## 2. Cổng kiểm tra kỹ thuật trước khi publish (100% Bun `1.5.0`, ADR-13 / ADR-14)

Không dùng `actions/setup-node`, không gọi binary `node` hay `npm publish`; mọi thao tác đóng gói và publish đều dùng `bun publish` ([Bun docs](https://bun.com/docs/pm/cli/publish)).

| Cổng | Lệnh | Kết quả / bằng chứng |
| --- | --- | --- |
| Cài đặt khóa | `bun install --frozen-lockfile` | **PASS** (exit `0`, Bun `1.5.0`, `174` packages) |
| Typecheck | `bun run typecheck` | **PASS** (exit `0`, toàn bộ workspaces) |
| Unit & integration | `bun run test` | **PASS** (exit `0`; `159` pass / `0` fail trên `22` file, gồm `7` test publishing config) |
| Docs build | `bun run docs:build` | **PASS** (exit `0`, VitePress trên Bun `1.5.0`) |
| Cấu hình & dry-run publish | `bun run scripts/verify-publish-config.ts` | **PASS** (exit `0`; ma trận `private`, version & internal pins, thứ tự phụ thuộc, guardrail workflow, `bun publish --offline --dry-run`) |
| Đóng gói & consumer smoke | `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-dryrun.json` | **PASS** (exit `0`; `privacyMatrixOk: true`, `forbiddenMatches: []`, `licenseCheck: pass`, consumer import/CLI OK). `--out` tránh ghi đè evidence lịch sử `docs/research/gate-e/raw/us3-packaging.json`. |

Các cổng Gate E/F/G đã được xác nhận ở các lần phát hành trước trên Bun `1.5.0` và **không chạy lại trong PR này** để giữ nguyên raw evidence trong `docs/research/`: `scripts/verify-docs-dev.ts`, `scripts/verify-example-hmr.ts`, `scripts/verify-signal-shutdown.ts`, `scripts/verify-ablation-closure.ts`, `scripts/verify-init-scaffold.ts`, `bun test packages/cli/tests/cli-schema-validation.test.ts`, `bunx --bun playwright install chromium`, `scripts/verify-client-router.ts`, `scripts/verify-client-router-e2e.ts`. Riêng RTR-B03 vẫn đối chiếu mục tiêu 5% tại [báo cáo Gate G](/research/gate-g/evidence); ADR-15 vẫn ở trạng thái tạm thời.

## 3. Hợp đồng tự động hóa publish beta (`.github/workflows/publish.yml`)

- **Trigger**: push tag `v*beta*`; `workflow_dispatch` chỉ để chạy dry-run thủ công (không publish). Validator buộc tên tag phải khớp chính xác version trong các manifest, nên tag mới chỉ chạy sau khi PR cập nhật version tương ứng được merge.
- **Environment GitHub**: `npm-beta`, chứa secret `NPM_TOKEN`; workflow ánh xạ sang `NPM_CONFIG_TOKEN` ở bước `bun publish` (biến môi trường được [Bun docs](https://bun.com/docs/pm/cli/publish) hỗ trợ). Không ghi token vào `.npmrc` hay file repo.
- **Toolchain**: `oven-sh/setup-bun@v2` với `bun-version: '1.5.0'`, `permissions: contents: read`, `concurrency: publish-beta`.
- **Trình tự**: checkout → setup Bun → `bun install --frozen-lockfile` → `scripts/verify-publish-config.ts` → `bun run typecheck` → `bun run test` → **`bun publish --no-env-file --dry-run --filter "@doct-velora/*" --tag beta --access public`** → (chỉ trên tag push) `bun publish --no-env-file --filter "@doct-velora/*" --tag beta --access public`.
- **Thứ tự phụ thuộc** (do Bun sắp xếp theo topology dependency nội bộ, bỏ qua package `private: true`): `@doct-velora/core` → `@doct-velora/renderer-react` → `@doct-velora/transport-elysia` → `@doct-velora/cli`.
- **Dry-run cục bộ hoặc qua `workflow_dispatch` không cần token thật, không chạm mạng**:
  ```bash
  NPM_CONFIG_TOKEN=dry-run-validation-placeholder \
    bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public
  ```
  `bun publish --dry-run` vẫn yêu cầu `NPM_CONFIG_TOKEN` khác rỗng để qua bước kiểm tra xác thực, dù không ghi lên registry.
- **Giới hạn đã biết**: Bun `1.5.0` tự gắn thêm tag `latest` bên cạnh `beta` khi một package lần đầu lên registry ([Bun docs](https://bun.com/docs/pm/cli/publish)); `bun publish` chưa hỗ trợ sinh provenance; cần automation token (không kích hoạt OTP tương tác) có quyền publish scope `@doct-velora`.

## 4. Các mục bằng chứng cần lưu ý

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| `example-vite-hmr-bun150` | **PASS** | `docs/research/gate-e/raw/us1-example-hmr.json` |
| `pack-dryrun-consumer` | **PASS** | `docs/research/gate-e/raw/us3-packaging.json` (lịch sử `private: true`); ma trận beta hiện tại xác nhận qua `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-dryrun.json` |
| `beta-publish-config` | **PASS** | `scripts/verify-publish-config.ts` + `packages/cli/tests/publish-config.test.ts` |
| `publish.yml` trên GitHub Actions (`ubuntu-latest`) | `NOT RUN` | Chỉ xác thực cấu hình/dry-run cục bộ; chưa chạy trên CI từ xa |
| Publish thực tế lên npm | `NOT RUN` | Chưa push tag, chưa có `NPM_TOKEN`, chưa claim scope `@doct-velora`; ngoài ra tag `v0.0.1-beta.1` đã bị chiếm bởi commit `60a835f` trên `origin` |
| `external-managed-proxy-sse` | `NOT RUN` | Cần kiểm chứng trên Cloudflare / ALB / nginx cũ |
| `orchestrator-oom-soak` | `NOT RUN` | Cần staging cluster `k8s` / `systemd` |
| `gate-c-live-ablation` | `NOT RUN` / `INCONCLUSIVE` | Cần `VELORA_ABLATION_API_KEY` + `VELORA_ABLATION_MODEL_ID` |

## 5. Chính sách dependency & license

- Chỉ cho phép dependency **MIT-compatible** (MIT, Apache-2.0, BSD, ISC) theo Constitution Additional Constraints; SBOM tại `docs/research/gate-b/sbom.json`.
- Không được thêm LLM SDK hoặc runtime bắt buộc vào ứng dụng người dùng (Constitution Principle III).
- 100% Bun toolchain (ADR-13 / ADR-14): không `actions/setup-node`, không gọi binary `node` trong script, test, docs hay CI.
- Cập nhật `CHANGELOG.md` trước mỗi tag phát hành (`0.0.1-beta.1`, ...).

## 6. Hoàn thiện 4 trụ cột cho hạng mục "Bật publish beta" (ADR-11 / Constitution VIII)

| Trụ cột | Trạng thái & bằng chứng |
| --- | --- |
| **Tài liệu (Documentation)** | Checklist này, `.github/workflows/publish.yml`, `publishConfig` trên 4 package, `CHANGELOG.md` (cần cập nhật entry trước khi push tag thật). |
| **Test (Testing)** | `bun run test` (`159` pass / `0` fail), `packages/cli/tests/publish-config.test.ts` (bao gồm negative cases: private package, version drift, unpinned dep, unlocked example, `setup-node`, non-beta tag, dry-run order), `scripts/verify-publish-config.ts`, `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-dryrun.json`. |
| **Benchmark (Benchmarks)** | `N/A` — thay đổi cấu hình phát hành/CI, không có code hot-path hay yêu cầu đo hiệu năng. Dry-run là kiểm tra chức năng (`exit 0`, không publish), không phải benchmark. |
| **Đánh giá (Evaluation)** | **Pass (enablement)** / **Defer (actual publish)**: dùng `bun publish` thay `npm publish` để giữ 100% Bun (ADR-13/14); `--filter` cho thứ tự topology + bỏ qua private thay vì script tự sắp xếp; Environment secret thay `.npmrc` để tránh lộ token. Rủi ro: scope `@doct-velora` chưa được claim, tag `v0.0.1-beta.1` đã tồn tại trên `origin` tại `60a835f`, tag đầu tiên tự nhận thêm `latest`, Bun chưa có provenance, CI từ xa `NOT RUN`. Không có tối ưu hiệu năng nào được tuyên bố (Principle IV). |
