import { randomBytes } from 'node:crypto';
import { Api } from 'teleproto';
import { CustomFile } from 'teleproto/client/uploads';
import { getInputDocument, getInputUser } from 'teleproto/Utils';
import bigInt from 'big-integer';
import { isConversation } from './conversations.js';

export const fail = (status, message) => Object.assign(new Error(message), { status });
export const randomId = () => bigInt(randomBytes(8).readBigInt64BE().toString());
export const person = (user) => ({
  id: String(user.id),
  name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.title || user.username || 'Unknown member',
  username: user.username || '',
  bot: Boolean(user.bot),
  nameColor: Number.isInteger(user.color?.color) ? user.color.color : undefined,
  online: user.status instanceof Api.UserStatusOnline && user.status.expires > Date.now() / 1000,
});

export function messageTopic(message) {
  const reply = message.replyTo;
  if (message.action instanceof Api.MessageActionTopicCreate) return message.id;
  if (reply?.forumTopic) return reply.replyToTopId || reply.replyToMsgId || 1;
  return 1;
}

export function threadReply(topicId, replyId) {
  if (replyId) return new Api.InputReplyToMessage({
    replyToMsgId: replyId,
    topMsgId: topicId !== 1 && topicId !== replyId ? topicId : undefined,
  });
  if (topicId !== 1) return new Api.InputReplyToMessage({ replyToMsgId: topicId });
}

export const isGroupChat = entity => entity instanceof Api.Chat ||
  (entity instanceof Api.Channel && entity.megagroup && !entity.broadcast);
export const groupId = entity => entity instanceof Api.User ? 'user-' + entity.id :
  entity instanceof Api.Chat ? 'chat-' + entity.id : String(entity.id);

const forumInfo = (entity) => ({
  id: groupId(entity), name: entity.title, username: entity.username || '',
  kind: entity.forum ? 'forum' : 'group',
  memberCount: entity.participantsCount,
  canLink: !(entity instanceof Api.Chat),
  canManage: Boolean(entity.forum && (entity.creator || entity.adminRights?.manageTopics)),
  canPin: Boolean(entity.creator || entity.adminRights?.pinMessages),
  canDelete: Boolean(entity.creator || entity.adminRights?.deleteMessages),
  canModerate: entity instanceof Api.Channel && Boolean(entity.creator || entity.adminRights?.banUsers),
  canViewAudit: entity instanceof Api.Channel && Boolean(entity.creator || entity.adminRights),
  canInvite: Boolean(entity.creator || entity.adminRights?.inviteUsers),
  canLeave: !entity.creator,
  canWrite: !entity.bannedRights?.sendMessages &&
    Boolean(entity.creator || entity.adminRights || !entity.defaultBannedRights?.sendMessages),
});

function dialogActivity(dialog) {
  const message = dialog.message;
  let preview = message?.message;
  if (!preview && message?.media) {
    const document = message.media.document;
    const attributes = document?.attributes || [];
    if (message.media.photo) preview = 'Photo';
    else if (attributes.some(a => a instanceof Api.DocumentAttributeSticker)) preview = 'Sticker';
    else if (attributes.some(a => a instanceof Api.DocumentAttributeAudio && a.voice)) preview = 'Voice message';
    else if (attributes.some(a => a instanceof Api.DocumentAttributeAnimated)) preview = 'GIF';
    else preview = attributes.find(a => a instanceof Api.DocumentAttributeFilename)?.fileName || 'Attachment';
  }
  const sender = message?.out ? 'You' : dialog.entity instanceof Api.User ? person(dialog.entity).name :
    message?.sender ? person(message.sender).name : '';
  return { unread: dialog.unreadCount || 0, mentions: dialog.unreadMentionsCount || 0,
    mutedUntil: (dialog.dialog?.notifySettings?.muteUntil || 0) * 1000, lastDate: (dialog.date || message?.date || 0) * 1000,
    preview: preview ? (sender ? sender + ': ' : '') + preview.replace(/\s+/g, ' ').slice(0, 200) : '' };
}

