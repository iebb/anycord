import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, Bell, BellOff, ChevronDown, ChevronRight, Download, Ellipsis, Gift, Hash, Keyboard, Link2, Lock, MessageSquare, Mic, Pencil, Phone, Pin, Plus, Reply, Search, Send, Smile, SmilePlus, Sticker, Trash2, UserRound, UsersRound, X } from 'lucide-react';
import { isConversation } from '../server/conversations.js';
import { UnreadBadge } from './ConversationList.jsx';
import { AttachmentTray, ExpressionTray } from './ComposerTray.jsx';
import { ComposerAction, MessagePoll } from './ComposerActions.jsx';
import { VoiceNote } from './VoiceNote.jsx';
import { Avatar, ConfirmDialog, ErrorText, IconButton, Modal } from './ui.jsx';
import { usePreferences } from './Preferences.jsx';

const emojis = ['👍', '❤️', '✨', '😂', '🔥', '🎉', '🙌', '🌿'];
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
const separate = (a, b) => !a || new Date(a).toDateString() !== new Date(b).toDateString();
const sizes = size => size == null ? '' : size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
const allowReference = /^https:\/\/t\.me\/|^https?:\/\/localhost[:/]/;
const nonceValue = () => (crypto.getRandomValues(new BigUint64Array(1))[0] >> 1n).toString();

