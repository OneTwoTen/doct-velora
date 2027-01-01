# Phát hành & Checklist Public Beta (`doct-velora`)

> **Trạng thái hiện tại (`0.0.1-beta.5`)**: 4 package framework (`@doct-velora/core`, `@doct-velora/renderer-react`, `@doct-velora/transport-elysia`, `@doct-velora/cli`) đã **publish `0.0.1-beta.5` lên npm dưới dist-tag `beta`**, khai báo `"license": "MIT"` và `publishConfig: { "access": "public", "tag": "beta" }`; `latest` vẫn trỏ tới `0.0.1-beta.2`. Root `doct-velora`, `examples/*` và `spikes/*` **vẫn khóa `"private": true`**.
>
> **Sự thật trên registry & GitHub (truy vấn `2027-01-01`)**: scope npm `@doct-velora` **đã được claim** (cả 4 package tồn tại công khai); các version trên npm là `0.0.0-stage`, `0.0.1-beta.2` và `0.0.1-beta.5`, dist-tags hiện là `{ "latest": "0.0.1-beta.2", "beta": "0.0.1-beta.5" }`; package không scope `doct-velora` trả `404`. Các tag local/`origin` `v0.0.1-beta.1` (`60a835f`), `v0.0.1-beta.2` (`4793c84`), `v0.0.1-beta.3` (`4e9fddb`), `v0.0.1-beta.4` (`c480660`) và `v0.0.1-beta.5` (`e8b584a`), cùng GitHub Pre-release `v0.0.1-beta.1`..`beta.5`, đều đã tồn tại. **Không dời, xóa hay force-push bất kỳ tag nào; không xóa/sửa GitHub Release lịch sử.** `v0.0.1-beta.3`/`v0.0.1-beta.4` **chưa bao giờ được publish lên npm**; mục tiêu phát hành tiếp theo là **`0.0.1-beta.6`** qua workflow `Release Beta`.

## 1. Thủ tục hành chính trước publish thực tế (Naming & Legal — ADR-10)

- [x] Chốt danh tính phân phối `doct-velora` / `@doct-velora/*` và repo GitHub `OneTwoTen/doct-velora` ([ADR-10](/adr/ADR-10), xác nhận `2026-12-29`).
- [x] Claim npm scope `@doct-velora` (bật 2FA bắt buộc) trên registry công khai — đã xác nhận bằng truy vấn registry ngày `2027-01-01`: cả 4 package `@doct-velora/*` hiện diện công khai với `0.0.0-stage` và `0.0.1-beta.2`. **Việc bật 2FA trên tài khoản/scope vẫn là kiểm tra thủ công của chủ repo** (mục 9).
- [x] Rà soát lại trademark / typosquat với `velora` và `@velora-dex/sdk` ngay trước publish đầu tiên (ADR-10 Revisit Trigger) — đã rà soát kỹ thuật ngày `2027-01-01`: các biến thể slug `doctvelora`, `doct_velora`, `doct-velora-core` đều `404`; GitHub chỉ có repo `OneTwoTen/doct-velora`; `velora` (Discord.js extensions) và `@velora-dex/sdk` (Velora SDK) vẫn là các package khác biệt, không có typosquat `doct-velora` mới. Xác nhận cuối cùng của chủ repo là thao tác **Approve Environment `npm-beta`** trước lần publish đầu tiên.

## 2. Chuẩn bị phát hành (hoàn tất trong PR; phiên bản do workflow dẫn xuất)

Ví dụ tại thời điểm audit, từ `0.0.1-beta.4` trên repo, `scripts/release-version.ts` + `scripts/prepare-release.ts` dẫn xuất **`0.0.1-beta.5`** từ nguồn chân lý: tag git, toàn bộ manifest workspace và các version đã publish trên npm của 4 package (chỉ chấp nhận `X.Y.Z-beta.N` và `X.Y.Z`; lỗi registry → fail closed). Chọn base cao nhất; nếu base đó đã có stable release thì tăng patch; beta tiếp theo = `N + 1` cho base cao nhất. Không bao giờ tái sử dụng version đã có trong tag, manifest hoặc npm. Sau mỗi lần phát hành, quy tắc tương tự dẫn xuất beta kế tiếp (ví dụ beta.5 → beta.6).

1. [x] Đồng bộ **toàn bộ** manifest lên phiên bản phát hành đã dẫn xuất: `package.json` gốc, 4 `packages/*/package.json`, `examples/*/package.json`, `spikes/*/package.json`, mọi internal pin `@doct-velora/*`, các workspace entry trong `bun.lock` và mục `CHANGELOG.md` (`syncReleaseVersion` / `updateChangelog`). Cổng readiness lấy version từ `package.json` gốc và từ chối lệch manifest/internal pin/tag.
2. [x] Cập nhật `CHANGELOG.md` và checklist này (6 item gating + 8 evidence row mục 6; `checklistSha256` trong `docs/guide/release-approval.json` phải khớp băm hiện tại).
3. [x] Chạy lại các cổng kỹ thuật ở mục 3 (`bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`, `scripts/verify-pack-dryrun.ts`, `bun publish --no-env-file --offline --dry-run ...`, `scripts/verify-release-readiness.ts`).

