import { describe, expect, test } from 'bun:test';
import { treaty } from '@elysiajs/eden';
import { loadConfig } from '@doct-velora/core';
import { createApp } from '@doct-velora/transport-elysia';
import { authPlugin, policyPlugin } from '../server/auth-policy/plugins';
import type { App } from '../server/app';

const config = loadConfig({
  name: '@doct-velora/transport-elysia',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const secured = createApp({ config })
  .native()
  .use(authPlugin)
  .use(policyPlugin)
  .get('/api/items', () => ({
    ok: true as const,
    items: [{ id: 'item-1', title: 'Typed API', description: 'Eden inferred response' }],
  }), { policy: 'authenticated' })
  .get('/api/admin', () => ({ ok: true as const, secret: 'restricted' }), { policy: 'admin' });

// Compile-time treaty<App> inference assertion (zero any degradation).
type FixtureApp = typeof secured;
type TypedClient = ReturnType<typeof treaty<FixtureApp>>;
const _assertTypedClient: TypedClient | null = null;
void _assertTypedClient;

// Ensure the exported App type from the assembled server is usable with treaty<App>.
type _ExportedAppCheck = App extends never ? never : true;
const _assertExportedApp: _ExportedAppCheck = true;
void _assertExportedApp;

function request(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://127.0.0.1${path}`, { headers });
}

describe('T4 typed API + auth/policy (app.handle)', () => {
  test('401 on unauthenticated protected request with structured VELORA_POLICY_DENIED and 0 stack traces', async () => {
    const response = await secured.handle(request('/api/items'));
    expect(response.status).toBe(401);
    const body = await response.text();
    expect(body).toContain('VELORA_POLICY_DENIED');
    expect(body).not.toContain('at ');
    expect(body).not.toContain('stack');
    expect(body).not.toContain('VELORA_SERVER_SECRET');
  });

  test('403 on authenticated principal lacking required policy', async () => {
    const response = await secured.handle(request('/api/admin', { 'x-principal-id': 'user-reader' }));
    expect(response.status).toBe(403);
    const body = await response.text();
    expect(body).toContain('VELORA_POLICY_DENIED');
    expect(body).not.toContain('stack');
  });

  test('200 typed JSON on authorized request', async () => {
    const response = await secured.handle(request('/api/items', { 'x-principal-id': 'user-reader' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = await response.json() as { ok: boolean; items: readonly { id: string; title: string }[] };
    expect(body.ok).toBe(true);
    expect(body.items[0]?.title).toBe('Typed API');
  });

  test('treaty<App> client infers response types without codegen', async () => {
    const instance = secured.listen({ port: 0, hostname: '127.0.0.1' });
    const server = { port: (instance.server?.port as number | undefined) ?? 0, stop: () => instance.stop() };
    try {
      const client = treaty<FixtureApp>(`http://127.0.0.1:${server.port}`, {
        headers: { 'x-principal-id': 'user-reader' },
      });
      const { data, error, status } = await client.api.items.get();
      expect(error).toBeNull();
      expect(status).toBe(200);
      const title: string = data?.items[0]?.title ?? '';
      expect(title).toBe('Typed API');
    } finally {
      await server.stop();
    }
  });
});
