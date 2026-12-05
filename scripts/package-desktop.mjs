import { parseArgs } from 'node:util';
import { packager } from '@electron/packager';

const { values } = parseArgs({ options: { platform: { type: 'string' }, arch: { type: 'string' } } });
const platforms = (values.platform || process.platform).split(',');
const arches = (values.arch || process.arch).split(',');
const mac = platforms.includes('darwin');
if (mac && process.platform !== 'darwin') throw new Error('Build macOS clients on a Mac so the final app can be signed.');
const identity = process.env.MACOS_SIGN_IDENTITY;
await packager({
  dir: '.', name: 'Anycord', out: 'release', platform: platforms, arch: arches,
  appBundleId: 'chat.anycord.client', overwrite: true, asar: true, extendInfo: 'desktop/media-info.plist',
  ignore: /^\/(src|mobile|android|ios|release|dist-mobile|test|\.env.*|capacitor\.config\.ts|vite\.config\.js)(\/|$)/,
  osxSign: mac ? {
    identity: identity || '-', identityValidation: Boolean(identity),
    preAutoEntitlements: false, preEmbedProvisioningProfile: false,
    // Local signatures have no timestamp authority. Developer ID builds use Apple's secure timestamp.
    optionsForFile: () => identity ? {} : { timestamp: 'none', hardenedRuntime: false },
  } : undefined,
});
