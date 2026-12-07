import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { connectionSettings, publicSettings, telegramTransport } from '../mobile/connection.js';
import { startMobileServer } from '../mobile/server.js';

test('on-device proxy settings configure Telegram and keep saved secrets out of the UI', () => {
  const socks = connectionSettings({ mode: 'socks5', host: '[::1]', port: '1080', username: 'tester', password: 'example' });
  assert.equal(telegramTransport(socks).options.version, 5);
  assert.equal(telegramTransport(socks).options.host, '::1');
  assert.equal(publicSettings(socks).password, undefined);
  assert.deepEqual(connectionSettings(publicSettings(socks), socks), socks);
  const proxy = connectionSettings({ mode: 'mtproxy', host: 'proxy.example', port: 443, secret: 'dd' + 'ab'.repeat(16) });
  assert.equal(telegramTransport(proxy).options.secret, proxy.secret);
  assert.equal(publicSettings(proxy).secret, undefined);
  assert.deepEqual(connectionSettings(publicSettings(proxy), proxy), proxy);
  assert.throws(() => connectionSettings({ ...publicSettings(proxy), host: 'different.example' }, proxy));
  assert.throws(() => connectionSettings({ mode: 'hosted', url: 'http://example.com' }));
  assert.equal(telegramTransport({ mode: 'direct' }), undefined);
});

test('mobile boot tickets, hosted login cookies and reconnection are isolated per connection', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'anycord-device-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const seen = [];
  const upstream = createServer((req, res) => {
    seen.push({ path: req.url, cookie: req.headers.cookie });
    if (req.url === '/api/forums/10/topics/1/messages/3/media') {
      assert.equal(req.headers.range, 'bytes=0-1');
      res.writeHead(206, { 'Content-Type': 'video/quicktime', 'Content-Range': 'bytes 0-1/80', 'Accept-Ranges': 'bytes', 'Content-Length': '2' });
      res.end(Buffer.from([0, 1])); return;
    }
    if (req.url === '/api/auth/phone') res.setHeader('Set-Cookie', 'anycord_session=' + 'a'.repeat(64) + '; Secure; HttpOnly');
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ configured: true }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const mobile = await startMobileServer({ directory, assetsDir: 'dist',
    upstreamRequest(url, opts, cb) {
      assert.equal(url, 'https://server.example');
      return httpRequest({ ...opts, hostname: '127.0.0.1', port: upstream.address().port }, cb);
    },
  });
  t.after(() => mobile.close());
  const entry = mobile.entryUrl();
  assert.equal((await fetch(mobile.url + '/api/mobile/connection')).status, 403);
  const bootstrap = await fetch(entry, { redirect: 'manual' });
  const cookie = bootstrap.headers.get('set-cookie').split(';')[0];
  assert.equal(bootstrap.status, 303);
  assert.equal((await fetch(entry, { redirect: 'manual' })).status, 403);
  const call = (route, options = {}) => fetch(mobile.url + '/api' + route, {
    ...options, headers: { cookie, 'content-type': 'application/json', ...options.headers },
  });
  const change = mode => call('/mobile/connection', { method: 'PUT', body: JSON.stringify(mode) });
  assert.equal((await (await call('/mobile/connection')).json()).mode, 'direct');
  assert.equal((await call('/mobile/connection', { method: 'PUT', headers: { origin: 'https://other.example' }, body: '{"mode":"direct"}' })).status, 403);
  await change({ mode: 'hosted', url: 'https://server.example' });
  assert.equal((await stat(path.join(directory, 'connection.json'))).mode & 0o777, 0o600);
  const auth = await call('/auth/phone', { method: 'POST', body: '{}' });
  assert.equal(auth.headers.get('set-cookie'), null);
  await call('/auth/status');
  assert.deepEqual(seen.map(x => x.cookie), [undefined, 'anycord_session=' + 'a'.repeat(64)]);
  const video = await call('/forums/10/topics/1/messages/3/media', { headers: { range: 'bytes=0-1' } });
  assert.equal(video.status, 206);
  assert.equal(video.headers.get('content-range'), 'bytes 0-1/80');
  assert.match(video.headers.get('content-type'), /^video\/quicktime/);
  assert.deepEqual([...new Uint8Array(await video.arrayBuffer())], [0, 1]);
  await change({ mode: 'direct' });
  assert.equal((await (await call('/auth/status')).json()).stage, 'signed-out');
  await change({ mode: 'hosted', url: 'https://server.example' });
  await call('/auth/status');
  assert.equal(seen.at(-1).cookie, undefined);
});

test('mobile sign-in opens an MTProto connection through each selected proxy', { timeout: 15_000 }, async t => {
  const { createServer: tcpServer } = await import('node:net');
  const directory = await mkdtemp(path.join(tmpdir(), 'anycord-proxy-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const mobile = await startMobileServer({ directory, env: { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'a'.repeat(32) } });
  t.after(() => mobile.close());
  const bootstrap = await fetch(mobile.entryUrl(), { redirect: 'manual' });
  const cookie = bootstrap.headers.get('set-cookie').split(';')[0];
  const headers = { cookie, 'content-type': 'application/json' };
  for (const mode of ['socks5', 'mtproxy']) {
    const proxy = tcpServer();
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    let peer;
    try {
      const incoming = once(proxy, 'connection', { signal: AbortSignal.timeout(5000) }).then(async ([socket]) => {
        peer = socket;
        return (await once(socket, 'data', { signal: AbortSignal.timeout(5000) }))[0];
      });
      const options = { mode, host: '127.0.0.1', port: proxy.address().port, secret: 'ab'.repeat(16) };
      assert.equal((await fetch(mobile.url + '/api/mobile/connection', { method: 'PUT', headers, body: JSON.stringify(options) })).status, 200);
      assert.equal((await fetch(mobile.url + '/api/auth/qr', { method: 'POST', headers, body: '{}' })).status, 202);
      const hello = await incoming;
      if (mode === 'socks5') assert.equal(hello[0], 5);
      else assert.ok(hello.length >= 64);
    } finally {
      peer?.destroy();
      proxy.close();
    }
  }
});
