import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App, preloadRouteChunk } from './App';
import './index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  const app = (
    <StrictMode>
      <App />
    </StrictMode>
  );
  if (rootEl.hasAttribute('data-prerendered') && rootEl.hasChildNodes()) {
    void preloadRouteChunk(window.location.pathname).finally(() => {
      hydrateRoot(rootEl, app);
    });
  } else {
    createRoot(rootEl).render(app);
  }
}
