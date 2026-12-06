import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

// Load the same runtime and web assets sent to Capacitor. Only the native open-window
// channel is replaced here; the backend, sockets and Telegram library run normally.
const dir = await mkdtemp(path.join(tmpdir(), 'anycord-mobile-'));
const bridge = path.join(dir, 'bridge');
await mkdir(bridge);
await writeFile(path.join(bridge, 'index.js'), `
const channel = new (require('node:events').EventEmitter)();
channel.post = (name, value) => process.send({ name, value });
process.on('message', name => channel.emit(name));
process.send({ name: 'ready' });
module.exports = { channel, app: { datadir: () => process.env.ANYCORD_TEST_DIRECTORY } };
`);
let child;
let browser;
async function boot() {
  child = fork('dist-mobile/nodejs/runtime.mjs', [], {
    env: { ...process.env, NODE_PATH: dir, ANYCORD_TEST_DIRECTORY: dir },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const until = AbortSignal.timeout(20_000);
  const messages = once(child, 'message', { signal: until });
  const crash = once(child, 'exit', { signal: until }).then(([code]) => { throw new Error('Mobile runtime exited with code ' + code); });
  const [ready] = await Promise.race([messages, crash]);
  assert.equal(ready.name, 'ready');
  const reply = once(child, 'message', { signal: until });
  child.send('open-anycord');
  const [entry] = await Promise.race([reply, crash]);
  assert.equal(entry.name, 'anycord-open');
  return entry.value;
}
try {
  const entry = await boot();
  assert.equal((await fetch(new URL('/api/auth/status', entry))).status, 403);
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  await page.goto(entry);
  await page.getByText('Direct to Telegram', { exact: true }).waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Close dialog').click();
  await button('Open channels').click();
  await button('Account settings').click();
  await button('Appearance').click();
  const written = page.waitForResponse(res => res.url().endsWith('/api/mobile/preferences') && res.request().method() === 'PUT');
  await page.getByRole('radio', { name: 'Onyx' }).check();
  assert.ok((await written).ok());
  await button('Close settings').click();
  await page.reload();
  await page.getByText('Direct to Telegram', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Use QR code' }).click();
  const state = () => page.evaluate(async () => {
    const { configured, stage, error } = await (await fetch('/api/auth/status')).json();
    return { configured, stage, error };
  });
  const { configured } = await state();
  const live = process.argv.includes('--live');
  if (live) assert.equal(configured, true, 'The live check needs Telegram app credentials in the bundle');
  if (configured) {
    const start = page.waitForResponse(response => response.url().endsWith('/api/auth/qr'));
    await page.getByRole('button', { name: 'Show QR code' }).click();
    assert.equal((await start).status(), 202, 'The device must start Telegram QR sign-in');
    if (live) {
      try { await page.getByRole('img', { name: 'Telegram sign-in QR code' }).waitFor({ timeout: 35_000 }); }
      catch {
        const { stage, error } = await state();
        throw new Error('Mobile QR sign-in ended at ' + stage + ' (' + (error || 'no QR image') + ')');
      }
      console.log('Telegram issued a QR login token to the bundled mobile runtime.');
    }
  }
  await page.getByRole('button', { name: 'Connection settings' }).click();
  await page.getByLabel('Connect using').selectOption('socks5');
  await page.getByLabel('Proxy address').fill('127.0.0.1');
  await page.getByRole('button', { name: 'Save connection' }).click();
  await page.getByText('SOCKS5 proxy', { exact: true }).waitFor();
  const exit = once(child, 'exit');
  child.kill();
  await exit;
  await page.goto(await boot());
  await page.getByText('SOCKS5 proxy', { exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'onyx');
  // An unreachable hosted server must never lock the user out of the local settings.
  await page.route('**/api/auth/status', () => {});
  await page.reload();
  await page.getByRole('button', { name: 'Connection settings' }).click();
  await page.getByRole('dialog', { name: 'Connection settings' }).waitFor();
  console.log('Mobile opened direct sign-in and restored the theme and proxy after a native runtime restart.');
} finally {
  child?.kill();
  await browser?.close();
  await rm(dir, { recursive: true, force: true });
}