const timeoutFlags = {
  sendMessages: true, sendMedia: true, sendStickers: true, sendGifs: true,
  sendGames: true, sendInline: true, embedLinks: true, sendPolls: true,
  sendPhotos: true, sendVideos: true, sendRoundvideos: true, sendAudios: true,
  sendVoices: true, sendDocs: true, sendPlain: true, sendReactions: true,
};
const timeoutDurations = new Set([60, 300, 600, 3600, 86400, 604800]);
const muteDurations = new Set([0, 900, 3600, 10800, 28800, 86400, null]);
const nowSeconds = () => Math.floor(Date.now() / 1000);
const participantId = (participant) => String(participant?.userId ?? participant?.peer?.userId ?? '');

function activeRights(participant, now = nowSeconds()) {
  const rights = participant?.bannedRights;
  return rights && (rights.untilDate === 0 || rights.untilDate > now) ? rights : null;
}

function isTimeout(rights) {
  return rights && rights.untilDate > 0 && rights.sendPlain && rights.sendPolls &&
    rights.sendStickers && rights.sendPhotos && rights.sendDocs &&
    !rights.viewMessages && !rights.changeInfo && !rights.inviteUsers &&
    !rights.pinMessages && !rights.manageTopics && !rights.editRank && !rights.manageLinkedPeers;
}

function logDescription(action, people) {
  if (action instanceof Api.ChannelAdminLogEventActionParticipantToggleBan) {
    const before = action.prevParticipant?.bannedRights;
    const after = action.newParticipant?.bannedRights;
    const id = participantId(action.newParticipant || action.prevParticipant);
    const name = people.get(id)?.name || 'a member';
    if (after?.viewMessages) return after.untilDate ? `Removed ${name}` : `Banned ${name}`;
    if (before?.viewMessages) return `Unbanned ${name}`;
    if (isTimeout(after)) return `Timed out ${name}`;
    if (isTimeout(before)) return `Removed the timeout for ${name}`;
    return `Updated restrictions for ${name}`;
  }
  if (action instanceof Api.ChannelAdminLogEventActionCreateTopic) return `Created #${action.topic.title || action.topic.id}`;
  if (action instanceof Api.ChannelAdminLogEventActionEditTopic) return `Updated #${action.newTopic.title || action.newTopic.id}`;
  if (action instanceof Api.ChannelAdminLogEventActionDeleteTopic) return `Deleted #${action.topic.title || action.topic.id}`;
  if (action instanceof Api.ChannelAdminLogEventActionParticipantToggleAdmin) return 'Updated a member’s admin permissions';
  if (action instanceof Api.ChannelAdminLogEventActionChangeTitle) return `Renamed the server to ${action.newValue}`;
  if (action instanceof Api.ChannelAdminLogEventActionDeleteMessage) return 'Deleted a message';
  if (action instanceof Api.ChannelAdminLogEventActionEditMessage) return 'Edited a message';
  if (action instanceof Api.ChannelAdminLogEventActionUpdatePinned) return 'Updated a pinned message';
  if (action instanceof Api.ChannelAdminLogEventActionDefaultBannedRights) return 'Updated default member permissions';
  if (action instanceof Api.ChannelAdminLogEventActionParticipantJoin) return 'Joined the server';
  if (action instanceof Api.ChannelAdminLogEventActionParticipantLeave) return 'Left the server';
  if (action instanceof Api.ChannelAdminLogEventActionParticipantInvite) return 'Invited a member';
  return 'Changed server settings';
}

function pollInfo(media) {
  if (!(media instanceof Api.MessageMediaPoll)) return undefined;
  const { poll, results } = media;
  const answers = poll.answers.filter(answer => answer.option).map(answer => {
    const result = results.results?.find(item => Buffer.from(item.option).equals(Buffer.from(answer.option)));
    return { text: answer.text.text, option: Buffer.from(answer.option).toString('base64'), chosen: Boolean(result?.chosen), count: result?.voters ?? 0 };
  });
  return { question: poll.question.text, closed: Boolean(poll.closed), multiple: Boolean(poll.multipleChoice), answers, total: results.totalVoters ?? 0 };
}

