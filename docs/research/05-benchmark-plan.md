# Velora — Reproducible Runtime & AI-DX Benchmark Plan

> **`STATUS: NOT RUN` (Hypotheses & measurement design only — no fabricated numbers)**
>
> Tài liệu này **chỉ** định nghĩa giả thuyết, thiết kế đo lường, ngân sách mục tiêu và quy trình tái lập. **Không có số liệu thực tế nào được ghi nhận.** Mọi bảng bên dưới đều mang nhãn **`STATUS: NOT RUN`**. Khi chạy thật, ghi rõ: exact versions, hardware/OS, kernel, commands, raw output, lockfile hash và path artifact; tách biệt **Fact** (đo được) khỏi **Hypothesis** (giả thuyết).
>
> Ngôn ngữ: Tiếng Việt + thuật ngữ kỹ thuật tiếng Anh. Ranh giới MVP theo `04-mvp-spec.md` và `AGENTS.md`.

---

## 0. Quy trình chung để tái lập (Reproducibility Protocol)

| Hạng mục | Quy định | Status |
|---|---|---|
| Pin versions | `bun 1.4.5`, `elysia 1.4.34`, `@elysiajs/eden 1.4.9`, `react 19.3.1`, `react-dom 19.3.1`, `vite 8.4.6`, `specify 1.4.2`; lock exact version + integrity hash; KHÔNG dùng `^` / `latest` | `STATUS: NOT RUN` |
| Môi trường | Ghi CPU model/cores, RAM, OS + kernel, network (loopback vs LAN), browser build, **Node `v22.23.1` cho Vite 8 (ADR-02)**, CPU frequency/thermal note | `STATUS: NOT RUN` |
| Warm-up | >= 1 warm-up run (JIT, Bun compiler cache, OS page cache, browser profile) trước khi đo; không gộp warm-up vào kết quả | `STATUS: NOT RUN` |
| Số lần chạy | **>= 5 runs** độc lập cho mỗi cell; báo cáo raw p50 / p95 / p99 + variance (stddev, min, max, CV%) | `STATUS: NOT RUN` |
| Isolation | Mỗi scenario chạy riêng process; dọn cache giữa baseline và Velora; không chạy song song load generator trên cùng core | `STATUS: NOT RUN` |
| Raw output | Lưu JSON/CSV thô + lệnh + stdout/stderr vào `docs/research/artifacts/<date>/<scenario>/`; không chỉ lưu trung bình | `STATUS: NOT RUN` |
| Tooling | `k6` (load/soak), `autocannon` hoặc `oha` (throughput/latency), Playwright (browser CWV), Bun profiler (`bun --cpu-prof` / `--heap-prof`), `velora verify --json` | `STATUS: NOT RUN` |
| Abort rule | Nếu p99 vượt budget > 2 lần liên tiếp → dừng mở rộng scenario, ghi evidence vào Gate A/D trước khi tối ưu | `STATUS: NOT RUN` |

---

## 1. Runtime Benchmark Suite

> **`STATUS: NOT RUN`** — Mọi cột "Baseline / Target / Hypothesis" là thiết kế đo lường, không phải kết quả.

