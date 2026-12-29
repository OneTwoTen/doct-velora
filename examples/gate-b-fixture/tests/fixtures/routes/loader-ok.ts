import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage } from '@doct-velora/core';

export const config: RouteConfig = {
  path: '/loader-ok',
  method: 'GET',
  hydration: false,
  seo: { title: 'Loader OK', description: 'Successful loader fixture', canonical: '/loader-ok' },
};
export const metadata: RouteMetadata = { policy: 'public', scope: 'scoped' };
export const loader: RouteLoader<{ ok: true }> = () => ({ ok: true });
export const Page: RoutePage<{ ok: true }> = () => 'ok';
