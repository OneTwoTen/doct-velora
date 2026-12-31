import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import type {
  Principal,
  PolicyHook,
  RegisteredRoute,
  RenderContext,
  StructuredRouteError,
  VeloraConfig,
  VeloraRenderer,
} from '@doct-velora/core';
import { evaluatePolicy } from '@doct-velora/core';
import { serializePayload } from './csr-shell';
import { escapeHtml as escapeSeoHtml, precomputeSeoTags } from './seo';
import { resolveClientAssets } from './vite-environment';

const textEncoder = new TextEncoder();
const htmlHeaders = { 'content-type': 'text/html; charset=utf-8' } as const;
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8' } as const;
const ssrErrorComment = '<!-- VELORA_SSR_ERROR -->';
const ssrErrorBytes = textEncoder.encode(ssrErrorComment);
const timeoutSentinel = Symbol('velora-loader-timeout');
const requestAbortSentinel = Symbol('velora-request-aborted');

interface ShellFragments {
  readonly opening: Uint8Array;
  readonly closing: Uint8Array;
}

const shellCache = new WeakMap<RegisteredRoute, ShellFragments>();

/** Cache escaped head/tail bytes per route; avoids repeated SEO escaping, asset joins and encoding. */
function getShellFragments(route: Readonly<RegisteredRoute>, ctx: RenderContext, options: {
  readonly manifestPath?: '.vite/manifest.json';
}): ShellFragments {
  const cached = shellCache.get(route);
  if (cached !== undefined) return cached;

  const hydration = route.config.hydration === true;
  const assets = resolveClientAssets({
    config: ctx.config,
    rootDir: ctx.config.rootDir,
    hydration,
    manifestPath: options.manifestPath,
  });
  const headMarkers = precomputeSeoTags(route.config.seo);
  const styleTags = assets.styles.map((href) => `<link rel="stylesheet" href="${escapeSeoHtml(href)}">`).join('');
  const scriptTags = assets.scripts.map((src) => `<script type="module" src="${escapeSeoHtml(src)}"></script>`).join('');
  const opening = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${headMarkers}${styleTags}</head><body><main><div id="velora-root"${hydration ? ' data-velora-hydration-boundary="true"' : ''}>`;
  const closing = hydration
    ? `${scriptTags}</body></html>`
    : `</div></main>${scriptTags}</body></html>`;
  const fragments: ShellFragments = {
    opening: textEncoder.encode(opening),
    closing: textEncoder.encode(closing),
  };
  shellCache.set(route, fragments);
  return fragments;
}

export interface SsrResult {
  readonly status: 200;
  readonly headers: { readonly 'content-type': 'text/html; charset=utf-8' };
  readonly body: ReadableStream<Uint8Array>;
}

export type { StructuredRouteError };

export interface PrepareSsrContext {
  readonly config: Readonly<VeloraConfig>;
  readonly principal: unknown;
  readonly policyHook?: PolicyHook;
  readonly params?: Readonly<Record<string, string>>;
}

export type PrepareSsrResult =
  | { readonly ok: true; readonly context: RenderContext }
  | { readonly ok: false; readonly error: StructuredRouteError; readonly response: Response };

function errorResponse(error: StructuredRouteError): Response {
  return new Response(JSON.stringify(error), {
    status: error.status,
    headers: {
      ...jsonHeaders,
      vary: 'x-velora-data, Accept',
    },
  });
}

/** Pre-flight: resolve policy + loader with timeout BEFORE opening the stream (FR-007/FR-008, R-03). */
export async function prepareSsr(
  request: Request,
  route: Readonly<RegisteredRoute>,
  ctx: PrepareSsrContext,
): Promise<PrepareSsrResult> {
  const principal = (ctx.principal ?? null) as Principal | null;
  const decision = await evaluatePolicy({
    principal,
    policy: route.metadata.policy,
    request,
    policyHook: ctx.policyHook,
  });
  if (!decision.allowed) {
    const error: StructuredRouteError = {
      code: 'VELORA_POLICY_DENIED',
      status: decision.status,
      message: decision.status === 401
        ? 'Authentication is required for this route.'
        : 'Principal lacks the required policy for this route.',
      hint: decision.status === 401
        ? 'Authenticate through the mounted Elysia auth plugin.'
        : 'Use a principal with the required policy role.',
    };
    return { ok: false, error, response: errorResponse(error) };
  }

  const timeoutMs = route.config.loaderTimeoutMs ?? ctx.config.loaderTimeoutMs ?? 5000;
  const controller = new AbortController();
  let timedOut = false;
  let onRequestAbort: (() => void) | undefined;
  try {
    if (request.signal.aborted) throw requestAbortSentinel;
    const first = route.loader({
      request,
      params: ctx.params ?? {},
      principal,
      signal: controller.signal,
    });
    // Sync (non-thenable) loaders need no timer, abort listener, or extra await.
    if (typeof (first as PromiseLike<unknown> | null)?.then !== 'function') {
      return { ok: true, context: { config: ctx.config, route, data: first, principal } };
    }
    let rejectOnAbort!: (reason: unknown) => void;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectOnAbort = reject;
    });
    onRequestAbort = () => {
      const reason = request.signal.reason ?? 'velora-request-aborted';
      rejectOnAbort(requestAbortSentinel);
      controller.abort(reason);
    };
    if (request.signal.aborted) {
      onRequestAbort();
    } else {
      request.signal.addEventListener('abort', onRequestAbort, { once: true });
    }
    const loaderPromise = Promise.resolve(first);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(timeoutSentinel);
        controller.abort('velora-loader-timeout');
      }, timeoutMs);
    });
    let data: unknown;
    try {
      data = await Promise.race([loaderPromise, timeoutPromise, abortPromise]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return {
      ok: true,
      context: { config: ctx.config, route, data, principal },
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
    } else if (caught === timeoutSentinel || timedOut) {
      error = {
        code: 'VELORA_LOADER_TIMEOUT',
        status: 408,
        message: 'The route loader exceeded its declared timeout.',
        hint: 'Reduce loader work or raise loaderTimeoutMs in route config.',
      };
    } else if (caught === requestAbortSentinel || controller.signal.aborted || request.signal.aborted) {
      error = {
        code: 'VELORA_LOADER_TIMEOUT',
        status: 408,
        message: 'The route loader was aborted before completing.',
        hint: 'Check request cancellation or loader abort handling.',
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
    if (onRequestAbort !== undefined) {
      request.signal.removeEventListener('abort', onRequestAbort);
    }
  }
}

/** Implements VeloraRenderer with React 19.3.1 renderToReadableStream, pull backpressure, and cancel propagation. */
export function createReactRenderer(options: {
  readonly manifestPath?: '.vite/manifest.json';
} = {}): VeloraRenderer {
  return {
    render(request: Request, ctx: RenderContext): ReadableStream<Uint8Array> {
      const fragments = getShellFragments(ctx.route, ctx, options);
      const hydration = ctx.route.config.hydration === true;
      const Page = ctx.route.Page as (props: unknown) => unknown;
      const payloadClosing = hydration
        ? textEncoder.encode(`</div></main><script type="application/json" id="velora-data">${serializePayload(ctx.data)}</script>`)
        : undefined;
      const rootElement = createElement(Page as never, ctx.data as never);

      let failed = false;
      let cancelled = false;
      let openingSent = false;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      let streamFinished = false;

      const cleanupReader = async (reason?: unknown) => {
        if (reader !== null) {
          const active = reader;
          reader = null;
          await active.cancel(reason).catch(() => {});
        }
      };

      const onRequestAbort = () => {
        cancelled = true;
        void cleanupReader(request.signal.reason ?? 'velora-request-aborted');
      };
      if (request.signal.aborted) {
        cancelled = true;
      } else {
        request.signal.addEventListener('abort', onRequestAbort, { once: true });
      }

      const finalize = (controller: ReadableStreamDefaultController<Uint8Array>) => {
        request.signal.removeEventListener('abort', onRequestAbort);
        if (cancelled) return;
        if (failed) controller.enqueue(ssrErrorBytes);
        if (payloadClosing !== undefined) controller.enqueue(payloadClosing);
        controller.enqueue(fragments.closing);
        controller.close();
      };

      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (cancelled) {
            await cleanupReader('velora-stream-cancelled');
            try { controller.close(); } catch { /* stream already closed or errored */ }
            return;
          }
          if (!openingSent) {
            openingSent = true;
            controller.enqueue(fragments.opening);
          }
          if (reader === null && !streamFinished) {
            try {
              const stream = await renderToReadableStream(rootElement as Parameters<typeof renderToReadableStream>[0], {
                signal: request.signal,
                onError() {
                  failed = true;
                  return ssrErrorComment;
                },
              });
              if (cancelled) {
                await stream.cancel('velora-stream-cancelled').catch(() => {});
                return;
              }
              reader = stream.getReader();
            } catch {
              failed = true;
              streamFinished = true;
              finalize(controller);
              return;
            }
          }
          if (reader !== null) {
            try {
              const next = await reader.read();
              if (cancelled) {
                await cleanupReader('velora-stream-cancelled');
                return;
              }
              if (next.done) {
                reader = null;
                streamFinished = true;
                finalize(controller);
                return;
              }
              controller.enqueue(next.value);
            } catch {
              failed = true;
              reader = null;
              streamFinished = true;
              finalize(controller);
            }
          }
        },
        async cancel(reason) {
          cancelled = true;
          request.signal.removeEventListener('abort', onRequestAbort);
          await cleanupReader(reason);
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
    headers: htmlHeaders,
    body: renderer.render(request, ctx),
  };
}
