import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Api } from 'teleproto';
import { startServer } from '../server/app.js';
import { callSettings, joinTopicCall } from '../server/calls.js';
import { TokenVerifier } from 'livekit-server-sdk';

const self = new Api.User({ id: 41, self: true, firstName: 'Jo' });
const peer = new Api.User({ id: 42, firstName: 'Ash', username: 'ash_test', accessHash: 72 });
const incoming = new Api.Message({ id: 80, date: 100, peerId: new Api.PeerUser({ userId: 42 }), message: 'Catch you later' });
const outgoing = new Api.Message({ id: 81, date: 101, out: true, peerId: incoming.peerId, message: 'Thanks' });
const another = new Api.Message({ id: 82, date: 102, out: true, peerId: new Api.PeerUser({ userId: 43 }), message: 'Elsewhere' });

test('private dialogs use their own Telegram peer, previews, read state, contacts and voice uploads', async t => {
  const requests = [];
  const client = {
    async connect() {}, async destroy() {},
    async *iterDialogs() { yield { entity: peer, message: incoming, date: 100, unreadCount: 1 }; },
    async getInputEntity() { return new Api.InputPeerUser({ userId: peer.id, accessHash: peer.accessHash }); },
    async uploadFile() { return new Api.InputFile({ id: 10 }); },
    async invoke(req) {
      requests.push(req);
      if (req instanceof Api.auth.SendCode) return new Api.auth.SentCodeSuccess({ authorization: new Api.auth.Authorization({ user: self }) });
      if (req instanceof Api.messages.GetPeerDialogs) return { dialogs: [{ unreadCount: 1, readInboxMaxId: 79 }] };
      if (req instanceof Api.messages.GetHistory) return { messages: [outgoing, incoming], users: [peer] };
      if (req instanceof Api.messages.GetMessages) return { messages: [incoming, outgoing, another].filter(item => item.id === req.id[0].id), users: [peer] };
      if (req instanceof Api.contacts.ResolveUsername) return { users: [peer], peer: incoming.peerId };
      return true;
    },
  };
  const server = await startServer({ port: 0, env: { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'a'.repeat(32) }, makeTelegramClient: () => client });
  t.after(() => server.close());
  let cookie;
  async function call(path, method = 'GET', data) {
    const multipart = data instanceof FormData;
    const result = await fetch(server.url + '/api' + path, { method,
      headers: { ...(!multipart && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
      body: multipart ? data : JSON.stringify(data) });
    if (result.headers.has('set-cookie')) cookie = result.headers.get('set-cookie').split(';')[0];
    return result;
  }
  assert.equal((await call('/direct', 'POST', { username: 'ash_test' })).status, 401);
  await call('/auth/phone', 'POST', { phone: '+15550101234' });
  const [chat] = await (await call('/forums')).json();
  assert.equal(chat.kind, 'direct');
  assert.equal(chat.id, 'user-42');
  assert.equal(chat.preview, 'Ash: Catch you later');
  assert.equal(chat.lastDate, 100000);
  const base = '/forums/user-42/topics/1';
  const [topic] = await (await call('/forums/user-42/topics')).json();
  assert.equal(topic.readInboxMaxId, 79);
  const { messages } = await (await call(base + '/messages')).json();
  assert.deepEqual(messages.map(item => item.author.name), ['Ash', 'Jo']);
  assert.equal((await call(base + '/read', 'POST', { id: 80 })).status, 204);
  assert.ok(requests.at(-1) instanceof Api.messages.ReadHistory);
  assert.equal((await call(base + '/messages/82', 'DELETE')).status, 404);
  assert.equal((await call(base + '/messages/81', 'DELETE')).status, 204);
  assert.ok(requests.at(-1) instanceof Api.messages.DeleteMessages);
  assert.equal((await call('/forums/user-42/events')).status, 404);
  assert.equal((await call('/forums/user-42/invite', 'POST')).status, 404);
  await call('/direct', 'POST', { username: '@ash_test', addContact: true });
  assert.ok(requests.at(-1) instanceof Api.contacts.AddContact);
  assert.equal(requests.at(-1).phone, '');
  const note = new FormData();
  note.append('text', ''); note.append('nonce', '123'); note.append('reply', '80'); note.append('voiceDuration', '3');
  note.append('file', new Blob([Buffer.from('00000018667479704d344120', 'hex')], { type: 'audio/mp4' }), 'Recording.m4a');
  assert.equal((await call(base + '/messages', 'POST', note)).status, 201);
  const media = requests.at(-1).media;
  assert.equal(media.mimeType, 'audio/mp4');
  assert.ok(media.attributes[0] instanceof Api.DocumentAttributeAudio);
  assert.equal(media.attributes[0].voice, true);
  assert.equal(media.attributes[0].duration, 3);
  note.set('voiceDuration', '301');
  assert.equal((await call(base + '/messages', 'POST', note)).status, 400);
});

test('both participants get the same private call room and a third account gets a distinct room', async () => {
  const settings = callSettings({ LIVEKIT_URL: 'wss://calls.example.org', LIVEKIT_API_KEY: 'test', LIVEKIT_API_SECRET: 'a'.repeat(32) });
  async function room(a, b) {
    const session = { user: { id: String(a), name: 'Caller' }, forum: { topic: async () => ({ closed: false }) } };
    const group = { entity: new Api.User({ id: b }), info: { kind: 'direct', canWrite: true } };
    const { token } = await joinTopicCall(settings, session, group, 1);
    return (await new TokenVerifier(settings.apiKey, settings.secret).verify(token)).video.room;
  }
  assert.equal(await room(41, 42), await room(42, 41));
  assert.notEqual(await room(43, 42), await room(41, 42));
});
