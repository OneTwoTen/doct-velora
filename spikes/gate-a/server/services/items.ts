/**
 * Deterministic in-memory `API Item` fixture (Constitution Principle VI).
 * Shape is strictly `id`, `title`, `status` per spec Key Entities.
 * No shared mutable global state: each call to `createItemsService()` returns
 * an isolated, per-instance fixture snapshot.
 */

export type ItemStatus = 'active' | 'archived' | 'pending';

export interface APIItem {
  id: number;
  title: string;
  status: ItemStatus;
}

const FIXTURE: readonly APIItem[] = Object.freeze([
  { id: 1, title: 'Alpha item', status: 'active' },
  { id: 2, title: 'Beta item', status: 'pending' },
  { id: 3, title: 'Gamma item', status: 'archived' },
]);

export interface ItemsService {
  /** Returns a fresh copy of the deterministic fixture. */
  list(): APIItem[];
  /** Looks up an item by id, or `undefined` when absent. */
  findById(id: number): APIItem | undefined;
}

export function createItemsService(fixture: readonly APIItem[] = FIXTURE): ItemsService {
  const snapshot: readonly APIItem[] = Object.freeze(
    fixture.map((item) => Object.freeze({ ...item })),
  );

  return {
    list(): APIItem[] {
      return snapshot.map((item) => ({ ...item }));
    },
    findById(id: number): APIItem | undefined {
      const found = snapshot.find((item) => item.id === id);
      return found ? { ...found } : undefined;
    },
  };
}
