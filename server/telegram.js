import { randomBytes } from 'node:crypto';
import { Api } from 'teleproto';
import { CustomFile } from 'teleproto/client/uploads';
import { getInputDocument } from 'teleproto/Utils';
import bigInt from 'big-integer';

export const fail = (status, message) => Object.assign(new Error(message), { status });
export const randomId = () => bigInt(randomBytes(8).readBigInt64BE().toString());
export const person = (user) => ({
  id: String(user.id),
  name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.title || user.username || 'Unknown member',
  username: user.username || '',
  bot: Boolean(user.bot),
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

const forumInfo = (entity) => ({
  id: String(entity.id), name: entity.title, username: entity.username || '',
  canManage: Boolean(entity.creator || entity.adminRights?.manageTopics),
  canPin: Boolean(entity.creator || entity.adminRights?.pinMessages),
  canDelete: Boolean(entity.creator || entity.adminRights?.deleteMessages),
  canModerate: Boolean(entity.creator || entity.adminRights?.banUsers),
  canViewAudit: Boolean(entity.creator || entity.adminRights),
  canInvite: Boolean(entity.creator || entity.adminRights?.inviteUsers),
  canLeave: !entity.creator,
  canWrite: !entity.bannedRights?.sendMessages &&
    Boolean(entity.creator || entity.adminRights || !entity.defaultBannedRights?.sendMessages),
});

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

function mediaInfo(message, base) {
  const media = message.media;
  if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) {
    return { url: base + '/media', name: 'Photo.jpg', image: true };
  }
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const document = media.document;
    const name = document.attributes.find((a) => a instanceof Api.DocumentAttributeFilename)?.fileName;
    const sticker = document.attributes.find(a => a instanceof Api.DocumentAttributeSticker);
    const animated = sticker || document.attributes.some(a => a instanceof Api.DocumentAttributeAnimated);
    return {
      url: base + '/media', name: name || 'Attachment', size: Number(document.size),
      image: /^(image\/(jpeg|png|gif|webp))$/.test(document.mimeType) && Number(document.size) <= 20 * 1024 * 1024,
      video: Boolean(animated && ['video/mp4', 'video/webm'].includes(document.mimeType) && Number(document.size) <= 20 * 1024 * 1024),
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
  return 'application/octet-stream';
}

function visible(messages = []) {
  return messages.filter((message) => message instanceof Api.Message);
}

export class TelegramForum {
  constructor(client) {
    this.client = client;
    this.groups = new Map();
    this.groupsAt = 0;
    this.photos = new Map();
    this.savedMedia = new Map();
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

  async forums(force = false) {
    if (!force && this.groupsAt + 60_000 > Date.now()) return [...this.groups.values()].map(entity => this.withPhoto(entity, forumInfo(entity)));
    if (!this.discovery) {
      this.discovery = (async () => {
        const groups = new Map();
        for await (const dialog of this.client.iterDialogs({})) {
          const entity = dialog.entity;
          if (entity instanceof Api.Channel && entity.megagroup && entity.forum && !entity.left) {
            groups.set(String(entity.id), entity);
          }
        }
        this.groups = groups;
        this.groupsAt = Date.now();
      })().finally(() => { this.discovery = null; });
    }
    await this.discovery;
    return [...this.groups.values()].map(entity => this.withPhoto(entity, forumInfo(entity)));
  }

  async group(id) {
    await this.forums();
    const entity = this.groups.get(id);
    if (!entity) throw fail(404, 'Server is unavailable.');
    return { entity, info: this.withPhoto(entity, forumInfo(entity)), peer: await this.client.getInputEntity(entity) };
  }

  async topics(group) {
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
          closed: Boolean(topic.closed), iconColor: topic.iconColor,
          mutedUntil: (topic.notifySettings?.muteUntil || 0) * 1000,
        });
      }
      const last = topics.at(-1);
      if (!last || last.id === offset.offsetTopic || result.topics.length === 0 ||
          (items.size >= result.count && !topics.some(topic => topic.hidden))) break;
      const top = result.messages.find((message) => message.id === last.topMessage);
      offset = { offsetDate: result.orderByCreateDate ? last.date : top?.date || last.date, offsetId: last.topMessage, offsetTopic: last.id };
    }
    return [...items.values()];
  }

  async topic(group, id) {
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
      peer: new Api.InputNotifyForumTopic({ peer: group.peer, topMsgId: id }),
      settings: new Api.InputPeerNotifySettings({ muteUntil }),
    }));
    if (!applied) throw fail(409, 'Telegram could not update notifications for this channel.');
    return { mutedUntil: muteUntil * 1000 };
  }

  format(group, topic, result, messages) {
    const users = new Map([...(result.users || []), ...(result.chats || [])].map(user => [String(user.id), this.profile(user)]));
    const names = new Map(visible(result.messages).map(message => [message.id, message.message]));
    return messages.map((message) => {
      const authorId = String(message.fromId?.userId || message.fromId?.channelId || group.info.id);
      const topicId = topic ?? messageTopic(message);
      const mediaBase = `/api/forums/${group.info.id}/topics/${topicId}/messages/${message.id}`;
      const reference = message.replyTo?.replyToMsgId;
      return {
        id: message.id, topicId, text: message.message || '', date: message.date * 1000,
        author: users.get(authorId) || { id: authorId, name: message.postAuthor || group.info.name },
        own: Boolean(message.out), edited: Boolean(message.editDate), pinned: Boolean(message.pinned),
        reply: reference && (topicId === 1 || reference !== topicId)
          ? { id: reference, text: names.get(reference) || '' } : null,
        reactions: (message.reactions?.results || []).map(({ reaction, count, chosenOrder }) => ({
          emoji: reaction.emoticon || (reaction.documentId ? '✦' : '⭐'),
          count, chosen: chosenOrder != null, custom: !(reaction instanceof Api.ReactionEmoji),
        })),
        attachment: mediaInfo(message, mediaBase), embed: linkEmbed(message, mediaBase),
      };
    });
  }

  async history(group, topic, cursor = 0, limit = 40) {
    const base = { peer: group.peer, offsetId: cursor, offsetDate: 0, addOffset: 0, limit, maxId: 0, minId: 0 };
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
      peer: group.peer, q: query, topMsgId: topic, filter: pinned ? new Api.InputMessagesFilterPinned() : new Api.InputMessagesFilterEmpty(),
      minDate: 0, maxDate: 0, offsetId: 0, addOffset: 0, limit: 50, maxId: 0, minId: 0, hash: 0,
    }));
    return this.format(group, topic, result, visible(result.messages).filter(message => !topic || messageTopic(message) === topic));
  }

  async getMessage(group, topic, id, formatted = false) {
    const result = await this.client.invoke(new Api.channels.GetMessages({ channel: group.entity, id: [new Api.InputMessageID({ id })] }));
    const message = visible(result.messages).find((item) => item.id === id && messageTopic(item) === topic);
    if (!message) throw fail(404, 'Message is unavailable in this channel.');
    return formatted ? this.format(group, topic, result, [message])[0] : message;
  }

  async send(group, topic, text, replyId, upload, nonce, saved) {
    if (replyId) await this.getMessage(group, topic, replyId);
    const replyTo = threadReply(topic, replyId);
    const parameters = { peer: group.peer, message: text, replyTo, randomId: nonce ? bigInt(nonce) : randomId() };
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
      file, mimeType: uploadMime(upload.buffer),
      attributes: [new Api.DocumentAttributeFilename({ fileName: upload.name })],
    });
    await this.client.invoke(new Api.messages.SendMedia({ ...parameters, media }));
  }

  async members(group, { banned = false, offset = 0, q = '' } = {}) {
    if (banned && !group.info.canModerate) throw fail(403, 'You need permission to see banned members.');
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
