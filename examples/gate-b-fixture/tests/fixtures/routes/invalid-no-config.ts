import type { RouteLoader, RouteMetadata, RoutePage } from '@doct-velora/core';

export const metadata: RouteMetadata = { policy: 'public', scope: 'scoped' };
export const loader: RouteLoader<{ ok: boolean }> = () => ({ ok: true });
export const Page: RoutePage<{ ok: boolean }> = () => 'missing config';
