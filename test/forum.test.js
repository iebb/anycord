import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Api } from 'teleproto';
import { messageTopic, TelegramForum, threadReply } from '../server/telegram.js';

const peer = new Api.InputPeerChannel({ channelId: 100, accessHash: 200 });
const group = { entity: peer, peer, info: { id: '100', name: 'Test forum' } };
const general = new Api.Message({ id: 20, date: 10, message: 'General history' });
const inTopic = new Api.Message({
  id: 21, date: 11, message: 'Topic history',
  replyTo: new Api.MessageReplyHeader({ forumTopic: true, replyToTopId: 5, replyToMsgId: 18 }),
});

test('new messages and replies use the correct Telegram topic fields', () => {
  assert.equal(threadReply(1), undefined);
  assert.deepEqual(threadReply(1, 25).toJSON().replyToMsgId, 25);
  assert.equal(threadReply(1, 25).topMsgId, undefined);
  assert.equal(threadReply(5).replyToMsgId, 5);
  assert.equal(threadReply(5).topMsgId, undefined);
  assert.equal(threadReply(5, 18).replyToMsgId, 18);
  assert.equal(threadReply(5, 18).topMsgId, 5);
  assert.equal(messageTopic(general), 1);
  assert.equal(messageTopic(inTopic), 5);
});

test('history and individual messages stay within the selected topic', async () => {
  const requests = [];
  const forum = new TelegramForum({
    async invoke(request) {
      requests.push(request);
      return { messages: [inTopic, general] };
    },
  });
  assert.deepEqual((await forum.history(group, 1)).messages.map(row => row.id), [20]);
  assert.deepEqual((await forum.history(group, 5)).messages.map(row => row.id), [21]);
  assert.deepEqual(requests.map(request => request.msgId), [1, 5]);
  await assert.rejects(forum.getMessage(group, 1, 21), { status: 404 });
  assert.equal((await forum.getMessage(group, 5, 21)).id, 21);
});

test('server search links messages and previews to their originating topic', async () => {
  const preview = new Api.Message({ ...inTopic.toJSON(), id: 42, date: 12, replyTo: inTopic.replyTo,
    message: 'https://example.org/page', media: new Api.MessageMediaWebPage({
      webpage: new Api.WebPage({ url: 'https://example.org/page', title: 'Example', photo: new Api.Photo({ id: 43 }) }),
    }) });
  const forum = new TelegramForum({ async invoke() { return { messages: [general, preview] }; } });
  const results = await forum.search(group, undefined, 'example');
  assert.deepEqual(results.map(item => item.topicId), [1, 5]);
  assert.equal(results[1].embed.image, '/api/forums/100/topics/5/messages/42/media');
  assert.deepEqual((await forum.search(group, 1, 'example')).map(item => item.id), [20]);
});

test('profile photos and saved stickers belong to the Telegram session that discovered them', async () => {
  const user = new Api.User({ id: 50, firstName: 'Robin', photo: new Api.UserProfilePhoto({ photoId: 15 }) });
  const doc = new Api.Document({ id: 25, accessHash: 42, fileReference: Buffer.alloc(0), mimeType: 'image/webp', attributes: [] });
  const requests = [];
  const forum = new TelegramForum({
    async downloadProfilePhoto(entity) { assert.equal(entity, user); return Buffer.from('photo'); },
    async invoke(request) {
      requests.push(request);
      if (request instanceof Api.messages.GetRecentStickers) return { stickers: [doc] };
      return {};
    },
  });
  assert.equal(forum.profile(user).avatar, '/api/avatars/15');
  assert.equal((await forum.avatar('15')).toString(), 'photo');
  await assert.rejects(new TelegramForum({}).avatar('15'), { status: 404 });
  await forum.send(group, 5, '', null, null, '100', { kind: 'stickers', id: '25' });
  assert.ok(requests.at(-1) instanceof Api.messages.SendMedia);
  assert.equal(requests.at(-1).replyTo.replyToMsgId, 5);
  await assert.rejects(forum.savedDocument('stickers', '26'), { status: 404 });
});

test('General falls back to filtering group history if thread 1 is unavailable', async () => {
  const forum = new TelegramForum({
    async invoke(request) {
      if (request instanceof Api.messages.GetReplies) throw Object.assign(new Error(), { errorMessage: 'MSG_ID_INVALID' });
      assert.ok(request instanceof Api.messages.GetHistory);
      return { messages: [inTopic, general] };
    },
  });
  const result = await forum.history(group, 1);
  assert.equal(result.cursor, null);
  assert.deepEqual(result.messages.map(row => row.id), [20]);
});

const moderatorGroup = { ...group, info: { ...group.info, canModerate: true, canViewAudit: true } };
const inputUser = new Api.InputPeerUser({ userId: 50, accessHash: 60 });
const member = new Api.ChannelParticipant({ userId: 50, date: 10 });

function moderationForum(participant, updates) {
  return new TelegramForum({
    async getInputEntity(peer) {
      assert.equal(String(peer.userId), '50');
      return inputUser;
    },
    async invoke(request) {
      if (request instanceof Api.channels.GetParticipant) return { participant };
      assert.ok(request instanceof Api.channels.EditBanned);
      assert.equal(request.channel, group.entity);
      assert.equal(request.participant, inputUser);
      updates.push(request.bannedRights);
    },
  });
}