function mediaInfo(message, base) {
  const media = message.media;
  if (media instanceof Api.MessageMediaPoll) return undefined;
  if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) {
    return { url: base + '/media', name: 'Photo.jpg', image: true };
  }
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const document = media.document;
    const voice = document.attributes.find(a => a instanceof Api.DocumentAttributeAudio && a.voice);
    if (voice) return { url: base + '/media', name: 'Voice message', voice: true, duration: voice.duration, size: Number(document.size) };
    const name = document.attributes.find((a) => a instanceof Api.DocumentAttributeFilename)?.fileName;
    const sticker = document.attributes.find(a => a instanceof Api.DocumentAttributeSticker);
    const animated = sticker || document.attributes.some(a => a instanceof Api.DocumentAttributeAnimated);
    return {
      url: base + '/media', name: name || 'Attachment', size: Number(document.size),
      image: /^(image\/(jpeg|png|gif|webp))$/.test(document.mimeType) && Number(document.size) <= 20 * 1024 * 1024,
      animated: Boolean(animated), video: ['video/mp4', 'video/webm', 'video/quicktime'].includes(document.mimeType) && Number(document.size) <= 20 * 1024 * 1024,
      thumbnail: sticker && document.mimeType === 'application/x-tgsticker' && document.thumbs?.length ? base + '/thumbnail' : undefined,
    };
  }
  if (media && !(media instanceof Api.MessageMediaEmpty) && !(media instanceof Api.MessageMediaWebPage)) {
    return { name: 'Open in Telegram to view this attachment' };
  }
}

function linkEmbed(message, base) {
  const page = message.media?.webpage;
  if (!(page instanceof Api.WebPage) || !/^https?:\/\//i.test(page.url)) return undefined;
  return {
    url: page.url, site: page.siteName, title: page.title, description: page.description,
    image: page.photo instanceof Api.Photo ? base + '/media' : undefined,
  };
}

function uploadMime(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (/^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6))) return 'image/gif';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (/^(isom|iso[2-9]|mp4[12]|M4V |avc1)$/.test(brand)) return 'video/mp4';
  }
  return 'application/octet-stream';
}

function visible(messages = []) {
  return messages.filter((message) => message instanceof Api.Message);
}

export class TelegramForum {
  constructor(client, self) {
    this.client = client;
    this.self = self;
    this.groups = new Map();
    this.openedUsers = new Map();
    this.chatActivity = new Map();
    this.groupsAt = 0;
    this.photos = new Map();
    this.savedMedia = new Map();
    this.topicIcons = new Map();
  }

  withPhoto(entity, info) {
    if (!entity.photo?.photoId) return info;
    const id = String(entity.photo.photoId);
    this.photos.delete(id);
    this.photos.set(id, entity);
    if (this.photos.size > 2048) this.photos.delete(this.photos.keys().next().value);
    return { ...info, avatar: '/api/avatars/' + id };
  }

  profile(entity) {
    return this.withPhoto(entity, person(entity));
  }

  async account() {
    const result = await this.client.invoke(new Api.users.GetFullUser({ id: new Api.InputUserSelf() }));
    const me = result.users.find(user => String(user.id) === String(result.fullUser.id));
    if (!me) throw fail(502, 'Telegram could not load your profile.');
    this.self = me;
    return { ...this.profile(me), firstName: me.firstName || '', lastName: me.lastName || '',
      about: result.fullUser.about || '', aboutLimit: me.premium ? 140 : 70 };
  }

  async updateAccount(fields) {
    await this.client.invoke(new Api.account.UpdateProfile(fields));
    return this.account();
  }

  async updateUsername(username) {
    if (username && !/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(username)) throw fail(400, 'Use 5–32 letters, numbers, or underscores and start with a letter.');
    try { await this.client.invoke(new Api.account.UpdateUsername({ username })); }
    catch (error) {
      if (error.errorMessage === 'USERNAME_OCCUPIED') throw fail(409, 'That username is already in use.');
      if (error.errorMessage !== 'USERNAME_NOT_MODIFIED') throw error;
    }
    return this.account();
  }

  async updateAvatar(buffer) {
    const type = uploadMime(buffer);
    if (!['image/jpeg', 'image/png'].includes(type)) throw fail(400, 'Choose a JPEG or PNG image.');
    const image = new CustomFile(type === 'image/jpeg' ? 'avatar.jpg' : 'avatar.png', buffer.length, '', buffer);
    const file = await this.client.uploadFile({ file: image, workers: 1 });
    await this.client.invoke(new Api.photos.UploadProfilePhoto({ file }));
    return this.account();
  }

  async avatar(id) {
    const entity = this.photos.get(id);
    if (!entity || String(entity.photo?.photoId) !== id) throw fail(404, 'Profile photo unavailable.');
    const bytes = await this.client.downloadProfilePhoto(entity, { isBig: false });
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw fail(404, 'Profile photo unavailable.');
    return bytes;
  }

