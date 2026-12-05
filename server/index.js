import { pathToFileURL } from 'node:url';
import { startServer } from './app.js';
export { startServer };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url, close } = await startServer({ dev: process.argv.includes('--dev') });
  console.log(`Anycord listening on ${url}`);
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
