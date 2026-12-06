import { Api } from 'teleproto';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { fail } from './telegram.js';

export function callSettings(env) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = env;
  if (!LIVEKIT_URL && !LIVEKIT_API_KEY && !LIVEKIT_API_SECRET) return null;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    throw new Error('Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET together.');
  }

  const endpoint = new URL(LIVEKIT_URL);
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname);
  if (endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash ||
      (endpoint.protocol !== 'wss:' && !(loopback && endpoint.protocol === 'ws:'))) {
    throw new Error('LIVEKIT_URL must be a WSS origin or a loopback WS origin.');
  }
  const http = new URL(endpoint);
  http.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
  const connectOrigins = [endpoint.origin, http.origin];
  if (endpoint.hostname.endsWith('.livekit.cloud')) {
    connectOrigins.push('wss://*.livekit.cloud', 'https://*.livekit.cloud');
  }

  return { url: endpoint.origin, apiKey: LIVEKIT_API_KEY, secret: LIVEKIT_API_SECRET, connectOrigins };
}

export async function joinTopicCall(settings, session, group, id) {
  if (!settings) throw fail(503, 'Calls are unavailable on this Anycord server.');

  let member;
  try {
    if (group.entity instanceof Api.Chat) {
      const { fullChat } = await session.client.invoke(new Api.messages.GetFullChat({ chatId: group.entity.id }));
      const participants = fullChat.participants;
      member = (participants?.participants || [participants?.selfParticipant]).find(item => item && String(item.userId) === session.user.id);
    } else {
      const result = await session.client.invoke(new Api.channels.GetParticipant({
        channel: group.entity, participant: new Api.InputPeerSelf(),
      }));
      member = result.participant;
    }
  } catch (error) {
    if (error.errorMessage !== 'USER_NOT_PARTICIPANT') throw error;
  }
  const rights = member?.bannedRights;
  if (!member || member instanceof Api.ChannelParticipantLeft || member.left || rights?.viewMessages) {
    throw fail(403, 'Join the server before entering this call.');
  }
  const topic = await session.forum.topic(group, id);
  const canPublish = group.info.canWrite && !topic.closed && !rights?.sendPlain && !rights?.sendMessages;
  const room = `anycord-${group.info.id}-${id}`;
  const token = new AccessToken(settings.apiKey, settings.secret, {
    identity: `telegram-${session.user.id}`,
    name: session.user.name,
    ttl: '5m',
  });
  token.addGrant({
    roomJoin: true,
    room,
    canSubscribe: true,
    canPublish,
    canPublishData: false,
    ...(canPublish ? { canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA] } : {}),
  });
  return { url: settings.url, token: await token.toJwt(), canPublish };
}
