import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/source-sans-3';
import './style.css';
import { App } from './App.jsx';
import { PreferencesProvider } from './Preferences.jsx';

if (/Electron\//.test(navigator.userAgent)) {
  document.documentElement.classList.add('desktop-window', /Macintosh/.test(navigator.userAgent) ? 'desktop-mac' : 'desktop-overlay');
}
createRoot(document.getElementById('root')).render(<PreferencesProvider><App /></PreferencesProvider>);

if (import.meta.env.PROD && import.meta.env.MODE !== 'mobile' && 'serviceWorker' in navigator && !navigator.userAgent.includes('Electron')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
