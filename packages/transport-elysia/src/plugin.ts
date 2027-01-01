import { Elysia } from 'elysia';
import type { RegisteredRoute, SoftNavPayload, VeloraConfig } from '@doct-velora/core';
import { DEFAULT_BUILD_CONFIG, DEFAULT_CLI_CONFIG } from '@doct-velora/core';
import { createReactRenderer, prepareSsrFast } from '@doct-velora/renderer-react';
import type { PrepareSsrResult } from '@doct-velora/renderer-react';
import type { PolicyHook } from './auth-policy';

export interface VeloraPluginState {
  readonly routes: readonly RegisteredRoute[];
  readonly config?: Readonly<import('@doct-velora/core').VeloraConfig>;
  readonly policyHook?: PolicyHook;
}

const VARY_HEADER = 'x-velora-data, Accept';
const DATA_DISPATCH_HEADER = 'x-velora-data-dispatch';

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

function isDataEndpointPath(rawPath: string): boolean {
  if (rawPath.startsWith('/__velora/data')) return true;
  try {
    return decodeURIComponent(rawPath).startsWith('/__velora/data');
  } catch {
    return true;
  }
}

/**
 * Elysia 1.4.x assigns `getParent` to a plugin during `.use()`.
 * Dispatching through the mounted parent runs the full middleware chain
 * (derived principals, parent guards) for the rewritten target request.
 */
function mountedApp(plugin: Elysia): Elysia {
  let app = plugin;
  // getParent is internal to Elysia 1.4.34. Cover nested mounts in the integration suite.
  const seen = new Set<Elysia>();
  while (!seen.has(app)) {
    seen.add(app);
    const parent = (app as unknown as { getParent(): Elysia | null }).getParent();
    if (!parent) return app;
    app = parent;
  }
  throw new Error('Circular Elysia plugin mount');
}

function dataRouteInvalid(status: 400 | 404, message: string): Response {
  return new Response(
    JSON.stringify({ code: 'VELORA_ROUTE_INVALID', status, message }),
    { status, headers: jsonResponseHeaders },
  );
}

function normalizeParams(
  raw: Record<string, string | undefined> | undefined,
): Record<string, string> | undefined {
  if (!raw) return undefined;
  let needsCopy = false;
  for (const k in raw) {
    const v = raw[k];
    if (typeof v !== 'string' || v.includes('%')) {
      needsCopy = true;
      break;
    }
  }
  if (!needsCopy) return raw as Record<string, string>;
  const normalized: Record<string, string> = {};
  for (const k in raw) {
    const v = raw[k];
    if (typeof v === 'string') {
      if (v.includes('%')) {
        try {
          normalized[k] = decodeURIComponent(v);
        } catch {
          normalized[k] = v;
        }
      } else {
        normalized[k] = v;
      }
    }
  }
  return normalized;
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
  // Match inside this plugin first. A query must never invoke unrelated native GET handlers.
  const pendingTargets = new WeakSet<Request>();

  const registerRoute = (route: RegisteredRoute) => {
    const path = route.config.path;
    const method = route.config.method ?? 'GET';
    const softNavPrefix = `{"schemaVersion":1,"routeKey":${JSON.stringify(route.key)},"status":200,"data":`;
    const softNavSuffix = `,"seo":${JSON.stringify(route.config.seo)}}`;
    const finalizeResponse = (request: Request, prepared: PrepareSsrResult): Response => {
      if (!prepared.ok) return prepared.response;
      if (isSoftNavRequest(request)) {
        const rawData = prepared.context.data;
        const data = rawData as { __veloraRedirect?: unknown } | null | undefined;
        if (rawData !== undefined && typeof data?.__veloraRedirect !== 'string') {
          return new Response(`${softNavPrefix}${JSON.stringify(rawData)}${softNavSuffix}`, {
            status: 200,
            headers: jsonResponseHeaders,
          });
        }
        const payload: SoftNavPayload = {
          schemaVersion: 1,
          routeKey: route.key,
          status: 200,
          data: rawData,
          seo: route.config.seo,
          ...(typeof data?.__veloraRedirect === 'string' ? { redirect: data.__veloraRedirect } : {}),
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: jsonResponseHeaders,
        });
      }
      return new Response(renderer.render(request, prepared.context), htmlResponseInit);
    };
    const handler = (ctx: {
      request: Request;
      params?: Record<string, string | undefined>;
      principal?: unknown;
    }): Response | Promise<Response> => {
      if (pendingTargets.delete(ctx.request)) {
        const app = mountedApp(plugin);
        if (app !== plugin) return app.handle(ctx.request);
      }
      const normalizedParams = normalizeParams(ctx.params);
      const prepared = prepareSsrFast(ctx.request, route, {
        config: state.config ?? fallbackConfig,
        principal: ctx.principal ?? null,
        ...(normalizedParams === undefined ? {} : { params: normalizedParams }),
        ...(state.policyHook === undefined ? {} : { policyHook: state.policyHook }),
      });
      if (typeof (prepared as PromiseLike<PrepareSsrResult>).then === 'function') {
        return (prepared as Promise<PrepareSsrResult>).then((resolved) => finalizeResponse(ctx.request, resolved));
      }
      return finalizeResponse(ctx.request, prepared as PrepareSsrResult);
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
    if (request.headers.get(DATA_DISPATCH_HEADER) === '1') {
      return dataRouteInvalid(400, 'Recursive soft-navigation data dispatch is not allowed.');
    }
    const reqUrl = new URL(request.url);
    const targetPath = reqUrl.searchParams.get('path') ?? '';
    if (isUnsafeDataPath(targetPath) || isDataEndpointPath(targetPath)) {
      return dataRouteInvalid(400, 'Invalid or unsafe soft-navigation data path.');
    }
    const headers = new Headers(request.headers);
    headers.set('x-velora-data', '1');
    headers.set(DATA_DISPATCH_HEADER, '1');
    const delegatedUrl = new URL(targetPath, reqUrl.origin).toString();
    const delegated = new Request(delegatedUrl, {
      method: 'GET',
      headers,
      signal: request.signal,
    });
    pendingTargets.add(delegated);
    const res = await plugin.handle(delegated);
    if (res.status === 404) {
      return dataRouteInvalid(404, 'The requested route was not found.');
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
