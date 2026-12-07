import { parseArgs } from 'node:util';
import { packager } from '@electron/packager';
import { extractFile } from '@electron/asar';
import checksums from 'electron/checksums.json' with { type: 'json' };
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { telegramDefaults } from '../server/credentials.js';

const { values } = parseArgs({ options: { platform: { type: 'string' }, arch: { type: 'string' }, 'build-number': { type: 'string' } } });
const platforms = (values.platform || process.platform).split(',');
const arches = (values.arch || process.arch).split(',');
const store = platforms.includes('mas');
const mac = store || platforms.includes('darwin');
if (mac && process.platform !== 'darwin') throw new Error('Build macOS clients on a Mac so the final app can be signed.');
let extendInfo = 'desktop/media-info.plist';
const ignore = [/^\/(src|mobile|android|ios|release|dist-mobile|test|scripts|\.env.*|capacitor\.config\.ts|vite\.config\.js)(\/|$)/];
if (store) {
  if (platforms.length !== 1 || !/^[1-9]\d*$/.test(values['build-number'] || '') || !/^[A-Z0-9]{10}$/.test(process.env.APPLE_TEAM_ID || '')) {
    throw new Error('Package the Mac App Store app separately with APPLE_TEAM_ID and a numeric --build-number.');
  }
  extendInfo = { ...JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', extendInfo], { encoding: 'utf8' })),
    ElectronTeamID: process.env.APPLE_TEAM_ID, CFBundleSupportedPlatforms: ['MacOSX'], ITSAppUsesNonExemptEncryption: false };
  // The universal store build uses Cifrante’s portable implementation on both architectures.
  ignore.push(/^\/node_modules\/@cifrante(\/|$)/);
}
const identity = store ? undefined : process.env.MACOS_SIGN_IDENTITY;
const defaults = telegramDefaults(process.env);
await packager({
  download: { checksums },
  dir: '.', name: 'Anycord', out: 'release', platform: platforms, arch: arches,
  icon: path.resolve('desktop', 'Anycord'),
  appBundleId: 'chat.anycord.client', overwrite: true, asar: true, extendInfo, ignore,
  ...(store && { buildVersion: values['build-number'], appCategoryType: 'public.app-category.social-networking', osxUniversal: { mergeASARs: true } }),
  afterCopy: [async ({ buildPath, platform }) => {
    await writeFile(path.join(buildPath, 'desktop', 'telegram-defaults.json'), JSON.stringify(defaults));
    if (platform === 'darwin' || platform === 'mas') await rm(path.join(buildPath, '..', 'electron.icns'), { force: true });
  }],
  afterAsar: [({ buildPath }) => {
    const packed = JSON.parse(extractFile(buildPath + '.asar', 'desktop/telegram-defaults.json'));
    if (packed.TELEGRAM_API_ID !== defaults.TELEGRAM_API_ID || packed.TELEGRAM_API_HASH !== defaults.TELEGRAM_API_HASH) {
      throw new Error('The packaged desktop backend is missing its Telegram defaults.');
    }
  }],
  osxSign: mac ? {
    identity: identity || '-', identityValidation: Boolean(identity),
    preAutoEntitlements: store, preEmbedProvisioningProfile: false,
    // Local signatures have no timestamp authority. Developer ID builds use Apple's secure timestamp.
    optionsForFile: file => identity ? {} : { timestamp: 'none', hardenedRuntime: false,
      ...(store && file.endsWith('/Anycord.app') && { entitlements: path.resolve('desktop/mas.entitlements.plist') }) },
  } : undefined,
});
