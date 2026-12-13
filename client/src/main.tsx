import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { ogInit, ogReady } from './og.ts';

void ogInit();
if (/[?&]fps\b/.test(location.search)) void import('./fps.ts').then((m) => m.startFpsMeter());

const el = document.getElementById('root')!;
el.innerHTML = '';
createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The menu is playable as soon as React has drawn it.
requestAnimationFrame(() => requestAnimationFrame(ogReady));
