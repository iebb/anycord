import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { startServer } from '../server/index.js';

const { url, close } = await startServer({ host: '127.0.0.1', port: 0, env: {
  TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: randomBytes(16).toString('hex'),
} });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  const page = await browser.newPage({ viewport: { width: 1366, height: 765 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: true });
  const messageBox = name => page.getByRole('textbox', { name: 'Message #' + name });
  let releasePreview;
  const delayedPreview = new Promise(resolve => { releasePreview = resolve; });
  await page.route('**/demo-art/fluent-emoji.webp', async route => { await delayedPreview; await route.continue(); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await messageBox('general').waitFor();
  await page.locator('.link-embed img').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => {
    const pane = document.querySelector('.messages');
    return pane.scrollTop > 0 && pane.scrollHeight - pane.scrollTop - pane.clientHeight < 2;
  });
  releasePreview();
  await page.locator('.link-embed img').evaluate(img => img.decode());
  await page.waitForFunction(() => {
    const pane = document.querySelector('.messages');
    return pane.scrollHeight - pane.scrollTop - pane.clientHeight < 2;
  });
  const box = selector => page.locator(selector).boundingBox();
  const title = await box('.topbar'), header = await box('.channel-header'), members = await box('.members');
  assert.equal(title.height, 32);
  assert.equal(header.height, 48);
  assert.equal(header.x + header.width, title.width);
  assert.equal(members.y, header.y + header.height);
  assert.equal((await box('.account')).x, 8);
  await button('Sign in').click();
  await button('Use my own API credentials').waitFor();
  assert.equal(await page.getByLabel('Telegram API ID', { exact: true }).count(), 0);
  await button('Use my own API credentials').click();
  await page.getByLabel('Telegram API ID', { exact: true }).waitFor();
  await button('Close dialog').click();
  await button('design-review').click();
  await button('After Hours').click();
  await messageBox('general').waitFor();
  await button('Go back').click();
  await messageBox('design-review').waitFor();
  await button('Go forward').click();
  await messageBox('general').waitFor();
  await button('Fieldwork Studio').click();
  await messageBox('design-review').waitFor();
  await button('Search').click();
  await page.getByRole('textbox', { name: 'Search messages' }).fill('references');
  await page.getByRole('dialog').getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Eli Navarro/ }).click();
  await messageBox('general').waitFor();
  await page.locator('.message.highlighted').waitFor();
  await button('Choose a sticker').click();
  await button('Fox').click();
  await button('Send message').click();
  await page.getByRole('button', { name: 'View Fox' }).waitFor();
  await button('Choose a GIF').click();
  await button('Upload a GIF').waitFor();
  await button('Close dialog').click();
  await button('Events').click();
  await page.getByText('No upcoming events in Fieldwork Studio.').waitFor();
  await button('Close dialog').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await messageBox('general').waitFor();
  await button('Open channels').click();
  await page.locator('.server-shortcuts').getByRole('button', { name: 'Members' }).click();
  await page.getByRole('textbox', { name: 'Search members' }).fill('Mara');
  await page.locator('.member').filter({ hasText: 'Mara' }).waitFor();
  await button('Close members').click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  console.log('Verified title bar geometry, desktop and mobile navigation, search, media selection and default sign-in.');
} finally {
  await browser?.close();
  await close();
}
