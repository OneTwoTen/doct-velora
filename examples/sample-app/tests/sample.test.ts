import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createSampleClient, startSampleServer } from '../server/app';

let base = '';
let stop: () => Promise<void> = async () => undefined;

beforeAll(async () => {
  const server = await startSampleServer({ port: 0, hostname: '127.0.0.1' });
  base = `http://127.0.0.1:${server.port}`;
  stop = server.stop;
});

afterAll(async () => {
  await stop();
});

/** Live-reload bật mặc định nên HTML có thể chứa snippet dev-reload; framework JS thì không. */
function expectNoFrameworkScript(html: string): void {
  const withoutReload = html.replace(/<script src="\/__velora\/dev-reload\.js"><\/script>/g, '');
  expect(withoutReload).not.toMatch(/<script\b/i);
}

describe('sample-app SSR routes', () => {
  test('trang chủ / render SSR với SEO và 0B framework JS (hydration: false)', async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain('<title>Velora Sample — Task Board</title>');
    expect(html).toContain('Đọc tài liệu Velora');
    expectNoFrameworkScript(html);
  });

  test('soft-navigation (x-velora-data: 1) trả JSON thay vì HTML', async () => {
    const payload = await (
      await fetch(`${base}/`, { headers: { 'x-velora-data': '1' } })
    ).json() as { schemaVersion: number; data: { labels: readonly string[] } };
    expect(payload.schemaVersion).toBe(1);
    expect(payload.data.labels.join(' ')).toContain('task-1');
  });

  // Cần chạy `bun run build:vite` trước để có manifest client (xem README).
  test('trang /interactive có hydration boundary và script từ manifest', async () => {
    const html = await (await fetch(`${base}/interactive`)).text();
    expect(html).toContain('data-velora-hydration-boundary');
    expect(html).toMatch(/<script[^>]+src="\/assets\/[^"]+\.js"/);
  });

  test('submenu điều hướng (Trang mẫu / API) xuất hiện ở cả hai trang, thuần CSS không cần JS', async () => {
    for (const path of ['/', '/interactive']) {
      const html = await (await fetch(`${base}${path}`)).text();
      expect(html).toContain('velora-submenu');
      expect(html).toContain('href="/interactive"');
      expect(html).toContain('href="/api/tasks"');
      expect(html).toContain('href="/api/admin"');
      expect(html).toContain(':focus-within');
    }
    // Trang chủ vẫn zero framework JS dù có submenu (chỉ có thể thêm snippet live-reload).
    const home = await (await fetch(`${base}/`)).text();
    expectNoFrameworkScript(home);
  });
});

describe('sample-app API + policy', () => {
  test('/api/health là public', async () => {
    const body = await (await fetch(`${base}/api/health`)).json() as { ok: boolean; status: string };
    expect(body.ok).toBe(true);
    expect(body.status).toBe('healthy');
  });

  test('/api/tasks trả 401 khi chưa xác thực, 200 khi có x-principal-id', async () => {
    const denied = await fetch(`${base}/api/tasks`);
    expect(denied.status).toBe(401);
    expect(await denied.text()).toContain('VELORA_POLICY_DENIED');

    const ok = await fetch(`${base}/api/tasks`, { headers: { 'x-principal-id': 'user-1' } });
    expect(ok.status).toBe(200);
    const body = await ok.json() as { ok: boolean; items: readonly { id: string }[] };
    expect(body.items[0]?.id).toBe('task-1');
  });

  test('/api/admin trả 403 cho reader và 200 cho role admin', async () => {
    const reader = await fetch(`${base}/api/admin`, { headers: { 'x-principal-id': 'user-1' } });
    expect(reader.status).toBe(403);

    const admin = await fetch(`${base}/api/admin`, {
      headers: { 'x-principal-id': 'root', 'x-principal-roles': 'admin' },
    });
    expect(admin.status).toBe(200);
  });

  test('typed client treaty<App> gọi API không cần codegen', async () => {
    const client = createSampleClient(base, { 'x-principal-id': 'user-1' });
    const { data, error, status } = await client.api.tasks.get();
    expect(error).toBeNull();
    expect(status).toBe(200);
    const firstTitle: string = data?.items[0]?.title ?? '';
    expect(firstTitle).toBe('Đọc tài liệu Velora');
  });
});
