const offlinePage = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Anycord</title><main style="font:16px system-ui;padding:32px;color:#e8e9e2;background:#161819;min-height:100vh"><h1>You’re offline</h1><p>Reconnect and reload Anycord to continue.</p></main>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => new Response(offlinePage, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503,
    })));
  }
});