  async mediaLibrary(kind) {
    if (!['gifs', 'stickers'].includes(kind)) throw fail(404, 'Media library unavailable.');
    let library = this.savedMedia.get(kind);
    if (!library || Date.now() - library.fetched > 60_000) {
      const result = await this.client.invoke(kind === 'gifs' ? new Api.messages.GetSavedGifs({ hash: 0 }) : new Api.messages.GetRecentStickers({ hash: 0 }));
      const documents = (result.gifs || result.stickers || []).filter(doc => doc instanceof Api.Document).slice(0, 100);
      library = { documents, fetched: Date.now() };
      this.savedMedia.set(kind, library);
    }
    return library.documents;
  }

  async savedDocument(kind, id) {
    const doc = (await this.mediaLibrary(kind)).find(item => String(item.id) === id);
    if (!doc) throw fail(404, 'This item is no longer in your library.');
    return doc;
  }

  async discover(force = false) {
    if (!force && this.groupsAt + 60_000 > Date.now()) return;
    if (!this.discovery) {
      this.discovery = (async () => {
        const groups = new Map();
        const activity = new Map();
        for await (const dialog of this.client.iterDialogs({})) {
          const entity = dialog.entity;
          const direct = entity instanceof Api.User && !entity.deleted;
          if (direct || (isGroupChat(entity) && !entity.left && !entity.deactivated && !entity.migratedTo)) {
            const id = groupId(entity);
            groups.set(id, entity);
            activity.set(id, dialogActivity(dialog));
          }
        }
        this.groups = groups;
        this.chatActivity = activity;
        this.groupsAt = Date.now();
      })().finally(() => { this.discovery = null; });
    }
    await this.discovery;
  }

  async forums(force = false) {
    await this.discover(force);
    return [...new Map([...this.openedUsers, ...this.groups]).values()].map(entity => this.dialogInfo(entity));
  }

  dialogInfo(entity) {
    const info = entity instanceof Api.User ? { ...person(entity), id: groupId(entity), kind: 'direct',
      name: entity.self ? 'Saved Messages' : person(entity).name, canWrite: !entity.deleted,
      canPin: true, canLink: false, canManage: false, canModerate: false } : forumInfo(entity);
    return this.withPhoto(entity, { ...info, ...this.chatActivity.get(info.id) });
  }

  async openDirect(username, addContact) {
    const result = await this.client.invoke(new Api.contacts.ResolveUsername({ username }));
    const user = result.users?.find(entity => entity instanceof Api.User && !entity.deleted && String(entity.id) === String(result.peer?.userId));
    if (!user) throw fail(404, 'No Telegram user has that username.');
    if (addContact) {
      if (user.self || user.bot) throw fail(400, 'Choose a person to add to your contacts.');
      await this.client.invoke(new Api.contacts.AddContact({ id: getInputUser(user), firstName: user.firstName || username,
        lastName: user.lastName || '', phone: '' }));
    }
    const id = groupId(user);
    this.openedUsers.delete(id);
    this.openedUsers.set(id, user);
    if (this.openedUsers.size > 100) this.openedUsers.delete(this.openedUsers.keys().next().value);
    return this.dialogInfo(user);
  }

  async group(id) {
    await this.discover();
    const entity = this.groups.get(id) || this.openedUsers.get(id);
    if (!entity) throw fail(404, 'Server is unavailable.');
    return { entity, info: this.dialogInfo(entity), peer: await this.client.getInputEntity(entity) };
  }