| ID | Scenario | Baseline (đối chiếu) | Đối tượng đo | Tool | Metrics thô | Initial Performance Budget | Status |
|---|---|---|---|---|---|---|---|
| R1 | Plain JSON API | Bare Elysia 1.4.34 trên Bun 1.4.5, cùng handler | Velora + Elysia route registry | `oha` / `autocannon`, `k6` | req/s, p50/p95/p99 latency, variance (>=5 runs) | **<= 5% overhead** vs bare Elysia ở p50/p95/p99 | `STATUS: NOT RUN` |
| R2 | Auth + Validation API | Bare Elysia + cùng auth/policy + schema validator | Velora shared services hook | `k6` | req/s, p50/p95/p99, error rate, variance | **<= 5% overhead** vs baseline; 0 unauthorized leak | `STATUS: NOT RUN` |
| R3 | Small SSR | React 19.3.1 `renderToReadableStream` trực tiếp | Velora route loader + SSR orchestrator | `oha` + curl/HTTP stream | TTFB, total stream time, p50/p95/p99, variance | **<= 5% overhead** vs bare React SSR | `STATUS: NOT RUN` |
| R4 | Large SSR (nhiều sections / payload lớn) | React 19.3.1 trực tiếp, cùng data shape | Velora SSR stream + chunk scheduling | `oha`, `k6` | TTFB, time-to-last-byte, bytes/s, p95/p99, variance | **<= 5% overhead** so với baseline ở TTFB & total | `STATUS: NOT RUN` |
| R5 | SSR + I/O (loader gọi upstream/service giả lập) | Bare React + cùng async loader | Velora `loader` + `policy.assert` | `k6` | TTFB, p95/p99, variance, concurrency saturation | **<= 5% overhead**; không chặn event loop khi I/O pending | `STATUS: NOT RUN` |
| R6 | Browser CSR / SSR CWV (Lab) | Bare React 19 CSR shell & bare SSR page | Velora CSR Shell + opt-in hydration | Playwright (Lighthouse-style lab trace) | LCP, INP, CLS, TBT, FCP, JS bytes transferred, p75 lab | No-hydration routes: **0B framework JS**; lab p75 không regress > 5% vs baseline | `STATUS: NOT RUN` |
| R6b | CWV Field vs Lab | Không có baseline field trước khi deploy | Real User Monitoring (post-launch only) | Field RUM collector | p75 field LCP/INP/CLS, sample size, cohort | **Không suy luận field từ lab**; lab là budget phát triển, field chỉ đo sau khi có traffic thật | `STATUS: NOT RUN` |
| R7 | WS throughput + backpressure | Bare Elysia WS cùng payload | Velora `ws` channel: `backpressureLimit`, `getBufferedAmount()`, `drain()`, `ws.pause()` | `k6` WS / custom Bun client | msgs/s, p50/p95/p99 message latency, buffered bytes max, pause/resume count, drops | 0 drops dưới ngưỡng thiết kế; p99 nằm trong budget xác định ở Gate A/D | `STATUS: NOT RUN` |
| R8 | SSE cancellation | Bare Elysia SSE cùng event rate | Velora `sse` channel + `abort` cleanup | `k6` / custom client | time-to-cleanup sau abort, active subscriptions, leaked timers, p99 | Cleanup hoàn tất không để subscription/timer sót lại; không ảnh hưởng p99 client khác | `STATUS: NOT RUN` |
| R9 | Mixed Load: SSR + API + WS | Bare Elysia + React tách riêng (control) | Velora single-process mixed load | `k6` (scenarios đồng thời) | p50/p95/p99 **riêng cho WS frame dưới tải SSR**, CPU/heap, error rate, variance | WS p99 dưới tải SSR nằm trong ngưỡng chấp nhận; nếu vượt → trigger đánh giá tách process (Gate D) | `STATUS: NOT RUN` |
| R10 | Dev Tooling: cold start / HMR / build | `vite 8.4.6` trên Node `v22.23.1` (không `bun --bun vite`); control thêm `Bun.build` | Vite 8 Environment API (default) vs `Bun.build` | `time`, Bun profiler, Vite build timing hooks | cold start ms, HMR latency ms, full build ms, memory peak (>=5 runs, variance) | Theo H2: giữ Vite 8 nếu `Bun.build` không hơn **> 20%** hoặc thiếu Environment API; ghi raw để quyết định | `STATUS: NOT RUN` |

### 1.1 Methodology chi tiết

1. **Pin & record**: ghi `bun --version`, `bun pm ls` / lockfile hash, OS/kernel/CPU/RAM trước mỗi batch.
2. **Warm-up**: 1 full warm-up run cho mỗi scenario (bao gồm JIT, file cache, browser cold profile riêng được loại trừ khỏi measured runs).
3. **>= 5 measured runs**: mỗi run với cùng VUs/duration/seed; lưu raw p50/p95/p99 + stddev/min/max/CV%.
4. **Báo cáo**: bảng raw + biểu đồ phân phối (nếu có); **không** chỉ báo mean; **không** ghép warm-up vào số liệu.
5. **Ngân sách 5%**: áp dụng cho R1–R5 so với baseline tương ứng cùng hardware/cùng input. Nếu vượt → điều tra nguyên nhân (middleware, allocation, serialization) trước khi xem xét ngoại lệ có ADR.
6. **0B framework JS**: kiểm tra bằng network trace + HTML response: route `hydration: false` không tải React runtime/hydration chunk.
7. **CWV p75 field vs lab**: lab (Playwright) chỉ dùng để so sánh trong CI; p75 field phải lấy từ RUM thực tế với sample đủ lớn, không được suy từ lab.
8. **Mixed-load gate**: R9 là đầu vào bắt buộc cho quyết định single-process vs isolated processes ở Gate D.

---

## 2. AI Developer Benchmark Suite (Comparative + Ablation)

