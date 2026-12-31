import { useState } from 'react';
import { SiteNav } from '../components/SiteNav';

/** Hydration boundary đã khai báo: SSR và hydrateRoot render markup ban đầu giống hệt. */
export function Counter() {
  const [count, setCount] = useState(0);
  return (
    <>
      <SiteNav />
      <main>
        <h1>Velora Sample — Interactive</h1>
        <p>Trang này có hydration: true nên tải thêm client JS đã build qua Vite.</p>
        <button type="button" onClick={() => setCount((n) => n + 1)}>
          Tăng bộ đếm
        </button>
        <span data-testid="count">Count: {count}</span>
      </main>
    </>
  );
}
