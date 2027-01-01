# Build performance & boundary scan optimization — Windows x64 / Bun 1.5.0

**Ngày đo**: `2027-01-01`
**Phạm vi**: Đo lại hiệu năng build Velora trên Windows x64 với Bun `1.5.0` (pinned), triển khai tối ưu scan
(`specs/011-build-scan-performance`) và đo trước/sau (before/after) trên cùng máy.
**Kết luận**: **Pass** cho US1/US2/US3; không thay đổi quyết định ADR-02 (vẫn dùng Vite `8.4.6` làm bundler mặc định).
**Feature completeness (ADR-11)**: `Documentation + Tests + Benchmarks + Evaluation` đầy đủ cho cả 3 user story.

## 1. Môi trường & cách chạy

| Thành phần | Giá trị |
| --- | --- |
| OS | Windows 11 Pro `10.0.26200` (win32 x64) |
| CPU / RAM | AMD Ryzen 7 5700U, 16 logical CPUs, 15,915,732,992 B RAM |
| Bun đo | `1.5.0` (`9749a871ac9f4fec0bc51eea60116890314e5e37`) — standalone tải từ GitHub release `bun-v1.5.0` |
| Vite / plugin-react | `8.4.6` / `6.4.0` |
| React / TypeScript | `19.3.1` / `7.1.2` |
| Fixture | `examples/gate-b-fixture` (entry `app/client/entry.tsx`) |
| Baseline commit | `c480660` (trước thay đổi `packages/core/src/boundary-guard.ts`) |

Lệnh Bun dùng trong toàn bộ lần đo (PowerShell):

```powershell
$bun150 = "C:\Users\caodo\AppData\Local\Temp\opencode\velora-build-perf\bun-v1.5.0\bun-windows-x64\bun.exe"
$repo   = "<repo-root>"
$tmp    = "C:\Users\caodo\AppData\Local\Temp\opencode\velora-build-perf"
& $bun150 run "$repo\docs\research\build-perf-windows-x64\scripts\bench-main.ts" $repo $tmp $bun150
& $bun150 run "$repo\docs\research\build-perf-windows-x64\scripts\bench-extras.ts" $repo $tmp $bun150
& $bun150 run "$repo\docs\research\build-perf-windows-x64\scripts\bench-starter.ts" $repo $tmp $bun150
& $bun150 run "$repo\docs\research\build-perf-windows-x64\scripts\bench-scan.ts" $repo $tmp
```

- Build benchmark: mỗi mẫu là **process mới** (`warmup 3 + 15 runs` cho main, `3 + 12` cho extras/starter); thứ tự đảo chiều mỗi vòng. `p95/p99` với `n=15` trùng `max` theo nearest-rank.
- Scan benchmark: **cold** = process mới cho mỗi mẫu, JIT được warm trên root tạm khác (cache của target vẫn rỗng); **warm** = scan lặp lại trong cùng process để dùng parse cache.
- Raw JSON:
  - `raw/before-main.json`, `raw/after-main.json`
  - `raw/before-extras.json`, `raw/after-extras.json`
  - `raw/before-starter.json`, `raw/after-starter.json`
  - `raw/before-scan.json`, `raw/after-scan.json`
- Script tái lập: `scripts/bench-main.ts`, `scripts/bench-extras.ts`, `scripts/bench-starter.ts`, `scripts/bench-scan.ts`, `scripts/scan-cold-child.ts`, `scripts/bench-scan-baseline.ts`, các child `bun-build-*.ts`.

> Lưu ý: Lần chạy before/after cách nhau vài phút trên cùng máy; một số biến thể không bị code ảnh hưởng (Vite pure, `Bun.build`) vẫn dao động ~5–10%. Vì vậy báo cáo ưu tiên **paired delta trong cùng phiên** (guard overhead = Vite default − Vite pure; CLI overhead = CLI build − Vite default) bên cạnh p50 tuyệt đối.

## 2. Kết quả build chính (fixture Gate B, 15 runs)

