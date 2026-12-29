import { describe, expect, test } from 'bun:test';
import { loadConfig } from '@doct-velora/core';
import {
  attachSignalShutdown,
  createApp,
  registerSseChannel,
  registerWsChannel,
} from '../src/index';

const testConfig = loadConfig({
  name: '@doct-velora/transport-elysia-shutdown-test',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

describe('Gate D — US4 Graceful Shutdown & Drain (T11)', () => {
  test('drains active WS (1001) and SSE cleanups, rejects new upgrades with 503', async () => {
    const app = createApp({ config: testConfig });
    let sseCleanups = 0;

    registerWsChannel(app, {
      path: '/ws/live',
      delivery: 'local',
      onMessage() {},
    });

    const sse = registerSseChannel(app, {
      path: '/sse/live',
      delivery: 'local',
      onSubscribe(ctx) {
        ctx.send({ event: 'ready', data: '1' });
        return () => {
          sseCleanups += 1;
        };
      },
    });

    const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
    const detachSignals = attachSignalShutdown(app, { timeoutMs: 2_000 });

    try {
      // Open active WS client
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws/live`);
      await new Promise<void>((resolve) => ws.addEventListener('open', () => resolve(), { once: true }));
      const closePromise = new Promise<{ code: number }>((resolve) =>
        ws.addEventListener('close', (ev) => resolve({ code: ev.code }), { once: true }),
      );

      // Open active SSE client
      const sseRes = await fetch(`http://127.0.0.1:${server.port}/sse/live`);
      expect(sseRes.status).toBe(200);
      const reader = sseRes.body!.getReader();
      await reader.read();

      expect(app.realtime.activeCounts()).toEqual({ ws: 1, sse: 1 });

      // Initiate graceful shutdown
      const report = await app.shutdown({ timeoutMs: 2_000 });
      const wsClose = await closePromise;

      expect(wsClose.code).toBe(1001);
      expect(sseCleanups).toBe(1);
      expect(report.drainedWs).toBe(1);
      expect(report.drainedSse).toBe(1);
      expect(report.forcedClose).toBe(false);
      expect(report.durationMs).toBeLessThan(2_000);
      expect(app.realtime.isDraining()).toBe(true);

      // New SSE request while draining is rejected with 503 + retry-after
      const r503 = await app.handle(new Request('http://127.0.0.1/sse/live'));
      expect(r503.status).toBe(503);
      expect(r503.headers.get('retry-after')).toBe('1');
      expect(sse.metrics.drainingRejections).toBe(1);

      await reader.cancel().catch(() => {});
    } finally {
      detachSignals();
    }
  });

  test('reports forcedClose when a tracked cleanup hangs past timeoutMs', async () => {
    const app = createApp({ config: testConfig });
    app.realtime.trackSse({
      abort() {},
      cleanupPromise: new Promise(() => {
        // Intentionally hangs past timeout to test bounded shutdown.
      }),
    });

    const report = await app.shutdown({ timeoutMs: 30 });
    expect(report.drainedSse).toBe(1);
    expect(report.forcedClose).toBe(true);
    expect(report.durationMs).toBeGreaterThanOrEqual(20);
  });
});
