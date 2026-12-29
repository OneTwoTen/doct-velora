import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage } from '@doct-velora/core';

export const config: RouteConfig = {
  path: '/loader-throw',
  method: 'GET',
  hydration: false,
  seo: { title: 'Loader Throw', description: 'Throwing loader fixture', canonical: '/loader-throw' },
};
export const metadata: RouteMetadata = { policy: 'public', scope: 'scoped' };
export const loader: RouteLoader<{ ok: boolean }> = () => {
  throw new Error('internal stack trace with VELORA_SERVER_SECRET=gate-b-server-only-sentinel-do-not-expose');
};
export const Page: RoutePage<{ ok: boolean }> = () => 'throw';