| Biến thể | Before p50 / p95 | After p50 / p95 | Bytes / gzip / manifest |
| --- | ---: | ---: | --- |
| Vite `8.4.6` default (có boundary guard) | `520.1` / `660.9 ms` | `428.6` / `485.5 ms` | `218,330 B` / `67,895 B` / có |
| Vite `8.4.6` pure (không guard hooks) | `402.2` / `537.1 ms` | `362.4` / `388.7 ms` | `218,330 B` / `67,895 B` / có |
| **Guard overhead** (default − pure) | **`117.9 ms`** | **`66.2 ms`** | — (`-43.9%`) |
| `doct-velora build --json` (wall) | `711.9` / `1013.5 ms` | `517.6` / `561.7 ms` | `218,330 B` / `67,895 B` / có |
| ↳ CLI nội bộ (`summary.durationMs`) | `645.5 ms` | `457.4 ms` | — |
| **CLI wall overhead** (CLI − Vite default) | **`191.8 ms`** | **`89.0 ms`** | — (`-53.6%`) |
| **CLI inner overhead** (inner − Vite default) | **`125.4 ms`** | **`28.8 ms`** | — (`-77.0%`) |
| `Bun.build` control (`target:bun`, `minify:false`) | `74.9` / `93.5 ms` | `67.6` / `80.4 ms` | `613,975 B` / `115,762 B` / không |

- Stdev sau khi sửa giảm rõ ở CLI build: before `114.5 ms` (max `1013.5`) → after `29.5 ms` (max `561.7`); Vite default stdev `70.3 → 34.5 ms`. Một phần do biến động host thấp hơn trong phiên after, nên không quy toàn bộ delta tuyệt đối cho code; phần paired overhead là bằng chứng chính.
- First-run (lần chạy measured đầu tiên): CLI build `1013.5 → 526.7 ms`; Vite default `520.1 → 456.2 ms`.
- Tất cả biến thể: exit `0` ở mọi lần chạy; `cliBuild` trả đúng 1 dòng JSON stdout `schemaVersion:1`, `status:"pass"`, `checksRun:3`, `checksPassed:3`; log Vite chỉ ở stderr; artifact bytes giữ nguyên tuyệt đối.

## 3. Kết quả scan phase (fixture & scaling)

### 3.1 Fixture (`examples/gate-b-fixture`)

| Pha | Before p50 / p95 | After cold p50 / p95 | After warm p50 / p95 |
| --- | ---: | ---: | ---: |
| Source scan | `19.55` / `22.77 ms` (`33` files) | `12.07` / `13.29 ms` (**`12` files**) | `2.21` / `3.08 ms` |
| Combined (source + artifact) | `18.84` / `26.15 ms` | `14.08` / `15.20 ms` | `3.75` / `4.52 ms` |
| Artifact-only (`~218 KB` JS; manifest `.json` không thuộc `collectArtifacts`) | `3.25` / `10.46 ms` | — | `2.31` / `5.07 ms` |

- Directory pruning giảm số file scan từ `33 → 12` (`app/shared/server + vite.config.ts`), loại top-level `tests/`, `bench/`, `scripts/`, `spikes/` và các thư mục build/tool.
- Warm repeat scan dùng parse cache còn `~2.2 ms` (source) và `~3.8 ms` (combined), tức `-88.7%` / `-80.1%` so với before.
- Artifact scan gần như không đổi (không nằm trong phạm vi tối ưu).

### 3.2 Kiểm tra CLI `check --json` trên fixture (12 runs)

| Metric | Before p50 | After p50 |
| --- | ---: | ---: |
| Wall | `114.6 ms` | `96.0 ms` |
| Inner (`summary.durationMs`) | `51.6 ms` | `35.0 ms` (`-32.2%`) |

### 3.3 Synthetic source scaling (cold vs warm vs regex baseline)

Cây tổng hợp gồm `N` route file `app/routes/*.ts` + shared helpers + server services; before đo in-process lặp lại (mỗi lần reparse vì chưa có cache), after đo cold bằng process mới và warm trong cùng process với cache.

| Route files | Files scan | Before AST p50 (`µs/file`) | After cold AST p50 (`µs/file`) | After warm AST p50 (`µs/file`) | Regex baseline p50 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 13 | `5.91 ms` (`454.7`) | `11.23 ms` (`863.6`) | `3.42 ms` (`262.9`) | `0.83 ms` |
| 50 | 65 | `22.07 ms` (`339.6`) | `35.63 ms` (`548.1`) | `13.19 ms` (`203.0`) | `4.20 ms` |
| 100 | 130 | `50.99 ms` (`392.3`) | `52.27 ms` (`402.1`) | `20.76 ms` (`159.7`) | `7.75 ms` |
| 250 | 325 | `97.73 ms` (`300.7`) | `117.21 ms` (`360.6`) | `51.13 ms` (`157.3`) | `17.93 ms` |
| 500 | 650 | `230.53 ms` (`354.7`) | `212.05 ms` (`326.2`) | `101.59 ms` (`156.3`) | `35.69 ms` |

