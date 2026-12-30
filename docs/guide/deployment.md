# Hướng dẫn Triển khai & Kiểm chứng Production (Operator Checklist)

Tài liệu này tổng hợp checklist vận hành cho ứng dụng xây trên **Velora (`doct-velora`)** — single-process local-only MVP theo [ADR-07](/adr/ADR-07) trên **Bun `1.5.0`** ([ADR-12](/adr/ADR-12), [ADR-14](/adr/ADR-14)).

## 1. Streaming Headers & Reverse Proxy (SSE)

Velora mặc định gắn các header chống đệm trên phản hồi SSE (`packages/transport-elysia`):

- `X-Accel-Buffering: no`
- `Cache-Control: no-cache, no-transform`
- `Content-Type: text/event-stream; charset=utf-8`

Khi chạy sau `nginx`, tắt đệm nếu cần độ trễ sự kiện tối thiểu:

```nginx
location /events {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Connection "";
  proxy_buffering off;
  proxy_read_timeout 60s;
}
```

**Bằng chứng loopback đã đo**: `nginx/1.24.0` truyền đủ `5/5` sự kiện incremental và lan truyền abort cleanup exact-once (`docs/research/linux-x64-bun150/raw/supplemental-sse-nginx.json`).

## 2. Graceful Shutdown & `stopGracePeriod`

Chuỗi thoát an toàn được kiểm chứng bởi `app.shutdown()` và `attachSignalShutdown()` (`T11`, Gate D & Gate E US2):

1. Nhận `SIGTERM` (hoặc `SIGINT`) — handler idempotent, tín hiệu lặp lại không tạo lỗi hay treo.
2. Ngừng nhận kết nối realtime mới: trả HTTP **`503`** (`VELORA_SERVICE_UNAVAILABLE`) trước bước nâng cấp WS/SSE.
3. Gửi thông báo đóng và chạy cleanup **exact-once** cho toàn bộ SSE/WS đang mở.
4. Thoát tiến trình trong ngưỡng timeout đã cấu hình (`drainTimeoutMs`, khuyến nghị `stopGracePeriod` của container lớn hơn `drainTimeoutMs` ít nhất `2–5s`).

Kiểm chứng cục bộ bằng:

```bash
bun run scripts/verify-signal-shutdown.ts
```

## 3. Warmup Probe & Cold-Start Jitter

Trên CPU xung thấp (`Intel Xeon @ 2.30 GHz`), đo lường `supplemental-r9-sustained.json` cho thấy jitter JIT ở vòng đầu tiên (`aggregate p99 5.4395 ms` ở tier 1) trước khi ổn định ở `2.68–3.90 ms` sau warmup.

- Khuyến nghị gửi một lượng request warmup tới endpoint JSON API và SSR `/ssr` **trước** khi đưa instance vào load balancer.
- Giữ readiness probe tách biệt khỏi workload CPU nặng.

## 4. Ngưỡng xem lại Single-Process (`ADR-07` Revisit Triggers)

Mặc định MVP là **1 process** (`delivery: 'local'`). Cân nhắc tách realtime sang worker/process riêng khi:

- Warmed sustained `R9` WS `p99` vượt `5 ms` ở tải SSR/WS mục tiêu.
- Cold-start jitter ảnh hưởng SLA ngay sau deploy.
- Tải SSR thuần CPU cao trộn mật độ lớn với WebSocket độ trễ thấp (xem dữ liệu A/B `supplemental-adr07-h6.json`).

## 5. Giới hạn & Hạng mục `NOT RUN` (Cần kiểm chứng trên hạ tầng đích)

| Kịch bản | Trạng thái | Hành động trước Production |
| --- | --- | --- |
| Loopback `nginx/1.24.0` SSE buffering & abort | **PASS** (PR #10) | Chạy lại với cấu hình thực tế của bạn |
| Subprocess `SIGTERM` + `SIGINT` drain cục bộ | **PASS** (Gate E US2) | Đối chiếu `stopGracePeriod` trên orchestrator |
| Managed proxy / CDN (`Cloudflare`, `ALB`, `nginx` bản cũ) | **`NOT RUN`** | Chạy smoke test SSE incremental & abort thực tế qua proxy đích |
| Container orchestrator `SIGTERM` / OOM soak (`k8s`, `systemd`) | **`NOT RUN`** | Kiểm tra drain trong staging cluster dưới tải thực |
| Multi-node broker / Redis pub-sub | **Ngoài phạm vi MVP** | Xem Constitution Principle II & `ADR-07` |
