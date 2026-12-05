import { useEffect, useRef, useState } from 'react';
import { CircleAlert, LoaderCircle, X } from 'lucide-react';
import { request } from './api.js';

const colors = ['sage', 'mauve', 'gold', 'rust', 'blue', 'violet'];
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
export const tone = (id = '') => colors[Array.from(String(id)).reduce((total, char) => total + char.codePointAt(0), 0) % colors.length];

export function Avatar({ user, small, presence }) {
  return <span className={`avatar ${user.color || tone(user.id)}${small ? ' avatar-small' : ''}`} aria-hidden="true">
    {initials(user.name)}{presence && <i className={user.online ? 'online' : ''} />}
  </span>;
}

export function IconButton({ label, children, className = '', ...props }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props}>{children}</button>;
}

export function Modal({ title, close, children, wide = false }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current) close(); }} aria-label={title}>
    <section>
      <header><h2>{title}</h2><IconButton label="Close dialog" onClick={close}><X size={19} /></IconButton></header>
      {children}
    </section>
  </dialog>;
}

export function ErrorText({ children }) {
  return children ? <div className="error-text" role="alert"><CircleAlert size={15} />{children}</div> : null;
}

export function AuthDialog({ configured, close, onSignedIn }) {
  const [flow, setFlow] = useState({ stage: 'signed-out', configured });
  const [phoneMode, setPhoneMode] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const stopped = useRef(false);
  const bodyStage = ['code', 'password'].includes(flow.stage);
  const working = ['connecting', 'qr', 'verifying'].includes(flow.stage);

  useEffect(() => {
    if (!working) return;
    const poll = setInterval(async () => {
      if (inFlight.current) return;
      try {
        const result = await request('/auth/status');
        if (!stopped.current) {
          setFlow(result);
          if (result.stage === 'signed-in') onSignedIn(result.user);
        }
      } catch (problem) {
        if (!stopped.current) setError(problem.message);
      }
    }, 1200);
    return () => clearInterval(poll);
  }, [working, onSignedIn]);

  const exit = () => {
    stopped.current = true;
    if (pending.current) void request('/auth', 'DELETE').catch(() => {});
    close();
  };

  async function submit(event) {
    event?.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    const next = bodyStage ? flow.stage : phoneMode ? 'phone' : 'qr';
    try {
      const result = await request(`/auth/${next}`, 'POST', next === 'qr' ? {} : { [next]: value });
      if (stopped.current) {
        void request('/auth', 'DELETE').catch(() => {});
        return;
      }
      pending.current = result.stage !== 'signed-out';
      setValue('');
      setFlow(result);
      if (result.stage === 'signed-in') onSignedIn(result.user);
    } catch (problem) {
      if (!stopped.current) setError(problem.message);
    } finally {
      inFlight.current = false;
      if (!stopped.current) setBusy(false);
    }
  }

  return <Modal title="Sign in with Telegram" close={exit}>
    {!configured ? <>
      <p>Telegram sign-in is unavailable on this server. You can use the demo to explore Anycord.</p>
      <div className="dialog-actions"><button className="primary" onClick={exit}>Back to demo</button></div>
    </> : <form onSubmit={submit}>
      {flow.stage === 'qr' && flow.qr && <div className="qr">
        <img alt="Telegram sign-in QR code" src={flow.qr.image} />
        <p>In Telegram, open <strong>Settings → Devices → Link Desktop Device</strong> and scan the code.</p>
      </div>}
      {['connecting', 'verifying'].includes(flow.stage) && <p className="row"><LoaderCircle className="spin" size={18} /> Connecting to Telegram…</p>}
      {flow.stage === 'code' && <label>{flow.delivery || 'Login code'}
        <input autoFocus value={value} onChange={event => setValue(event.target.value)} inputMode="numeric" autoComplete="one-time-code" required />
      </label>}
      {flow.stage === 'password' && <label>Telegram two-step verification password
        <input autoFocus value={value} onChange={event => setValue(event.target.value)} type="password" autoComplete="current-password" required />
      </label>}
      {!working && !bodyStage && (phoneMode ? <label>Phone number with country code
        <input autoFocus type="tel" value={value} onChange={event => setValue(event.target.value)} autoComplete="tel" placeholder="+1 555 010 1234" required />
      </label> : <p>Use your Telegram account to open your servers and channels.</p>)}
      <ErrorText>{error || flow.error}</ErrorText>
      {!working && <div className="dialog-actions">
        {!bodyStage && <button type="button" className="secondary" onClick={() => { setPhoneMode(!phoneMode); setValue(''); setError(''); }}>{phoneMode ? 'Use QR code' : 'Use phone number'}</button>}
        <button className="primary" disabled={busy}>{bodyStage ? 'Continue' : phoneMode ? 'Send code' : 'Show QR code'}</button>
      </div>}
    </form>}
  </Modal>;
}

export function ConfirmDialog({ title, text, action, confirm, close }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Modal title={title} close={close}>
    <p>{text}</p><ErrorText>{error}</ErrorText>
    <div className="dialog-actions">
      <button className="secondary" onClick={close}>Cancel</button>
      <button className="danger" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await confirm(); close(); } catch (problem) { setError(problem.message); setBusy(false); }
      }}>{action}</button>
    </div>
  </Modal>;
}
