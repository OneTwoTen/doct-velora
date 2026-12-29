import { hydrateRoot } from 'react-dom/client';
import { InteractiveBoundary } from './InteractiveBoundary';

const boundary = document.getElementById('velora-root');
if (boundary !== null && boundary.getAttribute('data-velora-hydration-boundary') === 'true') {
  const payload = document.getElementById('velora-data')?.textContent ?? '{}';
  const parsed: unknown = JSON.parse(payload);
  void parsed;
  hydrateRoot(boundary, <InteractiveBoundary />);
}

export { InteractiveBoundary };