### Quy tắc chống lặp & hành động sau phê duyệt

Không đưa hành động sau phê duyệt (commit/tag/push/publish/create Release) vào checkbox của mục 1–2: tick sẵn trước khi tag tồn tại tạo deadlock thời gian khiến cổng không thể mở. Trong `Release Beta`, sau khi Environment `npm-beta` phê duyệt và cổng readiness full pass, `scripts/commit-release.ts` tạo commit `chore(release): <version>`, lightweight tag `v<version>` trên commit đã kiểm chứng, rồi push branch và tag (allowlist đường dẫn release; từ chối file lạ, tag đã tồn tại ở commit khác, force-push). **Tag không bao giờ bị dời hay xóa.**

## 3. Cổng kiểm tra kỹ thuật (100% Bun `1.5.0`, ADR-13 / ADR-14)

Không dùng `actions/setup-node`, không gọi binary `node` hay `npm publish`; mọi thao tác cài đặt, kiểm tra, đóng gói và publish đều dùng `bun` ([Bun docs](https://bun.com/docs/pm/cli/publish)). Các lệnh được chạy trong cả job `dry-run` lẫn `release` của `Release Beta` trên `ubuntu-latest`:

| Cổng | Lệnh | Mục đích |
| --- | --- | --- |
| Cài đặt khóa chặt | `bun install --frozen-lockfile --no-env-file` (chạy lại sau `prepare-release.ts` để chứng minh `bun.lock` đồng bộ) | Fail nếu lockfile lệch manifest |
| Lập kế hoạch/đồng bộ | `bun run scripts/prepare-release.ts --apply [--dry-run]` | Ghi `version`/`tag`/`action` vào `GITHUB_OUTPUT`; `--dry-run` chỉ áp lên workspace tạm của runner |
| Repo hygiene | `bun run lint` (`scripts/lint.ts`) | Whitespace/tabs/EOF newline, JSON hợp lệ, guardrail workflow (không `setup-node`/`npm publish`/`node`), quét chuỗi dạng secret |
| Typecheck | `bun run typecheck` | `bun check -p` trên 9 tsconfigs |
| Unit & integration | `bun run test` | Bộ `bun test` đầy đủ (không bỏ/skip check) |
| Build | `bun run build` | `bun run docs:build` (VitePress `1.6.4`; các package publish nguồn TS nên không bước compile) |
| Đóng gói & consumer smoke | `bun run scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` | Bun pack + consumer import/smoke, **không publish** |
| Dry-run publish offline | `NPM_CONFIG_TOKEN=dry-run-validation-placeholder bun publish --no-env-file --offline --dry-run --filter "@doct-velora/*" --tag beta --access public` | Kiểm tra cả 4 package, `beta`/`public`, không chạm mạng; token giả chỉ để qua bước kiểm tra xác thực của Bun |

Kết quả kiểm thử cục bộ của lần cập nhật tài liệu này được ghi ở cuối báo cáo bàn giao; không tự suy diễn số lượt test/pass từ cổng chưa chạy. Các evidence lịch sử (Gate E/F/G) giữ nguyên tại `docs/research/`.

## 4. Kiến trúc tự động hóa: `Release Beta` và `publish.yml`

### 4.1 `Release Beta` (`.github/workflows/release-beta.yml`) — điểm vào thủ công duy nhất

- **Trigger**: `workflow_dispatch` với boolean `dry_run` (mặc định `false`), chạy từ `main`. Quyền top-level `contents: read`; concurrency `npm-release`, `cancel-in-progress: false`.
- **Job `dry-run`** (`if: inputs.dry_run`, **không** dùng Environment, `contents: read`): checkout `fetch-depth: 0` → setup Bun `1.5.0` → install frozen → `prepare-release.ts --apply --dry-run` → install frozen → `verify-publish-config.ts` → `lint` → `typecheck` → `test` → `build` → `verify-pack-dryrun.ts` → `bun publish --offline --dry-run` → `verify-release-readiness.ts --policy-only` (`continue-on-error: true`, **chỉ xem trước policy, không bao giờ cấp quyền publish**). **Không commit, tag, push, publish hay tạo GitHub Release, không cần phê duyệt.**
- **Job `release`** (`if: !inputs.dry_run`, `environment: npm-beta`, job permissions `contents: write` + `actions: read`): guard dispatch từ `main` → checkout `fetch-depth: 0` → setup Bun `1.5.0` → install frozen → `prepare-release.ts --apply` → install frozen → `verify-publish-config.ts` → `lint`/`typecheck`/`test`/`build`/`verify-pack-dryrun.ts`/offline publish dry-run → `scripts/record-release-approval.ts` → **cổng readiness full** `scripts/verify-release-readiness.ts` → git identity → `scripts/commit-release.ts --version ... --tag ... --action ... --branch "$GITHUB_REF_NAME"` → **cổng readiness full lại với `--tag-ref refs/tags/<tag>`** (commit tag phải bằng `HEAD`) → `scripts/publish-beta.ts --tag-ref refs/tags/<tag>` với `NPM_CONFIG_TOKEN` từ Environment secret `npm-beta` / `NPM_TOKEN` → `scripts/verify-post-publish.ts` → `scripts/create-github-release.ts`. GitHub Release **chỉ** được tạo sau khi publish và kiểm chứng npm thành công.

### 4.2 `publish.yml` (`Publish Beta to npm`) — publisher cho tag push của con người

- **Trigger**: `push.tags: ['v*beta*']`; **không còn `workflow_dispatch`** (dùng `Release Beta` cho chạy thủ công). Environment `npm-beta`, `permissions: contents: read`, concurrency `npm-release` (`cancel-in-progress: false`).
- Trình tự: checkout → Bun `1.5.0` → install → `verify-publish-config.ts` → `typecheck` → `test` → `verify-pack-dryrun.ts` → offline publish dry-run → `verify-release-readiness.ts` → `publish-beta.ts` (`NPM_CONFIG_TOKEN`) → `verify-post-publish.ts`, với các bước readiness/publish/verify chỉ chạy trên tag push. Stable tag (`vX.Y.Z`) **không** khớp `v*beta*`. Workflow này không tạo/dời tag hay ghi đè version.

### 4.3 Tại sao publish nằm trong cùng một run của `Release Beta`

Sự kiện do `GITHUB_TOKEN` kích hoạt **không tạo workflow run mới** (ngoại trừ `workflow_dispatch`/`repository_dispatch`) — xem [GitHub Docs: Triggering a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) và [Automatic token authentication](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication#using-the-github_token-in-a-workflow). Vì vậy tag do `Release Beta` push sẽ **không** kích hoạt `.github/workflows/publish.yml`; publish được thực hiện ngay trong job `release` sau khi tạo/tag/push commit đã kiểm chứng. `publish.yml` vẫn là đường publish cho tag do maintainer (hoặc token khác) push tay. Cả hai dùng chung concurrency group `npm-release` (`cancel-in-progress: false`) nên **không thể publish đồng thời**.

### 4.4 Xác thực npm: `NPM_TOKEN`, không phải OIDC/Trusted Publishing

Bun `1.5.0` `bun publish` **chưa sinh được provenance statement** (`--provenance`, `publishConfig.provenance` và `NPM_CONFIG_PROVENANCE` đều là lỗi) theo [Bun docs](https://bun.com/docs/pm/cli/publish). npm Trusted Publishing/OIDC ([npm docs](https://docs.npmjs.com/trusted-publishers)) yêu cầu client npm trao đổi OIDC token mà `bun publish` của Bun `1.5.0` **không triển khai**. Do đó automation dùng **Environment secret `NPM_TOKEN`** (granular/automation token có quyền publish `@doct-velora/*`), chỉ ánh xạ sang `NPM_CONFIG_TOKEN` ở bước publish thật; không ghi `.npmrc`, không đưa vào dry-run, không log token (mọi output đi qua `redactSecrets`). **Giữ nguyên 100% Bun toolchain, không thêm `setup-node` hay `npm publish`.** Nếu Bun tương lai hỗ trợ Trusted Publishing/OIDC, việc chuyển đổi cần `id-token: write` và cấu hình trusted publisher phía npm — chỉ ghi nhận là lựa chọn tương lai, chưa áp dụng.

### 4.5 Hành vi `latest` dist-tag và provenance

Bun gắn thêm `latest` bên cạnh `beta` khi **lần đầu** publish một package ([Bun docs](https://bun.com/docs/pm/cli/publish)); đây là lý do lịch sử `latest` của 4 package trỏ tới `0.0.1-beta.2`. Automation **chỉ** thêm `--tag beta`, chụp `latest` trước/sau và fail-closed nếu `latest` đổi hoặc bằng version beta mới; **không tự sửa `latest`**. Chủ repo có thể dọn `latest` thủ công trên npm theo chính sách riêng nếu muốn. **Giới hạn:** nếu sau này thêm package hoàn toàn mới (chưa từng publish), Bun sẽ tự gán `latest` ở lần publish đầu và guard sẽ fail-closed *sau* khi publish; package mới cần quy trình riêng (ví dụ publish stable trước hoặc xử lý dist-tag có kiểm soát) trước khi dùng automation beta.

## 5. Publisher tuần tự có thể khôi phục & kiểm chứng sau publish

`scripts/publish-beta.ts` phân giải tag ref theo thứ tự `--tag-ref` > `RELEASE_TAG_REF` > `GITHUB_REF` (branch ref → fail closed), chạy cổng readiness trước mọi truy vấn registry, rồi publish theo thứ tự phụ thuộc:

`@doct-velora/core` → `@doct-velora/renderer-react` → `@doct-velora/transport-elysia` → `@doct-velora/cli`

Trước mỗi package: `GET https://registry.npmjs.org/<name-url-encoded>/<version>` → **200** = `skip`, **404** = gọi duy nhất `bun publish --no-env-file --filter <name> --tag beta --access public`, **HTTP khác/lỗi mạng** = fail closed dừng ngay. Sau đó kiểm tra dist-tags trước/sau (`beta === version`, `latest` unchanged và `latest !== version`) và chạy `verifyPostPublishRelease`. Vì packument/dist-tags npm có thể **trễ lan truyền** vài chục giây đến vài phút ngay sau publish, guard đọc lại `beta` có retry bounded (24 lần, backoff 2s→10s, tối đa 240s; cấu hình `DEFAULT_DIST_TAG_RETRY_POLICY`); `verifyRegistryMetadata` cũng poll `dist-tags.beta` với budget tương tự (`DEFAULT_TAG_PROPAGATION_RETRY_POLICY`). `latest` sai/đổi hoặc `latest === version` vẫn fail ngay, không retry, không tự sửa. `scripts/verify-post-publish.ts` kiểm tra metadata, `beta === version`, `latest !== version` (và snapshot `latest`), tarball/integrity, Bun shebang + exec bit của CLI, rồi smoke `bun x --bun @doct-velora/cli@<version> diagnostics --json` từ thư mục sạch. Cuối cùng `scripts/create-github-release.ts` **kiểm lại cả 4 package trên npm + dist-tags** trước khi tạo Pre-release (`prerelease: true`, `make_latest: 'false'`, `draft: false`, generate-notes; idempotent nếu release đã tồn tại). Chi tiết tại [Post-publish verification](./post-publish-verification.md).

**Retry**: nếu lỗi sau khi push tag, dùng Actions → failed run → "Re-run failed jobs" (cùng run, `GITHUB_RUN_ATTEMPT > 1`) để `prepare-release.ts` resume cùng version. Một **Run workflow mới** cũng tự resume cùng version khi mới publish một phần 4 package, **hoặc** khi cả 4 package đã lên npm nhưng GitHub Release cho tag đó chưa tồn tại (workflow kiểm tra qua GitHub Releases API); package đã publish bị skip, **không dời tag**. Chỉ khi cả 4 package đã published **và** GitHub Release đã tồn tại (tức release trước đã hoàn tất) thì Run workflow mới mới dự định beta kế tiếp. Nếu lỗi trước khi push commit/tag, lần chạy mới tính lại version kế tiếp (không có state nào bị ghi).

Khi approval record automated hợp lệ cho version hiện tại, `prepare-release.ts` gọi `GET https://api.github.com/repos/<repo>/releases/tags/v<version>` (token `GITHUB_TOKEN` của job, chỉ đọc) để biết Release đã tồn tại hay chưa; lỗi HTTP khác 200/404 → fail closed. Ở local không có `GITHUB_REPOSITORY`, bước này bỏ qua và planner giữ hành vi bump thận trọng.

## 5.1 Cổng phê duyệt phát hành (Release Readiness Gate — fail-closed theo tier)

`scripts/verify-release-readiness.ts` là cổng chung **fail-closed**, gọi ở:
- job `dry-run` của `Release Beta`: `--policy-only` (chỉ xem trước tier/checklist/evidence, không cấp quyền publish); job `release`: full gate trước commit/tag, rồi full gate với `--tag-ref refs/tags/<tag>` sau push;
- `publish.yml` trên tag push; và guard đầu tiên trong `scripts/publish-beta.ts` (trước mọi registry query/`bun publish`).

Cổng kiểm tra:
1. **Tier tường minh** từ `package.json` gốc: `X.Y.Z-beta.N` → `beta`, `X.Y.Z` → `stable`; dạng khác → fail closed; `releaseTier` trong approval phải khớp.
2. **6 checklist item pre-publish** (mục 1–2) bắt buộc `[x]` ở **cả hai tier** (thiếu/trùng/chưa tick → fail).
3. **Evidence row pre-publish** (mục 6):
   - **Baseline (bắt buộc `PASS` ở beta + stable)**: `example-vite-hmr-bun150`, `pack-dryrun-consumer`, `beta-publish-config`, `publish.yml` trên GitHub Actions (`ubuntu-latest`), Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN`.
   - **Stable-only (tùy chọn/trung thực ở beta, bắt buộc `PASS` ở stable)**: `external-managed-proxy-sse`, `orchestrator-oom-soak`, `gate-c-live-ablation`. Không được sửa thành `PASS` khi chưa có bằng chứng.
   - **Toàn vẹn**: mỗi row canonical hiện diện đúng 1 lần trong mục 6, không dời sang mục 6.1, không có row lạ/checkbox sau phê duyệt trong mục 1–2.
4. **Băm `checklistSha256`** (SHA-256) tính từ 6 item + 8 evidence row pre-publish (kèm status/ghi chú). Mọi thay đổi gating làm băm lệch và vô hiệu hóa phê duyệt; mục 6.1 bị loại khỏi băm.
5. **Bản ghi phê duyệt** `docs/guide/release-approval.json` (`approvalVersion: 1`) phải có `approved: true`, `approvedBy` không rỗng, `approvedAt` ISO-8601, `releaseTier`, `checklistSha256` khớp băm hiện tại, `releaseVersion` khớp manifest gốc, `tag` khớp tier. Mặc định `approved: false` → fail closed.
   - **Phê duyệt tự động (`Release Beta`)**: `scripts/record-release-approval.ts` gọi GitHub API `GET /repos/{repository}/actions/runs/{runId}/approvals` và chỉ chấp nhận review `state: approved` của Environment `npm-beta` **trong đúng run hiện tại**; bắt buộc `GITHUB_ACTIONS=true`. Bản ghi ghi thêm `approvalSource: 'github-environment'`, `environment: 'npm-beta'`, `workflowRunId`, `workflowRunUrl`, `approvalComment?`; `approvedBy` = login reviewer, `approvedAt` = thời điểm workflow ghi nhận. **Không thể forge bằng CLI local.** Tại mỗi retry vẫn luôn xác minh approval của run hiện tại trước khi tái sử dụng bản ghi trùng khớp.
   - **Phê duyệt tĩnh/thủ công**: bản ghi `approved: true` do maintainer ghi vẫn được cổng chấp nhận cho luồng tag push/stable không dùng Environment automation.
6. **Tag/HEAD**: trên `publish.yml`, direct publisher và bước xác minh sau push của `Release Beta`, tag ref phải khớp `refs/tags/v<version>` và commit tag phải bằng `HEAD`. `--policy-only`, offline dry-run và `publish-beta.ts --dry-run` **không** mở cổng publish thật.

### Nguyên nhân `0.0.1-beta.4` không lên npm & trạng thái hiện tại

Run `Publish Beta to npm` trên tag `v0.0.1-beta.4` (ID `53112671348`, `2027-01-01T08:23:45Z`) đã vượt install/validate/typecheck/tests/pack/dry-run nhưng **fail ở bước "Verify release readiness"**; publish và post-publish bị skip. Tag `v0.0.1-beta.3` (run `52947502937`) cũng fail; `workflow_dispatch` dry-run `53112453638` thành công theo hành vi cũ. GitHub Release `v0.0.1-beta.1`..`beta.4` (beta.4 lúc `2027-01-01T08:23:44Z`, body do GitHub tự sinh) được tạo bên ngoài workflow/trước khi publish hoàn tất — **đây là artifact gây hiểu nhầm**: Release tồn tại nhưng npm beta.4 không tồn tại. Chúng ta không xóa/sửa tag hay Release và không truy hồi phê duyệt cho beta.4.

Lý do cổng fail: `npm-scope-claim` chưa tick, `trademark-review` chưa tick, evidence `publish.yml ...` = `NOT RUN`, `npm-beta-environment` = `UNVERIFIED`, `approved: false`, `approvedBy: null`, `approvedAt: null`. `checklistSha256` trong `release-approval.json` tại `c480660` **đã khớp** băm guide (`6d634302b0608702f7ddbca380d2f682b66922097a1fd3fd5f8f8c81bfd28cc5`); lỗi không phải băm lệch mà là thiếu điều kiện hành chính/bằng chứng/phê duyệt. Sau khi tài liệu này được cập nhật, `npm-scope-claim` đã `[x]` theo bằng chứng registry; `trademark-review` vẫn `[ ]`; 2 evidence baseline vẫn chưa `PASS`; bản ghi phê duyệt vẫn `approved: false`.

## 6. Các mục bằng chứng trước publish (cổng readiness theo tier)

5 row đầu là **baseline** (bắt buộc `PASS` ở `beta` và `stable`); 3 row cuối là **stable-only** (tùy chọn/trung thực ở `beta`, bắt buộc `PASS` ở `stable`). Trạng thái dưới đây phản ánh đúng bằng chứng hiện có; mục chưa chạy không được đánh dấu `PASS`.

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| `example-vite-hmr-bun150` | **PASS** | `docs/research/gate-e/raw/us1-example-hmr.json` |
| `pack-dryrun-consumer` | **PASS** | `docs/research/gate-e/raw/us3-packaging.json` (lịch sử `private: true`); quy trình beta hiện tại dùng `scripts/verify-pack-dryrun.ts --out /tmp/velora-pack.json` |
| `beta-publish-config` | **PASS** | `scripts/verify-publish-config.ts` + `packages/cli/tests/publish-config.test.ts` + `packages/cli/tests/publish-beta.test.ts` |
| `publish.yml` trên GitHub Actions (`ubuntu-latest`) | **PASS** | `Release Beta` dry-run job trên `ubuntu-latest` run [`53125890018`](https://github.com/OneTwoTen/doct-velora/actions/runs/53125890018) (2027-01-01) **success**: prepare/bump beta.5 preview, `verify-publish-config`, lint, typecheck, full tests, build, Bun pack, offline publish dry-run đều pass. Job `release` (publish thật) và `publish.yml` tag-push chưa được kích hoạt vì chưa publish thật; các run lịch sử `53112671348`, `52947502937` fail ở readiness gate, `53112453638` chỉ là dry-run cũ |
| Cấu hình protection của Environment `npm-beta` và `NPM_TOKEN` | **PASS** | Đã cấu hình và xác minh qua GitHub API ngày `2027-01-01`: `required_reviewers` = `OneTwoTen` (`prevent_self_review: false`), deployment branch policy chỉ `main`, Environment secret `NPM_TOKEN` hiện diện (chỉ kiểm tra tên, không đọc giá trị). Quyền publish của token sẽ được chứng minh ở lần publish thật; nếu sai, publish fail-closed. |
| `external-managed-proxy-sse` | `NOT RUN` | Cần kiểm chứng trên Cloudflare / ALB / nginx cũ |
| `orchestrator-oom-soak` | `NOT RUN` | Cần staging cluster `k8s` / `systemd` |
| `gate-c-live-ablation` | `NOT RUN` / `INCONCLUSIVE` | Cần `VELORA_ABLATION_API_KEY` + `VELORA_ABLATION_MODEL_ID` |

## 6.1 Bằng chứng sau publish (không thuộc cổng pre-publish; chỉ audit sau phát hành)

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| Publish thực tế lên npm | **PASS (0.0.1-beta.5)** | `0.0.1-beta.5` đã publish cho cả 4 package lúc `2027-01-01T12:20Z` (run [`53137373641`](https://github.com/OneTwoTen/doct-velora/actions/runs/53137373641)); `dist-tags.beta = 0.0.1-beta.5`, `latest` vẫn `0.0.1-beta.2`; GitHub Pre-release beta.5 đã tạo. `0.0.1-beta.3`, `0.0.1-beta.4` vẫn chưa lên npm. Bảng này là audit post-publish, không góp vào `checklistSha256` hay pass/fail của cổng pre-publish; chi tiết tại [post-publish-verification.md](./post-publish-verification.md). |

**Sự cố publish beta.5 & bản vá retry (`2027-01-01`)**: run `53137373641` đã publish thành công cả 4 package `0.0.1-beta.5` (và tạo tag/commit release `e8b584a`), nhưng bước publish fail ở dist-tag guard vì packument npm trả `dist-tags.beta` cũ (`0.0.1-beta.2`) ngay sau publish; `latest` không bị đổi. Run phục hồi mới (`53138538582`) dừng ở `verify-publish-config` vì offline dry-run của Bun in `skipped ... already on the registry` cho package đã publish, trong khi validator cũ đòi đủ `+ ... (dry-run)` và `Tag: beta` lines. Đã xử lý: (a) `checkDryRunOutput` chấp nhận skip `already on the registry` đúng version/order khi resume (vẫn từ chối private/wrong-version/out-of-order); (b) guard và post-publish verification poll `dist-tags.beta` bounded; (c) tests bổ sung retry propagation, resume mixed skip/publish và trạng thái "bump bản kế tiếp với approval bản cũ" (full gate vẫn fail-closed cho tới khi approval mới được ghi). GitHub Pre-release beta.5 được tạo bằng `scripts/create-github-release.ts` sau khi `verify-post-publish.ts` pass trên artifact thật (tarball/integrity/CLI smoke). Run `53137373641` và `53138538582` vẫn là failed run lịch sử; không xóa/sửa. Bản vá retry áp dụng cho beta.6+.

## 7. Thiết lập một lần của chủ repo (bắt buộc trước phát hành thật)

Các bước này **không thể tự động xác minh hoặc giả mạo từ repo**; làm xong mới được cập nhật evidence row tương ứng lên `PASS` (kèm ngày/người xác minh hoặc URL run). Sau khi sửa checklist/evidence, **không cần tự sửa `docs/guide/release-approval.json`**: job `release` tự sinh lại bản ghi phê duyệt gắn với `checklistSha256` mới sau khi Environment `npm-beta` phê duyệt (bản ghi cũ chỉ được tái sử dụng nếu hash/version/tag khớp và approval của run hiện tại được xác minh):

1. **GitHub → Settings → Environments → `npm-beta`** — **đã cấu hình ngày `2027-01-01` và xác minh qua GitHub API**: `required_reviewers` gồm `OneTwoTen` (`prevent_self_review: false`), deployment branch policy chỉ cho `main`, Environment secret `NPM_TOKEN` hiện diện. Nếu muốn bật `prevent_self_review` hoặc thêm reviewer khác, cần ít nhất một reviewer thứ hai trước khi bật. Token nên là npm granular/automation token có quyền read+write publish cho `@doct-velora/*`, không commit, xoay vòng nếu lộ.
2. **npm**: chủ repo xác nhận 2FA trên tài khoản/scope và phạm vi token; tùy chọn dọn `latest` (hiện `0.0.1-beta.2`) theo chính sách riêng — automation không đụng vào `latest`.
3. **Trademark / typosquat (ADR-10 Revisit Trigger)** — **đã rà soát kỹ thuật ngày `2027-01-01`** (kết quả ghi ở mục 1); xác nhận cuối cùng của chủ repo là thao tác Approve Environment `npm-beta` ở lần phát hành đầu tiên.
4. **Remote CI dry-run** — **đã chạy ngày `2027-01-01`**: `Release Beta` với `dry_run=true` trên `main` (run [`53125890018`](https://github.com/OneTwoTen/doct-velora/actions/runs/53125890018), `ubuntu-latest`) **success** toàn bộ các bước prepare/bump preview, validate, lint, typecheck, test, build, Bun pack và offline publish dry-run; evidence row `publish.yml` trên GitHub Actions đã cập nhật `PASS` kèm run URL. Các beta sau chỉ cần Run workflow + approve.
5. **Branch protection**: kiểm tra ngày `2027-01-01` cho thấy `main` **chưa được bảo vệ** (`Branch not protected`), nên `GITHUB_TOKEN` push commit/tag được phép. Nếu sau này bật branch protection, phải cho phép workflow/`GITHUB_TOKEN` (hoặc GitHub App/PAT được duyệt) push commit/tag; nếu không, `commit-release.ts` sẽ fail closed ở bước push.

## 8. Phát hành beta.5 (đã phát hành) & các beta kế tiếp

`0.0.1-beta.5` đã được phát hành ngày `2027-01-01` (4 package trên npm + tag `v0.0.1-beta.5` + GitHub Pre-release). Với beta.6 trở đi, chỉ cần lặp lại bước 1–4; workflow tự dẫn xuất số beta kế tiếp:

1. GitHub → **Actions → Release Beta → Run workflow** (branch `main`, `dry_run = false`).
2. Job `release` đợi phê duyệt tại Environment `npm-beta` → reviewer bấm **Approve**.
3. Workflow dẫn xuất `0.0.1-beta.6` (ví dụ), bump/sync manifest + `bun.lock` + `CHANGELOG.md`, chạy `lint`/`typecheck`/`test`/`build`/pack dry-run/offline publish dry-run, ghi nhận approval thật từ GitHub API, vượt cổng readiness full, commit `chore(release): 0.0.1-beta.6`, tạo lightweight tag `v0.0.1-beta.6`, push commit + tag, xác minh readiness theo tag, publish 4 package theo thứ tự `core → renderer-react → transport-elysia → cli` với dist-tag `beta`, kiểm chứng npm/tarball/CLI, rồi tạo GitHub **Pre-release** với generate-notes.
4. Nếu một bước lỗi **sau khi push tag**: Actions → failed run → **Re-run failed jobs**; plan resume cùng version (`GITHUB_RUN_ATTEMPT > 1`), package đã publish được skip, **không dời/xóa tag**. Một Run workflow mới cũng resume cùng version nếu mới publish một phần 4 package hoặc GitHub Release của tag chưa tồn tại; trạng thái GitHub Release được đọc cho beta **bất kể approval record hiện tại**, nên partial publish hoặc thiếu Release vẫn resume (không bump) kể cả khi approval record chưa hợp lệ — approval thật của run sẽ được ghi/kiểm tra ở bước readiness. Nếu tất cả 4 package đã published, GitHub Release còn thiếu nhưng tag không trỏ vào `HEAD`, planner **fail-closed** thay vì tự bump sang beta kế tiếp. Chỉ khi cả 4 package đã published và Pre-release đã tồn tại thì lần chạy mới mới sang beta kế tiếp. Nếu lỗi **trước khi push commit/tag**: lần chạy mới tính lại version kế tiếp (không có thay đổi nào được đẩy lên repo).

Dry-run (`dry_run=true`) không bao giờ commit/tag/publish/tạo Release. Stable release **chưa được tự động hóa**: yêu cầu bản ghi phê duyệt tĩnh/thủ công của maintainer và **cả 8 evidence row** ở mục 6 `PASS`.

## 9. Chính sách dependency, license & trạng thái còn mở

- Chỉ cho phép dependency **MIT-compatible** (MIT, Apache-2.0, BSD, ISC) theo Constitution Additional Constraints; SBOM tại `docs/research/gate-b/sbom.json`. Không thêm LLM SDK/runtime bắt buộc vào ứng dụng người dùng (Constitution Principle III). 100% Bun toolchain (ADR-13 / ADR-14).
- Cập nhật `CHANGELOG.md` trước mỗi tag phát hành (`0.0.1-beta.5`, ...).
- **Còn mở / chặn**: `0.0.1-beta.4` vẫn chưa lên npm (tag + GitHub Release tồn tại, không truy hồi); chủ repo xác nhận 2FA/phạm vi token npm; `latest` lịch sử trỏ `beta.2`; branch protection hiện không bật nhưng nếu bật phải cho phép workflow push; stable automation chưa triển khai; Bun `1.5.0` không có provenance/OIDC; tag push từ `GITHUB_TOKEN` không kích hoạt `publish.yml` (đã xử lý bằng publish trong cùng run); hai failed run lịch sử của beta.5 (`53137373641`, `53138538582`) được giữ nguyên. Bản vá retry dist-tag + skip-existing cho resume đã được áp dụng sau beta.5.

## 10. Hoàn thiện 4 trụ cột cho hạng mục "Bật publish beta" (ADR-11 / Constitution VIII)

| Trụ cột | Trạng thái & bằng chứng |
| --- | --- |
| **Tài liệu (Documentation)** | Checklist này (mục 1–2 gating, mục 3 cổng kỹ thuật, mục 4 kiến trúc, mục 5 publisher/readiness, mục 6/6.1 evidence, mục 7 setup, mục 8 runbook), `docs/guide/post-publish-verification.md`, `docs/guide/release-approval.json`, `CHANGELOG.md`, workflows `release-beta.yml`/`publish.yml`, các script `release-version.ts`, `prepare-release.ts`, `record-release-approval.ts`, `verify-release-readiness.ts`, `commit-release.ts`, `publish-beta.ts`, `verify-post-publish.ts`, `create-github-release.ts`. |
| **Test (Testing)** | `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`, `scripts/verify-pack-dryrun.ts`, `scripts/verify-release-readiness.ts --policy-only`, `bun publish --offline --dry-run`; bộ test đơn vị/tích hợp của các script phát hành trong `packages/cli/tests/`. Số liệu thực tế của đợt kiểm chứng gần nhất ghi trong báo cáo bàn giao, không suy diễn ở đây. |
| **Benchmark (Benchmarks)** | `N/A` — phát hành/CI, không có hot-path hay yêu cầu đo hiệu năng; các lệnh dry-run/pack/HTTP là kiểm tra chức năng, không phải benchmark (Principle IV). |
| **Đánh giá (Evaluation)** | **Pass (enablement + beta.5 published)**: giữ 100% Bun (ADR-13/14) với `NPM_CONFIG_TOKEN` thay OIDC vì Bun `1.5.0` không hỗ trợ provenance/OIDC; publish trong cùng `Release Beta` run để né giới hạn `GITHUB_TOKEN` không kích hoạt workflow khác, đồng thời giữ `publish.yml` cho tag push tay và chung concurrency `npm-release`; phê duyệt tự động gắn chặt vào review thật của Environment `npm-beta` trong run hiện tại + băm checklist + version/tag; cổng readiness fail-closed theo tier; dry-run `--policy-only` chỉ xem trước; resume theo exact 200/404 + tag immutability; dist-tag snapshot giữ `latest` nguyên vẹn; bài học beta.5 (packument propagation + skip-existing dry-run) đã được vá bằng retry bounded + validator chấp nhận skip đúng version. Rủi ro còn lại liệt kê ở mục 9. Không tuyên bố tối ưu hiệu năng (Principle IV). |
