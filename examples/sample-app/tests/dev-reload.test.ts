import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { injectDevReloadScript } from '../server/dev-reload';

const rootDir = resolve(import.meta.dir, '..');
let base = '';
let proc: ReturnType<typeof Bun.spawn> | null = null;

async function waitForPort(target: ReturnType<typeof Bun.spawn>): Promise<string> {
  const stdout = target.stdout;
  if (!(stdout instanceof ReadableStream)) throw new Error('server stdout không phải stream');
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  const deadline = Date.now() + 15_000;
  let buffer = '';
  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const match = buffer.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
    if (match?.[1] !== undefined) return `http://127.0.0.1:${match[1]}`;
  }
  throw new Error(`server không lên trong 15s; output: ${buffer}`);
}

beforeAll(async () => {
  proc = Bun.spawn(['bun', 'server/app.ts'], {
    cwd: rootDir,
    env: { ...process.env, VELORA_DEV_RELOAD: '1', PORT: '0' },
    stdout: 'pipe',
    stderr: 'inherit',
  });
  base = await waitForPort(proc);
});

afterAll(() => {
  proc?.kill();
  proc = null;
});

describe('dev live-reload (VELORA_DEV_RELOAD=1)', () => {
  test('injectDevReloadScript chèn trước </body>, thiếu </body> thì nối cuối', () => {
    expect(injectDevReloadScript('<html><body>x</body></html>'))
      .toContain('<script src="/__velora/dev-reload.js"></script></body>');
    expect(injectDevReloadScript('<p>x</p>')).toEndWith('<script src="/__velora/dev-reload.js"></script>');
  });

  test('HTML ở dev có script reload, cả trang chủ lẫn /interactive', async () => {
    const home = await (await fetch(`${base}/`)).text();
    expect(home).toContain('src="/__velora/dev-reload.js"');
    expect(home).toContain('Đọc tài liệu Velora');

    // Cần `bun run build:vite` trước (supervisor dev tự build lúc khởi động).
    const interactive = await (await fetch(`${base}/interactive`)).text();
    expect(interactive).toContain('data-velora-hydration-boundary');
    expect(interactive).toContain('src="/__velora/dev-reload.js"');
  });

  test('script endpoint trả JS có EventSource + location.reload', async () => {
    const res = await fetch(`${base}/__velora/dev-reload.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    const js = await res.text();
    expect(js).toContain('EventSource');
    expect(js).toContain('location.reload()');
  });

  test('stream endpoint trả text/event-stream với sự kiện ready', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch(`${base}/__velora/dev-reload`, { signal: controller.signal });
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const reader = res.body!.getReader();
      const first = await reader.read();
      const text = new TextDecoder().decode(first.value ?? new Uint8Array());
      expect(text).toContain('data: ready');
      controller.abort();
    } finally {
      clearTimeout(timer);
    }
  });

  test('mặc định bật reload khi không đặt VELORA_DEV_RELOAD', async () => {
    const env = { ...process.env };
    delete env.VELORA_DEV_RELOAD;
    const p2 = Bun.spawn(['bun', 'server/app.ts'], {
      cwd: rootDir,
      env: { ...env, PORT: '0' },
      stdout: 'pipe',
      stderr: 'inherit',
    });
    try {
      const base2 = await waitForPort(p2);
      const html = await (await fetch(`${base2}/`)).text();
      expect(html).toContain('src="/__velora/dev-reload.js"');
    } finally {
      p2.kill();
    }
  });

  test('API JSON không bị chèn script reload', async () => {
    const body = await (await fetch(`${base}/api/health`)).json() as { ok: boolean };
    expect(body.ok).toBe(true);
  });
});
