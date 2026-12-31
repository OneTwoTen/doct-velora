import { Elysia } from 'elysia';
import type { RegisteredRoute, SoftNavPayload, VeloraConfig } from '@doct-velora/core';
import { DEFAULT_BUILD_CONFIG, DEFAULT_CLI_CONFIG } from '@doct-velora/core';
import { createReactRenderer, prepareSsr } from '@doct-velora/renderer-react';
import type { PolicyHook } from './auth-policy';

export interface VeloraPluginState {
  readonly routes: readonly RegisteredRoute[];
  readonly config?: Readonly<import('@doct-velora/core').VeloraConfig>;
  readonly policyHook?: PolicyHook;
}

const VARY_HEADER = 'x-velora-data, Accept';

const htmlResponseInit = {
  status: 200,
  headers: {
    'content-type': 'text/html; charset=utf-8',
    vary: VARY_HEADER,
  },
} as const;

const jsonResponseHeaders = {
  'content-type': 'application/json; charset=utf-8',
  vary: VARY_HEADER,
} as const;

const fallbackConfig: Readonly<VeloraConfig> = {
  name: '@doct-velora/core',
  rootDir: process.cwd(),
  loaderTimeoutMs: 5000,
  build: DEFAULT_BUILD_CONFIG,
  cli: DEFAULT_CLI_CONFIG,
};

function isSoftNavRequest(request: Request): boolean {
  return request.headers.get('x-velora-data') === '1';
}

function isUnsafeDataPath(rawPath: string): boolean {
  if (!rawPath || !rawPath.startsWith('/') || rawPath.startsWith('//')) return true;
  if (rawPath.includes('\\') || /[\u0000-\u001f\u007f]/.test(rawPath)) return true;
  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return true;
  }
  if (decoded.includes('..') || decoded.includes('\\')) return true;
  return false;
}

/**
 * Framework Elysia plugin with `.as('scoped')` default (ADR-01 / ADR-08).
 * Static route registration delegates entirely to Elysia; no custom HTTP router.
 * SSR routes run pre-flight `prepareSsr` (status locked before stream) and stream via React 19.
 * Soft-nav requests (`x-velora-data: 1`) return structured JSON payloads through the same PolicyHook.
 */
export function veloraPlugin(state: VeloraPluginState = { routes: [] }): Elysia {
  const plugin = new Elysia({ name: 'doct-velora-plugin' }).as('scoped');
  const renderer = createReactRenderer();

  const registerRoute = (route: RegisteredRoute) => {
    const path = route.config.path;
    const method = route.config.method ?? 'GET';
    const handler = async (ctx: {
      request: Request;
      params?: Record<string, string | undefined>;
      principal?: unknown;
    }) => {
      let normalizedParams: Record<string, string> | undefined;
      if (ctx.params) {
        const entries = Object.entries(ctx.params);
        if (entries.length > 0) {
          normalizedParams = {};
          for (let i = 0; i < entries.length; i += 1) {
            const [k, v] = entries[i]!;
            if (typeof v === 'string') {
              if (v.includes('%')) {
                try {
                  normalizedParams[k] = decodeURIComponent(v);
                } catch {
                  normalizedParams[k] = v;
                }
              } else {
                normalizedParams[k] = v;
              }
            }
          }
        }
      }
      const prepared = await prepareSsr(ctx.request, route, {
        config: state.config ?? fallbackConfig,
        principal: ctx.principal ?? null,
        ...(normalizedParams === undefined ? {} : { params: normalizedParams }),
        ...(state.policyHook === undefined ? {} : { policyHook: state.policyHook }),
      });
      if (!prepared.ok) return prepared.response;
      if (isSoftNavRequest(ctx.request)) {
        const data = prepared.context.data as { __veloraRedirect?: unknown } | null | undefined;
        const payload: SoftNavPayload = {
          schemaVersion: 1,
          routeKey: route.key,
          status: 200,
          data: prepared.context.data,
          seo: route.config.seo,
          ...(typeof data?.__veloraRedirect === 'string' ? { redirect: data.__veloraRedirect } : {}),
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: jsonResponseHeaders,
        });
      }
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

  // Optional query-based soft-nav endpoint delegating directly to Elysia's own router.
  plugin.get('/__velora/data', async ({ request }) => {
    const reqUrl = new URL(request.url);
    const targetPath = reqUrl.searchParams.get('path') ?? '';
    if (isUnsafeDataPath(targetPath) || targetPath.startsWith('/__velora/data')) {
      return new Response(
        JSON.stringify({
          code: 'VELORA_ROUTE_INVALID',
          status: 400,
          message: 'Invalid or unsafe soft-navigation data path.',
        }),
        { status: 400, headers: jsonResponseHeaders },
      );
    }
    const headers = new Headers(request.headers);
    headers.set('x-velora-data', '1');
    const delegatedUrl = new URL(targetPath, reqUrl.origin).toString();
    const delegated = new Request(delegatedUrl, {
      method: 'GET',
      headers,
      signal: request.signal,
    });
    const res = await plugin.handle(delegated);
    if (res.status === 404) {
      return new Response(
        JSON.stringify({
          code: 'VELORA_ROUTE_INVALID',
          status: 404,
          message: 'The requested route was not found.',
        }),
        { status: 404, headers: jsonResponseHeaders },
      );
    }
    return res;
  });

  plugin.all('/__velora/data', () =>
    new Response(
      JSON.stringify({
        code: 'VELORA_ROUTE_INVALID',
        status: 405,
        message: 'Only GET is supported for soft-navigation data requests.',
      }),
      { status: 405, headers: { ...jsonResponseHeaders, allow: 'GET' } },
    ),
  );

  return plugin;
}
