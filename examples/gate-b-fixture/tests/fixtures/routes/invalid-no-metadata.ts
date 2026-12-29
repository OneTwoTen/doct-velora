import type { RouteConfig, RouteLoader, RoutePage } from '@doct-velora/core';

export const config: RouteConfig = {
  path: '/invalid-no-metadata',
  hydration: false,
  seo: { title: 'Missing metadata', description: 'Missing metadata fixture', canonical: '/invalid-no-metadata' },
};
export const loader: RouteLoader<{ ok: boolean }> = () => ({ ok: true });
export const Page: RoutePage<{ ok: boolean }> = () => 'missing metadata';