> **`STATUS: NOT RUN`** — Thiết kế thử nghiệm, chưa có agent/model runs, không có số liệu thành công/thất bại.

### 2.1 Thiết kế Ablation (4 arms)

| Arm | Cấu hình | Mục đích kiểm chứng | Status |
|---|---|---|---|
| A1 | **Velora full toolchain**: Spec Kit 1.4.2 + context manifest + `velora check/test/verify --json` + `VELORA_*` diagnostics | Tổng thể AI-DX | `STATUS: NOT RUN` |
| A2 | Velora **không context manifest** (vẫn có `--json` diagnostics) | Đo giá trị của context manifest | `STATUS: NOT RUN` |
| A3 | Velora **không structured JSON diagnostics** (chỉ human-readable log) | Đo giá trị của `schemaVersion: 1` + `VELORA_*` | `STATUS: NOT RUN` |
| A4 | **Baseline stack**: Elysia + React + Vite thiết lập thủ công, không Velora CLI contract | Đối chiếu thực tế | `STATUS: NOT RUN` |

### 2.2 Fixed Tasks (6 tác vụ cố định, cùng spec cho mọi arm)

| ID | Task | Acceptance tối thiểu | Status |
|---|---|---|---|
| P1 | CRUD JSON API + schema validation | T1/T2/T4 pass; Auth+Policy đúng | `STATUS: NOT RUN` |
| P2 | Sửa lỗi auth (policy bypass) | T4 pass; unauthorized bị từ chối; không regression | `STATUS: NOT RUN` |
| P3 | SSR + SEO route (`hydration: false`) | T6/T7 pass; 0B framework JS; metadata đúng | `STATUS: NOT RUN` |
| P4 | Hydration mismatch | T8 pass; console error = 0 | `STATUS: NOT RUN` |
| P5 | WS chat channel có auth + schema + backpressure | T9/T10 pass | `STATUS: NOT RUN` |
| P6 | Boundary violation (`app/` import `server/`) | `VELORA_BOUNDARY_VIOLATION` → sửa đúng → T2 pass | `STATUS: NOT RUN` |

### 2.3 Kiểm soát experiment

| Biến | Cố định / Quy định | Status |
|---|---|---|
| Model | Pin 1 model ID + exact snapshot/date; không đổi giữa 4 arms | `STATUS: NOT RUN` |
| Prompt | Cùng system prompt, cùng task prompt, cùng Spec Kit workflow, không hint thêm cho arm nào | `STATUS: NOT RUN` |
| Budget | Cùng token budget, cùng max tool calls, cùng thời gian timeout, cùng số retry | `STATUS: NOT RUN` |
| Repo state | Cùng base commit, cùng fixture, fresh worktree cho mỗi (arm × task), >= 3 seeds/lần lặp để tính variance | `STATUS: NOT RUN` |
| Independent acceptance suite | Chạy **ngoài** agent: `velora check/test/verify --json` + acceptance tests T1–T12 + diff inspector; agent không được sửa suite này | `STATUS: NOT RUN` |
| Blinding | Bộ acceptance và scoring cố định trước khi chạy; không tune prompt sau khi thấy kết quả | `STATUS: NOT RUN` |

### 2.4 Metrics (raw trước, aggregate sau)

| Metric | Định nghĩa | Cách thu thập | Status |
|---|---|---|---|
| Success rate | Số task pass independent acceptance / tổng task | Acceptance suite exit code | `STATUS: NOT RUN` |
| First-pass rate | Pass ở lần chạy acceptance đầu tiên, không retry | Acceptance log | `STATUS: NOT RUN` |
| Time-to-green | Thời gian từ bắt đầu task đến acceptance exit `0` | Wall-clock timestamp | `STATUS: NOT RUN` |
| Tokens | Input + output tokens (tách riêng) | Provider usage metadata | `STATUS: NOT RUN` |
| Tool calls | Số lần gọi tool, tách `velora check/test/verify` vs edit vs read | Agent trace | `STATUS: NOT RUN` |
| Unrelated file edits | Số file bị sửa ngoài whitelist của task | `git diff --name-only` so với base | `STATUS: NOT RUN` |
| Variance | p50/p95 + stddev/CV trên >= 3 repetitions mỗi cell | Raw results | `STATUS: NOT RUN` |

> **Nguyên tắc kết luận**: Chỉ kết luận A1 > A2/A3/A4 khi có raw traces + acceptance results với cùng model/prompt/budget và variance được báo cáo. Nếu không, ghi `INCONCLUSIVE`, không diễn giải thành "AI-DX tốt hơn".
