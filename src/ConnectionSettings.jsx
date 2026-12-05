import { useEffect, useState } from 'react';
import { request } from './api.js';
import { ErrorText, Modal } from './ui.jsx';

export const connectionLabels = { direct: 'Direct to Telegram', socks5: 'SOCKS5 proxy', mtproxy: 'MTProxy', hosted: 'Anycord web server' };

export function ConnectionSettings({ close }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState({ mode: 'direct' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request('/mobile/connection').then(value => { if (active) { setSaved(value); setForm(value); } })
      .catch(problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, []);
  function change(key, value) { setForm(current => ({ ...current, [key]: value })); }
  function changeMode(mode) {
    setError('');
    setForm(mode === saved?.mode ? saved : { mode, port: mode === 'socks5' ? 1080 : 443 });
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request('/mobile/connection', 'PUT', form);
      location.replace('/');
    } catch (problem) { setError(problem.message); setBusy(false); }
  }
  return <Modal title="Connection settings" close={close}>
    <form onSubmit={save}>
      <label>Connect using<select value={form.mode} disabled={!saved || busy} onChange={event => changeMode(event.target.value)}>
        {Object.entries(connectionLabels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>
      {form.mode === 'hosted' && <label>Server URL<input type="url" placeholder="https://chat.example.com" autoCapitalize="none" required
        value={form.url || ''} onChange={event => change('url', event.target.value)} /></label>}
      {['socks5', 'mtproxy'].includes(form.mode) && <>
        <label>Proxy address<input value={form.host || ''} autoCapitalize="none" autoCorrect="off" required onChange={event => change('host', event.target.value)} /></label>
        <label>Port<input type="number" min="1" max="65535" required value={form.port || ''} onChange={event => change('port', event.target.value)} /></label>
        {form.mode === 'mtproxy' ? <label>Proxy secret<input type="password" autoComplete="off" required={!form.hasSecret} placeholder={form.hasSecret ? 'Saved secret' : ''}
          value={form.secret || ''} onChange={event => change('secret', event.target.value)} /></label> : <>
          <label>Username (optional)<input autoCapitalize="none" value={form.username || ''} onChange={event => change('username', event.target.value)} /></label>
          <label>Password (optional)<input type="password" autoComplete="off" placeholder={form.hasPassword ? 'Saved password' : ''}
            value={form.password || ''} onChange={event => change('password', event.target.value)} /></label>
        </>}
      </>}
      {form.mode === 'hosted' && <p>Your selected server handles Telegram sign-in and messaging.</p>}
      <p>Changing the connection starts a new sign-in session.</p>
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || !saved}>Save connection</button></div>
    </form>
  </Modal>;
}
