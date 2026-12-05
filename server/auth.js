import { randomBytes } from 'node:crypto';
import { Api, TelegramClient } from 'teleproto';
import { StringSession } from 'teleproto/sessions';
import QRCode from 'qrcode';
import { fail, person, TelegramForum } from './telegram.js';

const cookieName = 'anycord_session';
const pendingAge = 5 * 60_000;
const sessionAge = 12 * 60 * 60_000;
const authError = (err) => err?.errorMessage || err?.message || '';
const is = (err, text) => authError(err).includes(text);
const sessionId = () => randomBytes(32).toString('hex');

function parseCredentials(rawId, rawHash) {
  if (!['number', 'string'].includes(typeof rawId) || typeof rawHash !== 'string') return null;
  const id = String(rawId).trim();
  const apiHash = rawHash.trim().toLowerCase();
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647 || !/^[a-f0-9]{32}$/i.test(apiHash)) return null;
  return { apiId: Number(id), apiHash };
}

function safeDisconnect(client) {
  Promise.resolve(client.destroy()).catch(() => {});
}

export function createTelegramClient(apiId, apiHash, transport) {
  const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
    connectionRetries: 1, requestRetries: 1, retryDelay: 500, timeout: 10,
    floodSleepThreshold: 0, deviceModel: 'Anycord', appVersion: '0.2.0', transport,
  });
  client.setLogLevel('none');
  return client;
}