- Cold AST vẫn tuyến tính ~`0.33–0.40 ms/file` ở cây lớn (chi phí parse TypeScript token scanner + resolve/DFS); warm giảm còn ~`0.16 ms/file` nhờ cache parse, nhưng walk/stat/resolve vẫn còn.
- Regex baseline nhanh hơn AST nhiều lần nhưng không phân tích import xuyên tầng/alias/type-only nên không thay thế được boundary guard fail-closed.
- Cold `n=10` có fixed overhead cao hơn do process mới/JIT dù đã warm trên root khác; xu hướng ổn định từ `n≥50`.

### 3.4 Synthetic artifact scaling

| Kích thước | Before p50 | After p50 | After ms/MB |
| ---: | ---: | ---: | ---: |
| 0.25 MB (`262,184 B`) | `0.61 ms` | `0.64 ms` | `2.57` |
| 1 MB (`1,048,580 B`) | `1.33 ms` | `1.30 ms` | `1.30` |
| 4 MB (`4,194,320 B`) | `5.60 ms` | `4.15 ms` | `1.04` |

Artifact scan tiếp tục rẻ (~`1–1.3 ms/MB` với bundle lớn); không có thay đổi code cho nhánh này.

## 4. Kết quả trên app kiểu starter (`doct-velora init`, không guard hooks)

Starter có `12` source file (`app/shared/server + vite.config.ts`), không có top-level `tests/` nên pruning không giảm số file; cache không được tái sử dụng vì mỗi lần build là process mới. Kết quả before/after chủ yếu phản ánh dao động host:

| Biến thể | Before p50 / p95 | After p50 / p95 | Inner p50 before → after |
| --- | ---: | ---: | ---: |
| Vite direct build | `355.8` / `385.9 ms` | `372.0` / `396.9 ms` | — |
| `doct-velora build --json` | `445.6` / `628.9 ms` | `471.2` / `611.9 ms` | `385.4 → 411.7 ms` |
| `doct-velora check --json` | `102.0` / `133.3 ms` | `104.0` / `144.0 ms` | `34.4 → 37.3 ms` |

- Exit `0` 12/12 lần cho CLI build và check; artifact `218,330 B`, manifest hiện diện.
- Không có cải thiện đo được trên starter chỉ có 12 file; kỳ vọng tối ưu chủ yếu ở dự án có `tests/scripts` hoặc scan lặp trong cùng process (`check`/`build` post-scan, Vite guard pre/post).

## 5. Thay đổi đã triển khai (`specs/011-build-scan-performance`)

Chỉ sửa production file `packages/core/src/boundary-guard.ts`:

1. **US1 — Directory pruning**: `walkSourceFiles()` bỏ qua ở mọi cấp các thư mục
   `node_modules`, `dist`, `.git`, `.vite`, `coverage`, `.turbo`, `.next`, `.nuxt`, `.cache`, `.output`, `build`;
   bỏ qua top-level `tests`, `test`, `bench`, `scripts`, `spikes`. Explicit `options.files` giữ nguyên semantics.
2. **US2 — Lazy transitive parse**: DFS bắc cầu trong `scanBoundary()` parse on-demand file source trong root
   nếu chưa có trong parsed map (trừ segment thuộc `ALWAYS_SKIP_DIR_NAMES`), nên `app/ → tests/helper → server/`
   vẫn bị phát hiện fail-closed. `filesScanned` bao gồm cả file được parse lazy.
3. **US3 — Bounded parse cache**: cache module-level tối đa `4096` entry (FIFO evict), key gồm path + signature
   của các field config ảnh hưởng parse (`serverOnlyEnvPrefixes`, `secretEnvNames`, `secretValues`, `forbidInClient`),
   validate bằng `mtimeMs` + `size` trước khi tái sử dụng.

## 6. Tests, typecheck & chất lượng

Chạy bằng Bun `1.5.0`:

| Lệnh | Kết quả |
| --- | --- |
| `bun test packages/core/tests/boundary.test.ts packages/cli/tests/cli-contract.test.ts packages/cli/tests/packaging.test.ts examples/gate-b-fixture/tests/packaging-build.test.ts packages/core/tests/config.test.ts packages/core/tests/policy.test.ts` | **38 pass / 0 fail**, 225 expect, exit `0` |
| `bun test examples/gate-b-fixture/tests/boundary.test.ts examples/gate-b-fixture/tests/packaging-build.test.ts` | **7 pass / 0 fail**, 49 expect, exit `0` |
| `bun run typecheck` | **exit `0`**, 9 tsconfig, không lỗi |
| `bun run test` (full suite) | **188 pass / 11 fail** (199 tests, 27 files), exit `1` — toàn bộ fail là giới hạn môi trường Windows/pre-existing, xem dưới |

