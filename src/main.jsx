import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './style.css';
import { App } from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);

if (import.meta.env.PROD && import.meta.env.MODE !== 'mobile' && 'serviceWorker' in navigator && !navigator.userAgent.includes('Electron')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
