import { useEffect, useRef, useState } from 'react';
import { Accessibility, ArrowLeft, Camera, Check, ChevronRight, CircleUserRound, LogIn, LogOut, MessagesSquare, Mic, Monitor, Moon, Network, Palette, Sun, UserRound, X } from 'lucide-react';
import { Avatar, ErrorText, IconButton } from './ui.jsx';
import { usePreferences } from './Preferences.jsx';
import { defaultPreferences } from '../server/preferences.js';
import './settings.css';

const sections = [
  ['User Settings', [['My Account', CircleUserRound], ['Profiles', UserRound]]],
  ['App Settings', [['Appearance', Palette], ['Text & Images', MessagesSquare], ['Accessibility', Accessibility], ['Voice & Video', Mic]]],
];
const themes = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['onyx', 'Onyx', Moon], ['system', 'Sync with device', Monitor]];

function Toggle({ field, title, detail }) {
  const { value, update } = usePreferences();
  return <label className="setting-row"><span><strong>{title}</strong>{detail && <small>{detail}</small>}</span>
    <input className="setting-switch" type="checkbox" role="switch" checked={value[field]} onChange={event => update({ [field]: event.target.checked })} />
  </label>;
}

function Select({ field, title, children }) {
  const { value, update } = usePreferences();
  return <label className="setting-row"><strong>{title}</strong>
    <select value={value[field]} onChange={event => update({ [field]: event.target.value })}>{children}</select>
  </label>;
}

function Scale({ field, title, min, max }) {
  const { value, update } = usePreferences();
  return <label className="setting-range"><span><strong>{title}</strong><output>{value[field]} px</output></span>
    <input type="range" min={min} max={max} value={value[field]} aria-label={title} aria-valuetext={value[field] + ' pixels'}
      onChange={event => update({ [field]: Number(event.target.value) })} />
  </label>;
}

function Appearance({ user }) {
  const { value, update, time } = usePreferences();
  return <>
    <div className="settings-preview" aria-label="Message appearance preview">
      {['How does this look?', 'Here’s a preview of your messages.'].map((line, index) => <article className="message" key={line}>
        <Avatar user={user} /><div className="message-body"><div className="message-meta"><strong>{user.name}</strong>
          <time>{time.format(new Date(2000, 0, 1, 14, 48 + index))}</time></div><div className="message-text">{line}</div></div>
      </article>)}
    </div>
    <fieldset className="setting-field"><legend>Theme</legend><div className="theme-choices">
      {themes.map(([id, title, Icon]) => <label className={'theme-choice theme-' + id} key={id}>
        <input type="radio" name="theme" value={id} checked={value.theme === id} onChange={() => update({ theme: id })} />
        <span className="theme-swatch"><Icon size={21} />{value.theme === id && <i><Check size={12} /></i>}</span><span>{title}</span>
      </label>)}
    </div></fieldset>
    <fieldset className="setting-field"><legend>Message display</legend><div className="density-choices">
      {[['cozy', 'Cozy'], ['compact', 'Compact']].map(([id, title]) => <label key={id}>
        <input type="radio" name="density" checked={id === value.density} onChange={() => update({ density: id })} />{title}</label>)}
    </div></fieldset>
    <Scale field="fontSize" title="Chat font size" min={14} max={22} />
    <Scale field="spacing" title="Space between message groups" min={0} max={24} />
    <Toggle field="showGroups" title="Show group chats in the sidebar" detail="Include Telegram groups that have no topics." />
    <button className="text-button settings-reset" onClick={() => update(Object.fromEntries(['theme', 'density', 'fontSize', 'spacing', 'showGroups'].map(key => [key, defaultPreferences[key]])))}>Reset appearance</button>
  </>;
}

