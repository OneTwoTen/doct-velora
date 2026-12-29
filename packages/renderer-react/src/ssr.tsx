import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import type {
  Principal,
  RegisteredRoute,
  RenderContext,
  StructuredRouteError,
  VeloraConfig,
  VeloraRenderer,
} from '@doct-velora/core';
import { serializePayload } from './csr-shell';
import { renderSeoTags } from './seo';
import { resolveClientAssets } from './vite-environment';

export interface SsrResult {
  readonly status: 200;
  readonly headers: { readonly 'content-type': 'text/html; charset=utf-8' };
  readonly body: ReadableStream<Uint8Array>;
}

export type { StructuredRouteError };

export interface PrepareSsrContext {
  readonly config: Readonly<VeloraConfig>;
  readonly principal: unknown;
  readonly policyHook?: unknown;
}

export type PrepareSsrResult =
  | { readonly ok: true; readonly context: RenderContext }
  | { readonly ok: false; readonly error: StructuredRouteError; readonly response: Response };

function errorResponse(error: StructuredRouteError): Response {
  return new Response(JSON.stringify(error), {
    status: error.status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** Pre-flight: resolve policy + loader with timeout BEFORE opening the stream (FR-007/FR-008, R-03). */
export async function prepareSsr(
  request: Request,
  route: Readonly<RegisteredRoute>,
  ctx: PrepareSsrContext,
): Promise<PrepareSsrResult> {
  const policy = route.metadata.policy ?? 'public';
  const principal = (ctx.principal ?? null) as Principal | null;
  if (policy !== 'public' && principal === null) {
    const error: StructuredRouteError = {
      code: 'VELORA_POLICY_DENIED',
      status: 401,
      message: 'Authentication is required for this route.',
      hint: 'Authenticate through the mounted Elysia auth plugin.',
    };
    return { ok: false, error, response: errorResponse(error) };
  }
  if (policy !== 'public' && policy !== 'authenticated') {
    const hook = ctx.policyHook as ((args: { principal: Principal; policy: string; request: Request }) => boolean | Promise<boolean>) | undefined;
    const roles = principal?.roles ?? [];
    const allowed = hook === undefined ? roles.includes(policy) : await hook({ principal: principal!, policy, request });
    if (!allowed) {
      const error: StructuredRouteError = {
        code: 'VELORA_POLICY_DENIED',
        status: 403,
        message: 'Principal lacks the required policy for this route.',
        hint: 'Use a principal with the required policy role.',
      };
      return { ok: false, error, response: errorResponse(error) };
    }
  }

  const timeoutMs = route.config.loaderTimeoutMs ?? ctx.config.loaderTimeoutMs ?? 5000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('velora-loader-timeout'), timeoutMs);
  try {
    const data = await route.loader({
      request,
      params: {},
      principal,
      signal: controller.signal,
    });
    return {
      ok: true,
      context: Object.freeze({ config: ctx.config, route, data, principal }),
    };
  } catch (caught) {
    const err = caught as { status?: unknown; code?: unknown };
    let error: StructuredRouteError;
    if (err?.status === 404 || err?.code === 'VELORA_ROUTE_INVALID') {
      error = {
        code: 'VELORA_ROUTE_INVALID',
        status: 404,
        message: 'The requested route or resource was not found.',
      };
    } else if (controller.signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) {
      error = {
        code: 'VELORA_LOADER_TIMEOUT',
        status: 408,
        message: 'The route loader exceeded its declared timeout.',
        hint: 'Reduce loader work or raise loaderTimeoutMs in route config.',
      };
    } else {
      error = {
        code: 'VELORA_LOADER_ERROR',
        status: 500,
        message: 'The route loader failed.',
        hint: 'Check server logs; internal details are not exposed to clients.',
      };
    }
    return { ok: false, error, response: errorResponse(error) };
  } finally {
    clearTimeout(timer);
  }
}

/** Implements VeloraRenderer with React 19.3.1 renderToReadableStream and pre-stream status lock-in. */
export function createReactRenderer(options: {
  readonly manifestPath?: '.vite/manifest.json';
} = {}): VeloraRenderer {
  return {
    render(_request: Request, ctx: RenderContext): ReadableStream<Uint8Array> {
      const hydration = ctx.route.config.hydration === true;
      const assets = resolveClientAssets({
        config: ctx.config,
        rootDir: ctx.config.rootDir,
        hydration,
        manifestPath: options.manifestPath,
      });
      const Page = ctx.route.Page as (props: unknown) => unknown;
      const headMarkers = renderSeoTags(ctx.route.config.seo);
      const styleTags = assets.styles.map((href) => `<link rel="stylesheet" href="${href}">`).join('');
      const scriptTags = assets.scripts.map((src) => `<script type="module" src="${src}"></script>`).join('');
      const payloadScript = hydration
        ? `<script type="application/json" id="velora-data">${serializePayload(ctx.data)}</script>`
        : '';
      const opening = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${headMarkers}${styleTags}</head><body><main><div id="velora-root"${hydration ? ' data-velora-hydration-boundary="true"' : ''}>`;
      const closing = `</div></main>${payloadScript}${scriptTags}</body></html>`;
      const rootElement = createElement(Page as never, ctx.data as never);

      return new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode(opening));
          try {
            const stream = await renderToReadableStream(rootElement as Parameters<typeof renderToReadableStream>[0]);
            const reader = stream.getReader();
            for (;;) {
              const next = await reader.read();
              if (next.done) break;
              controller.enqueue(next.value);
            }
            controller.enqueue(encoder.encode(closing));
            controller.close();
          } catch {
            // Post-stream render failure: error boundary + telemetry only, never rewrite status or leak stacks.
            controller.enqueue(encoder.encode(`<!-- Velora server render boundary -->${closing}`));
            controller.close();
          }
        },
      });
    },
  };
}

/** Render HTML from a prepared RenderContext; status 200 was locked before streaming began. */
export async function renderHtml(request: Request, ctx: RenderContext): Promise<SsrResult> {
  const renderer = createReactRenderer();
  return {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: renderer.render(request, ctx),
  };
}
