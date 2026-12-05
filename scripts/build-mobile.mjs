import { build } from 'esbuild';
import { build as buildWeb } from 'vite';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';

const hosted = process.env.ANYCORD_SERVER_URL;
if (hosted) {
  const { connectionSettings } = await import('../mobile/connection.js');
  connectionSettings({ mode: 'hosted', url: hosted });
}
const root = 'dist-mobile';
await rm(root, { recursive: true, force: true });
await mkdir(root + '/nodejs', { recursive: true });
await buildWeb({ mode: 'mobile', build: { outDir: root + '/nodejs/www' } });
await build({
  entryPoints: ['mobile/runtime.js'], outfile: root + '/nodejs/runtime.mjs',
  bundle: true, platform: 'node', format: 'esm', target: 'node24', minify: true,
  banner: { js: 'import {createRequire as __requireForBundle} from "node:module"; const require = __requireForBundle(import.meta.url);' },
  // Cifrante's optional desktop native addons cannot be loaded by the mobile runtime.
  define: { 'process.env.CIFRANTE_NATIVE': '"0"' },
  external: ['vite', 'bridge'], legalComments: 'eof',
});
await build({ entryPoints: ['mobile/launch.js'], bundle: true, platform: 'browser', minify: true, outfile: root + '/launch.js' });
await copyFile('mobile/index.html', root + '/index.html');
await writeFile(root + '/nodejs/package.json', JSON.stringify({ main: 'runtime.mjs' }));
// Only native distribution bundles include the defaults supplied by the builder.
await writeFile(root + '/nodejs/defaults.json', JSON.stringify({
  TELEGRAM_API_ID: process.env.TELEGRAM_API_ID || process.env.APP_ID || '',
  TELEGRAM_API_HASH: process.env.TELEGRAM_API_HASH || process.env.APP_HASH || '',
  ANYCORD_SERVER_URL: hosted || '',
}));
