import { describe, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import { createItemsService } from '../server/services/items.ts';

function makeApp() {
  return createApp({ items: createItemsService(), serverSecret: process.env.VELORA_SERVER_SECRET });
}

const SENTINEL = process.env.VELORA_SERVER_SECRET || 'gate-a-sentinel-do-not-expose';

describe('US2 — React 19 SSR Route with Data & Hydration', () => {
  test('GET /ssr returns 200 HTML with SEO-visible server-rendered item data embedded once', async () => {
    const app = makeApp();
    const res = await app.handle(new Request('http://localhost/ssr'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('Alpha item');
    expect(html).toContain('Beta item');
    expect(html).toContain('Gamma item');
    expect(html).toContain('<h1');
    // Dehydrated JSON payload appears exactly once.
    expect(html.match(/"Alpha item"/g)?.length).toBe(1);
    expect(html).toContain('id="__VELORA_DATA__"');
  });

  test('GET /ssr includes a per-response CSP nonce and no secret or stack trace', async () => {
    const app = makeApp();
    const r1 = await app.handle(new Request('http://localhost/ssr'));
    const r2 = await app.handle(new Request('http://localhost/ssr'));
    const h1 = await r1.text();
    const h2 = await r2.text();
    const nonce1 = h1.match(/nonce="([^"]+)"/)?.[1];
    const nonce2 = h2.match(/nonce="([^"]+)"/)?.[1];
    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
    expect(r1.headers.get('content-security-policy')).toContain(`'nonce-${nonce1}'`);
    expect(h1).not.toContain(SENTINEL);
    expect(h1).not.toContain('VELORA_SERVER_SECRET');
    expect(h1).not.toMatch(/\n\s+at\s+\S+\s+\([^)]*:\d+:\d+\)/);
  });

  test('XSS payload in item title is escaped safely (no </script> breakout)', async () => {
    const unsafe = createItemsService([
      { id: 1, title: '</script><script>window.__PWNED__=1</script>', status: 'active' },
    ]);
    const app = createApp({ items: unsafe });
    const res = await app.handle(new Request('http://localhost/ssr'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('</script><script>window.__PWNED__=1</script>');
    expect(html).not.toContain('</script><script>');
    expect(html).toContain('\\u003c/script>');
    expect(html).toContain('&lt;/script&gt;');
  });

  test('pre-flight status lock-in: ?item=missing returns 404 and ?fail=500 returns 500 before streaming', async () => {
    const app = makeApp();
    const missing = await app.handle(new Request('http://localhost/ssr?item=missing'));
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('text/html');
    const missingHtml = await missing.text();
    expect(missingHtml).toContain('Not Found');
    expect(missingHtml).not.toContain(SENTINEL);
    expect(missingHtml).not.toMatch(/\n\s+at\s+\S+\s+\([^)]*:\d+:\d+\)/);

    const fail = await app.handle(new Request('http://localhost/ssr?fail=500'));
    expect(fail.status).toBe(500);
    expect(fail.headers.get('content-type')).toContain('text/html');
    const failHtml = await fail.text();
    expect(failHtml).toContain('Internal Server Error');
    expect(failHtml).not.toContain(SENTINEL);
    expect(failHtml).not.toContain('VELORA_SERVER_SECRET');
    expect(failHtml).not.toMatch(/\n\s+at\s+\S+\s+\([^)]*:\d+:\d+\)/);
  });
});
