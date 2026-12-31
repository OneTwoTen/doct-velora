/**
 * Live-reload: BẬT MẶC ĐỊNH, tắt bằng VELORA_DEV_RELOAD=0 (ví dụ khi deploy production
 * hoặc chạy test giữ bất biến 0B JS). `bun run dev` đặt =1 tường minh qua supervisor.
 * - Endpoint SSE `/__velora/dev-reload`: giữ kết nối mở; client script dùng nó để
 *   phát hiện server restart (mất kết nối rồi có lại) và tự location.reload().
 * - Snippet client được chèn vào HTML bằng mapResponse ở tầng Elysia (xem server/app.ts).
 * File này chỉ import từ server/, không bao giờ vào client bundle.
 */

export const DEV_RELOAD_ENABLED = process.env.VELORA_DEV_RELOAD !== '0';
export const DEV_RELOAD_SCRIPT_PATH = '/__velora/dev-reload.js';
export const DEV_RELOAD_STREAM_PATH = '/__velora/dev-reload';

const encoder = new TextEncoder();

/** Client snippet: mở EventSource; lần `open` đầu tiên chỉ đánh dấu, các lần sau (server vừa restart) thì reload trang. */
export function devReloadClientScript(): string {
  return [
    '(function () {',
    '  var opened = false;',
    '  function connect() {',
    `    var source = new EventSource('${DEV_RELOAD_STREAM_PATH}');`,
    '    source.onopen = function () {',
    '      if (opened) { source.close(); location.reload(); return; }',
    '      opened = true;',
    '    };',
    '    source.onerror = function () { source.close(); setTimeout(connect, 500); };',
    '  }',
    '  connect();',
    '})();',
    '',
  ].join('\n');
}

export function devReloadScriptResponse(): Response {
  return new Response(devReloadClientScript(), {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** SSE stream giữ kết nối; gửi `retry: 500` + sự kiện ready ban đầu, sau đó ping giữ kết nối. */
export function devReloadStreamResponse(request: Request): Response {
  let ping: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('retry: 500\ndata: ready\n\n'));
      ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          if (ping !== undefined) clearInterval(ping);
        }
      }, 25_000);
      request.signal.addEventListener('abort', () => {
        if (ping !== undefined) clearInterval(ping);
        try {
          controller.close();
        } catch {
          // Stream đã đóng bởi restart.
        }
      }, { once: true });
    },
    cancel() {
      if (ping !== undefined) clearInterval(ping);
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    },
  });
}

/** Chèn `<script>` reload trước `</body>` cuối cùng; HTML không có `</body>` thì nối ở cuối. */
export function injectDevReloadScript(html: string): string {
  const tag = `<script src="${DEV_RELOAD_SCRIPT_PATH}"></script>`;
  const idx = html.lastIndexOf('</body>');
  return idx === -1 ? html + tag : `${html.slice(0, idx)}${tag}${html.slice(idx)}`;
}
