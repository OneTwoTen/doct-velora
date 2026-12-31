# Phát hành & Checklist Public Beta (`doct-velora`)

> **Trạng thái hiện tại (`0.0.1-beta.2`, lấy từ `package.json` gốc)**: 4 package framework (`@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `@doct-velora/cli`) đã **gỡ `"private": true`** và khai báo `publishConfig: { "access": "public", "tag": "beta" }`. Root `doct-velora`, toàn bộ `examples/*` và `spikes/gate-a` **vẫn khóa `"private": true`**. PR này đồng bộ toàn bộ manifest, internal pin và `bun.lock` lên `0.0.1-beta.2`; **không tạo/dời/force-push tag, không publish lên npm, không truy cập hay thay đổi GitHub Environment/secret**.
>
> **Blocker tag**: `v0.0.1-beta.1` đã tồn tại ở local và `origin` tại commit cũ `60a835f` (khác HEAD). **Không được dời hay force-push tag này.** `scripts/verify-publish-config.ts` báo rõ `git tag v0.0.1-beta.1 points to 60a835f != HEAD` khi kiểm tra commit của tag; phiên bản phát hành đầu tiên phải dùng tag mới `v0.0.1-beta.2` **sau khi PR chuẩn bị này được merge** (mục 2).

## 1. Thủ tục hành chính trước publish thực tế (Naming & Legal — ADR-10)

- [x] Chốt danh tính phân phối `doct-velora` / `@doct-velora/*` và repo GitHub `OneTwoTen/doct-velora` ([ADR-10](/adr/ADR-10), xác nhận `2026-12-29`).
- [ ] Claim npm scope `@doct-velora` (bật 2FA bắt buộc) trên registry công khai — **bắt buộc trước tag đầu tiên**. ADR-10 ghi nhận `E404` (chưa đăng ký) ngày `2026-12-29`; workspace này không có bằng chứng claim thành công, nên không đánh dấu hoàn tất.
- [ ] Rà soát lại trademark / typosquat với `velora` và `@velora-dex/sdk` ngay trước publish đầu tiên (ADR-10 Revisit Trigger).

## 2. Chuẩn bị phát hành `0.0.1-beta.2` (hoàn tất trong PR này; còn lại sau merge)

PR #20 cố tình giữ nguyên mọi manifest ở `0.0.1-beta.1` để tránh xung đột với tag cũ. PR này thực hiện bước chuẩn bị `0.0.1-beta.2` đó:

1. [x] Đồng bộ **toàn bộ** manifest lên `0.0.1-beta.2`: `package.json` gốc, 4 `packages/*/package.json`, `examples/{gate-b-fixture,gate-c-fixture,sample-app}/package.json`, mọi internal pin `@doct-velora/*` và các workspace entry trong `bun.lock`. Version lấy từ `package.json` gốc là nguồn chân lý duy nhất (`deriveExpectedVersion` / `deriveRootVersion`); validator sẽ fail nếu bất kỳ package version, internal pin hoặc Git tag nào lệch khỏi version này.
2. [x] Cập nhật `CHANGELOG.md` và checklist này cho `0.0.1-beta.2`.
3. [x] Chạy lại các cổng kỹ thuật ở mục 3, đặc biệt `bun run scripts/verify-publish-config.ts` và `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` (kết quả thực tế ở bảng dưới).
4. [ ] **Sau khi merge (maintainer, ngoài phạm vi PR này)**: hoàn tất claim scope `@doct-velora` (mục 1) và cấu hình required reviewers + `NPM_TOKEN` trên Environment `npm-beta` (mục 4), rồi **chỉ sau đó** push tag mới `v0.0.1-beta.2` (hiện chưa tồn tại ở local/`origin`) để kích hoạt workflow publish. **Không** dời, xóa hay force-push `v0.0.1-beta.1`.

## 3. Cổng kiểm tra kỹ thuật trước khi publish (100% Bun `1.5.0`, ADR-13 / ADR-14)

Không dùng `actions/setup-node`, không gọi binary `node` hay `npm publish`; mọi thao tác đóng gói và publish đều dùng `bun` ([Bun docs](https://bun.com/docs/pm/cli/publish)). Các lệnh dưới đây đã chạy trên PR chuẩn bị `0.0.1-beta.2` (Bun `1.5.0`, macOS `27.2.1` arm64 / Apple M4):

| Cổng | Lệnh | Kết quả / bằng chứng |
| --- | --- | --- |
| Cài đặt khóa chặt | `bun install --frozen-lockfile` | **PASS** (exit `0`; `184` installs / `274` packages, không thay đổi) |
| Cấu hình, version, tag & dry-run publish | `bun run scripts/verify-publish-config.ts` | **PASS** (exit `0`; `expectedVersion: 0.0.1-beta.2`, `tag: beta`, `environment: npm-beta`, `manifests/workflow/publisher/dryRun: pass`, `gitTagCommit: not-applicable`, `failures: []`, `offlineDryRunExit: 0`) |
| Typecheck | `bun run typecheck` | **PASS** (exit `0`, 9 tsconfigs) |
| Unit & integration | `bun run test` | **PASS** (exit `0`; `169` pass / `0` fail trên `23` file, `1250` `expect()`, gồm `17` test publishing: `publish-config.test.ts` + `publish-beta.test.ts`) |
| Đóng gói & consumer smoke | `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` | **PASS** (exit `0`; `privacyMatrixOk: true`, cả 4 package `0.0.1-beta.2` có `publishConfig` `beta`/`public`, `forbiddenMatches: []`, `licenseCheck: pass`; consumer import/CLI OK với `17` diagnostics). `--out` tránh ghi đè evidence lịch sử `docs/research/gate-e/raw/us3-packaging.json`. |
| Docs build | `bun run docs:build` | **PASS** (exit `0`, VitePress `1.6.4` trên Bun `1.5.0`, `2.27s`) |
| Kiểm tra whitespace diff | `git diff --check` | **PASS** (exit `0`) |

Các cổng Gate E/F/G đã được xác nhận ở các lần phát hành trước trên Bun `1.5.0` và **không chạy lại trong PR này** để giữ nguyên raw evidence trong `docs/research/`: `scripts/verify-docs-dev.ts`, `scripts/verify-example-hmr.ts`, `scripts/verify-signal-shutdown.ts`, `scripts/verify-ablation-closure.ts`, `scripts/verify-init-scaffold.ts`, `bun test packages/cli/tests/cli-schema-validation.test.ts`, `bunx --bun playwright install chromium`, `scripts/verify-client-router.ts`, `scripts/verify-client-router-e2e.ts`. Riêng RTR-B03 vẫn đối chiếu mục tiêu 5% tại [báo cáo Gate G](/research/gate-g/evidence); ADR-15 vẫn ở trạng thái tạm thời.

## 4. Hợp đồng tự động hóa publish beta (`.github/workflows/publish.yml`)

- **Trigger**: push tag `v*beta*`; **`workflow_dispatch` chỉ chạy dry-run** (bước publish thật bị khóa bởi `if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')` và được validator kiểm tra). Validator buộc tên tag khớp chính xác version dẫn xuất từ `package.json` gốc và (trên tag push) commit tag phải bằng `HEAD`.
- **Environment GitHub `npm-beta` — hướng dẫn bảo vệ (bắt buộc bởi maintainer)**: trước publish thật, maintainer phải cấu hình **required reviewers** trên Environment `npm-beta` và thêm secret **`NPM_TOKEN`** (automation token có quyền publish scope `@doct-velora`, không dùng OTP tương tác) trong Environment đó. Workflow ánh xạ sang `NPM_CONFIG_TOKEN` **chỉ ở bước publish thật** (biến môi trường được [Bun docs](https://bun.com/docs/pm/cli/publish) hỗ trợ); không ghi token vào `.npmrc` hay file repo. **Các công cụ hiện tại không truy cập được cài đặt GitHub Environment**: required reviewers và `NPM_TOKEN` **chưa được cấu hình/xác minh ở phía GitHub**, PR này không giả vờ đã thiết lập.
- **Toolchain**: `oven-sh/setup-bun@v2` với `bun-version: '1.5.0'`, `permissions: contents: read`, `concurrency: publish-beta`.
- **Trình tự**: checkout → setup Bun → `bun install --frozen-lockfile` → `scripts/verify-publish-config.ts` → `bun run typecheck` → `bun run test` → `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` → **`bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public`** (token giả `dry-run-validation-placeholder`, không chạm mạng) → (chỉ trên tag push) `bun run scripts/publish-beta.ts` với `NPM_CONFIG_TOKEN` lấy từ `secrets.NPM_TOKEN` của Environment.
- **Dry-run đầu tiên trên cả 4 package, offline, không cần token thật** (có thể chạy cục bộ):
  ```bash
  NPM_CONFIG_TOKEN=dry-run-validation-placeholder \
    bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public
  ```
  `bun publish --dry-run` vẫn yêu cầu `NPM_CONFIG_TOKEN` khác rỗng để qua bước kiểm tra xác thực, dù không ghi lên registry.
- **Giới hạn đã biết**: Bun `1.5.0` tự gắn thêm tag `latest` bên cạnh `beta` khi một package lần đầu lên registry ([Bun docs](https://bun.com/docs/pm/cli/publish)); `bun publish` chưa hỗ trợ sinh provenance.

## 5. Publisher tuần tự có thể khôi phục (`scripts/publish-beta.ts`)

Sau khi publish hoàn tất, workflow chạy kiểm tra metadata, `beta` dist-tag, tarball và CLI từ thư mục sạch. Chi tiết, giới hạn retry và lệnh tái hiện ở [Post-publish verification](./post-publish-verification.md). Việc kiểm tra này ghi nhận trạng thái phân phối thực tế; nó không thay thế release approval hay đánh dấu các điều kiện readiness chưa có bằng chứng.

Thay vì một lệnh publish tất cả cùng lúc, bước publish thật chạy script Bun-only theo đúng thứ tự phụ thuộc:

`@doct-velora/core` → `@doct-velora/renderer-react` → `@doct-velora/transport-elysia` → `@doct-velora/cli`

Trước mỗi package, script gọi `GET https://registry.npmjs.org/<name-url-encoded>/<version>` (exact name/version):

- **HTTP 200**: version đã tồn tại → `skip`, không publish lại.
- **HTTP 404**: gọi **duy nhất** `bun publish --no-env-file --filter <name> --tag beta --access public` cho package đó.
- **HTTP khác (ví dụ 401/403/500) hoặc lỗi mạng**: **fail closed**, dừng ngay trước khi publish thêm package nào.
- **Publish lỗi**: ghi rõ package/version, dừng ngay. Chạy lại đúng workflow/tag đó sẽ bỏ qua các version đã lên registry và tiếp tục từ package bị ngắt; không cần tay, không đẩy lại tag, không publish trùng.

Script chỉ dùng `process.execPath` (Bun), `fetch` và `bun publish`; **không gọi `node` hay `npm`**, không log `NPM_CONFIG_TOKEN` (redact trong thông báo lỗi), và có chế độ `--dry-run` offline để kiểm tra cục bộ. Hành vi 200/404/lỗi/fail-closed/resume và guardrail được phủ bởi `packages/cli/tests/publish-beta.test.ts` + `packages/cli/tests/publish-config.test.ts`.

## 6. Các mục bằng chứng cần lưu ý

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| `example-vite-hmr-bun150` | **PASS** | `docs/research/gate-e/raw/us1-example-hmr.json` |
| `pack-dryrun-consumer` | **PASS** | `docs/research/gate-e/raw/us3-packaging.json` (lịch sử `private: true`); ma trận beta hiện tại xác nhận qua `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` |
| `beta-publish-config` | **PASS** | `scripts/verify-publish-config.ts` + `packages/cli/tests/publish-config.test.ts` + `packages/cli/tests/publish-beta.test.ts` |
| `publish.yml` trên GitHub Actions (`ubuntu-latest`) | `NOT RUN` | Chỉ xác thực cấu hình/dry-run cục bộ; chưa chạy trên CI từ xa |
| Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN` | `UNVERIFIED` | Công cụ hiện tại không truy cập được GitHub Environment settings; maintainer phải tự cấu hình required reviewers + secret |
| Publish thực tế lên npm | `NOT RUN` | Chưa push tag `v0.0.1-beta.2`, chưa có `NPM_TOKEN`, chưa claim scope `@doct-velora`; ngoài ra tag `v0.0.1-beta.1` đã bị chiếm bởi commit `60a835f` trên `origin` |
| `external-managed-proxy-sse` | `NOT RUN` | Cần kiểm chứng trên Cloudflare / ALB / nginx cũ |
| `orchestrator-oom-soak` | `NOT RUN` | Cần staging cluster `k8s` / `systemd` |
| `gate-c-live-ablation` | `NOT RUN` / `INCONCLUSIVE` | Cần `VELORA_ABLATION_API_KEY` + `VELORA_ABLATION_MODEL_ID` |

## 7. Chính sách dependency & license

- Chỉ cho phép dependency **MIT-compatible** (MIT, Apache-2.0, BSD, ISC) theo Constitution Additional Constraints; SBOM tại `docs/research/gate-b/sbom.json`.
- Không được thêm LLM SDK hoặc runtime bắt buộc vào ứng dụng người dùng (Constitution Principle III).
- 100% Bun toolchain (ADR-13 / ADR-14): không `actions/setup-node`, không gọi binary `node` trong script, test, docs hay CI.
- Cập nhật `CHANGELOG.md` trước mỗi tag phát hành (`0.0.1-beta.2`, ...).

## 8. Hoàn thiện 4 trụ cột cho hạng mục "Bật publish beta" (ADR-11 / Constitution VIII)

| Trụ cột | Trạng thái & bằng chứng |
| --- | --- |
| **Tài liệu (Documentation)** | Checklist này, `.github/workflows/publish.yml`, `scripts/publish-beta.ts`, `publishConfig` trên 4 package, `CHANGELOG.md` (đã có entry `0.0.1-beta.2`). |
| **Test (Testing)** | `bun run test` (`169` pass / `0` fail, `23` file), `packages/cli/tests/publish-config.test.ts` + `packages/cli/tests/publish-beta.test.ts` (bao gồm negative cases: version lệch khỏi root, pin lệch, tag lệch & tag cũ `60a835f != HEAD`, private package, unlocked example, `setup-node`, non-beta tag, dry-run thiếu `--offline`/dùng secret thật, thiếu pack-dryrun, publish dạng all-at-once, dispatch publish thật, registry 200/404/500/network, publisher fail-closed & resume), `scripts/verify-publish-config.ts`, `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json`. |
| **Benchmark (Benchmarks)** | `N/A` — thay đổi cấu hình phát hành/CI và script điều phối publish, không có code hot-path hay yêu cầu đo hiệu năng. Dry-run/packaging là kiểm tra chức năng (`exit 0`, không publish), không phải benchmark (Principle IV). |
| **Đánh giá (Evaluation)** | **Pass (enablement)** / **Defer (actual publish)**: dùng `bun publish` + `scripts/publish-beta.ts` thay `npm publish` để giữ 100% Bun (ADR-13/14); version dẫn xuất duy nhất từ `package.json` gốc tránh hardcode lệch manifest/tag; registry check theo exact name/version + fail-closed + resume giúp phục hồi publish bị ngắt mà không đẩy lại tag; `--offline --dry-run` với token giả và `workflow_dispatch` dry-run-only giảm rủi ro chạy nhầm; Environment secret thay `.npmrc` để tránh lộ token. Rủi ro còn lại: scope `@doct-velora` chưa claim, required reviewers/`NPM_TOKEN` trên `npm-beta` chưa được cấu hình/xác minh, tag `v0.0.1-beta.1` đã tồn tại ở `60a835f`, tag đầu tiên tự nhận thêm `latest`, Bun chưa có provenance, CI từ xa `NOT RUN`. Không có tối ưu hiệu năng nào được tuyên bố (Principle IV). |
