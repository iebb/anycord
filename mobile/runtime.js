import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMobileServer } from './server.js';

const require = createRequire(import.meta.url);
const { app, channel } = require('bridge');
const root = dirname(fileURLToPath(import.meta.url));
let running;
channel.on('open-anycord', async () => {
  try {
    running ??= startMobileServer({
      directory: join(app.datadir(), 'anycord'), assetsDir: join(root, 'www'),
      env: require('./defaults.json'), defaultServer: require('./defaults.json').ANYCORD_SERVER_URL,
    });
    channel.post('anycord-open', (await running).entryUrl());
  } catch {
    running = undefined;
    channel.post('anycord-error');
  }
});
