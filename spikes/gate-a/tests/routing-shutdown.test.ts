import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createApp } from '../server/app.ts';
import { ROUTE_TABLE } from '../server/routes.ts';

function startServer() {
  const proc = spawn('bun', ['run', 'server/index.ts'], {
    cwd: import.meta.dirname + '/..',
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return proc;
}

function waitForListening(proc: ReturnType<typeof spawn>): Promise<{ base: string; wsUrl: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 15_000);
    let out = '';
    proc.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ base: `http://127.0.0.1:${m[1]}`, wsUrl: `ws://127.0.0.1:${m[1]}/ws` });
      }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited early: ${code}`)); });
  });
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error('WS open failed')), { once: true });
  });
}

describe('US5 — Routing Matrix & Type-Level Contracts (ADR-03)', () => {
  test('static route table declares API, SSR, CSR, WS, SSE, and matrix paths', () => {
    const kinds = new Set(ROUTE_TABLE.map((r) => r.kind));
    expect(kinds).toEqual(new Set(['api', 'ssr', 'csr', 'ws', 'sse', 'static', 'matrix']));
    expect(ROUTE_TABLE.some((r) => r.path === '/api/health')).toBe(true);
    expect(ROUTE_TABLE.some((r) => r.path === '/ssr')).toBe(true);
    expect(ROUTE_TABLE.some((r) => r.path === '/csr')).toBe(true);
    expect(ROUTE_TABLE.some((r) => r.path === '/ws')).toBe(true);
    expect(ROUTE_TABLE.some((r) => r.path === '/sse')).toBe(true);
    expect(ROUTE_TABLE.some((r) => r.path === '/matrix/users/:id/posts/:postId')).toBe(true);
  });

  test('routing precedence: static > dynamic param > nested > catch-all; structured 404', async () => {
    const app = createApp();
    const cases: [string, number, string][] = [
      ['/api/health', 200, '"status":"ok"'],
      ['/api/items/1', 200, '"title":"Alpha item"'],
      ['/api/items/999', 404, 'ITEM_NOT_FOUND'],
      ['/api/items/abc', 400, 'INVALID_ID'],
      ['/api/does-not-exist', 404, 'ROUTE_NOT_FOUND'],
      ['/csr', 200, '<div id="root">'],
      ['/ssr', 200, 'Gate A SSR'],
      ['/ssr?item=missing', 404, 'Not Found'],
      ['/ssr?fail=500', 500, 'Internal Server Error'],
      ['/api/realtime/stats', 200, '"scope":"local-single-process"'],
      ['/', 200, '"routes":['],
      ['/nested/unknown/deep/path', 404, 'ROUTE_NOT_FOUND'],
    ];
    for (const [path, expectedStatus, expectedBody] of cases) {
      const res = await app.handle(new Request('http://localhost' + path));
      const body = await res.text();
      expect(res.status, `${path} status`).toBe(expectedStatus);
      expect(body, `${path} body`).toContain(expectedBody);
      expect(body, `${path} no stack/env`).not.toContain('VELORA_SERVER_SECRET');
    }
  });

  test('thin static UI router PoC maps paths without custom HTTP router', async () => {
    const { resolveUiRoute } = await import('../client/router.ts');
    expect(resolveUiRoute('/api/health')?.kind).toBe('api');
    expect(resolveUiRoute('/ssr')?.kind).toBe('ssr');
    expect(resolveUiRoute('/csr')?.kind).toBe('csr');
    expect(resolveUiRoute('/matrix/users/42')?.params).toEqual({ id: '42' });
    expect(resolveUiRoute('/matrix/users/42/posts/7')?.params).toEqual({ id: '42', postId: '7' });
    expect(resolveUiRoute('/no/such/ui/path')).toBeNull();
  });

  test('Eden typeof app does not degrade to any (compile-time + run-time)', async () => {
    const { treaty } = await import('@elysiajs/eden');
    const { app } = await import('../server/app.ts');
    type App = typeof app;
    const client = treaty<App>(app);
    const res = await client.api.items({ id: '2' }).get();
    expect(res.status).toBe(200);
    if (!res.data) throw new Error('missing data');
    const title: string = res.data.item.title;
    expect(title).toBe('Beta item');
  });
});

describe('US5 — Graceful Shutdown Contract (FR-010, SC-005)', () => {
  test('SIGTERM closes active HTTP + WS + SSE within 10s and exits 0', async () => {
    const proc = startServer();
    try {
      const { base, wsUrl } = await waitForListening(proc);
      const ws = await openWs(wsUrl);
      const sseCtrl = new AbortController();
      const sseRes = await fetch(`${base}/sse`, { signal: sseCtrl.signal });
      const sseReader = sseRes.body!.getReader();
      await sseReader.read(); // ensure SSE producer is active
      const stats = (await (await fetch(`${base}/api/realtime/stats`)).json()) as {
        ws: { active: number }; sse: { active: number };
      };
      expect(stats.ws.active).toBe(1);
      expect(stats.sse.active).toBe(1);

      const start = performance.now();
      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('shutdown exceeded 10s')), 10_000);
        proc.once('exit', (code) => { clearTimeout(timer); resolve(code); });
        proc.kill('SIGTERM');
      });
      const elapsedMs = performance.now() - start;
      expect(exitCode).toBe(0);
      expect(elapsedMs).toBeLessThan(10_000);
      ws.close();
      sseCtrl.abort();
    } finally {
      if (!proc.killed) proc.kill('SIGKILL');
    }
  }, 20_000);

  test('.env single-source contract: Bun preload exposes sentinel; Vite loadEnv only VITE_*', async () => {
    const root = import.meta.dirname + '/../';
    expect(existsSync(root + '.env.example')).toBe(true);
    const example = readFileSync(root + '.env.example', 'utf8');
    expect(example).toContain('VELORA_SERVER_SECRET=gate-a-sentinel-do-not-expose');
    expect(example).toContain('bun --bun vite');

    // Temporarily materialize .env from .env.example to test Bun preload vs Vite loadEnv.
    const envPath = root + '.env';
    if (existsSync(envPath)) throw new Error('Refusing to overwrite existing .env');
    const { copyFile, unlink } = await import('node:fs/promises');
    await copyFile(root + '.env.example', envPath);
    try {
      const preload = await Bun.$`bun -e 'console.log(process.env.VELORA_SERVER_SECRET ?? "MISSING")'`.cwd(root).text();
      expect(preload.trim()).toBe('gate-a-sentinel-do-not-expose');

      const viteEnv = await Bun.$`node --input-type=module -e 'import {loadEnv} from "vite"; const e=loadEnv("production", process.cwd(), "VITE_"); console.log(JSON.stringify({hasSecret: "VELORA_SERVER_SECRET" in e, keys: Object.keys(e)}));'`.cwd(root).text();
      const parsed = JSON.parse(viteEnv.trim()) as { hasSecret: boolean; keys: string[] };
      expect(parsed.hasSecret).toBe(false);
      expect(parsed.keys).toEqual([]);
    } finally {
      await unlink(envPath);
    }
  });
});
