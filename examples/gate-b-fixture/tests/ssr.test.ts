import { beforeAll, describe, expect, test } from 'bun:test';
import { startFixtureServer } from '../server/app';

async function readFirstChunk(url: string): Promise<string> {
  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('text/html');
  const reader = response.body!.getReader();
  const first = await reader.read();
  const decoder = new TextDecoder();
  let text = decoder.decode(first.value ?? new Uint8Array(), { stream: true });
  while (!text.includes('</html>')) {
    const next = await reader.read();
    if (next.done) break;
    text += decoder.decode(next.value, { stream: true });
  }
  return text;
}

describe('T5 SSR HTML contract (SEO initial bytes + 0B framework JS)', () => {
  let base = '';

  beforeAll(async () => {
    const server = await startFixtureServer({ port: 0, hostname: '127.0.0.1' });
    base = `http://127.0.0.1:${server.port}`;
  });

  test('initial HTML contains <title>, meta description, canonical, and rendered content', async () => {
    const html = await readFirstChunk(`${base}/home`);
    expect(html).toContain('<title>Gate B Home — SEO Crawlable</title>');
    expect(html).toContain('<meta name="description" content="Zero-JS streaming SSR home route with SEO metadata in initial HTML."');
    expect(html).toContain('<link rel="canonical" href="/home"');
    expect(html).toContain('Streaming SSR');
  });

  test('hydration:false emits 0B framework JS (no <script> references)', async () => {
    const html = await readFirstChunk(`${base}/home`);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toContain('react-dom');
    expect(html).not.toContain('/assets/');
  });

  test('hydration:true emits declared hydration boundary and hashed manifest client entry', async () => {
    const html = await readFirstChunk(`${base}/interactive`);
    expect(html).toContain('<title>Gate B Interactive — Opt-In Hydration</title>');
    expect(html).toContain('data-velora-hydration-boundary');
    expect(html).toMatch(/<script[^>]+src="\/assets\/[^"]+\.js"/);
    expect(html).toContain('\\u003c');
  });
});
