# Velora Sample App

Ứng dụng mẫu chạy thật bằng framework Velora trong repo này: một task board nhỏ
dùng SSR zero-JS, hydration tuỳ chọn, API Elysia có phân quyền và typed client.

Các package `@doct-velora/*` đã publish `0.0.1-beta.5` lên npm dưới dist-tag `beta`
(`latest` vẫn `0.0.1-beta.2`); app này dùng trực tiếp workspace trong repo, giống
[`gate-b-fixture`](../gate-b-fixture). Muốn tạo app mới từ đầu, dùng
`bun run doct-velora init ../my-app` ở thư mục gốc repo.

## Chạy thử

Yêu cầu: Bun `1.5.0` (toolchain 100% Bun, không cần Node).

```sh
# từ thư mục gốc của repo
bun install --frozen-lockfile

cd examples/sample-app
bun run build:vite   # build client JS cho route hydration: true (manifest dist/client)
bun run dev          # dev + live-reload (xem dưới); bun run start để chạy không reload
```

### Live-reload khi phát triển

`bun run dev` chạy supervisor [`scripts/dev.ts`](scripts/dev.ts) thay vì server trực tiếp:

- Tự build client bundle lúc khởi động và mỗi khi sửa code trong `app/` hoặc `vite.config.ts`
  (không cần `build:vite` bằng tay như trước).
- Tự restart server khi sửa `app/`, `server/`, `shared/` — lỗi cú pháp cũng tự thử lại khi bạn lưu file.
- Trình duyệt tự reload: server chèn một snippet nhỏ vào HTML
  (endpoint SSE `/__velora/dev-reload`, xem [`server/dev-reload.ts`](server/dev-reload.ts));
  snippet phát hiện server vừa restart qua reconnect và gọi `location.reload()`.
- Live-reload **bật mặc định** ở mọi cách chạy server (`bun run dev`, `bun run start`,
  `bun server/app.ts`); tắt bằng `VELORA_DEV_RELOAD=0` — nên đặt khi deploy production
  để HTML giữ nguyên 0B JS. Chạy test qua `bun run test` cũng tự tắt để kiểm chứng bất biến đó.

Mở <http://127.0.0.1:3000> — server lắng nghe `PORT` (mặc định `3000`, xem
[.env.example](.env.example)).

Thử API kèm header demo (xác thực mẫu, ứng dụng thật cần session/token thật):

```sh
curl http://127.0.0.1:3000/api/health
curl http://127.0.0.1:3000/api/tasks                                              # 401 VELORA_POLICY_DENIED
curl -H 'x-principal-id: user-1' http://127.0.0.1:3000/api/tasks                  # 200
curl -H 'x-principal-id: root' -H 'x-principal-roles: admin' http://127.0.0.1:3000/api/admin  # 200
```

## Route mẫu

| Đường dẫn      | Loại            | Mô tả                                                                 |
| -------------- | --------------- | --------------------------------------------------------------------- |
| `/`            | SSR, zero-JS    | `app/routes/home.tsx` — `hydration: false`, loader lấy task từ `shared/`, HTML gốc không kèm framework JS (ngoại trừ snippet live-reload khi chưa tắt bằng `VELORA_DEV_RELOAD=0`). |
| `/interactive` | SSR + hydration | `app/routes/interactive.tsx` — `hydration: true`, client bundle từ Vite manifest; cần `bun run build:vite` trước. |
| `/api/health`  | API public      | Elysia route trong `server/app.ts`.                                   |
| `/api/tasks`   | API authenticated | Khai báo `{ policy: 'authenticated' }`, trả 401 nếu thiếu `x-principal-id`. |
| `/api/admin`   | API admin       | Khai báo `{ policy: 'admin' }`, trả 403 nếu principal không có role `admin`. |
| `/__velora/data?path=/` | Soft-nav JSON | Cùng route SSR nhưng trả payload JSON khi gửi header `x-velora-data: 1` (client router dùng cơ chế này). |

## Cấu trúc

```
app/routes/        # mỗi file export config + metadata + loader + Page
app/components/    # SiteNav: điều hướng chính + submenu thuần CSS (hover/focus-within, không JS)
app/client/        # hydration boundary: Counter + entry hydrateRoot
server/app.ts      # loadConfig -> registry -> createApp -> Elysia routes + treaty<App>
server/dev-reload.ts # SSE + snippet live-reload (chỉ khi VELORA_DEV_RELOAD=1)
server/auth-policy/# plugin demo: principal từ header + policy macro 401/403
scripts/dev.ts     # supervisor dev: build bundle, watch file, restart server + reload trình duyệt
shared/            # contract + dữ liệu dùng chung app/ và server/ (không leak secret)
tests/sample.test.ts
vite.config.ts     # Vite 8 environments client/ssr, chạy thuần Bun
```

Quy tắc biên (boundary): `app/` không được import `server/`; secret chỉ nằm ở
server. Kiểm tra bằng CLI của framework:

```sh
bun run check        # doct-velora check --json (AST boundary guard + secret scan)
bun run typecheck
bun run test         # cần build:vite trước cho test /interactive
```

## Điểm cần biết

- `package.json` của app mẫu đã bỏ `"private": true` để có thể publish; 4 package
  framework `@doct-velora/*` đã có bản `beta.5` trên npm dưới dist-tag `beta`, nên
  người dùng có thể cài framework từ npm (`bun add @doct-velora/core@beta` ...).
- Submenu điều hướng (`Trang mẫu`, `API`) dùng CSS `:hover` + `:focus-within` trong
  `app/components/SiteNav.tsx` nên chạy được cả trên trang zero-JS và trang hydration;
  link `/api/tasks`, `/api/admin` trong submenu sẽ trả 401/403 khi mở trực tiếp trên
  trình duyệt vì chưa gửi header demo — đó là hành vi phân quyền đúng, không phải lỗi.
- Auth bằng header `x-principal-id` / `x-principal-roles` chỉ để demo cơ chế
  policy của Velora — không dùng cho production.
- Route `hydration: true` sẽ lỗi nếu chưa build Vite vì renderer cần
  `dist/client/.vite/manifest.json`: hãy chạy `bun run build:vite` trước khi start.
- Dữ liệu task là mảng tĩnh trong `shared/data.ts`; muốn nối DB thì thay bằng
  truy vấn trong loader (app/) và handler (server/), giữ nguyên contract trong
  `shared/contracts.ts`.
