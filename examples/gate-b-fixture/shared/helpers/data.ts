import type { FixtureItem } from '../contracts';

/** Pure serializable helper usable from both app/ and server/. */
export function formatItemLabel(item: FixtureItem): string {
  return `${item.id}: ${item.title}`;
}

export function selectVisibleItems(items: readonly FixtureItem[]): readonly FixtureItem[] {
  return items.filter((item) => item.description.length > 0);
}
