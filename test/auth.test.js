import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import express from 'express';
import { Api } from 'teleproto';
import { installAuth } from '../server/auth.js';

function tgError(errorMessage) {
  return Object.assign(new Error(errorMessage), { errorMessage });
}

async function authTest(client, run) {
  const app = express();
  app.use(express.json());
  const auth = installAuth(app, { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'a'.repeat(32) }, () => ({
    connect: async () => true, destroy: async () => {}, ...client,
  }));
  app.get('/private', auth.requireUser, (req, res) => res.json(req.telegram.user));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  let cookie;
  const request = async (path, { method = 'GET', body, useCookie = true } = {}) => {
    const headers = {};
    if (cookie && useCookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(url + path, { method, headers, body: JSON.stringify(body) });
    const set = response.headers.get('set-cookie');
    if (set && useCookie) {
      assert.match(set, /HttpOnly/);
      assert.match(set, /SameSite=Strict/);
      cookie = set.split(';')[0];
    }
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  };
  const state = async (stage) => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const result = await request('/api/auth/status');
      if (result.body.stage === stage) return result.body;
      await setTimeout(10);
    }
    assert.fail(`Expected sign-in stage ${stage}`);
  };
  try { await run(request, state); }
  finally { auth.close(); await new Promise(resolve => server.close(resolve)); }
}

test('scoped QR session requires password and protects the authorized identity', async () => {
  const user = { id: 52, firstName: 'Sky' };
  let allowPassword;
  const scanned = new Promise(resolve => { allowPassword = resolve; });
  await authTest({
    async signInUserWithQrCode(_credentials, { qrCode, password, onError }) {
      await qrCode({ token: Buffer.from('mock-token'), expires: 3600 });
      await scanned;
      assert.equal(await password(), 'incorrect');
      assert.equal(await onError(tgError('PASSWORD_HASH_INVALID')), false);
      assert.equal(await password(), 'correct');
      return user;
    },
    logOut: async () => true,
  }, async (request, state) => {
    const started = await request('/api/auth/qr', { method: 'POST' });
    assert.equal(started.status, 202);
    assert.match((await state('qr')).qr.image, /^data:image\/png;base64,/);
    assert.equal((await request('/private')).status, 401);
    allowPassword();
    await state('password');
    await request('/api/auth/password', { method: 'POST', body: { password: 'incorrect' } });
    assert.match((await state('password')).error, /did not match/);
    await request('/api/auth/password', { method: 'POST', body: { password: 'correct' } });
    assert.equal((await state('signed-in')).user.name, 'Sky');
    assert.equal((await request('/private')).body.id, '52');
    assert.equal((await request('/private', { useCookie: false })).status, 401);
    assert.equal((await request('/api/auth', { method: 'DELETE' })).status, 204);
    assert.equal((await request('/private')).status, 401);
  });
});

test('phone login submits the session’s normalized number and code hash', async () => {
  await authTest({
    async invoke(request) {
      assert.equal(request.phoneNumber, '+15550101234');
      if (request instanceof Api.auth.SendCode) {
        return { phoneCodeHash: 'mock-code-hash', type: new Api.auth.SentCodeTypeApp({ length: 5 }) };
      }
      assert.ok(request instanceof Api.auth.SignIn);
      assert.equal(request.phoneCodeHash, 'mock-code-hash');
      if (request.phoneCode !== '12345') throw tgError('PHONE_CODE_INVALID');
      return new Api.auth.Authorization({ user: new Api.User({ id: 8, firstName: 'Robin' }) });
    },
  }, async (request, state) => {
    const post = (path, body) => request('/api/auth/' + path, { method: 'POST', body });
    assert.equal((await post('phone', { phone: '+1 (555) 010-1234' })).status, 202);
    assert.match((await state('code')).delivery, /Telegram app/);
    assert.match((await post('code', { code: '99999' })).body.error, /did not match/);
    assert.equal((await post('code', { code: '12345' })).body.user.name, 'Robin');
    assert.equal((await request('/private')).body.id, '8');
  });
});