  async topics(group) {
    if (isConversation(group.info)) {
      const result = await this.client.invoke(new Api.messages.GetPeerDialogs({
        peers: [new Api.InputDialogPeer({ peer: group.peer })],
      }));
      const dialog = result.dialogs[0];
      if (!dialog && group.info.kind !== 'direct') throw fail(404, 'Group is unavailable.');
      return [{ id: 1, name: group.info.name, unread: dialog?.unreadCount || 0,
        readInboxMaxId: dialog?.readInboxMaxId, mutedUntil: (dialog?.notifySettings?.muteUntil || 0) * 1000 }];
    }
    const items = new Map();
    let offset = { offsetDate: 0, offsetId: 0, offsetTopic: 0 };
    while (true) {
      const result = await this.client.invoke(new Api.messages.GetForumTopics({
        peer: group.peer, ...offset, limit: 100,
      }));
      const topics = result.topics.filter((topic) => topic instanceof Api.ForumTopic);
      for (const topic of topics) {
        if (!topic.hidden) items.set(topic.id, {
          id: topic.id, name: topic.title, unread: topic.unreadCount, pinned: Boolean(topic.pinned),
          mentions: topic.unreadMentionsCount || 0, readInboxMaxId: topic.readInboxMaxId,
          closed: Boolean(topic.closed), iconColor: topic.iconColor, iconId: topic.iconEmojiId ? String(topic.iconEmojiId) : undefined,
          mutedUntil: (topic.notifySettings?.muteUntil || 0) * 1000,
        });
      }
      const last = topics.at(-1);
      if (!last || last.id === offset.offsetTopic || result.topics.length === 0 ||
          (items.size >= result.count && !topics.some(topic => topic.hidden))) break;
      const top = result.messages.find((message) => message.id === last.topMessage);
      offset = { offsetDate: result.orderByCreateDate ? last.date : top?.date || last.date, offsetId: last.topMessage, offsetTopic: last.id };
    }
    const topics = [...items.values()];
    const needed = [...new Set(topics.map(topic => topic.iconId).filter(id => id && !this.topicIcons.has(id)))];
    for (let i = 0; i < needed.length; i += 100) {
      const ids = needed.slice(i, i + 100);
      try {
        const documents = await this.client.invoke(new Api.messages.GetCustomEmojiDocuments({ documentId: ids.map(id => bigInt(id)) }));
        for (const doc of documents) {
          const alt = doc.attributes?.find(a => a instanceof Api.DocumentAttributeCustomEmoji)?.alt;
          this.topicIcons.set(String(doc.id), alt || '');
        }
      } catch { break; }
    }
    return topics.map(({ iconId, ...topic }) => ({ ...topic, icon: this.topicIcons.get(iconId) || undefined }));
  }

  async topic(group, id) {
    if (isConversation(group.info)) {
      if (id !== 1) throw fail(404, 'Conversation is unavailable.');
      return { closed: false };
    }
    const result = await this.client.invoke(new Api.messages.GetForumTopicsByID({ peer: group.peer, topics: [id] }));
    const topic = result.topics.find((item) => item instanceof Api.ForumTopic && item.id === id && !item.hidden);
    if (!topic) throw fail(404, 'Channel is unavailable.');
    return topic;
  }

  async muteTopic(group, id, duration) {
    if (!muteDurations.has(duration)) throw fail(400, 'Choose a valid mute duration.');
    await this.topic(group, id);
    const muteUntil = duration === null ? 2147483647 : duration ? nowSeconds() + duration : 0;
    const applied = await this.client.invoke(new Api.account.UpdateNotifySettings({
      peer: isConversation(group.info) ? new Api.InputNotifyPeer({ peer: group.peer }) :
        new Api.InputNotifyForumTopic({ peer: group.peer, topMsgId: id }),
      settings: new Api.InputPeerNotifySettings({ muteUntil }),
    }));
    if (!applied) throw fail(409, 'Telegram could not update notifications for this channel.');
    return { mutedUntil: muteUntil * 1000 };
  }

  format(group, topic, result, messages) {
    const entities = [...(this.self ? [this.self] : []), ...(result.users || []), ...(result.chats || [])];
    const users = new Map(entities.map(entity => [groupId(entity), this.profile(entity)]));
    const names = new Map(visible(result.messages).map(message => [message.id, message.message]));
    return messages.map((message) => {
      const direct = group.entity instanceof Api.User;
      const self = this.self || result.users?.find(user => user.self);
      const sender = message.fromId;
      const authorKey = sender?.userId ? 'user-' + sender.userId : sender?.channelId ? String(sender.channelId) :
        direct && message.out && self ? groupId(self) : group.info.id;
      const topicId = isConversation(group.info) ? 1 : topic ?? messageTopic(message);
      const mediaBase = `/api/forums/${group.info.id}/topics/${topicId}/messages/${message.id}`;
      const reference = message.replyTo?.replyToMsgId;
      return {
        id: message.id, topicId, text: message.message || '', date: message.date * 1000,
        author: users.get(authorKey) || (direct && !message.out ? this.profile(group.entity) :
          { id: authorKey, name: direct && message.out ? 'You' : message.postAuthor || group.info.name }),
        authorTitle: message.fromRank || (message.fromId?.userId ? message.postAuthor : undefined),
        own: Boolean(message.out), edited: Boolean(message.editDate), pinned: Boolean(message.pinned),
        reply: reference && (topicId === 1 || reference !== topicId)
          ? { id: reference, text: names.get(reference) || '' } : null,
        reactions: (message.reactions?.results || []).map(({ reaction, count, chosenOrder }) => ({
          emoji: reaction.emoticon || (reaction.documentId ? '✦' : '⭐'),
          count, chosen: chosenOrder != null, custom: !(reaction instanceof Api.ReactionEmoji),
        })),
        poll: pollInfo(message.media), attachment: mediaInfo(message, mediaBase), embed: linkEmbed(message, mediaBase),
      };
    });
  }

