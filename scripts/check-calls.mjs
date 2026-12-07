import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { _electron, chromium, devices } from 'playwright';
import { Api } from 'teleproto';
import { startServer } from '../server/index.js';

const group = new Api.Channel({ id: 120, title: 'Audio check', megagroup: true, forum: true, creator: true });
const peer = new Api.InputPeerChannel({ channelId: 120, accessHash: 7 });
const topics = [
  new Api.ForumTopic({ id: 1, title: 'general', unreadCount: 0 }),
  new Api.ForumTopic({ id: 2, title: 'review', unreadCount: 0 }),
];
const count = randomInt(1000, 9000);
const users = [
  new Api.User({ id: count, firstName: 'Morgan' }),
  new Api.User({ id: count + 1, firstName: 'Taylor' }),
];

function makeTelegramClient() {
  let user;
  return {
    async connect() {},
    async destroy() {},
    addEventHandler() {},
    removeEventHandler() {},
    async *iterDialogs() { yield { entity: group }; },
    async getInputEntity() { return peer; },
    async invoke(request) {
      if (request instanceof Api.auth.SendCode) {
        user = users[request.phoneNumber.endsWith('1') ? 0 : 1];
        return { phoneCodeHash: 'fixture', type: new Api.auth.SentCodeTypeApp({ length: 5 }) };
      }
      if (request instanceof Api.auth.SignIn) return new Api.auth.Authorization({ user });
      if (request instanceof Api.messages.GetForumTopics) return { topics, messages: [], count: topics.length };
      if (request instanceof Api.messages.GetForumTopicsByID) return { topics: topics.filter(topic => request.topics.includes(topic.id)) };
      if (request instanceof Api.channels.GetParticipant) return { participant: new Api.ChannelParticipant({ userId: user.id }) };
      if (request instanceof Api.channels.GetParticipants) return { participants: [], users: [], count: 0 };
      if (request instanceof Api.messages.GetReplies || request instanceof Api.messages.GetHistory) return { messages: [] };
      throw new Error(`Unexpected Telegram fixture request: ${request.className}`);
    },
  };
}

async function authorize(send, index) {
  const start = await send('POST', '/api/auth/phone', { phone: `+1555010123${index}` });
  assert.equal(start.status, 202);
  for (let i = 0; i < 25; i += 1) {
    const status = await send('GET', '/api/auth/status');
    if (status.body.stage === 'code') {
      const result = await send('POST', '/api/auth/code', { code: '12345' });
      assert.equal(result.body.stage, 'signed-in');
      return;
    }
    await setTimeout(50);
  }
  assert.fail('The Telegram fixture did not issue a code.');
}

const server = await startServer({
  port: 0,
  env: {
    TELEGRAM_API_ID: '1',
    TELEGRAM_API_HASH: 'a'.repeat(32),
    LIVEKIT_URL: process.env.MEDIA_TEST_LIVEKIT_URL || 'ws://127.0.0.1:17880',
    LIVEKIT_API_KEY: process.env.MEDIA_TEST_LIVEKIT_API_KEY || 'devkey',
    LIVEKIT_API_SECRET: process.env.MEDIA_TEST_LIVEKIT_API_SECRET || 'secret',
  },
  makeTelegramClient,
});

