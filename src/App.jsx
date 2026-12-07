import { ConnectionSettings, connectionLabels } from './ConnectionSettings.jsx';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, ChevronRight, CircleHelp, ClipboardList, Compass, Gem, Hash, HeadphoneOff, Headphones, House, Inbox, LockKeyhole, LogOut, Mail, Menu, MessageCircle, Search, Mic, MicOff, Phone, Plus, RefreshCw, Settings, Shield, UserPlus, UsersRound } from 'lucide-react';
import { live, request } from './api.js';
import { SignIn } from './SignIn.jsx';
import { YouBar } from './YouBar.jsx';
import { Channel } from './Channel.jsx';
import { badgeCount, ConversationList, DirectDialog, UnreadBadge } from './ConversationList.jsx';
import { isConversation } from '../server/conversations.js';
import { UserSettings } from './UserSettings.jsx';
import { usePreferences } from './Preferences.jsx';
import { AuditLog, BannedMembers, Members } from './Members.jsx';
import { Avatar, ConfirmDialog, ErrorText, IconButton, initials, Modal, Portrait, tone } from './ui.jsx';

const phoneLayout = '(max-width: 740px), (pointer: coarse) and (orientation: landscape) and (max-width: 980px) and (max-height: 500px)';
const VoiceCall = lazy(() => import('./VoiceCall.jsx'));

function Switcher({ groups, topics, chooseServer, chooseTopic, close }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const name = query.trim().replace(/^#/, '').toLowerCase();
  const channels = topics.filter(item => item.name.toLowerCase().includes(name))
    .map(item => ({ id: 'channel-' + item.id, label: item.name, channel: true, select: () => chooseTopic(item.id) }));
  const servers = query.startsWith('#') ? [] : groups.filter(item => item.name.toLowerCase().includes(name))
    .map(item => ({ id: 'server-' + item.id, label: item.name, groupChat: isConversation(item), select: () => chooseServer(item.id) }));
  const results = [...channels, ...servers].slice(0, 40);
  const selected = results[index];
  const open = (item) => { item.select(); close(); };

  return <Modal title="Quick Switcher" wide close={close}>
    <form onSubmit={event => { event.preventDefault(); if (selected) open(selected); }}>
      <input autoFocus aria-label="Find a channel or server" placeholder="Find a channel or server"
        role="combobox" aria-autocomplete="list" aria-controls="switcher-results" aria-expanded={results.length > 0}
        aria-activedescendant={selected ? 'switcher-' + selected.id : undefined}
        value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !results.length) return;
          event.preventDefault();
          const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
          setIndex(next);
          document.getElementById('switcher-' + results[next].id)?.scrollIntoView({ block: 'nearest' });
        }} />
      <div className="search-results" id="switcher-results" role="listbox" aria-label="Channels and servers">
        {results.map((item, position) => <button type="button" key={item.id} id={'switcher-' + item.id}
          role="option" aria-selected={position === index} onClick={() => open(item)}>
          {item.channel ? <Hash size={16} /> : item.groupChat ? <UsersRound size={16} /> : <Compass size={16} />}<strong>{item.label}</strong>
        </button>)}
      </div>
      {!results.length && <p>No matching channels or servers.</p>}
    </form>
  </Modal>;
}

function ServerMark({ group }) {
  return <span className={`server-mark ${group.color || tone(group.id)}`}>
    <Portrait src={group.avatar}>{initials(group.name)}</Portrait>
  </span>;
}

function ServerDetails({ api, group, kind, close }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api[kind](group.id).then(value => { if (active) setInfo(value); }, problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [api, group.id, kind]);
  const events = kind === 'events';
  return <Modal title={events ? 'Events' : 'Server Boosts'} close={close}>
    <ErrorText>{error}</ErrorText>
    {!info && !error && <p role="status">Loading…</p>}
    {info && (events ? info.length ? info.map(event => <div className="server-detail" key={event.date}>
      <CalendarDays /><div><strong>{event.title}</strong><p>{new Date(event.date).toLocaleString()}</p></div>
    </div>) : <p>No upcoming events in {group.name}.</p> : <div className="server-detail">
      <Gem /><div><strong>Level {info.level}</strong><p>{info.boosts} {info.boosts === 1 ? 'boost' : 'boosts'}</p></div>
    </div>)}
  </Modal>;
}

