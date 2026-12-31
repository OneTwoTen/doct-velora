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

  test('V04: formatSseEvent normalizes bare CR in id, event, and data', () => {
    const out = formatSseEvent({
      id: '1\rfoo',
      event: 'tick\rbar',
      data: 'line1\rline2\r\nline3\nline4',
    });
    expect(out).toBe('id: 1foo\nevent: tickbar\ndata: line1\ndata: line2\ndata: line3\ndata: line4\n\n');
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

  test('named SSE policies still require a hook even when the principal has the role', async () => {
    const app = createApp({ config: testConfig });
    registerSseChannel(app, {
      path: '/sse/private', delivery: 'local', policy: 'admin',
      resolvePrincipal: () => ({ id: 'u1', roles: ['admin'] }),
      onSubscribe: () => { throw new Error('Unexpected subscription'); },
    });
    expect((await app.handle(new Request('http://localhost/sse/private'))).status).toBe(403);
  });

  test('V01: shared policy hook is authoritative for authenticated SSE and null denies', async () => {
    const app = createApp({
      config: testConfig,
      policy: ({ principal }) => principal !== null && principal.id === 'allowed',
    });
    registerSseChannel(app, {
      path: '/sse/auth-check',
      delivery: 'local',
      policy: 'authenticated',
      resolvePrincipal(req) {
        const id = req.headers.get('x-principal');
        return id ? { id, roles: ['admin'] } : null;
      },
      onSubscribe(ctx) {
        ctx.send({ data: 'ok' });
        ctx.close();
      },
    });

    const anonymous = await app.handle(new Request('http://localhost/sse/auth-check'));
    expect(anonymous.status).toBe(401);
    expect((await anonymous.json() as { message: string }).message).toContain('Authentication is required');

    const blocked = await app.handle(new Request('http://localhost/sse/auth-check', {
      headers: { 'x-principal': 'blocked' },
    }));
    expect(blocked.status).toBe(403);
    expect((await blocked.json() as { message: string }).message).toContain('lacks the required policy');

    const allowed = await app.handle(new Request('http://localhost/sse/auth-check', {
      headers: { 'x-principal': 'allowed' },
    }));
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toContain('data: ok');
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

  test('waits for late async userCleanup when shutdown aborts before onSubscribe resolves', async () => {
    const app = createApp({ config: testConfig });
    let userCleanups = 0;
    let userCleanupFinished = false;
    let releaseSubscribe!: () => void;
    let releaseCleanup!: () => void;

    const subscribeGate = new Promise<void>((resolve) => {
      releaseSubscribe = resolve;
    });
    const cleanupGate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });

    const sse = registerSseChannel(app, {
      path: '/sse/slow-subscribe',
      delivery: 'local',
      async onSubscribe() {
        await subscribeGate;
        return async () => {
          userCleanups += 1;
          await cleanupGate;
          userCleanupFinished = true;
        };
      },
    });

    const res = await app.handle(new Request('http://localhost/sse/slow-subscribe'));
    expect(res.status).toBe(200);
    // Wait a tick so ReadableStream.start() tracks the SSE stream and enters onSubscribe.
    await new Promise((r) => setTimeout(r, 15));
    expect(app.realtime.activeCounts()).toEqual({ ws: 0, sse: 1 });

    // Start shutdown while onSubscribe is still pending.
    let shutdownSettled = false;
    const shutdownPromise = app.shutdown({ timeoutMs: 2_000 }).then((report) => {
      shutdownSettled = true;
      return report;
    });

    // Release onSubscribe so it returns the async cleanup callback.
    releaseSubscribe();
    await new Promise((r) => setTimeout(r, 20));
    expect(userCleanups).toBe(1);
    expect(userCleanupFinished).toBe(false);
    expect(shutdownSettled).toBe(false);

    // Release async cleanup; shutdown must now resolve with forcedClose: false.
    releaseCleanup();
    const report = await shutdownPromise;
    expect(userCleanupFinished).toBe(true);
    expect(userCleanups).toBe(1);
    expect(sse.metrics.cleanupCalls).toBe(1);
    expect(sse.metrics.activeStreams).toBe(0);
    expect(report.drainedSse).toBe(1);
    expect(report.forcedClose).toBe(false);
  });
});
