import { Nodejs } from '@capawesome/capacitor-nodejs';

const message = document.querySelector('[role=status]');
const retry = document.querySelector('button');
retry.onclick = () => location.reload();
function failed() {
  message.textContent = 'The on-device Telegram service could not start.';
  retry.hidden = false;
}
const timeout = setTimeout(failed, 45_000);
async function open() { await Nodejs.send({ eventName: 'open-anycord' }); }
async function launch() {
  await Nodejs.addListener('message', async event => {
    if (event.eventName === 'anycord-error') { clearTimeout(timeout); failed(); }
    if (event.eventName !== 'anycord-open') return;
    const url = new URL(event.args[0]);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\/_mobile\/[a-f0-9]{64}$/.test(url.pathname)) return;
    const bridge = window.webkit?.messageHandlers?.anycordComposer;
    if (bridge) {
      try { await bridge.postMessage({ action: 'connect', port: Number(url.port) }); }
      catch { failed(); return; }
    }
    clearTimeout(timeout);
    location.replace(url.href);
  });
  // The runtime can already be running when Android recreates the activity.
  let requested = false;
  const once = () => { if (!requested) { requested = true; void open().catch(failed); } };
  await Nodejs.addListener('ready', once);
  if ((await Nodejs.isReady()).ready) once();
}
launch().catch(failed);
