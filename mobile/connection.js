import { isIP } from 'node:net';
import { parseProxySecret, MTProxyTransport } from 'teleproto/network/transport/MTProxyTransport';
import { SocksTransport } from 'teleproto/network/transport/SocksTransport';
import { fail } from '../server/telegram.js';

export function connectionSettings(input, previous = {}) {
  const mode = input?.mode;
  if (mode === 'direct') return { mode };
  if (mode === 'hosted') {
    let url;
    try { url = new URL(input.url); } catch { /* Show the same error for all invalid origins. */ }
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw fail(400, 'Enter the HTTPS origin of your Anycord server.');
    }
    return { mode, url: url.origin };
  }
  if (!['socks5', 'mtproxy'].includes(mode)) throw fail(400, 'Choose a connection type.');
  const host = String(input.host || '').trim().replace(/^\[([^\]]+)\]$/, '$1');
  const port = Number(input.port);
  if (!isIP(host) && !(host.length <= 253 && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))) {
    throw fail(400, 'Enter the proxy hostname or IP address.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail(400, 'Enter a proxy port from 1 to 65535.');
  const reuse = mode === previous.mode && host === previous.host && port === previous.port;
  if (mode === 'mtproxy') {
    const secret = input.secret ?? (reuse ? previous.secret : '');
    try { parseProxySecret(secret); } catch { throw fail(400, 'Enter a valid MTProxy secret.'); }
    return { mode, host, port, secret };
  }
  const username = String(input.username || '');
  const password = input.password ?? (reuse && username === previous.username ? previous.password : '');
  if (typeof password !== 'string' || Buffer.byteLength(username) > 255 || Buffer.byteLength(password) > 255 || (!username && password)) {
    throw fail(400, 'Enter valid SOCKS5 credentials or leave both fields empty.');
  }
  return { mode, host, port, username, password };
}

export function publicSettings({ password, secret, ...settings }) {
  return { ...settings, hasPassword: Boolean(password), hasSecret: Boolean(secret) };
}

export function telegramTransport(settings) {
  if (settings.mode === 'socks5') return new SocksTransport({ ...settings, version: 5 });
  if (settings.mode === 'mtproxy') return new MTProxyTransport(settings);
}
