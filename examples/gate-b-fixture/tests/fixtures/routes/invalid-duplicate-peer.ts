import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage } from '@doct-velora/core';

export const config: RouteConfig = {
  path: '/home',
  method: 'GET',
  hydration: false,
  seo: { title: 'Duplicate Peer', description: 'Duplicate key peer fixture', canonical: '/home' },
};
export const metadata: RouteMetadata = { policy: 'public', scope: 'scoped' };
export const loader: RouteLoader<{ ok: boolean }> = () => ({ ok: true });
export const Page: RoutePage<{ ok: boolean }> = () => 'duplicate peer';