function LinkText({ text, navigate }) {
  return text.split(/(https?:\/\/[^\s<>]+|#[\w-]+)/g).map((part, index) => {
    if (/^https?:\/\//.test(part)) return <a href={part} key={index} target="_blank" rel="noreferrer">{part}</a>;
    if (/^#[\w-]+$/.test(part)) {
      const open = navigate(part.slice(1));
      return open ? <button key={index} className="mention mention-link" onClick={open}>{part}</button> : <span key={index} className="mention">{part}</span>;
    }
    return part;
  });
}

function Attachment({ file, open }) {
  const { value, reduced } = usePreferences();
  if (value.inlineMedia) {
    if (file.voice) return <audio className="voice-attachment" src={file.url} controls preload="none" aria-label="Voice message" />;
    if (file.video) return <video key={String(reduced)} className="attachment-video" src={file.url} autoPlay={file.animated && !reduced} muted={file.animated} loop={file.animated && !reduced} playsInline controls aria-label={file.name} />;
    if (file.thumbnail) return <img className="attachment-sticker" src={file.thumbnail} alt={file.name} loading="lazy" />;
    if (file.image && file.url && !(reduced && /\.gif$/i.test(file.name))) return <button className="attachment-image" onClick={open} aria-label={`View ${file.name}`}><img src={file.url} alt={file.name} /></button>;
  }
  if (file.url) return <a className="attachment-file" href={file.url} download={file.name}><Download size={18} /><span>{file.name}<small>{sizes(file.size)}</small></span></a>;
  return <span className="attachment-file">{file.name}</span>;
}

function MediaPicker({ api, kind, close, select, upload }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const gifs = kind === 'gifs';
  useEffect(() => {
    let active = true;
    api.mediaLibrary(kind).then(result => { if (active) setItems(result); }, problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [api, kind]);
  return <Modal title={gifs ? 'GIFs' : 'Stickers'} close={close}>
    <h3>{gifs ? 'Saved GIFs' : 'Recent stickers'}</h3>
    <ErrorText>{error}</ErrorText>
    {!items && !error && <p role="status">Loading…</p>}
    {items?.length === 0 && <p>{gifs ? 'You have no saved GIFs yet.' : 'You have no recent stickers yet.'}</p>}
    {!!items?.length && <div className="media-grid">{items.map(item => <button key={item.id} title={item.name} aria-label={item.name} onClick={() => select(item)}>
      {item.thumbnail ? <img src={item.thumbnail} loading="lazy" alt="" /> : item.name}
    </button>)}</div>}
    <div className="dialog-actions"><button className="secondary" onClick={() => upload(gifs ? 'image/gif' : 'image/webp,image/png')}>
      {gifs ? 'Upload a GIF' : 'Upload an image'}
    </button></div>
  </Modal>;
}

function Message({ item, group, selected, grouped, action, jump, navigate }) {
  const [menu, setMenu] = useState('');
  const { value, time, timestamp } = usePreferences();
  const press = useRef(null);
  function cancelPress() { clearTimeout(press.current?.timer); press.current = null; }
  useEffect(() => cancelPress, []);
  const jumbo = item.text && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\u200d\ufe0f\u20e3\s])+$/u.test(item.text) &&
    Array.from(item.text.matchAll(/\p{Extended_Pictographic}|\p{Regional_Indicator}/gu)).length <= 5;
  return <article aria-label={`Message from ${item.author.name}`} className={`message ${selected ? 'highlighted' : ''} ${grouped ? 'grouped' : ''}`} id={`message-${item.id}`}
    onPointerDown={event => {
      if (event.pointerType !== 'touch' || event.target.closest('a,button,audio,video')) return;
      cancelPress();
      press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => setMenu('more'), 480) };
    }} onPointerMove={event => { if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 9) cancelPress(); }}
    onPointerUp={cancelPress} onPointerCancel={cancelPress}
    onContextMenu={event => { if (event.pointerType === 'touch') { event.preventDefault(); setMenu('more'); } }}>
    {grouped ? <time className="group-time" dateTime={new Date(item.date).toISOString()}>{time.format(item.date)}</time> : <Avatar user={item.author} />}
    <div className="message-body">
      {item.reply && <button className="reference" onClick={() => jump(item.reply.id)}><Reply size={13} />{item.reply.text || 'Reply to a message'}</button>}
      {!grouped && <div className="message-meta">
        <strong className={item.author.nameColor != null ? 'peer-color-' + item.author.nameColor : undefined}>{item.author.name}</strong>
        {item.authorTitle && <small className="sender-title">{item.authorTitle}</small>}
        {item.author.bot && <small className="bot">APP</small>}
        <time dateTime={new Date(item.date).toISOString()} title={timestamp.format(item.date)}>{separate(item.date, Date.now()) ? timestamp.format(item.date) : time.format(item.date)}</time>
        {item.pinned && <Pin size={12} aria-label="Pinned" className="pin-marker" />}
      </div>}
      {item.text && <div className={'message-text' + (jumbo ? ' jumbo-emoji' : '')}><LinkText text={item.text} navigate={navigate} />{item.edited && <small className="edited"> (edited)</small>}</div>}
      {item.poll && <MessagePoll poll={item.poll} vote={options => action('vote', item, options)} />}
      {item.attachment && <Attachment file={item.attachment} open={() => action('preview', item)} />}
      {value.embeds && item.embed && <div className="link-embed">
        {item.embed.site && <small>{item.embed.site}</small>}
        <a href={item.embed.url} target="_blank" rel="noreferrer">{item.embed.title || item.embed.url}</a>
        {item.embed.description && <p>{item.embed.description}</p>}
        {value.inlineMedia && item.embed.image && <img src={item.embed.image} alt="" loading="lazy" />}
      </div>}
      {value.reactions && !!item.reactions?.length && <div className="reactions">
        {item.reactions.map((reaction, index) => <button key={reaction.emoji + index} className={reaction.chosen ? 'chosen' : ''}
          aria-label={`React ${reaction.emoji}, ${reaction.count}`} aria-pressed={Boolean(reaction.chosen)} disabled={reaction.custom}
          onClick={() => action('react', item, reaction.emoji)}>{reaction.emoji}<span>{reaction.count}</span></button>)}
        <button className="phone-only add-inline-reaction" aria-label="Choose reaction" onClick={() => setMenu('reaction')}><SmilePlus size={17} /></button>
      </div>}
    </div>
    <div className={`message-tools ${menu ? 'is-open' : ''}`}>
      <IconButton label="Add reaction" aria-expanded={menu === 'reaction'} onClick={() => setMenu(menu === 'reaction' ? '' : 'reaction')}><Smile size={16} /></IconButton>
      <IconButton label="Reply" onClick={() => { setMenu(''); action('reply', item); }}><Reply size={16} /></IconButton>
      <IconButton label="More message actions" aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? '' : 'more')}><Ellipsis size={18} /></IconButton>
      {menu && <div className="menu-dismiss" onClick={() => setMenu('')} />}
      {menu === 'reaction' && <div className="popup emoji-picker" aria-label="Reactions">{emojis.map(emoji =>
        <button key={emoji} onClick={() => { action('react', item, emoji); setMenu(''); }}>{emoji}</button>)}</div>}
      {menu === 'more' && <div className="popup action-menu">
        <button className="phone-only" onClick={() => { setMenu(''); action('reply', item); }}><Reply size={15} /> Reply</button>
        <button className="phone-only" onClick={() => setMenu('reaction')}><SmilePlus size={15} /> Add reaction</button>
        {item.own && <button onClick={() => { action('edit', item); setMenu(''); }}><Pencil size={15} /> Edit message</button>}
        {group.canPin && <button onClick={() => { action('pin', item); setMenu(''); }}><Pin size={15} /> {item.pinned ? 'Unpin' : 'Pin'} message</button>}
        {group.canLink !== false && <button onClick={() => { action('link', item); setMenu(''); }}><Link2 size={15} /> Copy message link</button>}
        {group.canLink !== false && item.attachment?.name && !item.attachment.url && <button onClick={() => { action('open', item); setMenu(''); }}><Download size={15} /> Open original</button>}
        {(item.own || group.canDelete) && <button className="red" onClick={() => { action('delete', item); setMenu(''); }}><Trash2 size={15} /> Delete message</button>}
      </div>}
    </div>
  </article>;
}

