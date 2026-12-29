import type { RouteConfig, RouteLoader, RouteMetadata, RoutePage, SeoMetadata } from '@doct-velora/core';
import { formatItemLabel, selectVisibleItems } from '../../shared/helpers/data';
import type { FixtureItem } from '../../shared/contracts';

export interface PlaceholderData {
  readonly title: string;
  readonly labels: readonly string[];
}

const seo: SeoMetadata = {
  title: 'Gate B Fixture Placeholder',
  description: 'Isolated placeholder route module for Gate B Phase 2 foundation.',
  canonical: '/placeholder',
};

export const config: RouteConfig = {
  path: '/placeholder',
  method: 'GET',
  hydration: false,
  seo,
};

export const metadata: RouteMetadata = {
  policy: 'public',
  scope: 'scoped',
  title: 'Placeholder',
  tags: ['foundation', 'placeholder'],
};

export const loader: RouteLoader<PlaceholderData> = async () => {
  const items: readonly FixtureItem[] = [
    { id: 'seed-1', title: 'Foundation', description: 'Phase 2 skeleton' },
  ];
  return {
    title: seo.title,
    labels: selectVisibleItems(items).map(formatItemLabel),
  };
};

export const Page: RoutePage<PlaceholderData> = (data: PlaceholderData) =>
  `${data.title}: ${data.labels.join(', ')}`;
