import type { CapacitorConfig } from '@capacitor/cli';

const hosted = process.env.ANYCORD_SERVER_URL;
let server: CapacitorConfig['server'];
if (hosted) {
  const url = new URL(hosted);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('ANYCORD_SERVER_URL must be an HTTPS origin.');
  }
  server = { url: url.origin, cleartext: false };
}

const config: CapacitorConfig = {
  appId: 'chat.anycord.client',
  appName: 'Anycord',
  webDir: 'dist',
  server,
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};

export default config;
