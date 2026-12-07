const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadEnvFile } = require('node:process');
if (process.mas) process.env.CIFRANTE_NATIVE = '0';

let local;
let window;
let appOrigin;
const root = path.join(__dirname, '..');
const appIcon = process.platform === 'darwin'
  ? path.join(__dirname, 'Anycord-mac.png')
  : path.join(root, 'dist', 'icon-192.png');

function hostedUrl(value) {
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('ANYCORD_SERVER_URL must be an HTTPS URL or a local HTTP address.');
  }
  return url.origin;
}

function openWindow() {
  window = new BrowserWindow({
    width: 1360,
    height: 855,
    minWidth: 390,
    minHeight: 445,
    backgroundColor: '#121214',
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 8, y: 9 } }
      : { titleBarOverlay: { color: '#121214', symbolColor: '#b5b5bd', height: 32 } }),
    autoHideMenuBar: true,
    title: 'Anycord',
    icon: appIcon,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'persist:anycord' },
  });
  const external = value => {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') void shell.openExternal(url.href);
    } catch { /* Ignore invalid destinations. */ }
  };
  window.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== appOrigin) { event.preventDefault(); external(url); }
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (new URL(url).origin !== appOrigin) event.preventDefault();
  });
  const contents = window.webContents;
  const mediaAllowed = (candidate, permission, value, details) => {
    if (candidate !== contents || permission !== 'media' || !details.isMainFrame) return false;
    try { return new URL(value).origin === appOrigin; }
    catch { return false; }
  };
  contents.session.setPermissionRequestHandler((candidate, permission, callback, details) => {
    callback(mediaAllowed(candidate, permission, details.securityOrigin || details.requestingUrl, details));
  });
  contents.session.setPermissionCheckHandler((candidate, permission, origin, details) =>
    mediaAllowed(candidate, permission, details.securityOrigin || origin, details));
  window.on('closed', () => { window = null; });
  return window.loadURL(appOrigin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    const { devicePreferences } = await import(pathToFileURL(path.join(root, 'server', 'device-preferences.js')).href);
    const settings = devicePreferences(app.getPath('userData'));
    const handle = (name, run) => ipcMain.handle(name, (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
          new URL(event.senderFrame.url).origin !== appOrigin) throw new Error('Unknown window.');
      return run(...args);
    });
    handle('preferences:get', () => settings.read());
    handle('preferences:save', value => settings.write(value));
    handle('window:theme', theme => {
      const light = theme === 'light';
      const color = light ? '#f3f3f5' : theme === 'onyx' ? '#080809' : '#121214';
      window.setBackgroundColor(color);
      if (process.platform !== 'darwin') window.setTitleBarOverlay({ color, symbolColor: light ? '#4e5058' : '#b5b5bd' });
    });
    if (process.platform === 'darwin') app.dock.setIcon(appIcon);
    if (!app.isPackaged) {
      try { loadEnvFile(path.join(root, '.env')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!app.commandLine.hasSwitch('direct') && process.env.ANYCORD_SERVER_URL) {
      appOrigin = hostedUrl(process.env.ANYCORD_SERVER_URL);
    }
    else {
      const { startServer } = await import(pathToFileURL(path.join(root, 'server', 'index.js')).href);
      const override = process.env.TELEGRAM_API_ID || process.env.APP_ID || process.env.TELEGRAM_API_HASH || process.env.APP_HASH;
      const defaults = app.isPackaged && !override ? require('./telegram-defaults.json') : {};
      // Local clients always bind to loopback. The OS selects an available port.
      local = await startServer({
        env: { ...process.env, ...defaults, APP_ORIGIN: '', TRUST_PROXY: '' },
        host: '127.0.0.1',
        port: 0,
      });
      appOrigin = local.url;
    }
    await openWindow();
    app.on('activate', () => { if (!window) void openWindow(); });
  }).catch(error => {
    dialog.showErrorBox('Anycord could not start', error.message);
    app.quit();
  });
  app.on('before-quit', () => local?.close());
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