function TopicEditor({ topic, close, save, remove }) {
  const [name, setName] = useState(topic?.name || '');
  const [closed, setClosed] = useState(Boolean(topic?.closed));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (deleting) return <ConfirmDialog title="Delete channel" text={`Delete #${topic.name} and all of its messages for everyone?`} action="Delete channel" close={() => setDeleting(false)}
    confirm={async () => { await remove(); close(); }} />;
  return <Modal title={topic ? 'Channel settings' : 'Create channel'} close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true); setError('');
      try { await save(name.trim(), closed); close(); }
      catch (problem) { setError(problem.message); setBusy(false); }
    }}>
      <label>Channel name<input autoFocus required maxLength={128} placeholder="new-channel" value={name} onChange={event => setName(event.target.value)} /></label>
      {topic && <label className="checkbox"><input type="checkbox" checked={closed} onChange={event => setClosed(event.target.checked)} /> Close channel to new messages</label>}
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions">
        {topic && topic.id !== 1 && <button type="button" className="text-button red left" onClick={() => setDeleting(true)}>Delete channel</button>}
        <button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || !name.trim()}>{topic ? 'Save changes' : 'Create channel'}</button>
      </div>
    </form>
  </Modal>;
}

function Invite({ api, group, close }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  return <Modal title={`Invite to ${group.name}`} close={close}>
    <p>{url ? 'Share this link with the people you want to invite.' : 'Create a link people can use to join this server.'}</p>
    {url && <input value={url} readOnly aria-label="Invite link" onFocus={event => event.target.select()} />}
    <ErrorText>{error}</ErrorText>
    <div className="dialog-actions"><button className="primary" disabled={busy || copied} onClick={async () => {
      setBusy(true); setError('');
      try {
        if (url) { await navigator.clipboard.writeText(url); setCopied(true); }
        else setUrl((await api.invite(group.id)).url);
      } catch (problem) { setError(problem.message); }
      finally { setBusy(false); }
    }}>{copied ? 'Copied' : url ? 'Copy link' : 'Create invite link'}</button></div>
  </Modal>;
}

function AddServer({ api, close, done }) {
  const [joining, setJoining] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  return <Modal title={joining ? 'Join a server' : 'Create a server'} close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true); setError(''); setStatus('');
      try {
        const result = joining ? await api.joinForum(value.trim()) : await api.createForum(value.trim());
        if (result.pending) setStatus('Join request sent. The server will appear after an admin approves it.');
        else { await done(result.id); close(); }
      } catch (problem) { setError(problem.message); }
      finally { setBusy(false); }
    }}>
      <label>{joining ? 'Invite link or public @username' : 'Server name'}
        <input autoFocus required maxLength={joining ? 260 : 128} value={value} onChange={event => setValue(event.target.value)}
          placeholder={joining ? 'https://t.me/…' : 'My community'} />
      </label>
      <ErrorText>{error}</ErrorText>
      {status && <p role="status">{status}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={() => {
          setJoining(!joining); setValue(''); setError(''); setStatus('');
        }}>{joining ? 'Create a server' : 'Join a server'}</button>
        <button className="primary" disabled={busy || !value.trim() || Boolean(status)}>{joining ? 'Join server' : 'Create server'}</button>
      </div>
    </form>
  </Modal>;
}

