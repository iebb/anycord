import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Api } from 'teleproto';
import { TokenVerifier } from 'livekit-server-sdk';
import { callSettings, joinTopicCall } from '../server/calls.js';

const env = { LIVEKIT_URL: 'wss://calls.example.com', LIVEKIT_API_KEY: 'fixture', LIVEKIT_API_SECRET: 'a'.repeat(32) };
const group = { entity: new Api.Channel({ id: 12 }), info: { id: '12', canWrite: true } };

function session(participant, closed = false) {
  return {
    user: { id: '51', name: 'Morgan' },
    client: { async invoke(request) {
      assert.ok(request instanceof Api.channels.GetParticipant);
      assert.ok(request.participant instanceof Api.InputPeerSelf);
      return { participant };
    } },
    forum: { async topic(receivedGroup, id) {
      assert.equal(receivedGroup, group);
      assert.equal(id, 37);
      return { closed };
    } },
  };
}

test('calls accept secure endpoints and local development endpoint origins', () => {
  assert.equal(callSettings({}), null);
  assert.throws(() => callSettings({ LIVEKIT_URL: env.LIVEKIT_URL }), /together/);
  assert.throws(() => callSettings({ ...env, LIVEKIT_URL: 'ws://calls.example.com' }), /WSS origin/);
  assert.throws(() => callSettings({ ...env, LIVEKIT_URL: 'wss://calls.example.com/?token=1' }), /WSS origin/);
  assert.deepEqual(callSettings(env).connectOrigins, ['wss://calls.example.com', 'https://calls.example.com']);
  assert.equal(callSettings({ ...env, LIVEKIT_URL: 'ws://127.0.0.1:7880' }).url, 'ws://127.0.0.1:7880');
});

test('a call token belongs to one Telegram account and one topic and only permits camera and microphone', async () => {
  const issued = await joinTopicCall(callSettings(env), session(new Api.ChannelParticipant({ userId: 51 })), group, 37);
  const claims = await new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET).verify(issued.token);
  assert.equal(claims.sub, 'telegram-51');
  assert.ok(claims.exp - claims.nbf <= 300);
  assert.equal(claims.name, 'Morgan');
  assert.equal(claims.video.room, 'anycord-12-37');
  assert.equal(claims.video.roomJoin, true);
  assert.equal(claims.video.canPublish, true);
  assert.equal(claims.video.canSubscribe, true);
  assert.equal(claims.video.canPublishData, false);
  assert.deepEqual(claims.video.canPublishSources, ['microphone', 'camera']);
});

test('former members cannot join and closed topics issue listen-only tokens', async () => {
  const settings = callSettings(env);
  await assert.rejects(joinTopicCall(settings, session(new Api.ChannelParticipantLeft({})), group, 37), { status: 403 });
  const grant = await joinTopicCall(settings, session(new Api.ChannelParticipant({ userId: 51 }), true), group, 37);
  const claims = await new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET).verify(grant.token);
  assert.equal(grant.canPublish, false);
  assert.equal(claims.video.canPublish, false);
  assert.equal(claims.video.canSubscribe, true);
});

test('basic group calls use a separate room and require current chat membership', async () => {
  const basic = { entity: new Api.Chat({ id: 12 }), info: { id: 'chat-12', kind: 'group', canWrite: true } };
  let participants = [new Api.ChatParticipant({ userId: 51 })];
  const client = {
    user: { id: '51', name: 'Morgan' },
    client: { async invoke(req) {
      assert.ok(req instanceof Api.messages.GetFullChat);
      return { fullChat: { participants: { participants } } };
    } },
    forum: { async topic() { return { closed: false }; } },
  };
  const grant = await joinTopicCall(callSettings(env), client, basic, 1);
  const claims = await new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET).verify(grant.token);
  assert.equal(claims.video.room, 'anycord-chat-12-1');
  participants = [];
  await assert.rejects(joinTopicCall(callSettings(env), client, basic, 1), { status: 403 });
});
