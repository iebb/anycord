export function parseCredentials(rawId, rawHash) {
  if (!['number', 'string'].includes(typeof rawId) || typeof rawHash !== 'string') return null;
  const id = String(rawId).trim();
  const apiHash = rawHash.trim().toLowerCase();
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647 || !/^[a-f0-9]{32}$/.test(apiHash)) return null;
  return { apiId: Number(id), apiHash };
}

export function telegramDefaults(env) {
  const id = env.TELEGRAM_API_ID || env.APP_ID;
  const hash = env.TELEGRAM_API_HASH || env.APP_HASH;
  if (!id && !hash && env.ANYCORD_REQUIRE_TELEGRAM_CREDENTIALS !== '1') return {};
  const credentials = parseCredentials(id, hash);
  if (!credentials) throw new Error('Set both TELEGRAM_API_ID and TELEGRAM_API_HASH to valid Telegram application credentials for this build.');
  return { TELEGRAM_API_ID: String(credentials.apiId), TELEGRAM_API_HASH: credentials.apiHash };
}
