import { setTimeout } from 'node:timers/promises';
import { startServer } from '../server/index.js';

const app = await startServer({ host: '127.0.0.1', port: 0 });
let cookie;

async function request(path, method = 'GET') {
  const headers = cookie ? { Cookie: cookie } : {};
  const response = await fetch(app.url + '/api/auth' + path, {
    method, headers, signal: AbortSignal.timeout(5_000),
  });
  const session = response.headers.get('set-cookie');
  if (session) cookie = session.split(';', 1)[0];
  if (!response.ok) throw new Error(`The Telegram sign-in endpoint returned HTTP ${response.status}.`);
  return response.status === 204 ? null : response.json();
}

try {
  if (!(await request('/status')).configured) {
    throw new Error('Set a valid Telegram API ID and hash before running the live check.');
  }
  await request('/qr', 'POST');
  const deadline = Date.now() + 22_000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    const auth = await request('/status');
    if (auth.stage === 'error') throw new Error(auth.error || 'Telegram refused the QR request.');
    ready = auth.stage === 'qr' && Boolean(auth.qr?.image);
    if (!ready) await setTimeout(250);
  }
  if (!ready) throw new Error('Timed out waiting for Telegram to issue a QR token.');
  console.log('Telegram accepted the application credentials and issued a QR token.');
} catch (error) {
  process.exitCode = 1;
  console.error(error.message);
} finally {
  if (cookie) await request('', 'DELETE').catch(() => {});
  app.close();
}
