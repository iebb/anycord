import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const [app] = process.argv.slice(2);
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const { port } = socket.address();
await new Promise(resolve => socket.close(resolve));
execFileSync('open', ['-n', app, '--args', '--direct', '--remote-debugging-port=' + port]);
const endpoint = 'http://127.0.0.1:' + port;
const deadline = Date.now() + 60_000;
while (true) {
  try { if ((await fetch(endpoint + '/json/version')).ok) break; } catch { /* Electron is starting. */ }
  if (Date.now() >= deadline) throw new Error('The extracted Anycord app did not launch.');
  await delay(250);
}
const browser = await chromium.connectOverCDP(endpoint);
try {
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.waitForEvent('page');
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().waitFor({ timeout: 30_000 });
  const works = await page.evaluate(async () => location.hostname === '127.0.0.1' &&
    (await (await fetch('/api/auth/status')).json()).stage === 'signed-out');
  if (!works) throw new Error('The embedded backend did not answer the sign-in screen.');
  console.log('The extracted Anycord app opened its sign-in screen in direct mode.');
} finally {
  await browser.close();
}
