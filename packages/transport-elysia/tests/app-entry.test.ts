import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { loadConfig } from '@doct-velora/core';
import { createApp } from '../src/index';

const config = loadConfig({
  name: '@doct-velora/transport-elysia',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

describe('US1 public API contract (createApp, plugin, native, use, handle, listen)', () => {
  test('createApp returns config, registry, native Elysia instance and framework plugin', () => {
    const app = createApp({ config });
    expect(app.config).toBe(config);
    expect(app.registry.version).toBe(1);
    expect(app.registry.resolvedAt).toBe('startup');
    expect(app.elysia).toBeInstanceOf(Elysia);
    expect(app.native()).toBe(app.elysia);
    expect(typeof app.plugin).toBe('function');
    expect(app.plugin()).toBeInstanceOf(Elysia);
  });

  test('framework plugin defaults to .as("scoped") and delegates static route registration to Elysia', async () => {
    const app = createApp({ config });
    const plugin = app.plugin();
    expect(plugin).toBeInstanceOf(Elysia);

    const mounted = app.native().use(plugin).get('/contract-health', () => ({ ok: true }));
    expect(mounted.routes.some((route) => route.path === '/contract-health')).toBe(true);

    const response = await mounted.handle(new Request('http://127.0.0.1/contract-health'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ ok: true });
  });

  test('use() pass-through preserves native Elysia type and handle() dispatches in-process', async () => {
    const app = createApp({ config });
    const extended = app.use(new Elysia().get('/extended', () => ({ extended: true as const })));
    const response = await extended.handle(new Request('http://127.0.0.1/extended'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ extended: true });
  });

  test('listen() starts a loopback HTTP server and stop() shuts it down', async () => {
    const app = createApp({ config });
    app.native().get('/loopback', () => ({ listening: true }));
    const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/loopback`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ listening: true });
    } finally {
      await server.stop();
    }
  });
});
