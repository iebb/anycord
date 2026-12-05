import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'chat.anycord.client',
  appName: 'Anycord',
  webDir: 'dist-mobile',
  server: { allowNavigation: ['127.0.0.1'] },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};

export default config;