function VoiceSettings() {
  const [devices, setDevices] = useState([]);
  const [detecting, setDetecting] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState('');
  const media = navigator.mediaDevices;
  useEffect(() => {
    if (!media?.enumerateDevices) return;
    let active = true;
    const refresh = () => media.enumerateDevices().then(items => { if (active) setDevices(items); }).catch(() => {});
    void refresh();
    media.addEventListener?.('devicechange', refresh);
    return () => { active = false; media.removeEventListener?.('devicechange', refresh); };
  }, [media]);
  async function detect() {
    setDetecting(true); setDeviceStatus('');
    try {
      let permitted = false;
      for (const constraints of [{ audio: true }, { video: true }]) {
        try {
          const stream = await media.getUserMedia(constraints);
          stream.getTracks().forEach(track => track.stop());
          permitted = true;
        } catch { /* One device can be unavailable while the other is present. */ }
      }
      setDevices(await media.enumerateDevices());
      setDeviceStatus(permitted ? 'Available devices updated.' : 'Allow microphone or camera access in your device settings to list devices.');
    } catch { setDeviceStatus('Your device list could not be loaded.'); }
    finally { setDetecting(false); }
  }
  const { value } = usePreferences();
  const inputs = [['microphone', 'Microphone', 'audioinput'], ['camera', 'Camera', 'videoinput']];
  if ('setSinkId' in HTMLMediaElement.prototype) inputs.splice(1, 0, ['speaker', 'Speaker', 'audiooutput']);
  return <>
    <p className="settings-note">These settings apply when you join a call.</p>
    <h3>Devices</h3>
    {inputs.map(([field, title, kind]) => {
      const available = devices.filter(device => device.kind === kind && device.deviceId && device.deviceId !== 'default');
      return <Select field={field} title={title} key={field}><option value="">System default</option>
        {value[field] && !available.some(device => device.deviceId === value[field]) && <option value={value[field]}>Previously selected device</option>}
        {available.map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || title + ' ' + (i + 1)}</option>)}
      </Select>;
    })}
    {media?.getUserMedia && <button className="text-button settings-reset" disabled={detecting} onClick={detect}>
      {detecting ? 'Checking devices…' : 'Detect microphones and cameras'}
    </button>}
    {deviceStatus && <p className="settings-note" role="status">{deviceStatus}</p>}
    <Select field="videoQuality" title="Camera resolution"><option value="360">360p</option><option value="720">720p</option><option value="1080">1080p</option></Select>
    <h3>Joining calls</h3>
    <Toggle field="joinWithMic" title="Enable microphone on join" />
    <Toggle field="joinDeafened" title="Join deafened" detail="Mute incoming audio and your microphone when joining." />
    <h3>Voice processing</h3>
    <Toggle field="echoCancellation" title="Echo cancellation" />
    <Toggle field="noiseSuppression" title="Noise suppression" />
    <Toggle field="autoGainControl" title="Automatic gain control" />
  </>;
}

function Account({ profile, demo, onAuth, edit, save, busy }) {
  const [name, setName] = useState(profile.username);
  return <>
    <div className="account-card"><div className="profile-banner" />
      <div className="profile-summary"><Avatar user={profile} presence /><div><strong>{profile.name}</strong><small>{profile.username ? '@' + profile.username : demo ? 'Demo account' : 'Telegram account'}</small></div>
        <button className="secondary" onClick={edit}>Edit profile</button></div>
      <dl><div><dt>Display name</dt><dd>{profile.name}</dd></div><div><dt>Account ID</dt><dd>{profile.id}</dd></div></dl>
    </div>
    <h3>Username</h3>
    <form className="settings-form" onSubmit={event => { event.preventDefault(); void save('username', name.trim()); }}>
      <label>Telegram username<input value={name} onChange={event => setName(event.target.value)} maxLength={32}
        pattern="[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]" title="5–32 characters, starting with a letter" autoCapitalize="none" spellCheck={false} /></label>
      <button className="primary" disabled={busy || name.trim() === profile.username}>Save username</button>
    </form>
    <h3>Session</h3>
    <button className="secondary" onClick={onAuth}>{demo ? <LogIn size={16} /> : <LogOut size={16} />}{demo ? 'Sign in with Telegram' : 'Sign out'}</button>
  </>;
}

async function prepareAvatar(file) {
  if (file.size > 4 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Choose a JPEG or PNG image up to 4 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(size, 640);
    canvas.getContext('2d').drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('The image could not be read.');
    return new File([blob], 'avatar.jpg', { type: blob.type });
  } finally { URL.revokeObjectURL(url); }
}

