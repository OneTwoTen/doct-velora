import { readFileSync, existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { createApp, treaty } from '@doct-velora/transport-elysia';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { authPlugin, policyPlugin } from './auth-policy/plugins';

export const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: import.meta.dir + '/..',
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: {
    singleSource: 'bun',
    exposeToClientPrefix: 'VITE_',
    forbidInClient: ['VELORA_SERVER_SECRET'],
  },
});

// Registry resolved exactly once at startup (FR-005, Principle V).
export const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const renderer = createReactRenderer();

// Static assembly preserves `typeof secured` for treaty<App> (ADR-06).
export const secured = createApp({ config, registry })
  .native()
  .use(authPlugin)
  .use(policyPlugin)
  .use(createApp({ config, registry }).plugin())
  .get('/health', () => ({ ok: true as const }))
  .get('/api/items', () => ({
    ok: true as const,
    items: [{ id: 'item-1', title: 'Typed API', description: 'Eden inferred response' }],
  }), { policy: 'authenticated' })
  .get('/api/admin', () => ({ ok: true as const, restricted: true as const }), { policy: 'admin' })
  .get('/assets/:file', ({ params, set }) => {
    const assetPath = resolve(config.rootDir, 'dist/client/assets', params.file);
    if (!existsSync(assetPath)) {
      set.status = 404;
      return 'Not Found';
    }
    set.headers['content-type'] = extname(assetPath) === '.js' ? 'text/javascript; charset=utf-8' : 'application/octet-stream';
    return readFileSync(assetPath);
  });

export type App = typeof secured;
export const client = treaty<App>('http://127.0.0.1:3000');

export async function startFixtureServer(options: { port?: number; hostname?: string } = {}) {
  const port = options.port ?? 3000;
  const hostname = options.hostname ?? '127.0.0.1';
  const instance = secured.listen({ port, hostname });
  const actualPort = (instance.server?.port as number | undefined) ?? port;
  return {
    port: actualPort,
    async stop(): Promise<void> {
      await instance.stop();
    },
  };
}

export { prepareSsr, renderer };
