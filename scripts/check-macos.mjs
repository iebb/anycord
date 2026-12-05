import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const [app] = process.argv.slice(2);
const info = path.join(app, 'Contents', 'Info.plist');
const icon = execFileSync('plutil', ['-extract', 'CFBundleIconFile', 'raw', info], { encoding: 'utf8' }).trim();
if (icon !== 'Anycord.icns' || !readFileSync(path.join(app, 'Contents', 'Resources', icon)).equals(readFileSync('desktop/Anycord.icns'))) {
  throw new Error('The extracted app does not declare the Anycord icon.');
}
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
  const title = await page.locator('.topbar').evaluate(bar => ({
    height: bar.getBoundingClientRect().height, y: bar.getBoundingClientRect().top,
    nativeInset: parseFloat(getComputedStyle(bar).paddingLeft),
    extraFrame: window.outerHeight - window.innerHeight,
  }));
  if (title.height !== 32 || title.y !== 0 || title.nativeInset < 74 || title.extraFrame > 4) {
    throw new Error('The Mac controls and server title must share one 32px title bar.');
  }
  const works = await page.evaluate(async () => {
    const status = await (await fetch('/api/auth/status')).json();
    return location.hostname === '127.0.0.1' && status.stage === 'signed-out' && status.configured === true;
  });
  if (!works) throw new Error('The embedded backend did not answer the sign-in screen.');
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  const main = processInfo.find(process => process.type.toLowerCase() === 'browser');
  if (!main?.id) throw new Error('The running Anycord application has no browser process ID.');
  const iconOutput = process.env.RUNNER_TEMP ? [path.join(process.env.RUNNER_TEMP, 'Anycord-dock-' + process.arch + '.png')] : [];
  execFileSync('swift', ['scripts/check-macos-icon.swift', path.resolve(app), String(main.id), ...iconOutput], { stdio: 'inherit' });
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  await page.getByRole('button', { name: 'Use my own API credentials' }).waitFor();
  if (await page.getByLabel('Telegram API ID', { exact: true }).count()) throw new Error('The packaged app asked for an API ID on first sign-in.');
  console.log('The extracted app opened direct Telegram sign-in with its packaged credentials.');
} finally {
  await browser.close();
}