function Profiles({ profile, demo, save, busy }) {
  const [firstName, setFirst] = useState(profile.firstName);
  const [lastName, setLast] = useState(profile.lastName);
  const [about, setAbout] = useState(profile.about);
  const [avatar, setAvatar] = useState(null);
  const [imageError, setImageError] = useState('');
  const [preview, setPreview] = useState('');
  const fileInput = useRef(null);
  useEffect(() => {
    if (!avatar) { setPreview(''); return; }
    const url = URL.createObjectURL(avatar);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);
  const changed = firstName.trim() !== profile.firstName || lastName.trim() !== profile.lastName || about.trim() !== profile.about;
  return <>
    <p className="settings-note">{demo ? 'Changes apply to your demo profile on this device.' : 'Changes update your Telegram profile.'}</p>
    <div className="profile-editor"><Avatar user={{ ...profile, avatar: preview || profile.avatar }} />
      <input ref={fileInput} type="file" accept="image/jpeg,image/png" hidden aria-label="Profile image" onChange={async event => {
        const file = event.target.files[0]; event.target.value = '';
        if (!file) return;
        setImageError('');
        try { setAvatar(await prepareAvatar(file)); } catch (problem) { setImageError(problem.message); }
      }} />
      <button className="secondary" disabled={busy} onClick={() => fileInput.current.click()}><Camera size={16} />Change avatar</button>
      {avatar && <><button className="primary" disabled={busy} onClick={async () => { if (await save('avatar', avatar)) setAvatar(null); }}>Save avatar</button>
        <button className="text-button" disabled={busy} onClick={() => setAvatar(null)}>Cancel</button></>}
    </div>
    <ErrorText>{imageError}</ErrorText>
    <form className="settings-form" onSubmit={event => {
      event.preventDefault(); void save('profile', { firstName: firstName.trim(), lastName: lastName.trim(), about: about.trim() });
    }}>
      <div className="profile-names">
        <label>First name<input required maxLength={64} value={firstName} onChange={event => setFirst(event.target.value)} /></label>
        <label>Last name<input maxLength={64} value={lastName} onChange={event => setLast(event.target.value)} /></label>
      </div>
      <label>About me<textarea rows={3} maxLength={profile.aboutLimit} value={about} onChange={event => setAbout(event.target.value)} /></label>
      <button className="primary" disabled={busy || !changed || !firstName.trim()}>Save changes</button>
    </form>
  </>;
}

export function UserSettings({ api, user, demo, close, onAuth, onProfile, openConnection, onSessionError }) {
  const dialog = useRef(null);
  const body = useRef(null);
  const [tab, setTab] = useState('My Account');
  const [detail, setDetail] = useState(false);
  const [profile, setProfile] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const { saveError } = usePreferences();
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    let active = true;
    api.account().then(result => { if (active) setProfile(result); }, problem => {
      if (!active) return;
      if (problem.status === 401) onSessionError(); else setError(problem.message);
    });
    return () => { active = false; };
  }, [api, attempt, onSessionError]);
  function select(name) {
    setTab(name); setDetail(true); setStatus('');
    if (profile) setError('');
    if (body.current) body.current.scrollTop = 0;
  }
  async function save(kind, data) {
    setBusy(true); setError(''); setStatus('');
    try {
      const operation = { profile: api.updateAccount, username: api.updateUsername, avatar: api.updateAvatar }[kind];
      const result = await operation(data);
      setProfile(result); onProfile(result); setStatus('Changes saved.');
      return true;
    } catch (problem) {
      if (problem.status === 401) onSessionError(); else setError(problem.message);
      return false;
    } finally { setBusy(false); }
  }

  return <dialog ref={dialog} className={'user-settings' + (detail ? ' showing-detail' : '')} aria-label="User settings"
    onCancel={event => { event.preventDefault(); if (detail && matchMedia('(max-width: 650px)').matches) setDetail(false); else close(); }}>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings categories">
        <div className="settings-nav-inner">
          <div className="settings-nav-identity"><Avatar small user={profile || user} /><span>{(profile || user).name}</span></div>
          {sections.map(([label, entries]) => <section key={label}><h2>{label}</h2>
            {entries.map(([name, Icon]) => <button key={name} aria-current={tab === name ? 'page' : undefined} onClick={() => select(name)}>
              <Icon size={17} /><span>{name}</span><ChevronRight className="mobile-chevron" size={16} /></button>)}
          </section>)}
          {openConnection && <button onClick={openConnection}><Network size={17} /><span>Connection settings</span></button>}
          <button className="settings-auth" onClick={onAuth}>{demo ? <LogIn size={17} /> : <LogOut size={17} />}<span>{demo ? 'Sign in' : 'Sign out'}</span></button>
        </div>
      </nav>
      <main className="settings-content" ref={body}>
        <div className="settings-inner">
          <header className="settings-heading"><IconButton className="settings-back" label="Back to settings" onClick={() => setDetail(false)}><ArrowLeft /></IconButton><h1>{tab}</h1></header>
          {tab === 'My Account' && profile && <Account profile={profile} demo={demo} onAuth={onAuth} edit={() => select('Profiles')} save={save} busy={busy} />}
          {tab === 'Profiles' && profile && <Profiles profile={profile} demo={demo} save={save} busy={busy} />}
          {['My Account', 'Profiles'].includes(tab) && !profile && (error
            ? <button className="secondary" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry loading profile</button>
            : <p role="status">Loading profile…</p>)}
          {tab === 'Appearance' && <Appearance user={profile || user} />}
          {tab === 'Text & Images' && <>
            <Toggle field="inlineMedia" title="Show images and videos in chat" detail="Display attachments inline. You can still open files when previews are hidden." />
            <Toggle field="embeds" title="Show link previews" />
            <Toggle field="reactions" title="Show message reactions" />
            <Select field="clock" title="Time format"><option value="system">Device default</option><option value="12">12-hour</option><option value="24">24-hour</option></Select>
          </>}
          {tab === 'Accessibility' && <>
            <Select field="motion" title="Motion"><option value="system">Sync with device</option><option value="reduced">Reduce motion</option><option value="full">Full motion</option></Select>
            <Toggle field="underlineLinks" title="Always underline links in chat" />
          </>}
          {tab === 'Voice & Video' && <VoiceSettings />}
          <ErrorText>{error || saveError}</ErrorText>{status && <p className="saved-status" role="status"><Check size={16} />{status}</p>}
        </div>
      </main>
      <button className="settings-close" aria-label="Close settings" onClick={close}><span><X size={19} /></span><small>ESC</small></button>
    </div>
  </dialog>;
}
