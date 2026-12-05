import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Bell, BellOff, ChevronDown, Download, Ellipsis, Hash, Link2, Lock, Menu, MessageSquare, Pencil, Phone, Pin, Plus, Reply, Search, Send, Smile, Trash2, UsersRound, X } from 'lucide-react';
import { Avatar, ConfirmDialog, ErrorText, IconButton, Modal } from './ui.jsx';

const emojis = ['👍', '❤️', '✨', '😂', '🔥', '🎉', '🙌', '🌿'];
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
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
  if (file.image && file.url) return <button className="attachment-image" onClick={open} aria-label={`View ${file.name}`}><img src={file.url} alt={file.name} /></button>;
  if (file.url) return <a className="attachment-file" href={file.url} download={file.name}><Download size={18} /><span>{file.name}<small>{sizes(file.size)}</small></span></a>;
  return <span className="attachment-file">{file.name}{file.local ? ' · available during this demo session' : ''}</span>;
}

function Message({ item, group, selected, action, jump, navigate }) {
  const [menu, setMenu] = useState('');
  return <article aria-label={`Message from ${item.author.name}`} className={`message ${selected ? 'highlighted' : ''}`} id={`message-${item.id}`}>
    <Avatar user={item.author} />
    <div className="message-body">
      {item.reply && <button className="reference" onClick={() => jump(item.reply.id)}><Reply size={13} />{item.reply.text || 'Reply to a message'}</button>}
      <div className="message-meta">
        <strong>{item.author.name}</strong>
        {item.author.bot && <small className="bot">APP</small>}
        <time dateTime={new Date(item.date).toISOString()}>{time.format(item.date)}</time>
        {item.pinned && <Pin size={12} aria-label="Pinned" className="pin-marker" />}
      </div>
      {item.text && <div className="message-text"><LinkText text={item.text} navigate={navigate} />{item.edited && <small className="edited"> (edited)</small>}</div>}
      {item.attachment && <Attachment file={item.attachment} open={() => action('preview', item)} />}
      {!!item.reactions?.length && <div className="reactions">
        {item.reactions.map((reaction, index) => <button key={reaction.emoji + index} className={reaction.chosen ? 'chosen' : ''}
          aria-label={`React ${reaction.emoji}, ${reaction.count}`} aria-pressed={Boolean(reaction.chosen)} disabled={reaction.custom}
          onClick={() => action('react', item, reaction.emoji)}>{reaction.emoji}<span>{reaction.count}</span></button>)}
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
        {item.own && <button onClick={() => { action('edit', item); setMenu(''); }}><Pencil size={15} /> Edit message</button>}
        {group.canPin && <button onClick={() => { action('pin', item); setMenu(''); }}><Pin size={15} /> {item.pinned ? 'Unpin' : 'Pin'} message</button>}
        <button onClick={() => { action('link', item); setMenu(''); }}><Link2 size={15} /> Copy message link</button>
        {item.attachment?.name && !item.attachment.url && <button onClick={() => { action('open', item); setMenu(''); }}><Download size={15} /> Open original</button>}
        {(item.own || group.canDelete) && <button className="red" onClick={() => { action('delete', item); setMenu(''); }}><Trash2 size={15} /> Delete message</button>}
      </div>}
    </div>
  </article>;
}