  async history(group, topic, cursor = 0, limit = 40) {
    const base = { peer: group.peer, offsetId: cursor, offsetDate: 0, addOffset: 0, limit, maxId: 0, minId: 0 };
    if (isConversation(group.info)) {
      const result = await this.client.invoke(new Api.messages.GetHistory(base));
      const raw = result.messages || [];
      return { messages: this.format(group, 1, result, visible(raw)).reverse(), cursor: raw.length >= limit ? raw.at(-1).id : null };
    }
    try {
      const result = await this.client.invoke(new Api.messages.GetReplies({ ...base, msgId: topic }));
      const raw = result.messages || [];
      const rows = visible(raw).filter(message => messageTopic(message) === topic);
      return { messages: this.format(group, topic, result, rows).reverse(),
        cursor: raw.length >= limit ? raw.at(-1)?.id || null : null };
    } catch (error) {
      if (topic !== 1 || !['MSG_ID_INVALID', 'TOPIC_ID_INVALID'].includes(error.errorMessage)) throw error;
    }
    // Telegram clients can address General as topic 1. Older servers may require filtering group history.
    const messages = [];
    const entities = { users: [], chats: [], messages: [] };
    let offset = cursor;
    let more = true;
    for (let page = 0; page < 5 && messages.length < limit && more; page += 1) {
      const result = await this.client.invoke(new Api.messages.GetHistory({ ...base, offsetId: offset, limit: 100 }));
      const raw = result.messages || [];
      entities.users.push(...(result.users || []));
      entities.chats.push(...(result.chats || []));
      entities.messages.push(...raw);
      for (const message of raw) {
        offset = message.id || offset;
        if (message instanceof Api.Message && messageTopic(message) === 1) messages.push(message);
        if (messages.length === limit) break;
      }
      more = raw.length >= 100 || (messages.length === limit && raw.at(-1)?.id !== offset);
    }
    return { messages: this.format(group, topic, entities, messages).reverse(), cursor: more && offset ? offset : null };
  }

  async search(group, topic, query, pinned = false) {
    const result = await this.client.invoke(new Api.messages.Search({
      peer: group.peer, q: query, topMsgId: isConversation(group.info) ? undefined : topic, filter: pinned ? new Api.InputMessagesFilterPinned() : new Api.InputMessagesFilterEmpty(),
      minDate: 0, maxDate: 0, offsetId: 0, addOffset: 0, limit: 50, maxId: 0, minId: 0, hash: 0,
    }));
    return this.format(group, topic, result, visible(result.messages).filter(message => isConversation(group.info) || !topic || messageTopic(message) === topic));
  }

  async getMessage(group, topic, id, formatted = false) {
    const ids = [new Api.InputMessageID({ id })];
    const channel = !(group.entity instanceof Api.Chat || group.entity instanceof Api.User);
    const result = await this.client.invoke(!channel ? new Api.messages.GetMessages({ id: ids }) :
      new Api.channels.GetMessages({ channel: group.entity, id: ids }));
    const message = visible(result.messages).find(item => item.id === id &&
      (channel || (group.entity instanceof Api.User
        ? item.peerId instanceof Api.PeerUser && (String(item.peerId.userId) === String(group.entity.id) ||
          (!item.out && this.self && String(item.peerId.userId) === String(this.self.id) && String(item.fromId?.userId) === String(group.entity.id)))
        : item.peerId instanceof Api.PeerChat && String(item.peerId.chatId) === String(group.entity.id))) &&
      (isConversation(group.info) ? topic === 1 : messageTopic(item) === topic));
    if (!message) throw fail(404, 'Message is unavailable in this channel.');
    return formatted ? this.format(group, topic, result, [message])[0] : message;
  }

