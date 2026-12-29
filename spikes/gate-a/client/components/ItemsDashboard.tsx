import { useEffect, useState } from 'react';
import { treaty } from '@elysiajs/eden';
import type { App } from '../../server/app.ts';

// Type-only import of the Elysia app contract; no server runtime code is bundled.
// Origin is bound at module load in the browser; Eden infers every route from `App`.
const client = treaty<App>(typeof window !== 'undefined' ? window.location.origin : '');

export function ItemsDashboard() {
  const [items, setItems] = useState<{ id: number; title: string; status: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    client.api.items.get().then((res) => {
      if (!active) return;
      if (res.error) {
        setError(`Failed to load items: ${res.status}`);
        return;
      }
      setItems(res.data.items);
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Unknown error');
    });
    return () => { active = false; };
  }, []);

  return (
    <main>
      <h1>Gate A CSR</h1>
      {error ? <p data-testid="csr-error">{error}</p> : null}
      <ul data-testid="csr-items">
        {items.map((item) => (
          <li key={item.id} data-testid="csr-item">
            {item.id}: {item.title} ({item.status})
          </li>
        ))}
      </ul>
    </main>
  );
}
