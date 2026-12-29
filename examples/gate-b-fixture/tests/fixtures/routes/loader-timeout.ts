import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage } from '@doct-velora/core';

export const config: RouteConfig = {
  path: '/loader-timeout',
  method: 'GET',
  hydration: false,
  loaderTimeoutMs: 20,
  seo: { title: 'Loader Timeout', description: 'Timing-out loader fixture', canonical: '/loader-timeout' },
};
export const metadata: RouteMetadata = { policy: 'public', scope: 'scoped' };
export const loader: RouteLoader<{ ok: boolean }> = ({ signal }) =>
  new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    setTimeout(() => resolve({ ok: true }), 200);
  });
export const Page: RoutePage<{ ok: boolean }> = () => 'timeout';