test('timeouts keep channels readable, and kick uses an expiring ban before unbanning', async () => {
  const updates = [];
  const forum = moderationForum(member, updates);
  const start = Math.floor(Date.now() / 1000);
  await forum.moderate(moderatorGroup, '13', '50', 'timeout', 600);
  assert.ok(updates[0].untilDate >= start + 600);
  assert.equal(updates[0].viewMessages, undefined);
  assert.equal(updates[0].sendPlain, true);
  assert.equal(updates[0].sendReactions, true);
  await forum.moderate(moderatorGroup, '13', '50', 'kick');
  assert.equal(updates[1].viewMessages, true);
  assert.ok(updates[1].untilDate >= start + 300);
  assert.equal(updates[2].untilDate, 0);
  assert.equal(updates[2].viewMessages, undefined);
});

test('moderation checks permissions and preserves unrelated restrictions', async () => {
  const updates = [];
  const current = new Api.ChannelParticipantBanned({
    peer: new Api.PeerUser({ userId: 50 }), kickedBy: 13, date: 10,
    bannedRights: new Api.ChatBannedRights({ untilDate: 0, inviteUsers: true }),
  });
  const forum = moderationForum(current, updates);
  await assert.rejects(forum.moderate(group, '13', '50', 'ban'), { status: 403 });
  await assert.rejects(forum.moderate(moderatorGroup, '50', '50', 'ban'), { status: 400 });
  await assert.rejects(forum.moderate(moderatorGroup, '13', '50', 'timeout', 5), { status: 400 });
  await assert.rejects(forum.moderate(moderatorGroup, '13', '50', 'timeout', 600), { status: 409 });
  await assert.rejects(forum.moderate(moderatorGroup, '13', '50', 'remove-timeout'), { status: 409 });
  const creatorForum = moderationForum(new Api.ChannelParticipantCreator({ userId: 50 }), updates);
  await assert.rejects(creatorForum.moderate(moderatorGroup, '13', '50', 'kick'), { status: 403 });
  assert.deepEqual(updates, []);
});

test('banned members and audit entries resolve the correct user identities', async () => {
  const user = new Api.User({ id: 50, firstName: 'Robin' });
  const admin = new Api.User({ id: 13, firstName: 'Sky' });
  const rights = new Api.ChatBannedRights({ untilDate: 0, viewMessages: true });
  const banned = new Api.ChannelParticipantBanned({ peer: new Api.PeerUser({ userId: 50 }), left: true, bannedRights: rights });
  const event = new Api.ChannelAdminLogEvent({ id: 42, userId: 13, date: 100,
    action: new Api.ChannelAdminLogEventActionParticipantToggleBan({ prevParticipant: member, newParticipant: banned }) });
  const forum = new TelegramForum({ async invoke(request) {
    if (request instanceof Api.channels.GetParticipants) {
      assert.ok(request.filter instanceof Api.ChannelParticipantsKicked);
      return { users: [user, admin], participants: [banned], count: 1 };
    }
    assert.ok(request instanceof Api.channels.GetAdminLog);
    return { users: [user, admin], events: [event] };
  } });
  await assert.rejects(forum.members(group, { banned: true }), { status: 403 });
  await assert.rejects(forum.audit(group), { status: 403 });
  const listing = await forum.members(moderatorGroup, { banned: true });
  assert.deepEqual(listing.members.map(item => [item.id, item.banned]), [['50', true]]);
  const audit = await forum.audit(moderatorGroup);
  assert.equal(audit.entries[0].actor.name, 'Sky');
  assert.equal(audit.entries[0].text, 'Banned Robin');
});

test('notification changes are scoped to a verified topic and preserve the duration on the wire', async () => {
  const checked = [];
  const changed = [];
  const forum = new TelegramForum({ async invoke(request) {
    if (request instanceof Api.messages.GetForumTopicsByID) {
      checked.push(...request.topics);
      return { topics: request.topics[0] === 5 ? [new Api.ForumTopic({ id: 5 })] : [] };
    }
    assert.ok(request instanceof Api.account.UpdateNotifySettings);
    assert.ok(request.peer instanceof Api.InputNotifyForumTopic);
    assert.equal(request.peer.peer, peer);
    assert.equal(request.peer.topMsgId, 5);
    assert.doesNotThrow(() => request.getBytes());
    changed.push(request.settings.muteUntil);
    return true;
  } });
  const earlier = Math.floor(Date.now() / 1000);
  const temporary = await forum.muteTopic(group, 5, 900);
  assert.ok(temporary.mutedUntil >= (earlier + 900) * 1000);
  assert.equal((await forum.muteTopic(group, 5, null)).mutedUntil, 2147483647000);
  assert.equal((await forum.muteTopic(group, 5, 0)).mutedUntil, 0);
  await assert.rejects(forum.muteTopic(group, 5, '900'), { status: 400 });
  await assert.rejects(forum.muteTopic(group, 6, 900), { status: 404 });
  assert.deepEqual(checked, [5, 5, 5, 6]);
  assert.deepEqual(changed, [temporary.mutedUntil / 1000, 2147483647, 0]);
});

test('composer polls and inline app selections serialize for the selected Telegram topic', async () => {
  const requests = [];
  const forum = new TelegramForum({ async invoke(request) { requests.push(request); return {}; } });
  await forum.send(group, 5, '', null, null, '738', { kind: 'poll', question: 'Which day?', options: ['Friday', 'Monday'] });
  await forum.send(group, 5, '', null, null, '739', { kind: 'inline', queryId: '753', id: 'result-1' });
  assert.ok(requests[0] instanceof Api.messages.SendMedia);
  const poll = requests[0].media.poll;
  assert.deepEqual(poll.answers.map(a => a.text.text), ['Friday', 'Monday']);
  assert.ok(poll.answers.every(a => a instanceof Api.InputPollAnswer));
  assert.ok(requests[1] instanceof Api.messages.SendInlineBotResult);
  for (const request of requests) {
    assert.equal(request.replyTo.replyToMsgId, 5);
    assert.ok(request.getBytes().byteLength > 0);
  }
});
