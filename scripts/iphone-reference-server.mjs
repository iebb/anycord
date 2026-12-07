// Loopback-only API fixture for the simulator's separate screen-test target.
import express from 'express';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { workspaceFixture } from '../test/support/workspace.mjs';

const directory = resolve(process.argv[2]);
const portFile = process.argv[3];
const html = await readFile(resolve(directory, 'index.html'), 'utf8');
const app = express();
const ready = new Set();
const geometry = new Map();
let fixture = workspaceFixture({ signedIn: true });
app.use(express.json());
app.get('/', (req, res) => {
  const theme = req.query.screen?.startsWith('keyboard-') ? req.query.screen.slice(9) : 'dark';
  fixture = workspaceFixture({ signedIn: true, theme });
  geometry.delete(req.query.screen);
  ready.delete(req.query.screen);
  res.type('html').send(html.replace('</body>', '<script src="/capture.js" defer></script></body>'));
});
app.use('/api', (req, res) => {
  const result = fixture.respond(req.method, new URL(req.originalUrl, 'http://127.0.0.1'), req.body || {});
  res.status(result.status || 200);
  if (result.json) res.json(result.json);
  else res.type(result.contentType || 'text/plain').send(result.body);
});
if (process.argv[4]) {
  app.post('/appearance/:style', async (req, res) => {
    if (!['dark', 'light'].includes(req.params.style)) return res.sendStatus(400);
    await promisify(execFile)('xcrun', ['simctl', 'ui', process.argv[4], 'appearance', req.params.style]);
    res.sendStatus(204);
  });
}
app.post('/geometry/:screen', (req, res) => { geometry.set(req.params.screen, req.body); res.sendStatus(204); });
app.get('/geometry/:screen', (req, res) => geometry.has(req.params.screen) ? res.json(geometry.get(req.params.screen)) : res.sendStatus(404));
app.get('/capture.js', (_req, res) => res.sendFile(resolve('scripts/ios-ui/capture.js')));
app.post('/capture-error', (req, res) => { console.error('Simulator capture:', req.body.screen, req.body.message); res.sendStatus(204); });
app.post('/ready/:screen', (req, res) => { ready.add(req.params.screen); res.sendStatus(204); });
app.get('/ready/:screen', (req, res) => res.sendStatus(ready.has(req.params.screen) ? 204 : 404));
app.use(express.static(directory));
const server = app.listen(0, '127.0.0.1', async () => {
  await writeFile(portFile, String(server.address().port));
});
