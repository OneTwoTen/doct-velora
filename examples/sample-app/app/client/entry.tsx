import { hydrateRoot } from 'react-dom/client';
import { Counter } from './Counter';

const boundary = document.getElementById('velora-root');
if (boundary !== null && boundary.getAttribute('data-velora-hydration-boundary') === 'true') {
  hydrateRoot(boundary, <Counter />);
}

export { Counter };