function SearchDialog({ api, group, topic, topics, kind, close, jump }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pinned = kind === 'pins';
  const [channelOnly, setChannelOnly] = useState(false);

  useEffect(() => {
    if (!pinned) return;
    let current = true;
    api.search(group.id, topic.id, '', true).then(value => { if (current) setResults(value); },
      problem => { if (current) setError(problem.message); });
    return () => { current = false; };
  }, [api, group.id, topic.id, pinned]);

  async function submit(event) {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setError('');
    try { setResults(await (channelOnly ? api.search(group.id, topic.id, query.trim(), false) : api.searchServer(group.id, query.trim()))); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <Modal title={pinned ? 'Pinned messages' : `Search ${group.name}`} close={close} wide>
    {!pinned && <form onSubmit={submit}><div className="search-form">
      <input autoFocus aria-label="Search messages" placeholder="Search messages" value={query} maxLength={250} onChange={event => setQuery(event.target.value)} />
      <button className="primary" disabled={busy || !query.trim()}><Search size={16} /> Search</button>
    </div>{!isConversation(group) && <label className="checkbox"><input type="checkbox" checked={channelOnly} onChange={event => { setChannelOnly(event.target.checked); setResults(null); }} /> Only in #{topic.name}</label>}</form>}
    <ErrorText>{error}</ErrorText>
    {pinned && !results && !error && <p>Loading pinned messages…</p>}
    {results?.length === 0 && <p>{pinned ? 'There are no pinned messages here.' : 'No messages match your search.'}</p>}
    {results && <div className="search-results">{results.map(item => <button key={item.id} onClick={() => { close(); jump(item.id, item.topicId); }}>
      <Avatar small user={item.author} /><span><strong>{item.author.name}</strong>
        {!pinned && !channelOnly && !isConversation(group) && <small>#{topics.find(channel => channel.id === item.topicId)?.name || topic.name}</small>}
        <small>{item.text || item.attachment?.name || 'Message'}</small></span>
    </button>)}</div>}
  </Modal>;
}

function ChannelNotifications({ topic, regular, direct, submit, close }) {
  const [duration, setDuration] = useState('forever');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const muted = topic.mutedUntil > Date.now();

  async function save(seconds) {
    setBusy(true);
    setError('');
    try { await submit(seconds); close(); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <Modal title={`Notifications for ${regular ? '' : '#'}${topic.name}`} close={close}>
    {muted && <p>{topic.mutedUntil >= 2147483647000 ? 'Muted until you unmute this conversation.' :
      `Muted until ${new Date(topic.mutedUntil).toLocaleString()}.`}</p>}
    <form onSubmit={event => {
      event.preventDefault();
      void save(duration === 'forever' ? null : Number(duration));
    }}>
      <label>Mute for<select disabled={busy} value={duration} onChange={event => setDuration(event.target.value)}>
        <option value="900">15 minutes</option>
        <option value="3600">1 hour</option>
        <option value="10800">3 hours</option>
        <option value="28800">8 hours</option>
        <option value="86400">24 hours</option>
        <option value="forever">Until I turn it back on</option>
      </select></label>
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions">
        {muted && <button type="button" className="secondary" disabled={busy} onClick={() => save(0)}>Unmute {direct ? 'conversation' : regular ? 'group' : 'channel'}</button>}
        <button className="primary" disabled={busy}>Mute {direct ? 'conversation' : regular ? 'group' : 'channel'}</button>
      </div>
    </form>
  </Modal>;
}

export function Channel({ api, compact, visible, group, topic, mobileNav, toggleMembers, membersOpen, memberPanel, manage, openCall, activeCall, onSessionError, onRead, onLatest, unread, onlineCount, createThread, onMuteChange, initialMessage, topics, selectTopic }) {
  const regular = isConversation(group);
  const direct = group.kind === 'direct';
  const label = regular ? group.name : '#' + topic.name;
  const HeadingIcon = direct ? UserRound : regular ? UsersRound : Hash;
  const [messages, setMessages] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState(null);
  const [reply, setReply] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [tray, setTray] = useState('');
  const selection = useRef({ start: 0, end: 0 });
  const restoreCaret = useRef(null);
  const [highlight, setHighlight] = useState(null);
  const [atBottom, setAtBottom] = useState(true);
  const scroller = useRef();
  const composer = useRef();
  const input = useRef();
  const latest = useRef([]);
  const cursorRef = useRef(null);
  const recentStart = useRef(null);
  const pinnedTop = useRef(null);
  const shouldScroll = useRef(true);
  const lastScrollTop = useRef(0);
  const loadedOlder = useRef(false);
  const isAlive = useRef(true);
  const sequence = useRef(0);
  const readId = useRef(0);
  const callbacks = useRef({});
  callbacks.current = { onRead, onLatest };
  const initialUnread = useRef({ count: topic.unread || 0, through: topic.readInboxMaxId });
  const boundary = initialUnread.current;
  const incoming = messages.filter(item => !item.own);
  const unreadStart = boundary.count && (boundary.through == null ?
    incoming.at(-boundary.count)?.id : (!cursor || messages[0]?.id <= boundary.through) &&
      incoming.find(item => item.id > boundary.through)?.id);
  const sendNonce = useRef(null);
  const noticeTimer = useRef(null);
  const canWrite = group.canWrite && !topic.closed;

  function showError(problem) {
    if (problem.status === 401) onSessionError();
    else if (isAlive.current) setError(problem.message);
  }
  function notify(text) {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), 2500);
  }
  function apply(next) {
    latest.current = next;
    setMessages(next);
  }
  async function refresh(markRead = true) {
    const current = ++sequence.current;
    try {
      const result = await api.history(group.id, topic.id);
      if (!isAlive.current || current !== sequence.current) return;
      callbacks.current.onLatest?.(result.messages.at(-1));
      const first = result.messages[0]?.id;
      const limit = first || recentStart.current;
      const retained = loadedOlder.current && limit ? latest.current.filter(item => item.id < limit) : [];
      recentStart.current = first || recentStart.current;
      apply([...retained, ...result.messages]);
      if (!loadedOlder.current) {
        cursorRef.current = result.cursor;
        setCursor(result.cursor);
      }
      const last = result.messages.at(-1)?.id;
      if (markRead && last && !document.hidden && readId.current < last) {
        readId.current = last;
        void api.read(group.id, topic.id, last).then(() => callbacks.current.onRead(topic.id), () => { if (readId.current === last) readId.current = 0; });
      }
    } catch (problem) {
      if (isAlive.current && current === sequence.current) showError(problem);
    } finally {
      if (isAlive.current && current === sequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!visible) return;
    isAlive.current = true;
    void refresh();
    const backgroundRefresh = () => { if (!document.hidden) void refresh(); };
    const interval = setInterval(backgroundRefresh, 20_000);
    const events = new EventSource('/api/events');
    events.addEventListener('sync', backgroundRefresh);
    document.addEventListener('visibilitychange', backgroundRefresh);
    return () => {
      isAlive.current = false;
      sequence.current += 1;
      clearInterval(interval);
      clearTimeout(noticeTimer.current);
      events.close();
      document.removeEventListener('visibilitychange', backgroundRefresh);
    };
  }, [group.id, topic.id, api, visible]);

  useLayoutEffect(() => {
    const pane = scroller.current;
    if (!pane) return;
    if (pinnedTop.current != null) {
      pane.scrollTop = pane.scrollHeight - pinnedTop.current;
      pinnedTop.current = null;
    } else if (shouldScroll.current) pane.scrollTop = pane.scrollHeight;
    lastScrollTop.current = pane.scrollTop;
  }, [messages]);

  useLayoutEffect(() => {
    const pane = scroller.current;
    const observer = new ResizeObserver(() => {
      if (shouldScroll.current) {
        pane.scrollTop = pane.scrollHeight;
        lastScrollTop.current = pane.scrollTop;
      }
    });
    observer.observe(pane);
    observer.observe(pane.firstElementChild);
    return () => observer.disconnect();
  }, []);

  useEffect(() => { if (!loading && initialMessage) void jump(initialMessage); }, [loading]);

  async function loadOlder() {
    if (!cursorRef.current) return false;
    const result = await api.history(group.id, topic.id, cursorRef.current);
    if (!isAlive.current) return false;
    const pane = scroller.current;
    if (pane) pinnedTop.current = pane.scrollHeight - pane.scrollTop;
    const existing = new Set(latest.current.map(item => item.id));
    loadedOlder.current = true;
    cursorRef.current = result.cursor;
    setCursor(result.cursor);
    apply([...result.messages.filter(item => !existing.has(item.id)), ...latest.current]);
    return true;
  }
  async function moreHistory() {
    if (older) return;
    setOlder(true);
    try { await loadOlder(); } catch (problem) { showError(problem); }
    finally { setOlder(false); }
  }
  async function jump(id) {
    if (older) return;
    setOlder(true);
    try {
      for (let page = 0; page < 10 && !latest.current.some(item => item.id === id); page += 1) {
        if (!await loadOlder()) break;
      }
      requestAnimationFrame(() => {
        const row = document.getElementById(`message-${id}`);
        if (row) { shouldScroll.current = false; row.scrollIntoView({ block: 'center' }); setHighlight(id); }
        else notify('This message is outside the loaded history.');
      });
    } catch (problem) { showError(problem); }
    finally { setOlder(false); }
  }

  async function submit(event) {
    event?.preventDefault();
    if ((!draft.trim() && !file && !edit?.attachment) || busy || !canWrite) return;
    setBusy(true);
    setError('');
    try {
      if (edit) {
        await api.edit(group.id, topic.id, edit.id, draft.trim());
        apply(latest.current.map(item => item.id === edit.id ? { ...item, text: draft.trim(), edited: true } : item));
      } else {
        sendNonce.current ||= nonceValue();
        await api.send(group.id, topic.id, { text: draft.trim(), reply: reply?.id, file: file?.kind ? undefined : file?.recording || file, voiceDuration: file?.duration,
          saved: file?.kind ? file : undefined, nonce: sendNonce.current });
        shouldScroll.current = true;
      }
      sendNonce.current = null;
      setDraft('');
      setFile(null);
      setReply(null);
      setEdit(null);
      await refresh();
      setTray('');
      if (!compact) composer.current?.focus();
    } catch (problem) { showError(problem); }
    finally { setBusy(false); }
  }

  async function action(kind, item, emoji) {
    setError('');
    if (kind === 'preview' || kind === 'delete') { setDialog({ kind, item }); return; }
    if (kind === 'reply' || kind === 'edit') {
      if (!canWrite) return;
      sendNonce.current = null;
      setReply(kind === 'reply' ? item : null);
      setEdit(kind === 'edit' ? item : null);
      if (kind === 'edit') { setDraft(item.text); setFile(null); }
      composer.current?.focus();
      return;
    }
    if (kind === 'vote') {
      const updated = await api.vote(group.id, topic.id, item.id, emoji);
      apply(latest.current.map(message => message.id === item.id ? updated : message));
      return;
    }
    try {
      let updated;
      if (kind === 'react') updated = await api.react(group.id, topic.id, item.id, emoji);
      if (kind === 'pin') updated = await api.pin(group.id, topic.id, item.id);
      if (kind === 'link' || kind === 'open') {
        const { url } = await api.link(group.id, topic.id, item.id);
        if (kind === 'open' && allowReference.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
        if (kind === 'link') { await navigator.clipboard.writeText(url); notify('Message link copied'); }
        return;
      }
      if (updated) apply(latest.current.map(value => value.id === item.id ? updated : value));
    } catch (problem) { showError(problem); }
  }

  useEffect(() => {
    if (!compact || !visible || dialog || !canWrite) setTray('');
  }, [compact, visible, dialog, canWrite]);
  useEffect(() => {
    if (!tray) return;
    const escape = event => { if (event.key === 'Escape') { event.preventDefault(); setTray(''); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [tray]);
  useLayoutEffect(() => {
    if (restoreCaret.current == null) return;
    composer.current?.setSelectionRange(restoreCaret.current, restoreCaret.current);
    restoreCaret.current = null;
  }, [draft]);
  function insertAtCaret(text, erase = false) {
    const area = composer.current;
    if (!area || busy) return false;
    let start = Math.min(selection.current.start, draft.length);
    const end = Math.min(selection.current.end, draft.length);
    if (erase && start === end && start > 0) {
      const prefix = draft.slice(0, start);
      const segments = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(prefix)].map(item => item.segment) : Array.from(prefix);
      start -= segments.at(-1).length;
    }
    const next = draft.slice(0, start) + text + draft.slice(end);
    if (next.length > area.maxLength) return false;
    const caret = start + text.length;
    selection.current = { start: caret, end: caret };
    restoreCaret.current = caret;
    sendNonce.current = null;
    setDraft(next);
    return true;
  }
  function toggleTray(name) {
    const area = composer.current;
    if (area && (!tray || document.activeElement === area)) selection.current = { start: area.selectionStart, end: area.selectionEnd };
    if (tray === name) {
      setTray('');
      if (name === 'expressions') area?.focus({ preventScroll: true });
    } else {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      setTray(name);
    }
  }
  function browse(accept, capture) {
    const picker = input.current;
    picker.accept = accept;
    if (capture) picker.setAttribute('capture', capture);
    else picker.removeAttribute('capture');
    picker.click();
  }
  function attach(next) {
    if (next.size > 20 * 1024 * 1024) { setError('Choose a file under 20 MB.'); return; }
    setTray(''); sendNonce.current = null; setFile(next); setError('');
  }

  return <main hidden={!visible} className={`channel ${membersOpen ? 'with-members' : ''}`}>
    <header className="channel-header">
      <IconButton className="navigation-toggle" label="Open channels" onClick={mobileNav}><ArrowLeft size={24} /><UnreadBadge count={unread} /></IconButton>
      <HeadingIcon size={21} className="hash-heading" />
      {compact ? <button className="channel-name-button" aria-label={direct ? 'Conversation details' : 'Channel details'} onClick={() => setDialog({ kind: 'details' })}>
        <span className="channel-title"><span><strong className="channel-name">{topic.icon && !topic.name.startsWith(topic.icon) && topic.icon + ' '}{topic.name}</strong><ChevronRight size={15} /></span>
          {onlineCount > 0 && <small><i />{onlineCount.toLocaleString()} Online</small>}</span></button> : <strong className="channel-name">{topic.name}</strong>}
      {topic.description && <span className="channel-description">{topic.description}</span>}
      <div className="channel-controls">
        {openCall && (!compact || activeCall || direct) && <IconButton label={activeCall ? 'Open call' : 'Join voice and video'} onClick={openCall}><Phone size={18} /></IconButton>}
        {!compact && <>
        <IconButton label={direct ? 'Conversation notifications' : regular ? 'Group notifications' : 'Channel notifications'} aria-pressed={topic.mutedUntil > Date.now()} onClick={() => setDialog({ kind: 'notifications' })}>
          {topic.mutedUntil > Date.now() ? <BellOff size={18} /> : <Bell size={18} />}
        </IconButton>
        <IconButton label="Pinned messages" onClick={() => setDialog({ kind: 'pins' })}><Pin size={18} /></IconButton>
        {!direct && <IconButton label="Members" aria-pressed={membersOpen} className={membersOpen ? 'active' : ''} onClick={toggleMembers}><UsersRound size={19} /></IconButton>}
        </>}
        <button className="search-trigger" aria-label="Search" onClick={() => setDialog({ kind: 'search' })}><span>Search {group.name}</span><Search size={16} /></button>
      </div>
    </header>

    <div className="conversation">
      <div className="messages" ref={scroller} onScroll={() => {
        const el = scroller.current;
        const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        // Media can grow the list between a programmatic scroll and its scroll event.
        if (bottom) shouldScroll.current = true;
        else if (el.scrollTop < lastScrollTop.current) shouldScroll.current = false;
        lastScrollTop.current = el.scrollTop;
        setAtBottom(bottom);
      }}>
        <div className="message-list">
          {cursor && <button className="load-history" disabled={older} onClick={moreHistory}>{older ? 'Loading…' : 'Load earlier messages'}</button>}
          {!loading && !cursor && <div className="channel-intro"><div><HeadingIcon size={26} /></div><h1>{regular ? group.name : 'Welcome to ' + label}</h1><p>{regular ? 'This is the beginning of your conversation.' : `This is the beginning of the ${label} channel.`}</p></div>}
          {loading && <div className="empty-state"><MessageSquare size={24} /><p>Loading messages…</p></div>}
          {messages.map((item, index) => <div key={item.id}>
            {separate(messages[index - 1]?.date, item.date) && <div className="date-divider"><span>{day.format(item.date)}</span></div>}
            {item.id === unreadStart && <div className="unread-divider"><span>{compact ? 'New Messages' : 'New'}</span></div>}
            <Message item={item} group={group} selected={highlight === item.id} action={action} jump={jump}
              grouped={!item.reply && item.id !== unreadStart && messages[index - 1]?.author.id === item.author.id &&
                !separate(messages[index - 1].date, item.date) && item.date - messages[index - 1].date < 7 * 60_000}
              navigate={name => {
                const target = topics.find(channel => channel.name.toLowerCase() === name.toLowerCase());
                return !regular && target ? () => selectTopic(target.id) : null;
              }} />
          </div>)}
        </div>
      </div>
      {!atBottom && <button className="jump-latest" onClick={() => { const el = scroller.current; el.scrollTop = el.scrollHeight; }}><ArrowDown size={14} /> Jump to latest</button>}
      {notice && <div className="toast" role="status">{notice}</div>}
    </div>

    <footer className={'composer-wrap' + (tray ? ' tray-open' : '')}>
      <ErrorText>{error}</ErrorText>
      {!canWrite ? <div className="readonly"><Lock size={16} /> You can’t send messages in this {direct ? 'conversation' : regular ? 'group' : 'channel'}.</div> :
        <form className="composer" onSubmit={submit}>
          {(reply || edit || file) && <div className="composer-context">
            <span>{edit ? 'Editing message' : reply ? `Replying to ${reply.author.name}` : file ? file.name : ''}{reply && file ? ' · ' + file.name : ''}</span>
            <IconButton label="Clear composer context" onClick={() => { sendNonce.current = null; if (edit) setDraft(''); setReply(null); setEdit(null); setFile(null); }}><X size={15} /></IconButton>
          </div>}
          <div className="composer-row">
            <input hidden type="file" ref={input} aria-label="Choose attachment" onChange={event => {
              const next = event.target.files?.[0];
              event.target.value = '';
              if (next) attach(next);
            }} />
            <IconButton label={compact ? tray === 'attachments' ? 'Close attachment tray' : 'Add attachment' : 'Attach file'} disabled={Boolean(edit) || busy}
              aria-expanded={compact ? tray === 'attachments' : undefined} onClick={() => compact ? toggleTray('attachments') : browse('')}>
              {tray === 'attachments' ? <X /> : <Plus />}</IconButton>
            <textarea ref={composer} aria-label={`Message ${label}`} placeholder={`Message ${label}`} rows="1"
              maxLength={file || edit?.attachment ? 1024 : 4096} value={draft}
              onFocus={() => { if (compact) setTray(''); }}
              onBlur={event => { selection.current = { start: event.target.selectionStart, end: event.target.selectionEnd }; }}
              onSelect={event => { selection.current = { start: event.target.selectionStart, end: event.target.selectionEnd }; }}
              onBeforeInput={event => { if (busy) event.preventDefault(); }}
              onChange={event => { if (!busy) { setDraft(event.target.value); sendNonce.current = null; } }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229 &&
                    (!matchMedia('(pointer: coarse)').matches || event.ctrlKey)) { event.preventDefault(); void submit(); }
              }} />
            <IconButton className="media-button" label="Choose a GIF" disabled={Boolean(edit) || busy} onClick={() => setDialog({ kind: 'gifs' })}><span className="gif-icon">GIF</span></IconButton>
            <IconButton className="media-button" label="Choose a sticker" disabled={Boolean(edit) || busy} onClick={() => setDialog({ kind: 'stickers' })}><Sticker /></IconButton>
            {compact && !draft && !file && !edit && <IconButton label="Send a gift" onClick={() => setDialog({ kind: 'gift' })}><Gift /></IconButton>}
            <div className="composer-emoji">
              <IconButton label={tray === 'expressions' ? 'Show keyboard' : 'Insert emoji'} disabled={busy}
                onClick={() => compact ? toggleTray('expressions') : setEmojiOpen(!emojiOpen)} aria-expanded={compact ? tray === 'expressions' : emojiOpen}>
                {tray === 'expressions' ? <Keyboard /> : <Smile />}</IconButton>
              {!compact && emojiOpen && <div className="popup emoji-picker">{emojis.map(emoji => <button type="button" key={emoji} onClick={() => {
                setDraft(value => value + emoji); sendNonce.current = null; setEmojiOpen(false); composer.current?.focus();
              }}>{emoji}</button>)}</div>}
            </div>
            {compact && !edit && !file && !draft.trim() && <IconButton label="Record a voice message" onClick={() => setDialog({ kind: 'voice' })}><Mic /></IconButton>}
            <button className="send-button" onMouseDown={event => event.preventDefault()} hidden={!edit && !file && !draft.trim() && (compact || !matchMedia('(pointer: coarse)').matches)} aria-label={edit ? 'Save message' : 'Send message'}
              disabled={busy || (!draft.trim() && !file && !edit?.attachment)}><Send size={17} /></button>
          </div>
        </form>}
      {compact && canWrite && tray === 'expressions' && <ExpressionTray api={api} editing={Boolean(edit)} close={() => setTray('')}
        insert={insertAtCaret} backspace={() => insertAtCaret('', true)} browse={browse} choose={attach} />}
      {compact && canWrite && tray === 'attachments' && <AttachmentTray browse={browse} select={attach} close={() => setTray('')}
        poll={!direct || group.bot ? () => setDialog({ kind: 'poll' }) : null}
        thread={createThread && (() => { setTray(''); createThread(); })} apps={() => setDialog({ kind: 'apps' })} />}
    </footer>
    {memberPanel}
    {dialog?.kind === 'voice' && <VoiceNote close={() => setDialog(null)} choose={note => { sendNonce.current = null; setFile(note); setDialog(null); }} />}
    {dialog?.kind === 'gift' && <Modal title="Send a gift" close={() => setDialog(null)}>
      <p>Choose a friend and a Premium gift in Telegram.</p>
      <div className="gift-links"><a href="tg://premium_multigift">Open Telegram gifts</a><a href="https://t.me/PremiumBot" target="_blank" rel="noreferrer">Open Premium Bot</a></div>
    </Modal>}

    {['poll', 'apps'].includes(dialog?.kind) && <ComposerAction kind={dialog.kind} api={api} group={group.id} topic={topic.id} close={() => setDialog(null)}
      send={async (saved, nonce) => {
        await api.send(group.id, topic.id, { text: '', saved, nonce, reply: reply?.id });
        setReply(null); shouldScroll.current = true; await refresh();
      }} />}
    {dialog?.kind === 'details' && <Modal title={label} close={() => setDialog(null)}>
      <div className="mobile-actions">
        {!direct && <button onClick={() => { setDialog(null); toggleMembers(); }}><UsersRound />Members</button>}
        {openCall && <button onClick={() => { setDialog(null); openCall(); }}><Phone />{activeCall ? 'Open call' : 'Join voice and video'}</button>}
        <button onClick={() => setDialog({ kind: 'pins' })}><Pin />Pinned messages</button>
        <button onClick={() => setDialog({ kind: 'notifications' })}><Bell />{direct ? 'Conversation notifications' : regular ? 'Group notifications' : 'Channel notifications'}</button>
        {group.canManage && <button onClick={() => { setDialog(null); manage(); }}><ChevronDown />Channel settings</button>}
      </div>
    </Modal>}
    {['gifs', 'stickers'].includes(dialog?.kind) && <MediaPicker api={api} kind={dialog.kind} close={() => setDialog(null)}
      select={item => { setFile(item); sendNonce.current = null; setDialog(null); composer.current?.focus(); }}
      upload={accept => { setDialog(null); browse(accept); }} />}
    {['pins', 'search'].includes(dialog?.kind) && <SearchDialog api={api} group={group} topic={topic} topics={topics} kind={dialog.kind} close={() => setDialog(null)}
      jump={(id, target) => target && target !== topic.id ? selectTopic(target, id) : jump(id)} />}
    {dialog?.kind === 'notifications' && <ChannelNotifications topic={topic} regular={regular} direct={direct} close={() => setDialog(null)}
      submit={async duration => {
        const { mutedUntil } = await api.muteTopic(group.id, topic.id, duration);
        onMuteChange(topic.id, mutedUntil);
      }} />}
    {dialog?.kind === 'preview' && <Modal title={dialog.item.attachment.name} wide close={() => setDialog(null)}>
      <img className="preview-image" src={dialog.item.attachment.url} alt={dialog.item.attachment.name} />
    </Modal>}
    {dialog?.kind === 'delete' && <ConfirmDialog title="Delete message" text={`Delete this message for everyone in the ${direct ? 'conversation' : regular ? 'group' : 'channel'}?`} action="Delete message"
      close={() => setDialog(null)} confirm={async () => {
        await api.remove(group.id, topic.id, dialog.item.id);
        apply(latest.current.filter(item => item.id !== dialog.item.id));
        await refresh();
      }} />}
  </main>;
}