Test mới trong `packages/core/tests/boundary.test.ts`:
- `default discovery skips non-application top-level dirs and build/tool dirs at any depth` — fixture tổng hợp có leak trong `tests/app/...` và mọi thư mục skip; assert `filesScanned = 4`, 0 diagnostic.
- `transitive violation through a skipped top-level directory is still detected fail-closed` — `app → tests/helpers/bridge → server/secret` bị bắt với `importChain` đúng.
- `parse cache invalidates on file change and scan-relevant config change` — đổi `secretValues` trong config phát hiện secret; rewrite file (size/mtime đổi) từ violation → clean → violation đều cập nhật đúng.

11 fail của full suite trên Windows (không liên quan thay đổi scan; không skip/disable test):
- 3 test `publish-beta`/`publish-config` dùng fake `bun.cmd`/`bun.exe` → `EFTYPE`/`ENOENT` khi spawn trên Windows; workflow test so khớp chuỗi CRLF/LF.
- `check-build-secrets.test.ts` tạo symlink → `EPERM` (Windows không bật Developer Mode/quyền symlink).
- `boundary`? không; `registry.test.ts` so sánh path `app/routes/...` bị `\` trên Windows.
- Nhóm `init`/packed CLI/bunx và CLI JSON contract broken route cũng fail do path separator/executable giả lập trên Windows (chi tiết raw log tại `C:\Users\caodo\AppData\Local\Temp\opencode\velora-build-perf\full-test.log`).

`git status --short` sau khi dọn fixture test: chỉ có thay đổi dự kiến (`packages/core/src/boundary-guard.ts`, `packages/core/tests/boundary.test.ts`, `docs/guide/architecture.md`, `docs/adr/ADR-02.md`, `docs/research/build-perf-windows-x64/`, `specs/011-build-scan-performance/`).

## 7. Per-feature completeness (ADR-11 / Constitution Principle VIII)

| Feature | Documentation | Tests | Benchmarks | Evaluation |
| --- | --- | --- | --- | --- |
| US1 Directory pruning | `specs/011-*/spec.md`, `plan.md`, `docs/guide/architecture.md`, report này | `boundary.test.ts` 3 tests mới + 38/38 focused pass | Fixture source scan `19.55 ms / 33 files → 12.07 ms cold / 12 files`; warm `2.21 ms`; raw `before/after-scan.json` | **Pass** — `filesScanned 33 → 12`; không giảm coverage boundary vì lazy DFS |
| US2 Lazy transitive parse | spec + guide + report | `boundary.test.ts` skipped-dir transitive case; focused `38 pass`; gate-b fixture `7 pass` | Synthetic scaling cold/warm (`raw/after-scan.json`) | **Pass** — violation `app → tests → server` vẫn bị bắt fail-closed |
| US3 Parse cache | spec + guide + report | invalidation test (config + file rewrite); focused pass | Warm combo scan `18.84 → 3.75 ms` (`-80.1%`); CLI `check` inner `51.6 → 35.0 ms`; raw `before/after-*.json` | **Pass** — cache bounded 4096, invalidates đúng mtime/size/config |

## 8. Đánh giá & khuyến nghị tiếp theo

- **Kết luận**: **Pass** trong phạm vi sửa boundary scan. Guard overhead trên fixture giảm từ `117.9` → `66.2 ms` p50; CLI build wall p50 `711.9 → 517.6 ms`; scan warm lặp lại nhanh hơn ~4–5×; không thay đổi kết quả chấp nhận artifact (`218,330 B`, manifest).
- **Không đổi ADR-02**: `Bun.build` `minify:true` vẫn nhanh hơn Vite nhưng thiếu `.vite/manifest.json` và tích hợp Environment API/SSR; Vite `8.4.6` tiếp tục là mặc định. Bổ sung ghi chú benchmark vào ADR-02.
- **Bottleneck còn lại**:
  1. Cold AST parse vẫn ~`0.33–0.40 ms/file` (`~200 ms` ở 650 file) và warm vẫn ~`0.16 ms/file` do walk/stat/resolve lặp cho từng import edge; có thể cache thêm kết quả `resolveImport`/`existsSync` nếu cần dự án rất lớn.
  2. Guard trong `vite.config.ts` và CLI build vẫn scan source độc lập ở 2 process; pruning giảm mỗi lần nhưng không loại bỏ triệt để lặp process.
  3. Chưa đo peak RSS khi build (`NOT RUN`); chưa đo lại trên Linux/macOS với cùng scripts (`NOT RUN`).
- **Đề xuất**: chạy lại `bench-main.ts`/`bench-scan.ts` trên CI Linux pinned Bun `1.5.0` để theo dõi regression; cân nhắc đo memory profile nếu thêm cache resolve; giữ lazy parse fail-closed trong mọi tối ưu tiếp theo.
