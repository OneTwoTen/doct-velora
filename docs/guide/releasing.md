# Phát hành & Checklist Public Beta (`doct-velora`)

> **Trạng thái hiện tại (`0.0.1-beta.4`, lấy từ `package.json` gốc)**: 4 package framework (`@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `@doct-velora/cli`) đã **gỡ `"private": true`** và khai báo `publishConfig: { "access": "public", "tag": "beta" }`. Root `doct-velora`, toàn bộ `examples/*` và `spikes/gate-a` **vẫn khóa `"private": true`**. PR này đồng bộ toàn bộ manifest, internal pin và `bun.lock` lên `0.0.1-beta.4`, giữ nguyên cổng readiness pre-publish fail-closed theo tier (`specs/010-release-readiness-tier-policy`) và script typecheck bằng Bun (`bun check -p`); **không tạo/dời/force-push tag, không publish lên npm, không tạo GitHub Release, không truy cập hay thay đổi GitHub Environment/secret**.
>
> **Blocker tag**: `v0.0.1-beta.1` (commit `60a835f`) và `v0.0.1-beta.2` đã tồn tại ở local/`origin`; `v0.0.1-beta.3` chưa được tạo ở workspace này và chưa publish. **Không được dời, xóa hay force-push các tag đã tồn tại.** Phiên bản phát hành tiếp theo phải dùng tag mới `v0.0.1-beta.4` **sau khi PR chuẩn bị này được merge** (mục 2).

## 1. Thủ tục hành chính trước publish thực tế (Naming & Legal — ADR-10)

- [x] Chốt danh tính phân phối `doct-velora` / `@doct-velora/*` và repo GitHub `OneTwoTen/doct-velora` ([ADR-10](/adr/ADR-10), xác nhận `2026-12-29`).
- [ ] Claim npm scope `@doct-velora` (bật 2FA bắt buộc) trên registry công khai — **bắt buộc trước tag đầu tiên**. ADR-10 ghi nhận `E404` (chưa đăng ký) ngày `2026-12-29`; workspace này không có bằng chứng claim thành công, nên không đánh dấu hoàn tất.
- [ ] Rà soát lại trademark / typosquat với `velora` và `@velora-dex/sdk` ngay trước publish đầu tiên (ADR-10 Revisit Trigger).

## 2. Chuẩn bị phát hành `0.0.1-beta.4` (hoàn tất trong PR này; còn lại sau merge)

PR chuẩn bị beta.4 giữ nguyên ma trận quyền riêng tư, bản sửa Bunx/starter từ beta.3 (`specs/009-beta3-bunx-starter-fix`), cổng readiness theo tier (`specs/010-release-readiness-tier-policy`) và script typecheck bằng Bun; chỉ đồng bộ phiên bản, internal pin, `bun.lock`, changelog, approval binding và artifact kiểm chứng liên quan lên `0.0.1-beta.4`. Các bước còn lại:

1. [x] Đồng bộ **toàn bộ** manifest lên `0.0.1-beta.4`: `package.json` gốc, 4 `packages/*/package.json`, `examples/{gate-b-fixture,gate-c-fixture,sample-app}/package.json`, mọi internal pin `@doct-velora/*` và các workspace entry trong `bun.lock`. Version lấy từ `package.json` gốc là nguồn chân lý duy nhất (`deriveExpectedVersion` / `deriveRootVersion`); validator sẽ fail nếu bất kỳ package version, internal pin hoặc Git tag nào lệch khỏi version này.
2. [x] Cập nhật `CHANGELOG.md` và checklist này cho `0.0.1-beta.4`.
3. [x] Chạy lại các cổng kỹ thuật ở mục 3, đặc biệt `bun run scripts/verify-publish-config.ts`, `bun publish --no-env-file --offline --dry-run ...` và `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-beta4.json` (kết quả thực tế ở bảng dưới và `specs/010-release-readiness-tier-policy/verification.md`).

### Hành động sau phê duyệt (post-approval — KHÔNG phải điều kiện checked của cổng pre-publish)

Sau khi toàn bộ 6 checklist item (mục 1–2) và 5 evidence row baseline pre-publish (mục 6; 3 row stable-only không bắt buộc ở beta) đã hoàn tất và maintainer đã ghi nhận phê duyệt rõ ràng trong `docs/guide/release-approval.json`, maintainer **push tag mới `v0.0.1-beta.4`** (hiện chưa tồn tại ở local/`origin`) để kích hoạt `.github/workflows/publish.yml`. Việc push tag là hành động **sau phê duyệt**, không được đưa vào checklist `[x]` của cổng readiness: yêu cầu tick sẵn "đã push tag" trước khi tag tồn tại tạo deadlock thời gian khiến không thể phát hành. **Không** dời, xóa hay force-push `v0.0.1-beta.1` / `v0.0.1-beta.2`; không tạo GitHub Release trong PR này.

## 3. Cổng kiểm tra kỹ thuật trước khi publish (100% Bun `1.5.0`, ADR-13 / ADR-14)

Không dùng `actions/setup-node`, không gọi binary `node` hay `npm publish`; mọi thao tác đóng gói và publish đều dùng `bun` ([Bun docs](https://bun.com/docs/pm/cli/publish)). Các lệnh dưới đây đã chạy trên PR chuẩn bị `0.0.1-beta.4` (Bun `1.5.0`); kết quả beta.3 lịch sử tại [`specs/009-beta3-bunx-starter-fix/verification.md`](/specs/009-beta3-bunx-starter-fix/verification.md) và chi tiết cổng readiness theo tier tại [`specs/010-release-readiness-tier-policy/verification.md`](/specs/010-release-readiness-tier-policy/verification.md):

| Cổng | Lệnh | Kết quả / bằng chứng |
| --- | --- | --- |
| Cài đặt khóa chặt | `bun install --frozen-lockfile --no-env-file` | **PASS** (exit `0`; `184` installs / `274` packages, không thay đổi) |
| Cấu hình, version, tag & dry-run publish | `bun run scripts/verify-publish-config.ts` | **PASS** (exit `0`; `expectedVersion: 0.0.1-beta.4`, `tag: beta`, `environment: npm-beta`, `manifests/workflow/publisher/readinessGate/dryRun: pass`, `gitTagCommit: not-applicable`, `failures: []`, `offlineDryRunExit: 0`) |
| Dry-run publish offline | `NPM_CONFIG_TOKEN=dry-run-validation-placeholder bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public` | **PASS** (exit `0`; cả 4 package `0.0.1-beta.4`, `Tag: beta`, `Access: public`, không ghi registry) |
| Typecheck | `bun run typecheck` | **PASS** (exit `0`, 9 tsconfigs qua `bun check -p`, không lỗi type) |
| Unit & integration | `bun run test` | **PASS** (exit `0`; `196` pass / `0` fail trên `27` file, `1901` `expect()`, gồm `8` test schema Ajv draft 2020-12, cổng readiness theo tier và regression Bunx/init ngoài monorepo) |
| Đóng gói & consumer smoke | `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-beta4.json` | **PASS** (exit `0`; `privacyMatrixOk: true`, cả 4 package `0.0.1-beta.4` có `publishConfig` `beta`/`public`, `forbiddenMatches: []`, `licenseCheck: pass`, `publishAttempted: false`; consumer import và `bun x --bun doct-velora diagnostics --json` OK với `17` diagnostics). `--out` tránh ghi đè evidence lịch sử `docs/research/gate-e/raw/us3-packaging.json`. |
| Bunx + starter ngoài monorepo | `bun test packages/cli/tests/bin-executable.test.ts packages/cli/tests/init-starter-integration.test.ts` | **PASS** (exit `0`; `4` pass / `0` fail, `75` `expect()`; Bunx binary, import purity, pack → `init` → `install` → `typecheck` → `build:vite` → `check` → HTTP `/`, `/interactive`, `/api/health`, soft-nav, `SIGTERM` graceful stop) |
| Docs build | `bun run docs:build` | **PASS** (exit `0`, VitePress `1.6.4` trên Bun `1.5.0`, `2.54s`) |
| Kiểm tra whitespace diff | `git diff --check` | **PASS** (exit `0`) |

Các cổng Gate E/F/G đã được xác nhận ở các lần phát hành trước trên Bun `1.5.0` và **không chạy lại trong PR này** để giữ nguyên raw evidence trong `docs/research/`: `scripts/verify-docs-dev.ts`, `scripts/verify-example-hmr.ts`, `scripts/verify-signal-shutdown.ts`, `scripts/verify-ablation-closure.ts`, `scripts/verify-init-scaffold.ts`, `bun test packages/cli/tests/cli-schema-validation.test.ts`, `bunx --bun playwright install chromium`, `scripts/verify-client-router.ts`, `scripts/verify-client-router-e2e.ts`. Riêng RTR-B03 vẫn đối chiếu mục tiêu 5% tại [báo cáo Gate G](/research/gate-g/evidence); ADR-15 vẫn ở trạng thái tạm thời.

## 4. Hợp đồng tự động hóa publish beta (`.github/workflows/publish.yml`)

- **Trigger**: push tag `v*beta*`; **`workflow_dispatch` chỉ chạy dry-run** (bước readiness gate và bước publish thật đều bị khóa bởi `if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')` và được validator kiểm tra). Validator buộc tên tag khớp chính xác version dẫn xuất từ `package.json` gốc và (trên tag push) commit tag phải bằng `HEAD`.
- **Environment GitHub `npm-beta` — hướng dẫn bảo vệ (bắt buộc bởi maintainer)**: trước publish thật, maintainer phải cấu hình **required reviewers** trên Environment `npm-beta` và thêm secret **`NPM_TOKEN`** (automation token có quyền publish scope `@doct-velora`, không dùng OTP tương tác) trong Environment đó. Workflow ánh xạ sang `NPM_CONFIG_TOKEN` **chỉ ở bước publish thật** (biến môi trường được [Bun docs](https://bun.com/docs/pm/cli/publish) hỗ trợ); không ghi token vào `.npmrc` hay file repo. **Các công cụ hiện tại không truy cập được cài đặt GitHub Environment**: required reviewers và `NPM_TOKEN` **chưa được cấu hình/xác minh ở phía GitHub**, PR này không giả vờ đã thiết lập.
- **Toolchain**: `oven-sh/setup-bun@v2` với `bun-version: '1.5.0'`, `permissions: contents: read`, `concurrency: publish-beta`.
- **Trình tự**: checkout → setup Bun → `bun install --frozen-lockfile` → `scripts/verify-publish-config.ts` → `bun run typecheck` → `bun run test` → `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` → **`bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public`** (token giả `dry-run-validation-placeholder`, không chạm mạng) → (chỉ trên tag push) `bun run scripts/verify-release-readiness.ts` → `bun run scripts/publish-beta.ts` với `NPM_CONFIG_TOKEN` lấy từ `secrets.NPM_TOKEN` của Environment.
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

## 5.1 Cổng phê duyệt phát hành (Release Readiness Gate — fail-closed theo tier)

`scripts/verify-release-readiness.ts` là cổng chung **fail-closed**, được gọi tại hai điểm:

- Bước điều kiện trong `.github/workflows/publish.yml` **chỉ trên tag push thật** (`if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')`), sau dry-run offline và trước bước publish.
- Guard trực tiếp đầu tiên trong `scripts/publish-beta.ts` (trước mọi truy vấn registry và `bun publish`), đồng thời yêu cầu `GITHUB_REF` là tag push; chế độ `--dry-run` thoát trước guard này.

Cổng kiểm tra bắt buộc:

1. **Tier phát hành được xác định tường minh** từ `version` trong `package.json` gốc (nguồn chân lý duy nhất, `deriveExpectedVersion`): `X.Y.Z-beta.N` → `beta` (ví dụ `0.0.1-beta.4`), `X.Y.Z` → `stable`; mọi dạng version khác → **fail closed**. Bản ghi phê duyệt phải khai báo `releaseTier` trùng với tier dẫn xuất, nên không thể hạ tier bằng biến môi trường hay cờ CLI.
2. **6 checklist item pre-publish** (mục 1–2, bao gồm `npm-scope-claim` và `trademark-review`) bắt buộc `[x]` ở **cả hai tier** (từ chối thiếu, trùng, chưa tick). Các blocker thực tế chưa có bằng chứng (claim scope, trademark review) **không** được tick sẵn.
3. **Evidence row pre-publish** (mục 6) chia theo chính sách tier:
   - **Baseline (bắt buộc `PASS` ở `beta` và `stable`)**: `example-vite-hmr-bun150`, `pack-dryrun-consumer`, `beta-publish-config`, `publish.yml` trên GitHub Actions (`ubuntu-latest`), Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN`. Thiếu, trùng hoặc bất kỳ trạng thái nào khác `PASS` (`NOT RUN`, `UNVERIFIED`, `INCONCLUSIVE`, rỗng) → fail closed.
   - **Stable-only (tùy chọn ở `beta`, bắt buộc `PASS` ở `stable`)**: `external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation`. Ở `beta`, 3 row này được phép giữ nguyên trạng thái thật `NOT RUN` / `INCONCLUSIVE` mà **không** làm cổng fail và **không** được sửa thành `PASS` khi chưa có bằng chứng; ở `stable`, thiếu một trong ba hoặc trạng thái không `PASS` → fail closed.
   - **Toàn vẹn evidence**: mọi row canonical của mục 6 phải hiện diện **đúng 1 lần** trong mục 6 và **không** được chuyển sang mục 6.1; row lạ trong mục 6, row post-publish chuyển lên mục 6, hoặc checkbox sau phê duyệt trong mục 1–2 → fail closed. Việc dời/trùng row không thể dùng để né yêu cầu `PASS` của tier.
4. Băm `checklistSha256` (SHA-256) được tính lại từ nội dung canonical của **toàn bộ nội dung gating**: 6 checklist item và 8 evidence row pre-publish (kèm trạng thái/ghi chú, kể cả 3 row stable-only); mọi thay đổi nội dung/status gating làm băm lệch và vô hiệu hóa phê duyệt. Tag push (hành động sau phê duyệt, mục 2) và kết quả publish thực tế (mục 6.1) bị loại khỏi parser gating và không ảnh hưởng băm này.
5. Bản ghi phê duyệt có phiên bản `docs/guide/release-approval.json` (`approvalVersion: 1`) phải có `approved: true`, `approvedBy` (maintainer), `approvedAt` (ISO-8601), `releaseTier` khớp tier dẫn xuất (`"beta"` cho `0.0.1-beta.4`), `checklistSha256` khớp chính xác băm hiện tại, `releaseVersion` khớp `package.json` gốc (`0.0.1-beta.4`) và `tag` khớp tag đúng tier (`v0.0.1-beta.4`). **Mặc định `approved: false` và `releaseTier` thiếu/sai → fail closed.**
6. Trên tag workflow / direct publisher: `GITHUB_REF` phải bằng `refs/tags/v0.0.1-beta.4` và commit tag phải bằng `HEAD`. Kiểm tra tag vẫn bắt buộc khi publish, nhưng **không** là điều kiện để mở cổng phê duyệt trước tag.

`workflow_dispatch`, `bun publish --no-env-file --offline --dry-run ...` và `bun run scripts/publish-beta.ts --dry-run` **không** gọi cổng, nên vẫn dùng được khi release chưa được phê duyệt.

**Kết quả hiện tại (chưa phê duyệt, tier `beta`)**: `bun run scripts/verify-release-readiness.ts` → **exit 1** (`2` checkbox chưa `[x]` gồm `npm-scope-claim` và `trademark-review`; `2` evidence row baseline chưa `PASS`: `publish.yml` trên GitHub Actions `NOT RUN` và Environment `npm-beta` `UNVERIFIED`; `3` evidence row stable-only chưa `PASS` nhưng **không chặn beta**; `approved: false`; `checklistSha256: 6d634302b0608702f7ddbca380d2f682b66922097a1fd3fd5f8f8c81bfd28cc5`). Chỉ sau khi hoàn tất toàn bộ 6 item và 5 evidence row baseline, maintainer mới được ghi nhận phê duyệt rõ ràng trong `docs/guide/release-approval.json` (`approved: true`, `releaseTier: "beta"`, `approvedBy`, `approvedAt`, băm mới nhất); cổng lúc đó có thể **pass trước khi tag `v0.0.1-beta.4` tồn tại**, rồi maintainer push tag để chạy workflow (nơi tag/commit vẫn được kiểm tra bắt buộc). Các cổng kỹ thuật nền (typecheck/tests, đóng gói + consumer smoke ở mục 3; xác minh tarball/CLI sau publish tại [post-publish-verification.md](./post-publish-verification.md)) vẫn giữ nguyên ở cả hai tier.

## 6. Các mục bằng chứng trước publish (cổng readiness theo tier)

5 row đầu là **baseline** (bắt buộc `PASS` ở `beta` và `stable`); 3 row cuối là **stable-only** (tùy chọn ở `beta`, bắt buộc `PASS` ở `stable`). Trạng thái dưới đây phản ánh đúng bằng chứng hiện có; các mục chưa chạy không được đánh dấu `PASS`.

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| `example-vite-hmr-bun150` | **PASS** | `docs/research/gate-e/raw/us1-example-hmr.json` |
| `pack-dryrun-consumer` | **PASS** | `docs/research/gate-e/raw/us3-packaging.json` (lịch sử `private: true`); ma trận beta hiện tại xác nhận qua `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` |
| `beta-publish-config` | **PASS** | `scripts/verify-publish-config.ts` + `packages/cli/tests/publish-config.test.ts` + `packages/cli/tests/publish-beta.test.ts` |
| `publish.yml` trên GitHub Actions (`ubuntu-latest`) | `NOT RUN` | Chỉ xác thực cấu hình/dry-run cục bộ; chưa chạy trên CI từ xa |
| Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN` | `UNVERIFIED` | Công cụ hiện tại không truy cập được GitHub Environment settings; maintainer phải tự cấu hình required reviewers + secret |
| `external-managed-proxy-sse` | `NOT RUN` | Cần kiểm chứng trên Cloudflare / ALB / nginx cũ |
| `orchestrator-oom-soak` | `NOT RUN` | Cần staging cluster `k8s` / `systemd` |
| `gate-c-live-ablation` | `NOT RUN` / `INCONCLUSIVE` | Cần `VELORA_ABLATION_API_KEY` + `VELORA_ABLATION_MODEL_ID` |

## 6.1 Bằng chứng sau publish (không thuộc cổng pre-publish; chỉ audit sau phát hành)

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| Publish thực tế lên npm | `NOT RUN` | Hệ quả sau khi push tag `v0.0.1-beta.4` và chạy workflow publish; chưa có `NPM_TOKEN`, chưa claim scope `@doct-velora`; ngoài ra tag `v0.0.1-beta.1` đã bị chiếm bởi commit `60a835f` trên `origin`. Bảng này được kiểm tra riêng làm post-publish audit, không góp vào `checklistSha256` hay trạng thái pass/fail của cổng pre-publish. |

## 7. Chính sách dependency & license

- Chỉ cho phép dependency **MIT-compatible** (MIT, Apache-2.0, BSD, ISC) theo Constitution Additional Constraints; SBOM tại `docs/research/gate-b/sbom.json`.
- Không được thêm LLM SDK hoặc runtime bắt buộc vào ứng dụng người dùng (Constitution Principle III).
- 100% Bun toolchain (ADR-13 / ADR-14): không `actions/setup-node`, không gọi binary `node` trong script, test, docs hay CI.
- Cập nhật `CHANGELOG.md` trước mỗi tag phát hành (`0.0.1-beta.4`, ...).

## 8. Hoàn thiện 4 trụ cột cho hạng mục "Bật publish beta" (ADR-11 / Constitution VIII)

| Trụ cột | Trạng thái & bằng chứng |
| --- | --- |
| **Tài liệu (Documentation)** | Checklist này (mục 1–2 gating, hành động sau phê duyệt, mục 6 pre-publish evidence, mục 6.1 post-publish audit), `docs/guide/release-approval.json`, `.github/workflows/publish.yml`, `scripts/verify-release-readiness.ts`, `scripts/publish-beta.ts`, `publishConfig` trên 4 package, `CHANGELOG.md` (entry `0.0.1-beta.4`), `specs/009-beta3-bunx-starter-fix/{spec,plan,research,contracts,quickstart,verification}.md`, `specs/010-release-readiness-tier-policy/`. |
| **Test (Testing)** | `bun run test`, `packages/cli/tests/bin-executable.test.ts`, `packages/cli/tests/init-starter-integration.test.ts`, `packages/cli/tests/publish-config.test.ts` + `packages/cli/tests/publish-beta.test.ts` + `packages/cli/tests/release-readiness.test.ts`, `scripts/verify-publish-config.ts`, `scripts/verify-release-readiness.ts` (kết quả hiện tại: fail closed), `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack-beta4.json`; xem số liệu thực tế ở mục 3 và `specs/010-release-readiness-tier-policy/verification.md`. |
| **Benchmark (Benchmarks)** | `N/A` — phát hành/CI, executable fix và starter correctness, không có code hot-path hay yêu cầu đo hiệu năng. Dry-run/packaging/HTTP route checks là kiểm tra chức năng (`exit 0`, không publish), không phải benchmark (Principle IV). |
| **Đánh giá (Evaluation)** | **Pass (enablement)** / **Defer (actual publish)**: dùng `bun publish` + `scripts/publish-beta.ts` thay `npm publish` để giữ 100% Bun (ADR-13/14); version dẫn xuất duy nhất từ `package.json` gốc tránh hardcode lệch manifest/tag; cổng readiness **pre-publish** fail-closed theo tier (6 checklist item + 5 evidence row baseline ở cả hai tier; 3 evidence row stable-only tùy chọn ở beta, bắt buộc `PASS` ở stable) + phê duyệt phiên bản hóa gắn `releaseTier`/băm/version/tag ngăn publish khi chưa đủ điều kiện nhưng có thể mở trước khi tag tồn tại, trong khi dry-run vẫn dùng được; tag push là hành động sau phê duyệt và vẫn bị kiểm tra bắt buộc trong workflow/direct publisher; kết quả publish thực tế tách sang audit mục 6.1 để không tạo deadlock thời gian; registry check theo exact name/version + fail-closed + resume giúp phục hồi publish bị ngắt mà không đẩy lại tag; `--offline --dry-run` với token giả và `workflow_dispatch` dry-run-only giảm rủi ro chạy nhầm; Environment secret thay `.npmrc` để tránh lộ token. Rủi ro còn lại: scope `@doct-velora` chưa claim, required reviewers/`NPM_TOKEN` trên `npm-beta` chưa được cấu hình/xác minh, tag `v0.0.1-beta.1` đã tồn tại ở `60a835f`, tag đầu tiên tự nhận thêm `latest`, Bun chưa có provenance, CI từ xa `NOT RUN`. Không có tối ưu hiệu năng nào được tuyên bố (Principle IV). |
