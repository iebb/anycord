import express from 'express';
import multer from 'multer';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Api } from 'teleproto';
import { Raw } from 'teleproto/events';
import { installAuth } from './auth.js';
import { callSettings, joinTopicCall } from './calls.js';
import { fail, groupId, isGroupChat, randomId } from './telegram.js';
import { isConversation } from './conversations.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const maxUpload = 20 * 1024 * 1024;
const safeImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxUpload, files: 1, fields: 4, fieldSize: 24_000 } });
const filename = name => String(name || 'Attachment').replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 160);
const asInt = (value, allowZero = false) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id < (allowZero ? 0 : 1) || id > 2147483647) throw fail(400, 'Invalid identifier.');
  return id;
};
const asText = (value, max, min = 1) => {
  if (typeof value !== 'string' && min === 0 && value == null) return '';
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw fail(400, `Enter up to ${max} characters.`);
  return value.trim();
};

function enforceOrigin(env) {
  const configured = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : null;
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('Origin');
    const expected = configured || `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== expected) throw fail(403, 'This action must come from the app.');
    if (req.get('Sec-Fetch-Site') === 'cross-site') throw fail(403, 'This action must come from the app.');
    next();
  };
}

function mediaSelection(value) {
  if (value == null) return null;
  if (value.kind === 'poll') {
    if (!Array.isArray(value.options) || value.options.length < 2 || value.options.length > 10) throw fail(400, 'Choose 2–10 answers.');
    const options = value.options.map(text => asText(text, 100));
    if (new Set(options).size !== options.length) throw fail(400, 'Give each answer a different name.');
    return { kind: 'poll', question: asText(value.question, 300), options };
  }
  if (value.kind === 'inline' && typeof value.queryId === 'string' && /^-?\d{1,19}$/.test(value.queryId) &&
    BigInt(value.queryId) >= -9223372036854775808n && BigInt(value.queryId) <= 9223372036854775807n) {
    return { kind: 'inline', queryId: value.queryId, id: asText(value.id, 512) };
  }
  if (['gifs', 'stickers'].includes(value.kind) && typeof value.id === 'string' && /^-?\d{1,20}$/.test(value.id)) {
    return { kind: value.kind, id: value.id };
  }
  throw fail(400, 'Invalid media selection.');
}

function installForums(router, requireUser, calls) {
  router.use(requireUser);
  router.get('/account/profile', async (req, res) => res.json(await req.telegram.forum.account()));
  router.patch('/account/profile', async (req, res) => {
    const fields = {};
    if (req.body?.firstName !== undefined) fields.firstName = asText(req.body.firstName, 64);
    if (req.body?.lastName !== undefined) fields.lastName = asText(req.body.lastName, 64, 0);
    if (req.body?.about !== undefined) fields.about = asText(req.body.about, 140, 0);
    if (!Object.keys(fields).length) throw fail(400, 'Choose a profile field to update.');
    const profile = await req.telegram.forum.updateAccount(fields);
    req.telegram.user = profile;
    res.json(profile);
  });
  router.put('/account/username', async (req, res) => {
    if (typeof req.body?.username !== 'string') throw fail(400, 'Enter a username or leave it blank to remove it.');
    const profile = await req.telegram.forum.updateUsername(asText(req.body?.username, 32, 0));
    req.telegram.user = profile;
    res.json(profile);
  });
  const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 0, fileSize: 4 * 1024 * 1024 } });
  router.post('/account/avatar', avatarUpload.single('avatar'), async (req, res) => {
    if (!req.file) throw fail(400, 'Choose a JPEG or PNG image.');
    const profile = await req.telegram.forum.updateAvatar(req.file.buffer);
    req.telegram.user = profile;
    res.json(profile);
  });
  router.get('/avatars/:id', async (req, res) => {
    res.type('image/jpeg').send(await req.telegram.forum.avatar(req.params.id));
  });
  router.get('/library/:kind', async (req, res) => {
    const { kind } = req.params;
    const docs = await req.telegram.forum.mediaLibrary(kind);
    res.json(docs.map(doc => ({
      id: String(doc.id), kind, name: doc.attributes.find(a => a instanceof Api.DocumentAttributeSticker)?.alt ||
        doc.attributes.find(a => a instanceof Api.DocumentAttributeFilename)?.fileName || (kind === 'gifs' ? 'GIF' : 'Sticker'),
      thumbnail: doc.thumbs?.length ? `/api/library/${kind}/${doc.id}/thumbnail` : undefined,
    })));
  });
  async function thumbnail(client, doc, res) {
    const size = doc?.thumbs?.find(item => item instanceof Api.PhotoSize || item instanceof Api.PhotoCachedSize) || doc?.thumbs?.find(item => item instanceof Api.PhotoStrippedSize);
    if (!size) throw fail(404, 'Preview unavailable.');
    const data = await client.downloadMedia(new Api.MessageMediaDocument({ document: doc }), { thumb: size });
    if (!Buffer.isBuffer(data) || !data.length) throw fail(404, 'Preview unavailable.');
    res.type(data.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : 'image/jpeg').send(data);
  }
  router.get('/library/:kind/:id/thumbnail', async (req, res) => {
    const { client, forum } = req.telegram;
    await thumbnail(client, await forum.savedDocument(req.params.kind, req.params.id), res);
  });
  router.get('/calls', (req, res) => res.json({ available: Boolean(calls) }));
  router.get('/events', (req, res) => {
    const client = req.telegram.client;
    const signal = req.telegram.controller.signal;
    const events = new Raw({});
    let debounce;
    const emit = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => res.write('event: sync\ndata: {}\n\n'), 250);
    };
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write(': connected\n\n');
    client.addEventHandler(emit, events);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    const abort = () => res.end();
    signal.addEventListener('abort', abort);
    res.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(debounce);
      signal.removeEventListener('abort', abort);
      client.removeEventHandler(emit, events);
    });
  });
  router.get('/forums', async (req, res) => res.json(await req.telegram.forum.forums(req.query.refresh === '1')));
  router.post('/direct', async (req, res) => {
    const username = asText(req.body?.username, 33).replace(/^@/, '');
    if (!/^[a-z][a-z0-9_]{0,31}$/i.test(username)) throw fail(400, 'Enter a Telegram username.');
    res.json(await req.telegram.forum.openDirect(username, req.body?.addContact === true));
  });
  router.post('/forums', async (req, res) => {
    const title = asText(req.body?.name, 128);
    const { client, forum } = req.telegram;
    const result = await client.invoke(new Api.channels.CreateChannel({ title, about: '', megagroup: true, forum: true }));
    const entity = result.chats?.find(chat => chat instanceof Api.Channel && chat.megagroup && chat.forum);
    forum.groupsAt = 0;
    res.status(201).json({ id: entity ? String(entity.id) : null });
  });
  router.post('/forums/join', async (req, res) => {
    const value = asText(req.body?.invite, 260);
    const privateInvite = /^https:\/\/t\.me\/(?:\+|joinchat\/)([a-zA-Z0-9_-]{10,128})\/?$/.exec(value);
    const username = /^(?:https:\/\/t\.me\/|@)([a-zA-Z0-9_]{1,32})\/?$/.exec(value);
    const { client, forum } = req.telegram;
    let entity;
    if (privateInvite) {
      const hash = privateInvite[1];
      const preview = await client.invoke(new Api.messages.CheckChatInvite({ hash }));
      if (preview.chat && !isGroupChat(preview.chat)) {
        throw fail(400, 'This invite does not point to a group.');
      }
      if (preview instanceof Api.ChatInviteAlready) entity = preview.chat;
      else {
        if (preview instanceof Api.ChatInvite && (preview.broadcast || (preview.channel && !preview.megagroup))) {
          throw fail(400, 'This invite does not point to a group.');
        }
        try {
          const result = await client.invoke(new Api.messages.ImportChatInvite({ hash }));
          entity = result.chats?.find(isGroupChat);
        } catch (error) {
          if (error.errorMessage === 'INVITE_REQUEST_SENT') return res.status(202).json({ pending: true });
          throw error;
        }
      }
    } else if (username) {
      const result = await client.invoke(new Api.contacts.ResolveUsername({ username: username[1] }));
      entity = result.chats.find(isGroupChat);
      if (!entity) throw fail(400, 'This link does not point to a group.');
      if (entity.left) {
        try {
          await client.invoke(new Api.channels.JoinChannel({ channel: entity }));
        } catch (error) {
          if (error.errorMessage === 'INVITE_REQUEST_SENT') return res.status(202).json({ pending: true });
          throw error;
        }
      }
    } else throw fail(400, 'Enter a Telegram invite link or public @username.');
    forum.groupsAt = 0;
    res.json({ id: entity ? groupId(entity) : null });
  });

  router.param('group', async (req, res, next, id) => {
    if (!/^(?:chat-|user-)?\d{1,20}$/.test(id)) throw fail(400, 'Invalid chat identifier.');
    req.group = await req.telegram.forum.group(id);
    next();
  });
  router.param('topic', (req, res, next, id) => {
    req.topicId = asInt(id);
    next();
  });
  router.param('message', (req, res, next, id) => {
    req.messageId = asInt(id);
    next();
  });

  const group = '/forums/:group';
  const topic = group + '/topics/:topic';
  const messages = topic + '/messages';
  const message = messages + '/:message';
  const checked = async (req) => req.telegram.forum.topic(req.group, req.topicId);

  router.get(group + '/summary', async (req, res) => {
    if (isConversation(req.group.info)) throw fail(404, 'Choose a forum.');
    const { fullChat } = await req.telegram.client.invoke(new Api.channels.GetFullChannel({ channel: req.group.entity }));
    res.json({ memberCount: fullChat.participantsCount ?? null, onlineCount: fullChat.onlineCount ?? null });
  });

  router.get(group + '/events', async (req, res) => {
    if (isConversation(req.group.info)) throw fail(404, 'Events are unavailable for this conversation.');
    const { client } = req.telegram;
    const { fullChat } = await client.invoke(new Api.channels.GetFullChannel({ channel: req.group.entity }));
    if (!fullChat?.call) return res.json([]);
    const { call } = await client.invoke(new Api.phone.GetGroupCall({ call: fullChat.call, limit: 1 }));
    res.json(call?.scheduleDate ? [{ title: call.title || 'Voice chat', date: call.scheduleDate * 1000 }] : []);
  });
  router.get(group + '/boosts', async (req, res) => {
    if (isConversation(req.group.info)) throw fail(404, 'Boosts are unavailable for this conversation.');
    const { level, boosts } = await req.telegram.client.invoke(new Api.premium.GetBoostsStatus({ peer: req.group.peer }));
    res.json({ level, boosts });
  });

  router.post(topic + '/call', async (req, res) => {
    res.json(await joinTopicCall(calls, req.telegram, req.group, req.topicId));
  });

  router.post(group + '/leave', async (req, res) => {
    if (!req.group.info.canLeave) throw fail(403, 'The owner must transfer ownership before leaving.');
    const { client, forum } = req.telegram;
    await client.invoke(req.group.entity instanceof Api.Chat
      ? new Api.messages.DeleteChatUser({ chatId: req.group.entity.id, userId: new Api.InputUserSelf() })
      : new Api.channels.LeaveChannel({ channel: req.group.entity }));
    forum.groups.delete(req.group.info.id);
    forum.groupsAt = 0;
    res.status(204).end();
  });

  router.get(group + '/topics', async (req, res) => res.json(await req.telegram.forum.topics(req.group)));
  router.post(group + '/topics', async (req, res) => {
    if (!req.group.info.canManage) throw fail(403, 'You need permission to create channels.');
    const title = asText(req.body?.name, 128);
    const result = await req.telegram.client.invoke(new Api.messages.CreateForumTopic({
      peer: req.group.peer, title, randomId: randomId(),
    }));
    const id = result.updates?.find(update => update.message?.action instanceof Api.MessageActionTopicCreate)?.message.id;
    res.status(201).json({ id });
  });
  router.patch(topic, async (req, res) => {
    if (!req.group.info.canManage) throw fail(403, 'You need permission to manage channels.');
    await checked(req);
    const title = req.body?.name === undefined ? undefined : asText(req.body.name, 128);
    const closed = typeof req.body?.closed === 'boolean' ? req.body.closed : undefined;
    if (title === undefined && closed === undefined) throw fail(400, 'Provide a channel name or status.');
    await req.telegram.client.invoke(new Api.messages.EditForumTopic({ peer: req.group.peer, topicId: req.topicId, title, closed }));
    res.status(204).end();
  });
  router.delete(topic, async (req, res) => {
    if (!req.group.info.canManage || req.topicId === 1) throw fail(403, 'This channel cannot be deleted.');
    await checked(req);
    let remaining;
    do {
      const result = await req.telegram.client.invoke(new Api.messages.DeleteTopicHistory({ peer: req.group.peer, topMsgId: req.topicId }));
      remaining = result.offset;
    } while (remaining > 0);
    res.status(204).end();
  });
  router.put(topic + '/notifications', async (req, res) => {
    res.json(await req.telegram.forum.muteTopic(req.group, req.topicId, req.body?.duration));
  });
  router.get(group + '/members', async (req, res) => {
    const offset = req.query.offset === undefined ? 0 : asInt(req.query.offset, true);
    const q = asText(req.query.q, 100, 0);
    res.json(await req.telegram.forum.members(req.group, { offset, q, banned: req.query.banned === '1' }));
  });
  router.get(group + '/audit', async (req, res) => {
    const before = req.query.before;
    if (before !== undefined && (typeof before !== 'string' || !/^[1-9]\d{0,18}$/.test(before) ||
        BigInt(before) > 9223372036854775807n)) throw fail(400, 'Invalid audit log cursor.');
    res.json(await req.telegram.forum.audit(req.group, before));
  });
  const moderationInFlight = new Set();
  router.post(group + '/members/:member/moderation', async (req, res) => {
    const id = req.params.member;
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) throw fail(400, 'Invalid member identifier.');
    const key = `${req.group.info.id}/${id}`;
    if (moderationInFlight.has(key)) throw fail(409, 'A moderation action is already in progress.');
    moderationInFlight.add(key);
    try {
      await req.telegram.forum.moderate(req.group, req.telegram.user.id, id, req.body?.action, req.body?.duration);
      res.status(204).end();
    } finally {
      moderationInFlight.delete(key);
    }
  });
  router.post(group + '/invite', async (req, res) => {
    if (req.group.info.kind === 'direct') throw fail(404, 'This conversation has no invite link.');
    if (req.group.info.username) return res.json({ url: `https://t.me/${req.group.info.username}` });
    if (!req.group.info.canInvite) throw fail(403, 'You need permission to create an invite.');
    const result = await req.telegram.client.invoke(new Api.messages.ExportChatInvite({
      peer: req.group.peer, expireDate: Math.floor(Date.now() / 1000) + 86400,
    }));
    res.json({ url: result.link });
  });
  router.get(messages, async (req, res) => {
    await checked(req);
    const cursor = req.query.before === undefined ? 0 : asInt(req.query.before);
    res.json(await req.telegram.forum.history(req.group, req.topicId, cursor));
  });
  router.get(topic + '/search', async (req, res) => {
    await checked(req);
    const pinned = req.query.pinned === '1';
    const query = pinned ? '' : asText(req.query.q, 250);
    res.json(await req.telegram.forum.search(req.group, req.topicId, query, pinned));
  });
  router.get(group + '/search', async (req, res) => {
    res.json(await req.telegram.forum.search(req.group, undefined, asText(req.query.q, 250)));
  });
  router.post(topic + '/read', async (req, res) => {
    const id = asInt(req.body?.id);
    const current = await checked(req);
    if (isConversation(req.group.info)) {
      await req.telegram.client.invoke(req.group.entity instanceof Api.Channel
        ? new Api.channels.ReadHistory({ channel: req.group.entity, maxId: id })
        : new Api.messages.ReadHistory({ peer: req.group.peer, maxId: id }));
    } else if (id > (current.readInboxMaxId || 0) && current.unreadCount > 0) {
      await req.telegram.client.invoke(new Api.messages.ReadDiscussion({ peer: req.group.peer, msgId: req.topicId, readMaxId: id }));
    }
    res.status(204).end();
  });
  router.post(topic + '/apps', async (req, res) => {
    const current = await checked(req);
    if (current.closed || !req.group.info.canWrite) throw fail(403, 'You cannot post in this channel.');
    const username = asText(req.body?.bot, 33).replace(/^@/, '');
    if (!/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(username)) throw fail(400, 'Enter a Telegram bot username.');
    res.json(await req.telegram.forum.inlineResults(req.group, username, asText(req.body?.query, 250, 0)));
  });
  router.post(message + '/vote', async (req, res) => {
    const current = await req.telegram.forum.getMessage(req.group, req.topicId, req.messageId, true);
    const choices = req.body?.options;
    if (!current.poll || current.poll.closed || !Array.isArray(choices) || !choices.length ||
      choices.length > (current.poll.multiple ? current.poll.answers.length : 1) || new Set(choices).size !== choices.length ||
      !choices.every(option => current.poll.answers.some(answer => answer.option === option))) throw fail(400, 'Choose an available poll answer.');
    await req.telegram.client.invoke(new Api.messages.SendVote({ peer: req.group.peer, msgId: req.messageId,
      options: choices.map(option => Buffer.from(option, 'base64')) }));
    res.json(await req.telegram.forum.getMessage(req.group, req.topicId, req.messageId, true));
  });
  router.post(messages, upload.single('file'), async (req, res) => {
    const channel = await checked(req);
    if (channel.closed || !req.group.info.canWrite) throw fail(403, 'You cannot post in this channel.');
    const saved = mediaSelection(req.body?.saved);
    if (saved && req.file) throw fail(400, 'Choose one attachment.');
    const attachment = req.file || saved;
    const text = asText(req.body?.text, attachment ? 1024 : 4096, attachment ? 0 : 1);
    const reply = req.body?.reply ? asInt(req.body.reply) : null;
    const nonce = req.body?.nonce;
    if (nonce !== undefined && (typeof nonce !== 'string' || !/^\d{1,19}$/.test(nonce) || BigInt(nonce) > 9223372036854775807n)) {
      throw fail(400, 'Invalid send identifier.');
    }
    const file = req.file && { name: filename(req.file.originalname), buffer: req.file.buffer };
    if (file && !file.buffer.length) throw fail(400, 'Choose a file that contains data.');
    if (req.body?.voiceDuration !== undefined) {
      const duration = asInt(req.body.voiceDuration);
      const header = file?.buffer;
      if (!header || duration > 300) throw fail(400, 'Choose a voice recording up to five minutes.');
      const mime = header.toString('ascii', 0, 4) === 'OggS' ? 'audio/ogg' :
        header.toString('ascii', 4, 8) === 'ftyp' ? 'audio/mp4' : null;
      if (!mime) throw fail(400, 'Choose an Ogg or M4A voice recording.');
      Object.assign(file, { voiceMime: mime, duration });
    }
    try {
      await req.telegram.forum.send(req.group, req.topicId, text, reply, file, nonce, saved);
    } catch (error) {
      if (error.errorMessage !== 'RANDOM_ID_DUPLICATE') throw error;
    }
    res.status(201).json({ sent: true });
  });
  router.patch(message, async (req, res) => {
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    if (!current.out) throw fail(403, 'You can only edit your own messages.');
    const text = asText(req.body?.text, current.media ? 1024 : 4096, current.media ? 0 : 1);
    if (text !== current.message) {
      await client.invoke(new Api.messages.EditMessage({ peer: req.group.peer, id: current.id, message: text }));
    }
    res.status(204).end();
  });
  router.delete(message, async (req, res) => {
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    if (!current.out && !req.group.info.canDelete) throw fail(403, 'You cannot delete this message.');
    await client.invoke(req.group.entity instanceof Api.Channel ? new Api.channels.DeleteMessages({ channel: req.group.entity, id: [current.id] }) :
      new Api.messages.DeleteMessages({ id: [current.id], revoke: true }));
    res.status(204).end();
  });
  router.post(message + '/react', async (req, res) => {
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    const emoji = asText(req.body?.emoji, 16);
    const chosen = (current.reactions?.results || []).filter(result => result.chosenOrder != null)
      .sort((a, b) => a.chosenOrder - b.chosenOrder).map(result => result.reaction);
    const index = chosen.findIndex(reaction => reaction.emoticon === emoji);
    if (index >= 0) chosen.splice(index, 1);
    else chosen.push(new Api.ReactionEmoji({ emoticon: emoji }));
    await client.invoke(new Api.messages.SendReaction({ peer: req.group.peer, msgId: current.id, reaction: chosen }));
    res.json(await forum.getMessage(req.group, req.topicId, current.id, true));
  });
  router.post(message + '/pin', async (req, res) => {
    if (!req.group.info.canPin) throw fail(403, 'You need permission to pin messages.');
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    await client.invoke(new Api.messages.UpdatePinnedMessage({ peer: req.group.peer, id: current.id, unpin: Boolean(current.pinned), silent: true }));
    res.json(await forum.getMessage(req.group, req.topicId, current.id, true));
  });
  router.get(message + '/link', async (req, res) => {
    if (!req.group.info.canLink) throw fail(400, 'Telegram message links are unavailable in basic groups.');
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    const result = await client.invoke(new Api.channels.ExportMessageLink({ channel: req.group.entity, id: current.id, thread: req.topicId !== 1 }));
    res.json({ url: result.link });
  });
  router.get(message + '/thumbnail', async (req, res) => {
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    await thumbnail(client, current.media?.document, res);
  });
  router.get(message + '/media', async (req, res) => {
    const { client, forum } = req.telegram;
    const current = await forum.getMessage(req.group, req.topicId, req.messageId);
    const document = current.media?.document;
    const preview = current.media?.webpage?.photo;
    const photo = current.media?.photo || preview;
    if (!(document instanceof Api.Document) && !(photo instanceof Api.Photo)) throw fail(404, 'Attachment is unavailable.');
    if (document && Number(document.size) > maxUpload) throw fail(413, 'Open this large file in Telegram.');
    const content = await client.downloadMedia(preview instanceof Api.Photo ? new Api.MessageMediaPhoto({ photo: preview }) : current);
    if (!Buffer.isBuffer(content) || !content.length) throw fail(404, 'Attachment is unavailable.');
    const name = document?.attributes.find(a => a instanceof Api.DocumentAttributeFilename)?.fileName || 'Photo.jpg';
    const mime = document?.mimeType || 'image/jpeg';
    if (safeImageTypes.has(mime) || ['video/mp4', 'video/webm', 'video/quicktime', 'audio/ogg', 'audio/mp4', 'audio/mpeg'].includes(mime)) res.type(mime);
    else res.attachment(filename(name)).type('application/octet-stream');
    res.set('Accept-Ranges', 'bytes');
    const ranges = req.range(content.length, { combine: true });
    if (ranges === -1) return res.status(416).set('Content-Range', 'bytes */' + content.length).end();
    if (ranges?.type === 'bytes' && ranges.length === 1) {
      const { start, end } = ranges[0];
      return res.status(206).set('Content-Range', `bytes ${start}-${end}/${content.length}`).send(content.subarray(start, end + 1));
    }
    res.send(content);
  });
}

