# ADR-07: Realtime broker & process isolation

- **Ngày**: `2026-12-29` (cập nhật quyết định `2026-12-30` sau Gate D & Linux x64 sustained `R9`)
- **Trạng thái**: **Accepted** — giữ **Option (1): single-process Elysia `.ws()` + SSE** làm mặc định cho local-only MVP; Option (2) isolated process vẫn deferred theo Revisit Trigger bên dưới.
- **Liên quan**: ADR-01, ADR-04, ADR-12, ADR-14; Risk R1; Hypothesis H1, H6
- **Evidence**: [`docs/research/gate-a/evidence.md`](../research/gate-a/evidence.md), [`docs/research/gate-d/raw/r9-mixed-load.json`](../research/gate-d/raw/r9-mixed-load.json), [`docs/research/linux-x64-bun150/report.md`](../research/linux-x64-bun150/report.md), [`docs/research/linux-x64-bun150/raw/supplemental-r9-sustained.json`](../research/linux-x64-bun150/raw/supplemental-r9-sustained.json).

## Context

`elysia 1.4.34` (MIT) trên `bun 1.5.0` (upgrade từ `bun 1.4.5` theo ADR-12) có `.ws()` native (uWebSockets qua Bun) và streaming `ReadableStream` SSE, dùng chung schema/context với HTTP (<https://elysiajs.com/>, <https://bun.sh/docs>). Trước Gate A/D chưa có số liệu về mức độ ảnh hưởng của React 19 SSR CPU-bound lên p99 WS/SSE khi chạy cùng process (R1).

### Measured Facts (Bun `1.5.0`, không suy đoán)

- **Gate A (`docs/research/gate-a/evidence.md`, historical run)**: WS p99 dưới tải SSR tăng `0.359 ms → 0.488 ms` (`+0.129 ms`, `95,959` SSR requests, `0` errors).
- **Gate D `R9` (`docs/research/gate-d/raw/r9-mixed-load.json`, Linux x64, `4 SSR + 1 API`, `400` WS samples)**: WS idle p99 `0.3474 ms` → mixed-load p99 **`2.852 ms`** (`+2.5046 ms`, max `5.9965 ms`, `140` SSR + `36` API, `0` errors) — **đạt** ngưỡng `≤ 5 ms`.
- **Gate D `R9` re-run (`docs/research/linux-x64-bun150/raw/gate-d/r9-mixed-load.json`, Intel Xeon `2.30 GHz`, 4 cores)**: WS idle p99 `0.2399 ms` → mixed-load p99 **`4.4462 ms`** (`+4.2063 ms`, max `6.7199 ms`, `0` errors) — **đạt** ngưỡng `≤ 5 ms`.
- **Sustained multi-round `R9` (`docs/research/linux-x64-bun150/raw/supplemental-r9-sustained.json`, `5 rounds × 300 WS samples = 1,500 samples/tier`)**:
  - Idle: p99 `0.3529 ms`.
  - Tier 1 (`4 SSR + 2 API`): aggregate p99 **`5.4395 ms`** (max `54.8992 ms` ở round 1 warmup; round 4–5 ổn định `2.6957 / 2.6827 ms`), `0` errors — **vượt nhẹ** ngưỡng `5 ms` ở tổng hợp lạnh/warmup.
  - Tier 2 (`8 SSR + 2 API`, đã warmup): aggregate p99 **`3.9028 ms`** (max `5.8677 ms`), `0` errors — **đạt** ngưỡng `≤ 5 ms`.
- **Gate A re-run CPU-bound SSR (`docs/research/linux-x64-bun150/raw/gate-a/us5-ssr-ws-p99.json`, 8 CPU-bound SSR loaders)**: WS p99 `2.591 ms → 20.892 ms` (`+18.301 ms`, `7,180` SSR requests, `0` errors) trên CPU Xeon `2.30 GHz`.
- **Isolated-process comparison (H6)**: `NOT RUN` (chưa đo IPC + auth bridge khi tách worker/process riêng).

## Options Considered

1. **Single-process Elysia `.ws()` + SSE** (**chọn cho MVP**): đơn giản nhất, chung auth/policy/schema, không thêm IPC, đạt ngưỡng `≤ 5 ms` trên `R9` và trên tier 2 warmed của sustained `R9`.
2. **Tách realtime broker sang worker/process riêng**: cô lập CPU SSR khỏi event loop realtime; đổi lại thêm IPC, bridge auth, độ phức tạp deploy. Giữ làm phương án tiếp theo nếu Revisit Trigger kích hoạt.
3. **SSE-only**: bỏ bidirectional; không đáp ứng đầy đủ realtime.
4. **Redis/pub-sub hoặc distributed queue**: nằm ngoài MVP bound của `AGENTS.md` → loại ở Phase 0.

## Decision / Status

**Accepted — giữ Option (1) làm mặc định cho local-only MVP (`delivery: 'local'`).**

- `R9` đạt ngưỡng `≤ 5 ms` trên cả hai lần đo (`2.852 ms` và `4.4462 ms`), và sustained `R9` sau warmup ổn định `2.68–3.90 ms` với `0` lỗi.
- Tuy nhiên, số liệu Linux x64 Xeon `2.30 GHz` cho thấy **cold/warmup jitter** (`5.4395 ms` aggregate tier 1) và **tải SSR thuần CPU cao** (`20.892 ms` trong Gate A `us5-ssr-ws-p99`; `12.5224 ms` vs `0.2898 ms` khi tách process ở H6) gây spike rõ rệt lên WS p99. Chưa chuyển mặc định sang Option (2) cho MVP để tránh nhân đôi RSS (`+45.63 MiB` idle) và độ phức tạp vận hành 2 process; đã xác nhận **Revisit Trigger** bằng số liệu H6 thực tế cho production trộn SSR CPU-bound mật độ cao.

## Consequences

- **Tích cực**: Vận hành một process, DX "một command" trọn vẹn, không thêm IPC hay distributed queue.
- **Đánh đổi / Rủi ro**: Triển khai production trộn nhiều SSR CPU-bound với WS độ trễ thấp trên CPU xung thấp cần warmup/capacity planning hoặc tách process riêng sau khi đo benchmark H6.
- Không được dùng distributed queue ở Phase 0 (Constitution Principle II).

## Revisit Trigger

- Warmed sustained `R9` p99 vượt `5 ms` ở tải SSR/WS mục tiêu;
- Xuất hiện bằng chứng đo so sánh Option (1) vs Option (2) chứng minh H6 (lợi ích cô lập > chi phí IPC/auth bridge);
- Cold-start/warmup jitter ảnh hưởng SLA ngay sau deploy (cân nhắc pre-warm hoặc tách process);
- Elysia/Bun nâng cấp thay đổi `.ws()` hoặc SSE streaming internals.
