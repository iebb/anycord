import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Api } from 'teleproto';
import { startServer } from '../server/app.js';
import { TelegramForum } from '../server/telegram.js';

const basic = new Api.Chat({ id: 21, title: 'Family', creator: true });
const supergroup = new Api.Channel({ id: 21, title: 'Friends', megagroup: true, creator: true });
const forum = new Api.Channel({ id: 22, title: 'Studio', megagroup: true, forum: true, creator: true });
const basicPeer = new Api.PeerChat({ chatId: 21 });
const alice = new Api.User({ id: 8, firstName: 'Alice' });
const message = (id, peerId) => new Api.Message({ id, peerId, fromId: new Api.PeerUser({ userId: 8 }), out: true, date: 10, message: 'Hello' });

test('discovery keeps basic groups, regular supergroups and forums distinct', async () => {
  const entities = [basic, supergroup, forum, alice, new Api.Channel({ id: 23, broadcast: true }),
    new Api.Chat({ id: 25, migratedTo: new Api.InputChannel({ channelId: 21, accessHash: 7 }) }),
    new Api.Chat({ id: 26, left: true }), new Api.Chat({ id: 27, deactivated: true }), new Api.ChatForbidden({ id: 28 })];
  const telegram = new TelegramForum({ async *iterDialogs() { for (const entity of entities) yield { entity }; } });
  const groups = await telegram.forums();
  assert.deepEqual(groups.map(group => [group.id, group.kind]), [['chat-21', 'group'], ['21', 'group'], ['22', 'forum'], ['user-8', 'direct']]);
  assert.deepEqual(groups.map(group => group.canManage), [false, false, true, false]);
  assert.deepEqual(groups.map(group => [group.canModerate, group.canLink]), [[false, false], [true, true], [true, true], [false, false]]);
});