export async function startServer({
  env = process.env, dev = false, port = Number(env.PORT || 3000),
  host = env.HOST || '127.0.0.1', makeTelegramClient, assetsDir = root + 'dist', mobile,
} = {}) {
  const app = express();
  const server = createServer(app);
  const calls = callSettings(env);
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    res.set('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=()');
    if (!dev) {
      const connections = ["'self'", ...(calls?.connectOrigins || []), ...(mobile ? ['wss:', 'https:'] : [])].join(' ');
      res.set('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src ${connections}; media-src 'self' blob:; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
    }
    next();
  });
  mobile?.protect(app);
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, enforceOrigin(env));
  mobile?.routes(app, () => auth.reset());
  app.use('/api', express.json({ limit: '48kb' }));
  const auth = installAuth(app, env, makeTelegramClient);
  const router = express.Router();
  installForums(router, auth.requireUser, calls);
  app.use('/api', router);
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'This endpoint is unavailable.' }));
  let vite;
  if (dev) {
    const { createServer: createVite } = await import('vite');
    vite = await createVite({ root, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(assetsDir, { index: 'index.html', setHeaders(res, file) {
      if (file.endsWith('.html') || file.endsWith('sw.js')) res.set('Cache-Control', 'no-cache');
      else if (file.includes('/assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } }));
  }
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const reason = error.errorMessage || '';
    let status = error.status || 502;
    let message = error.status && error.status < 500 ? error.message : 'The server could not complete that request.';
    if (error.status === 503) message = error.message;
    if (error.code === 'LIMIT_FILE_SIZE') { status = 413; message = req.path.endsWith('/account/avatar') ? 'Choose an image up to 4 MB.' : 'Choose a file under 20 MB.'; }
    if (reason === 'ABOUT_TOO_LONG') { status = 400; message = 'Your bio exceeds the limit for your Telegram account.'; }
    if (reason === 'FIRSTNAME_INVALID') { status = 400; message = 'Enter a valid first name.'; }
    if (['USERNAME_INVALID', 'USERNAME_PURCHASE_AVAILABLE'].includes(reason)) { status = 400; message = 'That username is unavailable.'; }
    if (reason === 'USERNAME_NOT_OCCUPIED') { status = 404; message = 'No Telegram user has that username.'; }
    if (reason.includes('AUTH_KEY') || reason === 'SESSION_REVOKED') {
      if (req.telegram) auth.expire(req, res);
      status = 401; message = 'Your Telegram session expired. Sign in again.';
    }
    if (reason.includes('FLOOD') || reason.includes('SLOWMODE')) { status = 429; message = 'Telegram is limiting this action. Try again shortly.'; }
    if (reason.includes('FORBIDDEN') || reason.includes('ADMIN_REQUIRED') || reason.includes('WRITE_FORBIDDEN') || reason.includes('TOPIC_CLOSED')) {
      status = 403; message = 'Telegram does not allow this action for your account here.';
    }
    if (reason.includes('REACTION_INVALID') || reason.includes('REACTIONS_TOO_MANY')) {
      status = 400; message = 'This reaction is unavailable in this channel.';
    }
    if (reason.includes('MESSAGE_EDIT_TIME_EXPIRED')) { status = 403; message = 'Telegram’s edit window for this message has closed.'; }
    res.status(status).json({ error: message });
  });

  server.on('close', () => { auth.close(); void vite?.close(); });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
  } catch (error) {
    auth.close();
    await vite?.close();
    throw error;
  }
  return { server, url: `http://${host}:${server.address().port}`, close: () => { auth.close(); server.close(); } };
}
