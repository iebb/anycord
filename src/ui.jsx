import { useEffect, useRef, useState } from 'react';
import { CircleAlert, X } from 'lucide-react';

const colors = ['sage', 'mauve', 'gold', 'rust', 'blue', 'violet'];
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
export const tone = (id = '') => colors[Array.from(String(id)).reduce((total, char) => total + char.codePointAt(0), 0) % colors.length];

export function Portrait({ src, children }) {
  const [failed, setFailed] = useState(null);
  return src && failed !== src ? <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} /> : children;
}

export function Avatar({ user, small, presence }) {
  return <span className={`avatar ${user.color || tone(user.id)}${small ? ' avatar-small' : ''}`} aria-hidden="true">
    <Portrait src={user.avatar}>{initials(user.name)}</Portrait>{presence && <i className={user.online ? 'online' : ''} />}
  </span>;
}

export function IconButton({ label, children, className = '', ...props }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props}>{children}</button>;
}

export function Modal({ title, close, children, wide = false, action }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current) close(); }} aria-label={title}>
    <section>
      <header><h2>{title}</h2>{action}<IconButton label="Close dialog" onClick={close}><X size={19} /></IconButton></header>
      {children}
    </section>
  </dialog>;
}

export function ErrorText({ children }) {
  return children ? <div className="error-text" role="alert"><CircleAlert size={15} />{children}</div> : null;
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
