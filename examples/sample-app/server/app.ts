import { readFileSync, existsSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { createApp, treaty } from '@doct-velora/transport-elysia';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import { loadConfig, createRouteRegistryAsync } from '@doct-velora/core';
import { TASKS } from '../shared/data';
import type { HealthResponse, TasksResponse } from '../shared/contracts';
import { authPlugin, policyPlugin } from './auth-policy/plugins';
import {
  DEV_RELOAD_ENABLED,
  DEV_RELOAD_SCRIPT_PATH,
  DEV_RELOAD_STREAM_PATH,
  devReloadScriptResponse,
  devReloadStreamResponse,
  injectDevReloadScript,
} from './dev-reload';

export const config = loadConfig({
  name: 'velora-sample-app',
  rootDir: import.meta.dir + '/..',
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: {
    singleSource: 'bun',
    exposeToClientPrefix: 'VITE_',
    forbidInClient: ['VELORA_SERVER_SECRET'],
  },
});

// Registry resolve đúng một lần ở startup.
export const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const renderer = createReactRenderer();

const baseApp = createApp({ config, registry }).native();

// Live-reload bật mặc định (tắt bằng VELORA_DEV_RELOAD=0): phải đăng ký
// mapResponse global TRƯỚC khi mount plugin để bắt được cả route SSR của Velora.
if (DEV_RELOAD_ENABLED) {
  baseApp.mapResponse({ as: 'global' }, async (context) => {
    const response: unknown = context.response;
    if (!(response instanceof Response)) return;
    if (!(response.headers.get('content-type') ?? '').includes('text/html')) return;
    const html = await response.text();
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(injectDevReloadScript(html), { status: response.status, headers });
  });
}

// Lắp ráp tĩnh để giữ kiểu cho treaty<App> (không cần codegen).
export const app = baseApp
  .use(authPlugin)
  .use(policyPlugin)
  .use(createApp({ config, registry }).plugin())
  .get('/api/health', (): HealthResponse => ({ ok: true, status: 'healthy', app: 'velora-sample-app' }))
  .get('/api/tasks', (): TasksResponse => ({ ok: true, items: TASKS }), { policy: 'authenticated' })
  .get('/api/admin', () => ({ ok: true as const, restricted: true as const }), { policy: 'admin' })
  .get('/assets/:file', ({ params, set }) => {
    const fileName = basename(params.file);
    const assetPath = resolve(config.rootDir, 'dist/client/assets', fileName);
    if (!existsSync(assetPath)) {
      set.status = 404;
      return 'Not Found';
    }
    set.headers['content-type'] = extname(assetPath) === '.js' ? 'text/javascript; charset=utf-8' : 'application/octet-stream';
    return readFileSync(assetPath);
  });

// Route SSE/script mà snippet reload dùng (khi live-reload bật).
if (DEV_RELOAD_ENABLED) {
  app.get(DEV_RELOAD_SCRIPT_PATH, () => devReloadScriptResponse());
  app.get(DEV_RELOAD_STREAM_PATH, ({ request }) => devReloadStreamResponse(request));
}

export type App = typeof app;

/** Typed client (Eden treaty) suy luận type trực tiếp từ App — gọi API không cần codegen. */
export function createSampleClient(baseUrl: string, headers: Record<string, string> = {}) {
  return treaty<App>(baseUrl, { headers });
}

export async function startSampleServer(options: { port?: number; hostname?: string } = {}) {
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const hostname = options.hostname ?? '127.0.0.1';
  const instance = app.listen({ port, hostname });
  const actualPort = (instance.server?.port as number | undefined) ?? port;
  return {
    port: actualPort,
    async stop(): Promise<void> {
      await instance.stop();
    },
  };
}

export { prepareSsr, renderer };

if (import.meta.main) {
  const server = await startSampleServer();
  const shutdown = () => {
    void server.stop().then(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  console.log(`velora-sample-app listening on http://127.0.0.1:${server.port}`);
}
