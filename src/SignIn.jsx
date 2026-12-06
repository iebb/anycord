import { useEffect, useLayoutEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, LoaderCircle, Settings2 } from 'lucide-react';
import { request } from './api.js';
import { ErrorText, IconButton } from './ui.jsx';

function LoginForm({ initial, method, back, onSignedIn, openConnection }) {
  const [flow, setFlow] = useState(initial);
  const [mode, setMode] = useState(method);
  const [custom, setCustom] = useState(!initial.configured);
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const challenge = ['code', 'password'].includes(flow.stage);
  const polling = ['connecting', 'qr', 'verifying'].includes(flow.stage);
  const enterAccount = !challenge && !polling;
  useEffect(() => {
    if (!polling || busy) return;
    let active = true;
    let timer;
    async function poll() {
      try {
        const result = await request('/auth/status');
        if (!active) return;
        setFlow(result);
        setError('');
        if (result.stage === 'signed-in') { onSignedIn(result.user); return; }
      } catch (problem) { if (active) setError(problem.message); }
      if (active) timer = setTimeout(poll, 1000);
    }
    timer = setTimeout(poll, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [polling, busy, onSignedIn]);

  async function exit(action) {
    if (busy) return;
    setBusy(true);
    try {
      if (flow.stage !== 'signed-out') await request('/auth', 'DELETE');
      setFlow({ stage: 'signed-out', configured: initial.configured });
      setValue(''); setApiHash(''); setError('');
      action();
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if (busy || polling) return;
    setBusy(true); setError('');
    const endpoint = challenge ? flow.stage : mode;
    const body = endpoint === 'qr' ? {} : { [endpoint]: value.trim() };
    if (endpoint === 'password') body.password = value;
    if (enterAccount && custom) body.credentials = { apiId, apiHash };
    try {
      const result = await request('/auth/' + endpoint, 'POST', body);
      setFlow(result); setValue(''); setApiHash('');
      if (result.stage === 'signed-in') onSignedIn(result.user);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  const title = flow.stage === 'code' ? 'Enter your code' : flow.stage === 'password' ? 'Two-step verification' :
    mode === 'qr' || flow.stage === 'qr' ? 'Log in with QR code' : 'Welcome back!';
  return <main className="login-page">
    <div className="login-nav"><IconButton label="Back" disabled={busy} onClick={() => exit(back)}><ArrowLeft /></IconButton>
      {openConnection && <IconButton label="Connection settings" disabled={busy} onClick={() => exit(openConnection)}><Settings2 /></IconButton>}</div>
    <form className="login-form" onSubmit={submit}>
      <h1>{title}</h1>
      <p className="auth-subtitle">{flow.stage === 'code' ? flow.delivery || 'Enter the code Telegram sent you.' :
        flow.stage === 'password' ? 'Enter the password for your Telegram account.' :
        mode === 'qr' || flow.stage === 'qr' ? 'In Telegram, open Settings → Devices → Link Desktop Device.' : 'Log in with your Telegram account.'}</p>
      {enterAccount && mode === 'phone' && <label>Phone number<input type="tel" autoComplete="tel" inputMode="tel" placeholder="+1 555 010 1234"
        required value={value} onChange={event => setValue(event.target.value)} /></label>}
      {flow.stage === 'code' && <label>Verification code<input key="code" autoFocus inputMode="numeric" autoComplete="one-time-code" required
        value={value} onChange={event => setValue(event.target.value)} /></label>}
      {flow.stage === 'password' && <label>Password<input key="password" autoFocus type="password" autoComplete="current-password" required
        value={value} onChange={event => setValue(event.target.value)} /></label>}
      {flow.stage === 'qr' && flow.qr && <div className="qr"><img alt="Telegram sign-in QR code" src={flow.qr.image} /></div>}
      {polling && <p className="auth-progress" role="status"><LoaderCircle className="spin" size={18} />
        {flow.stage === 'qr' ? 'Waiting for you to scan…' : 'Connecting to Telegram…'}</p>}
      {enterAccount && custom && <div className="credentials-fields">
        <label>Telegram API ID<input inputMode="numeric" pattern="[1-9][0-9]{0,9}" maxLength={10} autoComplete="off" required
          value={apiId} onChange={event => setApiId(event.target.value)} /></label>
        <label>Telegram API hash<input type="password" pattern="[a-fA-F0-9]{32}" maxLength={32} autoComplete="off" required
          value={apiHash} onChange={event => setApiHash(event.target.value)} /></label>
        <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">Get Telegram API credentials</a>
      </div>}
      <ErrorText>{error || flow.error}</ErrorText>
      {!polling && <button className="auth-primary" disabled={busy}>{challenge ? 'Continue' : mode === 'phone' ? 'Log In' : 'Show QR code'}</button>}
      {enterAccount && <div className="login-options">
        <button type="button" onClick={() => { setMode(mode === 'phone' ? 'qr' : 'phone'); setError(''); setValue(''); }}>
          {mode === 'phone' ? 'Use QR code' : 'Use phone number'}</button>
        {initial.configured && <button type="button" onClick={() => { setCustom(!custom); setApiHash(''); }}>
          {custom ? 'Use default API credentials' : 'Use my own API credentials'}</button>}
      </div>}
    </form>
  </main>;
}

export function SignIn({ status, offline, expired, connection, openConnection, onSignedIn, retry }) {
  const pending = status && !['signed-out', 'error'].includes(status.stage);
  const [method, setMethod] = useState(null);
  const form = (method || pending) && status && !offline;
  useLayoutEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const styles = getComputedStyle(document.documentElement);
    meta?.setAttribute('content', form ? styles.getPropertyValue('--chat').trim() : '#181847');
    return () => meta?.setAttribute('content', styles.getPropertyValue('--chrome').trim());
  }, [Boolean(form)]);
  return <div className="auth-shell">
    <header className="topbar auth-title"><span className="top-context">Anycord</span></header>
    {form ? <LoginForm initial={status} method={method || 'phone'} onSignedIn={onSignedIn} openConnection={openConnection}
      back={() => { setMethod(null); if (pending) retry(); }} /> :
      <main className="welcome-page">
        <div className="welcome-scene">
          <div className="welcome-wordmark"><img src="/mark.svg" alt="" />Anycord</div>
          <img className="welcome-art" src="/welcome.webp" alt="" />
        </div>
        <div className="welcome-controls">
          <h1>Welcome to<br />Anycord</h1>
          <p>{offline ? 'Your server is unavailable. Check your connection and try again.' :
            expired ? 'Your session expired. Log in to continue.' : 'Your Telegram groups and conversations in one place.'}</p>
          {offline ? <button className="auth-primary" onClick={retry}>Try again</button> : <>
            <button className="auth-primary" disabled={!status} onClick={() => setMethod('phone')}>{status ? 'Log In' : 'Connecting…'}</button>
            <button className="auth-secondary" disabled={!status} onClick={() => setMethod('qr')}>Use QR code</button>
          </>}
          {openConnection && <button className="welcome-connection" aria-label={connection ? "Connection settings, " + connection : "Connection settings"} onClick={openConnection}>
            <Settings2 size={15} /><span>{connection || 'Connection settings'}</span><ChevronRight size={14} /></button>}
        </div>
      </main>}
  </div>;
}
