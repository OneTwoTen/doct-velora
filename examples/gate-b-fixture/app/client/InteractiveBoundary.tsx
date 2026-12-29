import { useState } from 'react';

/** Declared hydration boundary; SSR and client hydrateRoot render identical initial markup. */
export function InteractiveBoundary() {
  const [count, setCount] = useState(0);
  return (
    <div>
      <p>Gate B Interactive — Opt-In Hydration</p>
      <button id="velora-increment" type="button" onClick={() => setCount((n) => n + 1)}>
        Increment
      </button>
      <span id="velora-count">{count}</span>
    </div>
  );
}