  async inlineResults(group, username, query) {
    const result = await this.client.invoke(new Api.contacts.ResolveUsername({ username }));
    const bot = result.users?.find(user => user.bot && user.botInlinePlaceholder != null && String(user.id) === String(result.peer?.userId));
    if (!bot) throw fail(400, 'This account does not support inline results.');
    const response = await this.client.invoke(new Api.messages.GetInlineBotResults({ bot: getInputUser(bot), peer: group.peer, query, offset: '' }));
    return { queryId: String(response.queryId), items: response.results.map(item => ({ id: item.id,
      name: item.title || item.description || item.sendMessage?.message || item.type, description: item.description })) };
  }

  async send(group, topic, text, replyId, upload, nonce, saved) {
    if (replyId) await this.getMessage(group, topic, replyId);
    const replyTo = threadReply(topic, replyId);
    const parameters = { peer: group.peer, message: text, replyTo, randomId: nonce ? bigInt(nonce) : randomId() };
    if (saved?.kind === 'poll') {
      const rich = text => new Api.TextWithEntities({ text, entities: [] });
      const poll = new Api.Poll({ id: bigInt.zero, hash: bigInt.zero, question: rich(saved.question),
        answers: saved.options.map(text => new Api.InputPollAnswer({ text: rich(text) })) });
      await this.client.invoke(new Api.messages.SendMedia({ ...parameters, media: new Api.InputMediaPoll({ poll }) }));
      return;
    }
    if (saved?.kind === 'inline') {
      await this.client.invoke(new Api.messages.SendInlineBotResult({ peer: group.peer, replyTo, randomId: parameters.randomId,
        queryId: bigInt(saved.queryId), id: saved.id }));
      return;
    }
    if (saved) {
      const document = await this.savedDocument(saved.kind, saved.id);
      await this.client.invoke(new Api.messages.SendMedia({ ...parameters, media: new Api.InputMediaDocument({ id: getInputDocument(document) }) }));
      return;
    }
    if (!upload) {
      await this.client.invoke(new Api.messages.SendMessage(parameters));
      return;
    }
    const file = await this.client.uploadFile({ file: new CustomFile(upload.name, upload.buffer.length, '', upload.buffer), workers: 1 });
    const media = new Api.InputMediaUploadedDocument({
      file, mimeType: upload.voiceMime || uploadMime(upload.buffer),
      attributes: upload.voiceMime ? [new Api.DocumentAttributeAudio({ voice: true, duration: upload.duration })] :
        [new Api.DocumentAttributeFilename({ fileName: upload.name })],
    });
    await this.client.invoke(new Api.messages.SendMedia({ ...parameters, media }));
  }

  async members(group, { banned = false, offset = 0, q = '' } = {}) {
    if (group.info.kind === 'direct') throw fail(404, 'This conversation has no member list.');
    if (banned && !group.info.canModerate) throw fail(403, 'You need permission to see banned members.');
    if (group.entity instanceof Api.Chat) {
      const { fullChat, users } = await this.client.invoke(new Api.messages.GetFullChat({ chatId: group.entity.id }));
      const entries = fullChat.participants?.participants || [];
      const participants = new Map(entries.map(member => [participantId(member), member]));
      const query = q.toLowerCase();
      const matches = users.filter(user => participants.has(String(user.id))).map(user => {
        const participant = participants.get(String(user.id));
        return { ...this.profile(user), role: participant instanceof Api.ChatParticipantCreator ? 'Owner' :
          participant instanceof Api.ChatParticipantAdmin ? 'Admin' : '' };
      }).filter(user => !query || (user.name + ' ' + user.username).toLowerCase().includes(query));
      return { members: matches.slice(offset, offset + 100), count: matches.length, next: offset + 100 < matches.length ? offset + 100 : null };
    }
    const filter = banned ? new Api.ChannelParticipantsKicked({ q }) :
      q ? new Api.ChannelParticipantsSearch({ q }) : new Api.ChannelParticipantsRecent();
    const result = await this.client.invoke(new Api.channels.GetParticipants({
      channel: group.entity, filter, offset, limit: 100, hash: 0,
    }));
    const entries = result.participants || [];
    const participants = new Map(entries.map(member => [participantId(member), member]));
    const members = (result.users || []).filter(user => participants.has(String(user.id))).map(user => {
      const participant = participants.get(String(user.id));
      const rights = activeRights(participant);
      return {
        ...this.profile(user),
        role: participant instanceof Api.ChannelParticipantCreator ? 'Owner' :
          participant instanceof Api.ChannelParticipantAdmin ? 'Admin' : '',
        timedOutUntil: isTimeout(rights) ? rights.untilDate * 1000 : null,
        restricted: Boolean(rights),
        banned: Boolean(rights?.viewMessages),
      };
    });
    return { count: result.count || 0, members, next: entries.length && offset + entries.length < result.count ? offset + entries.length : null };
  }