test('regular group HTTP routes select the right peer and protect basic message operations', async t => {
  const requests = [];
  const own = message(50, basicPeer);
  const differentGroup = message(51, new Api.PeerChat({ chatId: 98 }));
  let profile = alice;
  let about = '';
  const client = {
    async connect() {}, async destroy() {},
    async *iterDialogs() { yield { entity: basic }; yield { entity: supergroup }; },
    async getInputEntity(entity) {
      return entity instanceof Api.Chat ? new Api.InputPeerChat({ chatId: entity.id }) : new Api.InputPeerChannel({ channelId: entity.id, accessHash: 7 });
    },
    async invoke(req) {
      requests.push(req);
      if (req instanceof Api.auth.SendCode) return new Api.auth.SentCodeSuccess({ authorization: new Api.auth.Authorization({ user: alice }) });
      if (req instanceof Api.messages.GetPeerDialogs) return { dialogs: [{ unreadCount: 2, notifySettings: { muteUntil: 60 } }] };
      if (req instanceof Api.messages.GetHistory || req instanceof Api.messages.Search) return { users: [alice], messages: [own] };
      if (req instanceof Api.messages.GetMessages) return { users: [alice], messages: req.id[0].id === 50 ? [own] : [differentGroup] };
      if (req instanceof Api.channels.GetMessages) return { users: [alice], messages: [message(50, new Api.PeerChannel({ channelId: 21 }))] };
      if (req instanceof Api.messages.GetFullChat) return { users: [alice], fullChat: { participants: { participants: [new Api.ChatParticipantCreator({ userId: 8 })] } } };
      if (req instanceof Api.users.GetFullUser) return { users: [profile], fullUser: { id: profile.id, about } };
      if (req instanceof Api.account.UpdateProfile) {
        profile = new Api.User({ id: alice.id, firstName: req.firstName, lastName: req.lastName });
        about = req.about;
      }
      if (req instanceof Api.account.UpdateUsername) profile.username = req.username;
      if (req instanceof Api.photos.UploadProfilePhoto) profile.photo = new Api.UserProfilePhoto({ photoId: 99 });
      return true;
    },
    async uploadFile({ file }) { assert.equal(file.name, 'avatar.png'); return new Api.InputFile({ id: 42 }); },
  };
  const server = await startServer({ port: 0, env: { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'a'.repeat(32) }, makeTelegramClient: () => client });
  t.after(() => server.close());
  let cookie;
  const call = async (path, method = 'GET', data) => {
    const multipart = data instanceof FormData;
    const res = await fetch(server.url + '/api' + path, {
      method, headers: { ...(!multipart && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
      body: multipart ? data : JSON.stringify(data),
    });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  assert.equal((await call('/account/profile')).status, 401);
  await call('/auth/phone', 'POST', { phone: '+15550101234' });
  const base = '/forums/chat-21';
  const chat = base + '/topics/1';
  assert.deepEqual((await call(base + '/topics')).body, [{ id: 1, name: 'Family', unread: 2, mutedUntil: 60000 }]);
  assert.ok(requests.at(-1).peers[0].peer instanceof Api.InputPeerChat);
  assert.equal((await call(chat + '/messages')).body.messages[0].text, 'Hello');
  assert.ok(requests.at(-1) instanceof Api.messages.GetHistory);
  assert.equal((await call(chat + '/search?q=hello')).body[0].topicId, 1);
  assert.equal(requests.at(-1).topMsgId, undefined);
  assert.equal((await call(chat + '/messages', 'POST', { text: 'Hey', reply: 50 })).status, 201);
  assert.equal(requests.at(-1).replyTo.replyToMsgId, 50);
  assert.equal(requests.at(-1).replyTo.topMsgId, undefined);
  assert.equal((await call(chat + '/messages/51', 'DELETE')).status, 404);
  assert.ok(requests.at(-1) instanceof Api.messages.GetMessages);
  assert.equal((await call(chat + '/messages/50', 'DELETE')).status, 204);
  assert.ok(requests.at(-1) instanceof Api.messages.DeleteMessages);
  assert.equal(requests.at(-1).revoke, true);
  assert.equal((await call(chat + '/notifications', 'PUT', { duration: 900 })).status, 200);
  assert.ok(requests.at(-1).peer instanceof Api.InputNotifyPeer);
  assert.equal((await call(chat + '/read', 'POST', { id: 50 })).status, 204);
  assert.ok(requests.at(-1) instanceof Api.messages.ReadHistory);
  assert.equal((await call('/forums/21/topics/1/read', 'POST', { id: 50 })).status, 204);
  assert.ok(requests.at(-1) instanceof Api.channels.ReadHistory);
  assert.equal((await call('/forums/21/topics/1/messages/50', 'DELETE')).status, 204);
  assert.ok(requests.at(-1) instanceof Api.channels.DeleteMessages);
  assert.equal((await call(base + '/members?q=ali')).body.members[0].role, 'Owner');
  assert.equal((await call(base + '/topics', 'POST', { name: 'topic' })).status, 403);
  assert.equal((await call(base + '/topics/3/messages')).status, 404);
  assert.equal((await call(chat + '/messages/50/link')).status, 400);

  assert.equal((await call('/account/profile')).body.firstName, 'Alice');
  assert.equal((await call('/account/profile', 'PATCH', { firstName: '  ' })).status, 400);
  const edited = await call('/account/profile', 'PATCH', { firstName: 'Alice', lastName: 'Li', about: 'Hello!' });
  assert.equal(edited.body.name, 'Alice Li');
  assert.equal((await call('/auth/status')).body.user.about, 'Hello!');
  assert.equal((await call('/account/username', 'PUT', { username: 'a!' })).status, 400);
  assert.equal((await call('/account/username', 'PUT', { username: 'alice_li' })).body.username, 'alice_li');
  const avatar = new FormData();
  avatar.append('avatar', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'avatar.png');
  assert.equal((await call('/account/avatar', 'POST', avatar)).body.avatar, '/api/avatars/99');
});
