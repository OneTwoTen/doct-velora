import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage, SeoMetadata } from '@doct-velora/core';
import { formatItemLabel } from '../../shared/helpers/data';
import type { FixtureItem } from '../../shared/contracts';

export interface HomeData {
  readonly heading: string;
  readonly labels: readonly string[];
}

const seo: SeoMetadata = {
  title: 'Gate B Home — SEO Crawlable',
  description: 'Zero-JS streaming SSR home route with SEO metadata in initial HTML.',
  canonical: '/home',
};

export const config: RouteConfig = {
  path: '/home',
  method: 'GET',
  hydration: false,
  seo,
};

export const metadata: RouteMetadata = {
  policy: 'public',
  scope: 'scoped',
  title: 'Home',
  tags: ['ssr', 'zero-js'],
};

export const loader: RouteLoader<HomeData> = async () => {
  const items: readonly FixtureItem[] = [
    { id: 'home-1', title: 'Streaming SSR', description: 'Initial HTML bytes' },
  ];
  return { heading: seo.title, labels: items.map(formatItemLabel) };
};

export const Page: RoutePage<HomeData> = (data: HomeData) => (
  <article>
    <h1>{data.heading}</h1>
    <p>{data.labels.join(', ')}</p>
  </article>
);