  async moderate(group, actorId, targetId, action, duration) {
    if (!group.info.canModerate) throw fail(403, 'You need permission to moderate members.');
    if (actorId === targetId) throw fail(400, 'You cannot moderate your own account.');
    if (!['timeout', 'remove-timeout', 'kick', 'ban', 'unban'].includes(action) ||
        (action === 'timeout' && !timeoutDurations.has(duration))) {
      throw fail(400, 'Choose a valid moderation action and duration.');
    }
    let peer;
    try {
      peer = await this.client.getInputEntity(new Api.PeerUser({ userId: bigInt(targetId) }));
    } catch (error) {
      if (!(error instanceof Error) || error.errorMessage) throw error;
      throw fail(404, 'This member is unavailable.');
    }
    let result;
    try {
      result = await this.client.invoke(new Api.channels.GetParticipant({ channel: group.entity, participant: peer }));
    } catch (error) {
      if (error.errorMessage !== 'USER_NOT_PARTICIPANT') throw error;
    }
    const participant = result?.participant;
    const now = nowSeconds();
    const rights = activeRights(participant, now);
    const absent = !participant || participant instanceof Api.ChannelParticipantLeft || participant.left;

    if (participant instanceof Api.ChannelParticipantCreator || participant instanceof Api.ChannelParticipantAdmin) {
      throw fail(403, 'You cannot moderate a server owner or admin.');
    }
    const update = (rights) => this.client.invoke(new Api.channels.EditBanned({
      channel: group.entity, participant: peer,
      bannedRights: rights instanceof Api.ChatBannedRights ? rights : new Api.ChatBannedRights(rights),
    }));
    if (action === 'unban' || action === 'remove-timeout') {
      if (!rights) return;
      if (action === 'unban' ? !rights.viewMessages : !isTimeout(rights)) {
        throw fail(409, 'The member’s moderation status has changed.');
      }
      await update({ untilDate: 0 });
      return;
    }
    if (action === 'ban' && rights?.viewMessages && rights.untilDate === 0) return;
    if (action === 'kick' && absent && !rights?.viewMessages) return;
    if (absent) throw fail(404, 'This member is no longer in the server.');

    if (action === 'timeout') {
      if (rights && !isTimeout(rights)) throw fail(409, 'This member already has a different restriction.');
      await update({ ...timeoutFlags, untilDate: now + duration });
    } else if (action === 'kick') {
      // A temporary ban removes the member. Clear it so they can rejoin.
      // If the second request fails, the first still expires.
      await update({ viewMessages: true, untilDate: now + 300 });
      try { await update(rights || { untilDate: 0 }); }
      catch { throw fail(409, 'The member was removed and may need to wait up to five minutes to rejoin.'); }
    } else {
      await update({ viewMessages: true, untilDate: 0 });
    }
  }

  async audit(group, before) {
    if (!group.info.canViewAudit) throw fail(403, 'You need permission to view the audit log.');
    const limit = 30;
    const result = await this.client.invoke(new Api.channels.GetAdminLog({
      channel: group.entity, q: '', maxId: before ? bigInt(before) : 0, minId: 0, limit,
      eventsFilter: new Api.ChannelAdminLogEventsFilter({
        join: true, leave: true, invite: true, ban: true, unban: true, kick: true, unkick: true,
        promote: true, demote: true, info: true, settings: true, pinned: true, edit: true, delete: true, forums: true,
      }),
    }));
    const people = new Map((result.users || []).map(user => [String(user.id), this.profile(user)]));
    const events = result.events || [];
    return {
      entries: events.map(event => ({
        id: String(event.id),
        date: event.date * 1000,
        actor: people.get(String(event.userId)) || { id: String(event.userId), name: 'Unknown member' },
        text: logDescription(event.action, people),
      })),
      next: events.length === limit ? String(events.at(-1).id) : null,
    };
  }
}
