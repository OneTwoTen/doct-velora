import { createRoot } from 'react-dom/client';
import { ItemsDashboard } from './components/ItemsDashboard.tsx';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element for CSR mount');

createRoot(rootEl).render(<ItemsDashboard />);
