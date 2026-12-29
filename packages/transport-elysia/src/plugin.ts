import { Elysia } from 'elysia';
import type { RegisteredRoute, VeloraConfig } from '@doct-velora/core';
import { DEFAULT_BUILD_CONFIG, DEFAULT_CLI_CONFIG } from '@doct-velora/core';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import type { PolicyHook } from './auth-policy';

export interface VeloraPluginState {
  readonly routes: readonly RegisteredRoute[];
  readonly config?: Readonly<import('@doct-velora/core').VeloraConfig>;
  readonly policyHook?: PolicyHook;
}

const htmlResponseInit = {
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
} as const;

const fallbackConfig: Readonly<VeloraConfig> = {
  name: '@doct-velora/core',
  rootDir: process.cwd(),
  loaderTimeoutMs: 5000,
  build: DEFAULT_BUILD_CONFIG,
  cli: DEFAULT_CLI_CONFIG,
};

/**
 * Framework Elysia plugin with `.as('scoped')` default (ADR-01 / ADR-08).
 * Static route registration delegates entirely to Elysia; no custom HTTP router.
 * SSR routes run pre-flight `prepareSsr` (status locked before stream) and stream via React 19.
 */
export function veloraPlugin(state: VeloraPluginState = { routes: [] }): Elysia {
  const plugin = new Elysia({ name: 'doct-velora-plugin' }).as('scoped');
  const renderer = createReactRenderer();

  const registerRoute = (route: RegisteredRoute) => {
    const path = route.config.path;
    const method = route.config.method ?? 'GET';
    const handler = async (ctx: { request: Request; principal?: unknown }) => {
      const prepared = await prepareSsr(ctx.request, route, {
        config: state.config ?? fallbackConfig,
        principal: ctx.principal ?? null,
        ...(state.policyHook === undefined ? {} : { policyHook: state.policyHook }),
      });
      if (!prepared.ok) return prepared.response;
      return new Response(renderer.render(ctx.request, prepared.context), htmlResponseInit);
    };
    switch (method) {
      case 'POST': plugin.post(path, handler); break;
      case 'PUT': plugin.put(path, handler); break;
      case 'PATCH': plugin.patch(path, handler); break;
      case 'DELETE': plugin.delete(path, handler); break;
      default: plugin.get(path, handler); break;
    }
  };

  for (const route of state.routes) {
    registerRoute(route);
  }

  return plugin;
}
