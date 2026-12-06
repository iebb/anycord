import { parseArgs } from 'node:util';
import { packager } from '@electron/packager';
import { extractFile } from '@electron/asar';
import checksums from 'electron/checksums.json' with { type: 'json' };
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { telegramDefaults } from '../server/credentials.js';

const { values } = parseArgs({ options: { platform: { type: 'string' }, arch: { type: 'string' } } });
const platforms = (values.platform || process.platform).split(',');
const arches = (values.arch || process.arch).split(',');
const mac = platforms.includes('darwin');
if (mac && process.platform !== 'darwin') throw new Error('Build macOS clients on a Mac so the final app can be signed.');
const identity = process.env.MACOS_SIGN_IDENTITY;
const defaults = telegramDefaults(process.env);
await packager({
  download: { checksums },
  dir: '.', name: 'Anycord', out: 'release', platform: platforms, arch: arches,
  icon: path.resolve('desktop', 'Anycord'),
  appBundleId: 'chat.anycord.client', overwrite: true, asar: true, extendInfo: 'desktop/media-info.plist',
  ignore: /^\/(src|mobile|android|ios|release|dist-mobile|test|scripts|\.env.*|capacitor\.config\.ts|vite\.config\.js)(\/|$)/,
  afterCopy: [async ({ buildPath, platform }) => {
    await writeFile(path.join(buildPath, 'desktop', 'telegram-defaults.json'), JSON.stringify(defaults));
    if (platform === 'darwin') await rm(path.join(buildPath, '..', 'electron.icns'), { force: true });
  }],
  afterAsar: [({ buildPath }) => {
    const packed = JSON.parse(extractFile(buildPath + '.asar', 'desktop/telegram-defaults.json'));
    if (packed.TELEGRAM_API_ID !== defaults.TELEGRAM_API_ID || packed.TELEGRAM_API_HASH !== defaults.TELEGRAM_API_HASH) {
      throw new Error('The packaged desktop backend is missing its Telegram defaults.');
    }
  }],
  osxSign: mac ? {
    identity: identity || '-', identityValidation: Boolean(identity),
    preAutoEntitlements: false, preEmbedProvisioningProfile: false,
    // Local signatures have no timestamp authority. Developer ID builds use Apple's secure timestamp.
    optionsForFile: () => identity ? {} : { timestamp: 'none', hardenedRuntime: false },
  } : undefined,
});