function SearchDialog({ api, group, topic, kind, close, jump }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pinned = kind === 'pins';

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
    try { setResults(await api.search(group.id, topic.id, query.trim(), false)); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <Modal title={pinned ? 'Pinned messages' : `Search #${topic.name}`} close={close} wide>
    {!pinned && <form className="search-form" onSubmit={submit}>
      <input autoFocus aria-label="Search messages" placeholder="Search messages" value={query} maxLength={250} onChange={event => setQuery(event.target.value)} />
      <button className="primary" disabled={busy || !query.trim()}><Search size={16} /> Search</button>
    </form>}
    <ErrorText>{error}</ErrorText>
    {pinned && !results && !error && <p>Loading pinned messages…</p>}
    {results?.length === 0 && <p>{pinned ? 'There are no pinned messages in this channel.' : 'No messages match your search.'}</p>}
    {results && <div className="search-results">{results.map(item => <button key={item.id} onClick={() => { close(); jump(item.id); }}>
      <Avatar small user={item.author} /><span><strong>{item.author.name}</strong><small>{item.text || item.attachment?.name || 'Message'}</small></span>
    </button>)}</div>}
  </Modal>;
}

function ChannelNotifications({ topic, submit, close }) {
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

  return <Modal title={`Notifications for #${topic.name}`} close={close}>
    {muted && <p>{topic.mutedUntil >= 2147483647000 ? 'Muted until you unmute this channel.' :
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
        {muted && <button type="button" className="secondary" disabled={busy} onClick={() => save(0)}>Unmute channel</button>}
        <button className="primary" disabled={busy}>Mute channel</button>
      </div>
    </form>
  </Modal>;
}

export function Channel({ api, demo, group, topic, mobileNav, toggleMembers, membersOpen, manage, openCall, activeCall, onSessionError, onRead, onMuteChange, initialMessage, topics, selectTopic }) {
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
  const loadedOlder = useRef(false);
  const isAlive = useRef(true);
  const sequence = useRef(0);
  const readId = useRef(0);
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
        void api.read(group.id, topic.id, last).then(() => onRead(topic.id), () => { if (readId.current === last) readId.current = 0; });
      }
    } catch (problem) {
      if (isAlive.current && current === sequence.current) showError(problem);
    } finally {
      if (isAlive.current && current === sequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    isAlive.current = true;
    void refresh();
    const backgroundRefresh = () => { if (!document.hidden) void refresh(); };
    const interval = demo ? null : setInterval(backgroundRefresh, 20_000);
    const events = demo ? null : new EventSource('/api/events');
    events?.addEventListener('sync', backgroundRefresh);
    document.addEventListener('visibilitychange', backgroundRefresh);
    return () => {
      isAlive.current = false;
      sequence.current += 1;
      clearInterval(interval);
      clearTimeout(noticeTimer.current);
      events?.close();
      document.removeEventListener('visibilitychange', backgroundRefresh);
    };
  }, [group.id, topic.id, api]);

  useLayoutEffect(() => {
    const pane = scroller.current;
    if (!pane) return;
    if (pinnedTop.current != null) {
      pane.scrollTop = pane.scrollHeight - pinnedTop.current;
      pinnedTop.current = null;
    } else if (shouldScroll.current) pane.scrollTop = pane.scrollHeight;
  }, [messages]);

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
        if (row) { row.scrollIntoView({ block: 'center' }); setHighlight(id); }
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
        await api.send(group.id, topic.id, { text: draft.trim(), reply: reply?.id, file, nonce: sendNonce.current });
        shouldScroll.current = true;
      }
      sendNonce.current = null;
      setDraft('');
      setFile(null);
      setReply(null);
      setEdit(null);
      await refresh();
      composer.current?.focus();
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

  return <main className="channel">
    <header className="channel-header">
      <IconButton className="navigation-toggle" label="Open channels" onClick={mobileNav}><Menu size={21} /></IconButton>
      <Hash size={21} className="hash-heading" />
      <strong className="channel-name">{topic.name}</strong>
      {topic.description && <span className="channel-description">{topic.description}</span>}
      <div className="channel-controls">
        {openCall && <IconButton label={activeCall ? 'Open call' : 'Join voice and video'} onClick={openCall}><Phone size={18} /></IconButton>}
        {group.canManage && <IconButton label="Channel settings" onClick={manage}><ChevronDown size={18} /></IconButton>}
        <IconButton label="Channel notifications" aria-pressed={topic.mutedUntil > Date.now()} onClick={() => setDialog({ kind: 'notifications' })}>
          {topic.mutedUntil > Date.now() ? <BellOff size={18} /> : <Bell size={18} />}
        </IconButton>
        <IconButton label="Pinned messages" onClick={() => setDialog({ kind: 'pins' })}><Pin size={18} /></IconButton>
        <IconButton label="Members" aria-pressed={membersOpen} className={membersOpen ? 'active' : ''} onClick={toggleMembers}><UsersRound size={19} /></IconButton>
        <button className="search-trigger" aria-label="Search" onClick={() => setDialog({ kind: 'search' })}><Search size={15} /><span>Search</span></button>
      </div>
    </header>

    <div className="conversation">
      <div className="messages" ref={scroller} onScroll={() => {
        const el = scroller.current;
        const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        shouldScroll.current = bottom;
        setAtBottom(bottom);
      }}>
        <div className="message-list">
          {cursor && <button className="load-history" disabled={older} onClick={moreHistory}>{older ? 'Loading…' : 'Load earlier messages'}</button>}
          {!loading && !cursor && <div className="channel-intro"><div><Hash size={26} /></div><h1>Welcome to #{topic.name}</h1><p>This is the beginning of the #{topic.name} channel.</p></div>}
          {loading && <div className="empty-state"><MessageSquare size={24} /><p>Loading messages…</p></div>}
          {messages.map((item, index) => <div key={item.id}>
            {separate(messages[index - 1]?.date, item.date) && <div className="date-divider"><span>{day.format(item.date)}</span></div>}
            <Message item={item} group={group} selected={highlight === item.id} action={action} jump={jump}
              navigate={name => {
                const target = topics.find(channel => channel.name.toLowerCase() === name.toLowerCase());
                return target ? () => selectTopic(target.id) : null;
              }} />
          </div>)}
        </div>
      </div>
      {!atBottom && <button className="jump-latest" onClick={() => { const el = scroller.current; el.scrollTop = el.scrollHeight; }}><ArrowDown size={14} /> Jump to latest</button>}
      {notice && <div className="toast" role="status">{notice}</div>}
    </div>

    <footer className="composer-wrap">
      <ErrorText>{error}</ErrorText>
      {!canWrite ? <div className="readonly"><Lock size={16} /> You can’t send messages in this channel.</div> :
        <form className="composer" onSubmit={submit}>
          {(reply || edit || file) && <div className="composer-context">
            <span>{edit ? 'Editing message' : reply ? `Replying to ${reply.author.name}` : file ? file.name : ''}{reply && file ? ' · ' + file.name : ''}</span>
            <IconButton label="Clear composer context" onClick={() => { sendNonce.current = null; if (edit) setDraft(''); setReply(null); setEdit(null); setFile(null); }}><X size={15} /></IconButton>
          </div>}
          <div className="composer-row">
            <input hidden type="file" ref={input} aria-label="Choose attachment" onChange={event => {
              const next = event.target.files?.[0];
              event.target.value = '';
              if (!next) return;
              if (next.size > 20 * 1024 * 1024) { setError('Choose a file under 20 MB.'); return; }
              sendNonce.current = null; setFile(next); setError('');
            }} />
            <IconButton label="Attach file" disabled={Boolean(edit) || busy} onClick={() => input.current?.click()}><Plus size={19} /></IconButton>
            <textarea ref={composer} aria-label={`Message #${topic.name}`} placeholder={`Message #${topic.name}`} rows="1"
              maxLength={file || edit?.attachment ? 1024 : 4096} value={draft} disabled={busy}
              onChange={event => { setDraft(event.target.value); sendNonce.current = null; }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing &&
                    (!matchMedia('(pointer: coarse)').matches || event.ctrlKey)) { event.preventDefault(); void submit(); }
              }} />
            <div className="composer-emoji">
              <IconButton label="Insert emoji" onClick={() => setEmojiOpen(!emojiOpen)} aria-expanded={emojiOpen}><Smile size={19} /></IconButton>
              {emojiOpen && <div className="popup emoji-picker">{emojis.map(emoji => <button type="button" key={emoji} onClick={() => {
                setDraft(value => value + emoji); sendNonce.current = null; setEmojiOpen(false); composer.current?.focus();
              }}>{emoji}</button>)}</div>}
            </div>
            <button className="send-button" aria-label={edit ? 'Save message' : 'Send message'}
              disabled={busy || (!draft.trim() && !file && !edit?.attachment)}><Send size={17} /></button>
          </div>
        </form>}
    </footer>

    {['pins', 'search'].includes(dialog?.kind) && <SearchDialog api={api} group={group} topic={topic} kind={dialog.kind} close={() => setDialog(null)} jump={jump} />}
    {dialog?.kind === 'notifications' && <ChannelNotifications topic={topic} close={() => setDialog(null)}
      submit={async duration => {
        const { mutedUntil } = await api.muteTopic(group.id, topic.id, duration);
        onMuteChange(topic.id, mutedUntil);
      }} />}
    {dialog?.kind === 'preview' && <Modal title={dialog.item.attachment.name} wide close={() => setDialog(null)}>
      <img className="preview-image" src={dialog.item.attachment.url} alt={dialog.item.attachment.name} />
    </Modal>}
    {dialog?.kind === 'delete' && <ConfirmDialog title="Delete message" text="Delete this message for everyone in the channel?" action="Delete message"
      close={() => setDialog(null)} confirm={async () => {
        await api.remove(group.id, topic.id, dialog.item.id);
        apply(latest.current.filter(item => item.id !== dialog.item.id));
        await refresh();
      }} />}
  </main>;
}