export function installAuth(app, env, makeClient = createTelegramClient) {
  const defaults = parseCredentials(env.TELEGRAM_API_ID || env.APP_ID, env.TELEGRAM_API_HASH || env.APP_HASH);
  const configured = Boolean(defaults);
  const sessions = new Map();
  const attempts = new Map();

  const cookieOptions = (req) => ({ httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/' });
  const getId = (req) => new RegExp(`(?:^|; *)${cookieName}=([a-f0-9]{64})(?:;|$)`).exec(req.get('cookie') || '')?.[1];
  const lookup = (req) => sessions.get(getId(req));

  function remove(session, { disconnect = true } = {}) {
    sessions.delete(session.id);
    session.controller.abort();
    session.submitPassword?.('');
    if (disconnect) safeDisconnect(session.client);
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const value of sessions.values()) {
      if (value.expires < now) remove(value);
    }
    for (const [ip, record] of attempts) {
      if (record.expires < now) attempts.delete(ip);
    }
  }, 30_000);
  timer.unref();

  function authorized(session, user) {
    if (session.controller.signal.aborted) return;
    session.user = person(user);
    session.stage = 'signed-in';
    session.qr = null;
    session.phone = null;
    session.phoneCodeHash = null;
    session.credentials = null;
    session.problem = null;
    session.expires = Date.now() + sessionAge;
    session.forum = new TelegramForum(session.client);
  }

  function status(session) {
    if (!session || session.expires < Date.now()) return { configured, stage: 'signed-out' };
    return { configured, stage: session.stage, user: session.user, error: session.problem,
      qr: session.qr, delivery: session.delivery };
  }

  function make(req, res) {
    const provided = req.body?.credentials;
    const credentials = provided === undefined ? defaults : parseCredentials(provided?.apiId, provided?.apiHash);
    if (!credentials) {
      if (provided === undefined) throw fail(503, 'Enter your Telegram API ID and hash to sign in.');
      throw fail(400, 'Enter a valid Telegram API ID and a 32-character hexadecimal API hash.');
    }
    const old = lookup(req);
    const now = Date.now();
    if (old?.user && old.expires > now) throw fail(409, 'Sign out before signing in to another account.');
    const ip = req.ip;
    const record = attempts.get(ip);
    const next = record?.expires > now ? record : { count: 0, expires: now + 5 * 60_000 };
    if (next.count >= 10) throw fail(429, 'Too many sign-in attempts. Try again in a few minutes.');
    attempts.set(ip, { ...next, count: next.count + 1 });
    if (old) remove(old);
    if (sessions.size >= 150) throw fail(503, 'The server has reached its session limit. Try again later.');
    const client = makeClient(credentials.apiId, credentials.apiHash);
    const session = { client, credentials, id: sessionId(), stage: 'connecting', controller: new AbortController(), expires: now + pendingAge };
    sessions.set(session.id, session);
    res.cookie(cookieName, session.id, { ...cookieOptions(req), maxAge: sessionAge });
    return session;
  }

  async function connect(session) {
    let timer;
    try {
      await Promise.race([
        session.client.connect(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CONNECT_TIMEOUT')), 15_000); }),
      ]);
      if (session.controller.signal.aborted) throw new Error('AUTH_USER_CANCEL');
    } finally {
      clearTimeout(timer);
    }
  }

  function breakLogin(session, error) {
    if (session.controller.signal.aborted) return;
    const connectionError = is(error, 'CONNECT_TIMEOUT') ||
      ['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT', 'EAI_AGAIN'].includes(error.code);
    session.stage = 'error';
    session.problem = is(error, 'API_ID_INVALID') ? 'Telegram rejected these application credentials.' :
      is(error, 'FLOOD') ? 'Telegram is limiting login attempts. Try again later.' :
        connectionError ? 'This Anycord server could not connect to Telegram.' :
          'The Telegram sign-in attempt could not finish. Try again.';
    session.qr = null;
    session.credentials = null;
    safeDisconnect(session.client);
  }

  app.get('/api/auth/status', (req, res) => res.json(status(lookup(req))));

  app.post('/api/auth/qr', (req, res) => {
    const session = make(req, res);
    res.status(202).json(status(session));
    void (async () => {
      await connect(session);
      const user = await session.client.signInUserWithQrCode(session.credentials, {
        abortSignal: session.controller.signal,
        qrCode: async ({ token, expires }) => {
          const image = await QRCode.toDataURL(`tg://login?token=${Buffer.from(token).toString('base64url')}`, { width: 252, margin: 2 });
          if (!session.controller.signal.aborted && ['connecting', 'qr'].includes(session.stage)) {
            session.stage = 'qr';
            session.qr = { image, expires };
          }
        },
        password: () => new Promise(resolve => {
          if (session.controller.signal.aborted) { resolve(''); return; }
          session.qr = null;
          session.stage = 'password';
          session.submitPassword = resolve;
        }),
        onError: (error) => {
          if (is(error, 'PASSWORD_HASH_INVALID') && (session.passwordAttempts || 0) < 5) {
            session.problem = 'That password did not match.';
            return false;
          }
          return true;
        },
      });
      authorized(session, user);
    })().catch(error => breakLogin(session, error));
  });

  app.post('/api/auth/phone', (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.replace(/[ ()-]/g, '') : '';
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw fail(400, 'Enter a phone number with its country code.');
    const session = make(req, res);
    res.status(202).json(status(session));
    void (async () => {
      await connect(session);
      const result = await session.client.invoke(new Api.auth.SendCode({
        ...session.credentials, phoneNumber: phone, settings: new Api.CodeSettings({}),
      }));
      if (result instanceof Api.auth.SentCodeSuccess && result.authorization instanceof Api.auth.Authorization) {
        authorized(session, result.authorization.user);
        return;
      }
      const delivery = result.type?.className || result.type?.constructor?.className || '';
      if (!result.phoneCodeHash || /Email|Firebase|Fragment|Word|Phrase/.test(delivery)) {
        session.stage = 'error';
        session.problem = 'This account requires a different login method. Use Telegram QR sign-in.';
        session.credentials = null;
        safeDisconnect(session.client);
        return;
      }
      session.phone = phone;
      session.phoneCodeHash = result.phoneCodeHash;
      session.delivery = result.type instanceof Api.auth.SentCodeTypeApp ? 'Check the Telegram app for your login code.' : 'Enter the code Telegram sent to your phone.';
      session.stage = 'code';
    })().catch(error => breakLogin(session, error));
  });

  app.post('/api/auth/code', async (req, res) => {
    const session = lookup(req);
    const code = req.body?.code;
    if (!session || session.stage !== 'code' || session.expires < Date.now()) throw fail(409, 'Start a new sign-in attempt.');
    if (typeof code !== 'string' || !/^\d{3,8}$/.test(code)) throw fail(400, 'Enter the numeric login code.');
    session.codeAttempts = (session.codeAttempts || 0) + 1;
    session.stage = 'verifying';
    try {
      const result = await session.client.invoke(new Api.auth.SignIn({
        phoneNumber: session.phone, phoneCodeHash: session.phoneCodeHash, phoneCode: code,
      }));
      if (!(result instanceof Api.auth.Authorization)) throw fail(400, 'Create your Telegram account in Telegram before signing in.');
      authorized(session, result.user);
    } catch (error) {
      if (is(error, 'SESSION_PASSWORD_NEEDED')) session.stage = 'password';
      else if (is(error, 'PHONE_CODE_INVALID') && session.codeAttempts < 5) {
        session.stage = 'code';
        session.problem = 'That code did not match.';
      } else {
        breakLogin(session, error);
        if (is(error, 'PHONE_CODE_EXPIRED')) session.problem = 'That code expired. Request a new code.';
      }
    }
    res.json(status(session));
  });

  app.post('/api/auth/password', async (req, res) => {
    const session = lookup(req);
    const password = req.body?.password;
    if (!session || session.stage !== 'password' || session.expires < Date.now()) throw fail(409, 'Start a new sign-in attempt.');
    if (typeof password !== 'string' || !password || password.length > 256) throw fail(400, 'Enter your Telegram password.');
    session.passwordAttempts = (session.passwordAttempts || 0) + 1;
    session.stage = 'verifying';
    session.problem = null;
    if (session.submitPassword) {
      const submit = session.submitPassword;
      session.submitPassword = null;
      submit(password);
    } else {
      let invalid = false;
      try {
        const user = await session.client.signInWithPassword(session.credentials, {
          password: async () => password,
          onError: error => { invalid = is(error, 'PASSWORD_HASH_INVALID'); return true; },
        });
        authorized(session, user);
      } catch (error) {
        if (invalid && session.passwordAttempts < 5) {
          session.stage = 'password';
          session.problem = 'That password did not match.';
        } else breakLogin(session, error);
      }
    }
    res.json(status(session));
  });

  app.delete('/api/auth', async (req, res) => {
    const session = lookup(req);
    if (session?.user) {
      await session.client.logOut();
    }
    if (session) remove(session);
    res.clearCookie(cookieName, cookieOptions(req)).status(204).end();
  });

  return {
    requireUser(req, res, next) {
      const session = lookup(req);
      if (!session?.user || session.expires < Date.now()) throw fail(401, 'Sign in to Telegram to continue.');
      req.telegram = session;
      next();
    },
    expire(req, res) {
      const session = lookup(req);
      if (session) remove(session);
      res.clearCookie(cookieName, cookieOptions(req));
    },
    reset() {
      for (const session of sessions.values()) remove(session);
      attempts.clear();
    },
    close() {
      clearInterval(timer);
      this.reset();
    },
  };
}
