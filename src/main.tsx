import { createRoot, hydrateRoot } from 'react-dom/client';
import App, { type InitialPublicHydration } from './App.tsx';
import './index.css';

function readInitialPublicState(): InitialPublicHydration | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById('__qp-public-data');
  if (!el?.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent) as InitialPublicHydration;
    if (parsed && typeof parsed.code === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

const rootEl = document.getElementById('root')!;
const initialPublicState = readInitialPublicState();

if (rootEl.hasChildNodes() && initialPublicState) {
  hydrateRoot(rootEl, <App initialPublicState={initialPublicState} />);
} else {
  createRoot(rootEl).render(<App initialPublicState={initialPublicState} />);
}
