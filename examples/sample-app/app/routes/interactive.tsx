import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage, SeoMetadata } from '@doct-velora/core';
import { Counter } from '../client/Counter';

export interface InteractiveData {
  readonly initialCount: number;
}

const seo: SeoMetadata = {
  title: 'Velora Sample — Interactive',
  description: 'Route hydration tuỳ chọn: server render sẵn, client hydrate để tương tác.',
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
  tags: ['hydration'],
};

export const loader: RouteLoader<InteractiveData> = async () => ({
  initialCount: 0,
});

// Server render đúng cây component mà client hydrateRoot sẽ render (không hydration mismatch).
export const Page: RoutePage<InteractiveData> = (_data: InteractiveData) => <Counter />;
