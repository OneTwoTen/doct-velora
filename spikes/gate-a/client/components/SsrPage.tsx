import { useState } from 'react';
import type { APIItem } from '../../server/services/items.ts';

export interface SsrPageProps {
  items: APIItem[];
  nonce: string;
}

export function SsrPage({ items }: SsrPageProps) {
  const [filtered, setFiltered] = useState(false);
  const visible = filtered ? items.filter((i) => i.status === 'active') : items;

  return (
    <main>
      <h1>Gate A SSR</h1>
      <p data-testid="ssr-filter-state">{filtered ? 'filtered' : 'all'}</p>
      <button type="button" onClick={() => setFiltered((v) => !v)}>
        Toggle filter
      </button>
      <ul data-testid="ssr-items">
        {visible.map((item) => (
          <li key={item.id} data-testid="ssr-item">
            {item.id}: {item.title} ({item.status})
          </li>
        ))}
      </ul>
    </main>
  );
}
