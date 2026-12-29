import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage, SeoMetadata } from '@doct-velora/core';
import { InteractiveBoundary } from '../client/InteractiveBoundary';

export interface InteractiveData {
  readonly heading: string;
  readonly items: readonly { readonly id: string; readonly title: string }[];
}

const seo: SeoMetadata = {
  title: 'Gate B Interactive — Opt-In Hydration',
  description: 'Opt-in CSR hydration shell with declared hydration boundary.',
  canonical: '/interactive',
};

export const config: RouteConfig = {
  path: '/interactive',
  method: 'GET',
  hydration: true,
  seo,
};

export const metadata: RouteMetadata = {
  policy: 'public',
  scope: 'scoped',
  title: 'Interactive',
  tags: ['hydration', 'csr'],
};

export const loader: RouteLoader<InteractiveData> = async () => ({
  heading: seo.title,
  items: [{ id: 'interactive-1', title: '<Counter>' }],
});

// Server renders the exact same component tree as client hydrateRoot (0 mismatches).
export const Page: RoutePage<InteractiveData> = (_data: InteractiveData) => <InteractiveBoundary />;