let browser;
let electron;
try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--allow-loopback-in-peer-connection',
    ],
  });
  const contexts = await Promise.all([
    browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1440, height: 900 } }),
    browser.newContext({ permissions: ['camera', 'microphone'], ...devices['Pixel 7'] }),
  ]);
  assert.equal((await fetch(server.url + '/api/forums/120/topics/1/call', { method: 'POST' })).status, 401);
  await Promise.all(contexts.map((context, index) => authorize(async (method, path, data) => {
    const response = await context.request.fetch(server.url + path, { method, data });
    return { status: response.status(), body: await response.json() };
  }, index + 1)));
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  const failures = [];
  for (const page of pages) {
    page.on('pageerror', error => failures.push(error.message));
    if (process.env.MEDIA_TEST_DEBUG) {
      page.on('console', message => {
        if (message.type() === 'error' || message.type() === 'warning') {
          console.log(message.text().replace(/eyJ[A-Za-z0-9_.-]+/g, '[token]'));
        }
      });
    }
  }

  await Promise.all(pages.map(async page => {
    await page.goto(server.url);
    if (await page.evaluate(() => matchMedia('(max-width: 740px)').matches)) {
      await page.getByRole('button', { name: 'general', exact: true }).click();
      await page.getByRole('button', { name: 'Channel details', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Join voice and video', exact: true }).click();
    await page.getByRole('dialog').getByText('Connected', { exact: true }).waitFor().catch(async () => {
      assert.fail(await page.getByRole('dialog').innerText());
    });
  }));
  const [desktop, phone] = pages;
  await desktop.getByRole('dialog').getByText('Taylor', { exact: true }).waitFor();
  await phone.getByRole('dialog').getByText('Morgan', { exact: true }).waitFor();

  await Promise.all(pages.map(page => page.getByRole('button', { name: 'Turn on microphone' }).click()));
  async function verifyIncoming(page, participant) {
    const audio = page.locator(`audio[aria-label="Audio from ${participant}"]`);
    await audio.waitFor({ state: 'attached' });
    await page.waitForFunction(async name => {
      const player = document.querySelector(`audio[aria-label="Audio from ${name}"]`);
      return Boolean(player?.srcObject?.getAudioTracks().length && player.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
    }, participant);
  }
  await Promise.all([verifyIncoming(desktop, 'Taylor'), verifyIncoming(phone, 'Morgan')]);

  await Promise.all(pages.map(page => page.getByRole('button', { name: 'Turn on camera' }).click()));
  await Promise.all(pages.map((page, index) => page.waitForFunction((name) => {
    return Boolean(document.querySelector(`video[aria-label="Video from ${name}"]`)?.videoWidth);
  }, users[1 - index].firstName)));

  await desktop.getByRole('button', { name: 'Close dialog' }).click();
  await desktop.getByRole('button', { name: 'review', exact: true }).click();
  await desktop.getByRole('button', { name: 'Open active call' }).click();
  await desktop.getByRole('dialog', { name: 'Call in #general' }).waitFor();
  await desktop.getByRole('button', { name: 'Mute microphone', exact: true }).click();
  await desktop.getByRole('button', { name: 'Turn on microphone', exact: true }).waitFor();
  await desktop.getByRole('button', { name: 'Leave call', exact: true }).click();
  await phone.getByRole('dialog').getByText('Morgan', { exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(failures, []);
  console.log('Two WebRTC clients exchanged audio and video, then muted, navigated, and disconnected.');

  if (process.env.PLAYWRIGHT_ELECTRON_EXECUTABLE) {
    electron = await _electron.launch({
      executablePath: process.env.PLAYWRIGHT_ELECTRON_EXECUTABLE,
      args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--allow-loopback-in-peer-connection'],
      env: { ...process.env, ANYCORD_SERVER_URL: server.url },
    });
    const packaged = await electron.firstWindow();
    await packaged.getByRole('button', { name: 'Log In', exact: true }).waitFor();
    assert.equal(new URL(packaged.url()).origin, server.url);
    await authorize((method, path, data) => packaged.evaluate(async ({ method, path, data }) => {
      const response = await fetch(path, {
        method,
        headers: data ? { 'Content-Type': 'application/json' } : undefined,
        body: data ? JSON.stringify(data) : undefined,
      });
      return { status: response.status, body: await response.json() };
    }, { method, path, data }), 1);
    await packaged.reload();
    await packaged.getByRole('button', { name: 'Join voice and video', exact: true }).click();
    await packaged.getByRole('dialog').getByText('Connected', { exact: true }).waitFor();
    await packaged.getByRole('button', { name: 'Turn on microphone', exact: true }).click();
    await verifyIncoming(phone, 'Morgan');
    await packaged.getByRole('button', { name: 'Turn on camera', exact: true }).click();
    await phone.waitForFunction(() => Boolean(document.querySelector('video[aria-label="Video from Morgan"]')?.videoWidth));
    console.log('Packaged Electron granted media access and sent live microphone and camera tracks.');
  }
} finally {
  await electron?.close();
  await browser?.close();
  server.close();
}
