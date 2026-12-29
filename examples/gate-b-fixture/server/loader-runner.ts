import type { RegisteredRoute, StructuredRouteError, VeloraConfig } from '@doct-velora/core';

export interface LoadedResult {
  readonly ok: true;
  readonly status: 200;
  readonly data: unknown;
}

export interface FailedResult {
  readonly ok: false;
  readonly error: StructuredRouteError;
}

export type LoaderOutcome = LoadedResult | FailedResult;

/**
 * Pre-flight loader resolution: status is finalized before any HTML stream opens (FR-007/FR-008).
 * Client-visible errors contain stable VELORA_* codes only — 0 stack/env/secret values.
 */
export async function runLoader(
  route: Readonly<RegisteredRoute>,
  ctx: { readonly request: Request; readonly config: Readonly<VeloraConfig> },
): Promise<LoaderOutcome> {
  const timeoutMs = route.config.loaderTimeoutMs ?? ctx.config.loaderTimeoutMs ?? 5000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('velora-loader-timeout'), timeoutMs);

  try {
    const data = await route.loader({
      request: ctx.request,
      params: {},
      principal: null,
      signal: controller.signal,
    });
    return { ok: true, status: 200, data };
  } catch (error) {
    const timedOut = controller.signal.aborted || (error instanceof Error && error.name === 'AbortError');
    return {
      ok: false,
      error: timedOut
        ? {
            code: 'VELORA_LOADER_TIMEOUT',
            status: 408,
            message: 'The route loader exceeded its declared timeout.',
            hint: 'Reduce loader work or raise loaderTimeoutMs in route config.',
          }
        : {
            code: 'VELORA_LOADER_ERROR',
            status: 500,
            message: 'The route loader failed.',
            hint: 'Check server logs for details; error internals are not exposed to clients.',
          },
    };
  } finally {
    clearTimeout(timer);
  }
}
