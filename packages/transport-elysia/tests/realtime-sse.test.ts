import { describe, expect, test } from 'bun:test';
import { loadConfig } from '@doct-velora/core';
import {
  createApp,
  defineSseChannel,
  formatSseEvent,
  registerSseChannel,
} from '../src/index';

const testConfig = loadConfig({
  name: '@doct-velora/transport-elysia-sse-test',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

describe('Gate D — US3 SSE Channel & Abort Cancellation', () => {
  test('rejects non-local delivery mode at definition time', () => {
    expect(() =>
      defineSseChannel({
        path: '/sse/dist',
        // @ts-expect-error deliberate invalid delivery mode for fail-closed test
        delivery: 'distributed',
        onSubscribe: () => {},
      }),
    ).toThrow(/VELORA_CONFIG_INVALID/);
  });

  test('formats SSE frames safely without header injection newlines', () => {
    const out = formatSseEvent({ id: '1\r\nfoo', event: 'tick\nbar', data: 'line1\nline2' });
    expect(out).toBe('id: 1foo\nevent: tickbar\ndata: line1\ndata: line2\n\n');
  });

  test('enforces pre-stream auth policy returning 401/403 JSON (never partial SSE)', async () => {
    const app = createApp({
      config: testConfig,
      policy: ({ principal, policy }) => principal !== null && principal.roles.includes(policy),
    });

    const sse = registerSseChannel(app, {
      path: '/sse/events',
      delivery: 'local',
      policy: 'stream:read',
      resolvePrincipal(req) {
        const role = req.headers.get('x-role');
        return role ? { id: 'u1', roles: [role] } : null;
      },
      onSubscribe(ctx) {
        ctx.send({ id: '1', event: 'hello', data: 'world' });
        ctx.close();
      },
    });

    const r401 = await app.handle(new Request('http://localhost/sse/events'));
    expect(r401.status).toBe(401);
    expect(r401.headers.get('content-type')).toContain('application/json');
    expect((await r401.json() as { code: string }).code).toBe('VELORA_POLICY_DENIED');

    const r403 = await app.handle(
      new Request('http://localhost/sse/events', { headers: { 'x-role': 'other' } }),
    );
    expect(r403.status).toBe(403);
    expect((await r403.json() as { code: string }).code).toBe('VELORA_POLICY_DENIED');
    expect(sse.metrics.policyDenials).toBe(2);
    expect(sse.metrics.eventsSent).toBe(0);

    const r200 = await app.handle(
      new Request('http://localhost/sse/events', { headers: { 'x-role': 'stream:read' } }),
    );
    expect(r200.status).toBe(200);
    expect(r200.headers.get('content-type')).toContain('text/event-stream');
    expect(r200.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(r200.headers.get('x-accel-buffering')).toBe('no');
    const body = await r200.text();
    expect(body).toContain('event: hello');
    expect(body).toContain('data: world');
    expect(sse.metrics.cleanupCalls).toBe(1);
    expect(sse.metrics.activeStreams).toBe(0);
  });

  test('runs cleanup exactly once on client abort with zero leaked timers', async () => {
    const app = createApp({ config: testConfig });
    let userCleanups = 0;

    const sse = registerSseChannel(app, {
      path: '/sse/ticks',
      delivery: 'local',
      onSubscribe(ctx) {
        const timer = setInterval(() => {
          ctx.send({ event: 'tick', data: '1' });
        }, 15);
        return () => {
          userCleanups += 1;
          clearInterval(timer);
        };
      },
    });

    const controller = new AbortController();
    const res = await app.handle(
      new Request('http://localhost/sse/ticks', { signal: controller.signal }),
    );
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(new TextDecoder().decode(first.value)).toContain('event: tick');

    controller.abort();
    await reader.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, 40));

    expect(userCleanups).toBe(1);
    expect(sse.metrics.cleanupCalls).toBe(1);
    expect(sse.metrics.activeStreams).toBe(0);
  });
});