function Workspace({ api, user, onProfile, openConnection, signOut, onSessionError }) {
  const { value: preferences, update: setPreferences } = usePreferences();
  const initial = useRef(/^#([a-z0-9-]+)\/(\d+)\/(\d+)$/.exec(location.hash));
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState(initial.current?.[1] || '');
  const [topics, setTopics] = useState([]);
  const [topicId, setTopicId] = useState(Number(initial.current?.[2]) || 0);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState('');
  const [menu, setMenu] = useState(false);
  const [accountMenu, setAccountMenu] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [compact, setCompact] = useState(() => matchMedia(phoneLayout).matches);
  const [mobileNav, setMobileNav] = useState(!initial.current);
  const [messagesHome, setMessagesHome] = useState(false);
  const swipe = useRef(null);
  useEffect(() => {
    const query = matchMedia(phoneLayout);
    const change = () => setCompact(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  const [callsAvailable, setCallsAvailable] = useState(false);
  const [call, setCall] = useState(null);
  const [callVisible, setCallVisible] = useState(false);
  const { joinWithMic, joinDeafened } = preferences;
  const [membersOpen, setMembersOpen] = useState(() => !matchMedia('(max-width: 1050px)').matches);
  const [memberSearch, setMemberSearch] = useState(false);
  const [history, setHistory] = useState({ entries: [], index: -1 });
  const tabs = useRef(new Map());
  const group = groups.find(item => item.id === groupId);
  const regular = isConversation(group);
  const direct = group?.kind === 'direct';
  const forums = groups.filter(item => !isConversation(item));
  const chats = groups.filter(item => item.kind === 'direct' || (preferences.showGroups && item.kind === 'group'))
    .sort((a, b) => (b.lastDate || 0) - (a.lastDate || 0));
  const canInvite = group && !direct && (group.canInvite || group.username);
  const [summary, setSummary] = useState(null);
  const memberCount = group?.memberCount ?? (summary?.id === groupId ? summary.count : null);
  useEffect(() => {
    if (!compact || messagesHome || !groupId || regular) return;
    let active = true;
    api.summary(groupId).then(value => { if (active) setSummary({ id: groupId, count: value.memberCount, online: value.onlineCount }); }, () => {});
    return () => { active = false; };
  }, [api, compact, messagesHome, groupId, regular]);
  const lastChat = useRef('');
  const topic = topics.find(item => item.id === topicId);
  const activeGroupId = useRef(groupId);
  activeGroupId.current = groupId;
  const generation = useRef(0);
  const groupGeneration = useRef(0);
  const refreshingGroups = useRef(false);

  const handleError = useCallback(problem => {
    if (problem.status === 401) onSessionError();
    else setError(problem.message);
  }, [onSessionError]);

  const fetchGroups = useCallback(async (force = false, select, background = false) => {
    if (background && refreshingGroups.current) return;
    const version = ++groupGeneration.current;
    refreshingGroups.current = true;
    if (!background) { setGroupsLoading(true); setError(''); }
    try {
      const next = await api.forums(force);
      if (version !== groupGeneration.current) return;
      setGroups(next);
      setGroupId(existing => {
        if (select && next.some(item => item.id === select)) return select;
        return next.some(item => item.id === existing) ? existing : (next.find(item => !isConversation(item)) || next[0])?.id || '';
      });
    } catch (problem) { if (version === groupGeneration.current && (!background || problem.status === 401)) handleError(problem); }
    finally {
      if (version === groupGeneration.current) { refreshingGroups.current = false; setGroupsLoading(false); }
    }
  }, [api, handleError]);

  useEffect(() => {
    void fetchGroups();
    const timer = setInterval(() => {
      if (!document.hidden) void fetchGroups(false, undefined, true);
    }, 60_000);
    return () => { clearInterval(timer); groupGeneration.current += 1; };
  }, [fetchGroups]);

  useEffect(() => {
    if (!api.callStatus) return;
    let active = true;
    api.callStatus().then(
      result => { if (active) setCallsAvailable(result.available); },
      problem => { if (active && problem.status === 401) onSessionError(); },
    );
    return () => { active = false; };
  }, [api, onSessionError]);

  function openCall() {
    if (!call) setCall({ groupId: group.id, topicId: topic.id, topicName: topic.name, regular, media: preferences, microphone: joinWithMic && !joinDeafened, deafened: joinDeafened });
    setCallVisible(true);
  }

  useEffect(() => {
    const keydown = event => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setDialog('switcher');
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, []);

  const fetchTopics = useCallback(async (selected, options = {}) => {
    if (!selected) return;
    const version = ++generation.current;
    if (options.initial) setTopicsLoading(true);
    try {
      const items = await api.topics(selected);
      if (version !== generation.current) return;
      // General and pinned topics keep their place as new messages arrive.
      items.sort((a, b) => Number(b.id === 1) - Number(a.id === 1) || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || a.id - b.id);
      setTopics(items);
      const wanted = options.select || tabs.current.get(selected) || (initial.current?.[1] === selected ? Number(initial.current[2]) : 0);
      const next = items.find(item => item.id === wanted) || items[0];
      if (next) tabs.current.set(selected, next.id);
      setTopicId(next?.id || 0);
    } catch (problem) {
      if (version === generation.current && !options.background) {
        handleError(problem);
        if (options.strict) throw problem;
      }
    } finally {
      if (version === generation.current) setTopicsLoading(false);
    }
  }, [api, handleError]);

  useEffect(() => {
    setTopics([]);
    setTopicId(0);
    if (!groupId) return;
    void fetchTopics(groupId, { initial: true });
    const interval = setInterval(() => {
      if (!document.hidden) void fetchTopics(groupId, { background: true });
    }, 30_000);
    return () => { clearInterval(interval); generation.current += 1; };
  }, [groupId, fetchTopics]);

  const choose = (selected, chat = isConversation(groups.find(item => item.id === selected))) => {
    if (chat) lastChat.current = selected;
    setMessagesHome(chat);
    setMobileNav(!chat); setMenu(false);
    if (selected === groupId) return;
    setError(''); setGroupsLoading(false); setTopicsLoading(true);
    setTopics([]); setTopicId(0); setGroupId(selected);
  };
  const chooseTopic = (id, message) => {
    setError(''); setTopicId(id); tabs.current.set(group.id, id);
    setMobileNav(false); setMenu(false);
    if (initial.current && Number(initial.current[2]) !== id) initial.current = null;
    if (message) initial.current = [null, group.id, id, message];
  };
  useEffect(() => {
    if (!groupId || !topicId || topicsLoading) return;
    setHistory(previous => {
      const current = previous.entries[previous.index];
      if (current?.group === groupId && current.topic === topicId) return previous;
      const entries = [...previous.entries.slice(0, previous.index + 1), { group: groupId, topic: topicId }].slice(-100);
      return { entries, index: entries.length - 1 };
    });
  }, [groupId, topicId, topicsLoading]);
  function historyIndex(direction) {
    for (let i = history.index + direction; i >= 0 && i < history.entries.length; i += direction) {
      const target = history.entries[i];
      if (target.group === groupId ? topics.some(item => item.id === target.topic) : groups.some(item => item.id === target.group)) return i;
    }
    return -1;
  }
  const previousPage = historyIndex(-1);
  const nextPage = historyIndex(1);
  function visit(i) {
    const target = history.entries[i];
    setHistory({ entries: history.entries, index: i });
    if (target.group === groupId) chooseTopic(target.topic);
    else { tabs.current.set(target.group, target.topic); choose(target.group); setMobileNav(false); }
  }
  function showMembers() {
    setMobileNav(false); setMembersOpen(true); setMemberSearch(true);
  }
  const markRead = id => {
    if (activeGroupId.current !== groupId) return;
    const read = topics.find(item => item.id === id);
    setTopics(previous => previous.map(item => item.id === id && item.unread ? { ...item, unread: 0, mentions: 0 } : item));
    setGroups(previous => previous.map(item => item.id === groupId ? { ...item,
      unread: regular ? 0 : Math.max(0, (item.unread || 0) - (read?.unread || 0)),
      mentions: regular ? 0 : Math.max(0, (item.mentions || 0) - (read?.mentions || 0)) } : item));
  };
  const setTopicMute = (id, mutedUntil) => {
    if (activeGroupId.current !== groupId) return;
    setTopics(previous => previous.map(item => item.id === id ? { ...item, mutedUntil } : item));
    if (regular) setGroups(previous => previous.map(item => item.id === groupId ? { ...item, mutedUntil } : item));
  };

  const showMessages = compact && (messagesHome || regular || (!groupsLoading && !forums.length));
  const notifications = groups.reduce((sum, item) => sum + badgeCount(item), 0);
  const unreadChats = chats.filter(item => item.unread > 0 && !(item.mutedUntil > Date.now()));
  function openResolved(chat) {
    setGroups(previous => [chat, ...previous.filter(item => item.id !== chat.id)]);
    choose(chat.id, true); setDialog('');
  }
  function updatePreview(item) {
    if (!regular || !item) return;
    const content = item.text || (item.attachment?.voice ? 'Voice message' : item.attachment?.name);
    if (content) setGroups(previous => previous.map(entry => entry.id === groupId && item.date >= (entry.lastDate || 0) ?
      { ...entry, preview: (item.own ? 'You' : item.author.name) + ': ' + content, lastDate: item.date } : entry));
  }
  function topicRow(item) {
    const unread = item.mutedUntil > Date.now() ? 0 : item.unread;
    const selected = topicId === item.id;
    return <div className={`topic-row ${selected ? 'selected' : ''} ${unread ? 'unread' : ''}`} key={item.id}><button
      className="topic-button"
      aria-current={topicId === item.id ? 'page' : undefined} onClick={() => chooseTopic(item.id)}>
      <span className="topic-glyph"><Hash size={19} />{item.closed && <LockKeyhole size={9} />}</span><span>{item.icon && !item.name.startsWith(item.icon) && item.icon + ' '}{item.name}</span>
    </button>{compact && <UnreadBadge count={badgeCount(item)} />}{selected && <div className="topic-actions">
      {(group.canInvite || group.username) && <IconButton label="Invite to channel" onClick={() => setDialog('invite')}><UserPlus size={15} /></IconButton>}
      {group.canManage && <IconButton label="Edit channel" onClick={() => setDialog('manage')}><Settings size={15} /></IconButton>}
    </div>}</div>;
  }
  function openMessages() {
    if (compact) { setMessagesHome(true); setMobileNav(true); setMenu(false); return; }
    const target = chats.find(item => item.id === lastChat.current) || chats[0];
    if (target) choose(target.id);
  }
  return <>
    <div className={'surface' + (compact && mobileNav ? ' browsing' : '')} onTouchStart={event => {
      const touch = event.touches[0];
      swipe.current = compact && !mobileNav && event.touches.length === 1 && touch.clientX < 35 ? [touch.clientX, touch.clientY] : null;
    }} onTouchEnd={event => {
      const start = swipe.current;
      const touch = event.changedTouches[0];
      swipe.current = null;
      if (start && touch.clientX - start[0] > 65 && Math.abs(touch.clientY - start[1]) < 35) { setMembersOpen(false); setMobileNav(true); }
    }} onTouchCancel={() => { swipe.current = null; }}>
      <header className="topbar">
        <div className="window-history">
          <IconButton label="Go back" disabled={previousPage < 0 || topicsLoading} onClick={() => visit(previousPage)}><ArrowLeft /></IconButton>
          <IconButton label="Go forward" disabled={nextPage < 0 || topicsLoading} onClick={() => visit(nextPage)}><ArrowRight /></IconButton>
        </div>
        <button className="top-context" aria-label="Quick Switcher" aria-keyshortcuts="Control+K Meta+K" onClick={() => setDialog('switcher')}>
          {group && <ServerMark group={group} />}<span>{group?.name || 'Servers'}</span>
        </button>
        <div className="top-actions">
          {call && <IconButton label="Open active call" className="active" onClick={() => setCallVisible(true)}><Phone size={17} /></IconButton>}
          <IconButton label="Inbox" onClick={() => setDialog('inbox')}><Inbox size={17} /></IconButton>
          <IconButton className="help-button" label="Help" onClick={() => setDialog('help')}><CircleHelp size={17} /></IconButton>
        </div>
      </header>
      <div className="workspace">
        <div className={`navigation ${mobileNav ? 'mobile-visible' : ''}`}>
          <nav className="server-rail" aria-label="Servers">
            <div className="server-list">
              {(compact || chats.length > 0) && <>
                <button className={`server-button group-home ${showMessages || regular ? 'selected' : ''}`} aria-label="Messages" title="Messages" aria-pressed={Boolean(showMessages || regular)} onClick={openMessages}>
                  <span className="server-mark"><MessageCircle size={23} /></span></button><div className="rail-divider" />
              </>}
              {forums.map(item => <button key={item.id} className={`server-button ${groupId === item.id && !showMessages ? 'selected' : ''} ${item.unread && !(item.mutedUntil > Date.now()) ? 'unread' : ''}`} aria-label={item.name}
                title={item.name} aria-pressed={groupId === item.id && !showMessages} onClick={() => choose(item.id)}><ServerMark group={item} /><UnreadBadge count={badgeCount(item)} /></button>)}
              {groups.length > 0 && <div className="rail-divider" />}
              <IconButton className="rail-add" label="Add a server" onClick={() => setDialog('add-server')}><Plus size={22} /></IconButton>
              <IconButton className="rail-add" label="Refresh servers" onClick={() => fetchGroups(true)}><RefreshCw size={17} /></IconButton>
            </div>
          </nav>
          <aside className="topic-sidebar" aria-label="Channels">
            <div className="server-header">
              {showMessages ? <strong className="server-heading">Messages</strong> : <button className="server-heading" onClick={() => setMenu(!menu)} aria-expanded={menu} disabled={!group}>
                <House size={17} /><span>{group?.name || 'Servers'}</span>{compact ? <ChevronRight size={14} /> : <ChevronDown size={15} />}</button>}
              {!compact && !showMessages && canInvite && <IconButton label="Invite people" onClick={() => setDialog('invite')}><UserPlus size={19} /></IconButton>}
              {menu && group && <><div className="menu-dismiss" onClick={() => setMenu(false)} /><div className="popup server-menu">
                {canInvite && <button onClick={() => { setMenu(false); setDialog('invite'); }}><UserPlus size={16} /> Invite people</button>}
                {compact && !regular && <button onClick={() => { setMenu(false); showMembers(); }}><UsersRound size={16} /> Members</button>}
                {compact && !regular && <button onClick={() => { setMenu(false); setDialog('boosts'); }}><Gem size={16} /> Server Boosts</button>}
                {group.canManage && <button onClick={() => { setMenu(false); setDialog('create'); }}><Plus size={16} /> Create channel</button>}
                {group.canModerate && <button onClick={() => { setMenu(false); setDialog('bans'); }}><Shield size={16} /> Server Bans</button>}
                {group.canViewAudit && <button onClick={() => { setMenu(false); setDialog('audit'); }}><ClipboardList size={16} /> Audit Log</button>}
                <button onClick={() => { setMenu(false); void fetchTopics(group.id, { initial: true }); }}><RefreshCw size={16} /> {regular ? 'Refresh group' : 'Refresh channels'}</button>
                {group.canLeave && <button className="red" onClick={() => { setMenu(false); setDialog('leave'); }}><LogOut size={16} /> {regular ? 'Leave group' : 'Leave server'}</button>}
              </div></>}
            </div>
            {compact && (showMessages ? <div className="mobile-toolbar dm-toolbar">
              <IconButton label="Search conversations" onClick={() => setDialog('find-chat')}><Search /></IconButton>
              <button className="mail-action" aria-label="Unread conversations" onClick={() => setDialog('unread-chats')}><Mail size={18} />{unreadChats.length > 0 && <span>{unreadChats.length > 99 ? '99+' : unreadChats.length}</span>}</button>
              <button className="toolbar-wide" onClick={() => setDialog('friends')}><UserPlus size={18} />Add Friends</button>
              <IconButton className="new-dm" label="New message" onClick={() => setDialog('new-chat')}><Plus /></IconButton>
            </div> : group && <><div className="mobile-group-info">
              {memberCount != null && <><span>{memberCount.toLocaleString()} {memberCount === 1 ? 'Member' : 'Members'}</span><i aria-hidden="true">•</i></>}Community</div>
              <div className="mobile-toolbar server-toolbar"><button className="toolbar-wide" onClick={() => setDialog('switcher')}><Search size={19} />Search</button>
                {canInvite ? <IconButton label="Invite people" onClick={() => setDialog('invite')}><UserPlus /></IconButton> :
                  <IconButton label="Members" onClick={showMembers}><UsersRound /></IconButton>}
                <IconButton label="Events" onClick={() => setDialog('events')}><CalendarDays /></IconButton></div></>)}

            <div className="topic-list">
              {group && !regular && !showMessages && <>
                {!compact && <div className="server-shortcuts">
                  <button onClick={() => setDialog('events')}><CalendarDays />Events</button>
                  <button onClick={showMembers}><UsersRound />Members</button>
                  <button onClick={() => setDialog('boosts')}><Gem />Server Boosts</button>
                </div>}
                {compact && topics.filter(item => item.pinned).map(topicRow)}
                <div className="category">
                  <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>Text Channels<ChevronDown size={13} className={expanded ? '' : 'rotated'} /></button>
                  {!compact && group.canManage && <IconButton label="Create channel" onClick={() => setDialog('create')}><Plus size={15} /></IconButton>}
                </div>
                {topicsLoading && !topics.length && <p>Loading channels…</p>}
                {expanded && topics.filter(item => !compact || !item.pinned).map(topicRow)}
                {!topicsLoading && !topics.length && !error && <p>No visible channels.</p>}
              </>}
              {showMessages && <ConversationList chats={chats} selected={regular ? groupId : ''} choose={choose} />}
              {!compact && chats.length > 0 && <section className="group-list" aria-label="Conversations">
                <h2>Messages</h2>{chats.map(item => <button key={item.id} aria-label={item.name} aria-current={groupId === item.id ? 'page' : undefined}
                  onClick={() => choose(item.id)}><ServerMark group={item} /><span className="group-name">{item.name}</span>
                  <UnreadBadge count={item.mutedUntil > Date.now() ? 0 : item.unread} />
                </button>)}
              </section>}
              {compact && showMessages && !chats.length && <p>{groupsLoading ? 'Loading messages…' : 'No conversations yet.'}</p>}
              {compact && !group && !showMessages && <p>{groupsLoading ? 'Loading servers…' : 'Join a Telegram group to get started.'}</p>}
              {compact && <ErrorText>{error}</ErrorText>}
            </div>
            <div className="account">
              {accountMenu && <><div className="menu-dismiss" onClick={() => setAccountMenu(false)} /><div className="popup account-menu">
                <button onClick={() => { setAccountMenu(false); setDialog('settings'); }}><Settings size={16} /> User settings</button>
                <button onClick={() => { setAccountMenu(false); setDialog('logout'); }}>
                  <LogOut size={16} />Sign out
                </button>
              </div></>}
              <button className="account-identity" onClick={() => setAccountMenu(!accountMenu)} aria-expanded={accountMenu} aria-label="Account menu">
                <Avatar small user={user} presence /><span><strong>{user.name}</strong><small>{user.username ? '@' + user.username : 'Signed in'}</small></span>
              </button>
              <span id="voice-controls">{!call && <>
                <IconButton label={joinWithMic ? 'Mute microphone on join' : 'Enable microphone on join'} className={joinWithMic && !joinDeafened ? '' : 'voice-off'} disabled={joinDeafened}
                  aria-pressed={!joinWithMic || joinDeafened} onClick={() => setPreferences({ joinWithMic: !joinWithMic })}>{joinWithMic && !joinDeafened ? <Mic /> : <MicOff />}</IconButton>
                <IconButton label={joinDeafened ? 'Undeafen on join' : 'Deafen on join'} className={joinDeafened ? 'voice-off' : ''}
                  aria-pressed={joinDeafened} onClick={() => setPreferences({ joinDeafened: !joinDeafened })}>{joinDeafened ? <HeadphoneOff /> : <Headphones />}</IconButton>
              </>}</span>
              <IconButton label="Account settings" onClick={() => setDialog('settings')}><Settings size={19} /></IconButton>
            </div>
          </aside>
          <YouBar user={user} unread={notifications} profile={() => setDialog('profile')} settings={() => setDialog('settings')} notifications={() => setDialog('inbox')}
            activeCall={call && (() => setCallVisible(true))} switchView={() => {
              if (showMessages && forums.length) choose((regular ? forums[0] : group).id);
              else openMessages();
            }} />
        </div>
        {group && topic ? <>
          <Channel key={`${group.id}/${topic.id}`} api={api} compact={compact} visible={!compact || !mobileNav} group={group} topic={topic} mobileNav={() => setMobileNav(true)}
            onlineCount={summary?.id === groupId ? summary.online : null} createThread={group.canManage && !regular ? () => setDialog('create') : undefined}
            membersOpen={!direct && membersOpen} unread={notifications} onLatest={updatePreview} toggleMembers={() => { setMemberSearch(false); setMembersOpen(!membersOpen); }} manage={() => setDialog('manage')}
            memberPanel={!direct && <>
              {membersOpen && <button className="members-backdrop" onClick={() => setMembersOpen(false)} aria-label="Close member list" />}
              <Members key={group.id} api={api} group={group} selfId={user.id} visible={membersOpen} searchOpen={memberSearch} close={() => setMembersOpen(false)} />
            </>}
            openCall={callsAvailable && !(direct && (group.bot || group.id === 'user-' + user.id)) ? openCall : undefined} activeCall={Boolean(call)}
            onSessionError={onSessionError} onRead={markRead} onMuteChange={setTopicMute} topics={topics} selectTopic={chooseTopic}
            initialMessage={initial.current?.[1] === group.id && Number(initial.current?.[2]) === topic.id ? Number(initial.current[3]) : null} />
        </> : <main className="channel blank-channel">
          <header className="channel-header"><IconButton className="navigation-toggle" label="Open channels" onClick={() => setMobileNav(true)}><Menu size={21} /></IconButton><strong>{group?.name || 'Servers'}</strong></header>
          <div className="empty-state">
            <Hash size={28} />
            <h1>{groupsLoading || topicsLoading ? 'Loading…' : group ? 'Select a channel' : 'No servers yet'}</h1>
            {!groupsLoading && !group && !error && <p>Join a Telegram group, then refresh your servers.</p>}
            <ErrorText>{error}</ErrorText>
            {!groupsLoading && !group && <button className="secondary" onClick={() => fetchGroups(true)}><RefreshCw size={16} /> Refresh servers</button>}
          </div>
        </main>}
      </div>
    </div>

    {call && <Suspense fallback={callVisible && <Modal title="Starting call" close={() => setCall(null)}><p role="status">Loading voice and video…</p></Modal>}>
      <VoiceCall api={api} call={call} visible={callVisible} hide={() => setCallVisible(false)}
        leave={() => { setCall(null); setCallVisible(false); }} onSessionError={onSessionError} />
    </Suspense>}

    {dialog === 'switcher' && <Switcher groups={groups} topics={regular ? [] : topics} chooseTopic={chooseTopic}
      chooseServer={id => { choose(id); setMobileNav(false); }} close={() => setDialog('')} />}
    {dialog === 'profile' && <Modal title="Your profile" close={() => setDialog('')}
      action={<IconButton className="profile-settings" label="Account settings" onClick={() => setDialog('settings')}><Settings size={21} /></IconButton>}>
      <div className="profile-card"><div className="profile-cover" /><Avatar user={user} presence /><h3>{user.name}</h3>
        {user.username && <p>@{user.username}</p>}

      </div>
    </Modal>}
    {['find-chat', 'new-chat', 'friends'].includes(dialog) && <DirectDialog mode={dialog} api={api} chats={chats} close={() => setDialog('')}
      opened={openResolved} choose={id => { choose(id); setDialog(''); }} />}
    {dialog === 'unread-chats' && <Modal title="Unread conversations" close={() => setDialog('')}>
      {unreadChats.length ? <ConversationList chats={unreadChats} choose={id => { choose(id); setDialog(''); }} /> : <p>You’re all caught up.</p>}
    </Modal>}
    {dialog === 'inbox' && <Modal title={compact ? 'Notifications' : 'Inbox'} close={() => setDialog('')}>
      <div className="search-results">
        {topics.filter(item => !regular && item.unread && !(item.mutedUntil > Date.now())).map(item => <button key={item.id} onClick={() => { chooseTopic(item.id); setDialog(''); }}>
          <Hash size={18} /><strong>{item.name}</strong><small>{item.unread} unread</small></button>)}
        {groups.filter(item => (isConversation(item) || item.id !== groupId) && item.unread && !(item.mutedUntil > Date.now())).map(item => <button key={item.id} onClick={() => { choose(item.id); setDialog(''); }}>
          <ServerMark group={item} /><strong>{item.name}</strong><small>{item.unread} unread</small></button>)}
      </div>
      {!groups.some(item => item.unread && !(item.mutedUntil > Date.now())) && !topics.some(item => item.unread && !(item.mutedUntil > Date.now())) && <p>You’re all caught up.</p>}
    </Modal>}
    {group && ['events', 'boosts'].includes(dialog) && <ServerDetails key={dialog} api={api} group={group} kind={dialog} close={() => setDialog('')} />}
    {dialog === 'help' && <Modal title="Help" close={() => setDialog('')}>
      <p>Choose a server, then open a text channel to read and send messages. Use the channel header to search, see pins, or show members.</p>
      <p>Press Ctrl+K or Command+K to switch servers or find a channel in the current server.</p>
      <p>Telegram groups with topics appear as servers. Open Messages in the sidebar for direct messages and group chats.</p>
    </Modal>}
    {dialog === 'settings' && <UserSettings api={api} user={user} close={() => setDialog('')}
      onAuth={() => setDialog('logout')} onProfile={onProfile} onSessionError={onSessionError}
      openConnection={openConnection && (() => { setDialog(''); openConnection(); })} />}
    {dialog === 'logout' && <ConfirmDialog title="Sign out" text="Sign out of this Anycord session?" action="Sign out" close={() => setDialog('')} confirm={signOut} />}
    {dialog === 'add-server' && <AddServer api={api} close={() => setDialog('')} done={async id => {
      await fetchGroups(true, id);
      setMobileNav(false);
    }} />}
    {dialog === 'bans' && group && <BannedMembers api={api} group={group} close={() => setDialog('')} />}
    {dialog === 'audit' && group && <AuditLog api={api} group={group} close={() => setDialog('')} />}
    {dialog === 'leave' && group && <ConfirmDialog title={regular ? 'Leave group' : 'Leave server'} text={`Leave ${group.name}?`} action={regular ? 'Leave group' : 'Leave server'}
      close={() => setDialog('')} confirm={async () => {
        await api.leaveForum(group.id);
        if (call?.groupId === group.id) { setCall(null); setCallVisible(false); }
        tabs.current.delete(group.id);
        await fetchGroups(true);
        setMobileNav(false);
      }} />}
    {dialog === 'invite' && group && <Invite api={api} group={group} close={() => setDialog('')} />}
    {group && (dialog === 'create' || (dialog === 'manage' && topic)) && <TopicEditor
      topic={dialog === 'manage' ? topic : null} close={() => setDialog('')}
      save={async (name, closed) => {
        if (dialog === 'create') {
          const { id } = await api.createTopic(group.id, name);
          await fetchTopics(group.id, { select: id, strict: true });
        } else {
          const patch = {};
          if (name !== topic.name) patch.name = name;
          if (closed !== Boolean(topic.closed)) patch.closed = closed;
          if (Object.keys(patch).length) await api.updateTopic(group.id, topic.id, patch);
          await fetchTopics(group.id, { select: topic.id, strict: true });
        }
        setMobileNav(false);
      }}
      remove={async () => {
        await api.deleteTopic(group.id, topic.id);
        tabs.current.delete(group.id);
        await fetchTopics(group.id, { strict: true });
      }} />}
  </>;
}

const onDevice = import.meta.env.MODE === 'mobile';

export function App() {
  const [status, setStatus] = useState(null);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expired, setExpired] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connection, setConnection] = useState(null);
  const openConnection = onDevice ? () => setSettingsOpen(true) : undefined;

  useEffect(() => {
    let active = true;
    if (onDevice) request('/mobile/connection').then(value => { if (active) setConnection(value); }).catch(() => {});
    request('/auth/status').then(result => {
      if (active) { setStatus(result); setOffline(false); }
    }).catch(() => {
      if (active) { setOffline(true); setStatus({ stage: 'signed-out' }); }
    });
    return () => { active = false; };
  }, [attempt]);

  const onSignedIn = useCallback(user => {
    setExpired(false);
    setStatus(current => ({ ...current, stage: 'signed-in', user }));
  }, []);
  const onSessionError = useCallback(() => {
    setExpired(true);
    setStatus(current => ({ configured: current?.configured, stage: 'signed-out' }));
  }, []);
  async function signOut() {
    await request('/auth', 'DELETE');
    setStatus(current => ({ configured: current.configured, stage: 'signed-out' }));
  }
  const user = status?.stage === 'signed-in' ? status.user : null;
  return <>
    {user ? <Workspace key={user.id} api={live} user={user}
      onProfile={profile => setStatus(current => current.user?.id === profile.id ? { ...current, user: profile } : current)}
      openConnection={openConnection} signOut={signOut} onSessionError={onSessionError} /> :
      <SignIn key={attempt} status={status} offline={offline} expired={expired} onSignedIn={onSignedIn}
        openConnection={openConnection} connection={connection?.url || connectionLabels[connection?.mode]}
        retry={() => { setStatus(null); setOffline(false); setAttempt(value => value + 1); }} />}
    {settingsOpen && <ConnectionSettings close={() => setSettingsOpen(false)} />}
  </>;
}
