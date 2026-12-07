import express from 'express';
import https from 'node:https';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startServer } from '../server/app.js';
import { createTelegramClient } from '../server/auth.js';
import { fail } from '../server/telegram.js';
import { connectionSettings, publicSettings, telegramTransport } from './connection.js';
import { devicePreferences } from '../server/device-preferences.js';

// Only API traffic goes to the selected server. Keep its cookies and executable web content
// out of the native WebView, which owns the bridge to the on-device runtime.
function hostedApi(origin, request = https.request) {
  let sessionCookie = '';
  const pending = new Set();
  return {
    close() { for (const item of pending) item.destroy(); sessionCookie = ''; },
    handle(req, res) {
      const headers = { accept: req.get('accept') || 'application/json' };
      for (const name of ['content-type', 'content-length', 'range']) if (req.headers[name]) headers[name] = req.headers[name];
      if (sessionCookie) headers.cookie = sessionCookie;
      const upstream = request(origin, { path: req.originalUrl, method: req.method, headers }, response => {
        for (const cookie of response.headers['set-cookie'] || []) {
          const match = /^anycord_session=([a-f0-9]{64}|)(?:;|$)/.exec(cookie);
          if (match) sessionCookie = match[1] ? 'anycord_session=' + match[1] : '';
        }
        const status = response.statusCode;
        const kind = (response.headers['content-type'] || '').split(';')[0];
        const allowed = ['application/json', 'text/event-stream', 'application/octet-stream', 'image/jpeg', 'image/png', 'image/webp', 'image/gif',
          'video/mp4', 'video/webm', 'video/quicktime', 'audio/ogg', 'audio/mp4', 'audio/mpeg'];
        if ((status >= 300 && status < 400) || (status !== 204 && !allowed.includes(kind))) {
          response.resume();
          return res.status(502).json({ error: 'This server did not return an Anycord API response.' });
        }
        res.status(status);
        if (kind) res.type(kind);
        for (const name of ['accept-ranges', 'content-range', 'content-length']) {
          if (response.headers[name]) res.set(name, response.headers[name]);
        }
        if (kind === 'application/octet-stream') res.set('Content-Disposition', 'attachment');
        res.flushHeaders();
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      const connectTimeout = setTimeout(() => upstream.destroy(), 12_000);
      upstream.once('socket', socket => {
        if (socket.connecting) socket.once('secureConnect', () => clearTimeout(connectTimeout));
        else clearTimeout(connectTimeout);
      });
      upstream.once('response', () => clearTimeout(connectTimeout));
      pending.add(upstream);
      upstream.on('close', () => { clearTimeout(connectTimeout); pending.delete(upstream); });
      upstream.on('error', () => {
        if (res.destroyed) return;
        if (res.headersSent) res.destroy();
        else res.status(502).json({ error: 'Could not reach the selected Anycord server.' });
      });
      upstream.setTimeout(45_000, () => upstream.destroy());
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    },
  };
}

export async function startMobileServer({ directory, assetsDir, env = {}, defaultServer, makeClient = createTelegramClient, upstreamRequest }) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const configFile = path.join(directory, 'connection.json');
  const display = devicePreferences(directory);
  let settings = defaultServer ? connectionSettings({ mode: 'hosted', url: defaultServer }) : { mode: 'direct' };
  try { settings = connectionSettings(JSON.parse(await readFile(configFile, 'utf8'))); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('The saved connection settings could not be read.'); }
  let hosted = settings.mode === 'hosted' ? hostedApi(settings.url, upstreamRequest) : null;
  let saving = false;
  let ticket;
  const deviceCookie = randomBytes(32).toString('hex');
  const mobile = {
    protect(app) {
      app.use((req, res, next) => {
        if (req.get('host') !== '127.0.0.1:' + req.socket.localPort) return res.sendStatus(403);
        if (req.method === 'GET' && ticket && Date.now() < ticket.expires && req.path === ticket.path) {
          ticket = null;
          res.cookie('anycord_device', deviceCookie, { httpOnly: true, sameSite: 'lax', path: '/' });
          return res.set('Cache-Control', 'no-store').redirect(303, '/');
        }
        if (!(req.get('cookie') || '').split(/;\s*/).includes('anycord_device=' + deviceCookie)) return res.sendStatus(403);
        next();
      });
    },
    routes(app, resetAuth) {
      app.get('/api/mobile/preferences', async (req, res) => res.json(await display.read()));
      app.put('/api/mobile/preferences', express.json({ limit: '4kb' }), async (req, res) => res.json(await display.write(req.body)));
      app.get('/api/mobile/connection', (req, res) => res.json(publicSettings(settings)));
      app.put('/api/mobile/connection', express.json({ limit: '4kb' }), async (req, res) => {
        if (saving) throw fail(409, 'Another connection change is in progress.');
        const next = connectionSettings(req.body, settings);
        if (JSON.stringify(next) !== JSON.stringify(settings)) {
          saving = true;
          try {
            await writeFile(configFile + '.tmp', JSON.stringify(next), { mode: 0o600 });
            await rename(configFile + '.tmp', configFile);
            hosted?.close();
            resetAuth();
            settings = next;
            hosted = next.mode === 'hosted' ? hostedApi(next.url, upstreamRequest) : null;
          } finally { saving = false; }
        }
        res.json(publicSettings(settings));
      });
      app.use('/api', (req, res, next) => hosted ? hosted.handle(req, res) : next());
    },
  };
  const server = await startServer({
    env, host: '127.0.0.1', port: 0, assetsDir, mobile,
    makeTelegramClient: (id, hash) => makeClient(id, hash, telegramTransport(settings)),
  });
  return {
    ...server,
    entryUrl() {
      ticket = { path: '/_mobile/' + randomBytes(32).toString('hex'), expires: Date.now() + 30_000 };
      return server.url + ticket.path;
    },
    close() { hosted?.close(); server.close(); },
  };
}
