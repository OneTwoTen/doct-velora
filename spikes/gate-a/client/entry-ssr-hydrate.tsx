import { hydrateRoot } from 'react-dom/client';
import { SsrPage } from './components/SsrPage.tsx';
import type { APIItem } from '../server/services/items.ts';

const rootEl = document.getElementById('root');
const dataEl = document.getElementById('__VELORA_DATA__');

if (!rootEl || !dataEl?.textContent) throw new Error('Missing SSR root or dehydrated payload');

// Data is embedded once by the server; hydration reads it and never refetches /api/items.
const { items } = JSON.parse(dataEl.textContent) as { items: APIItem[] };
const nonce = document.querySelector('script[nonce]')?.getAttribute('nonce') ?? '';

hydrateRoot(rootEl, <SsrPage items={items} nonce={nonce} />);
