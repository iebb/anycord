import { ConnectionSettings, connectionLabels } from './ConnectionSettings.jsx';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Aperture, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, CircleHelp, ClipboardList, Compass, Gem, Hash, HeadphoneOff, Headphones, House, Inbox, LockKeyhole, LogIn, LogOut, Menu, Mic, MicOff, Mountain, Phone, Plus, RefreshCw, Settings, Shield, UserPlus, UsersRound } from 'lucide-react';
import { live, request } from './api.js';
import { demo as sample, demoUser } from './demo.js';
import { Channel } from './Channel.jsx';
import { UserSettings } from './UserSettings.jsx';
import { usePreferences } from './Preferences.jsx';
import { AuditLog, BannedMembers, Members } from './Members.jsx';
import { AuthDialog, Avatar, ConfirmDialog, ErrorText, IconButton, initials, Modal, Portrait, tone } from './ui.jsx';

const marks = { fieldwork: Compass, afterhours: Aperture, offgrid: Mountain };
const VoiceCall = lazy(() => import('./VoiceCall.jsx'));

function Switcher({ groups, topics, chooseServer, chooseTopic, close }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const name = query.trim().replace(/^#/, '').toLowerCase();
  const channels = topics.filter(item => item.name.toLowerCase().includes(name))
    .map(item => ({ id: 'channel-' + item.id, label: item.name, channel: true, select: () => chooseTopic(item.id) }));
  const servers = query.startsWith('#') ? [] : groups.filter(item => item.name.toLowerCase().includes(name))
    .map(item => ({ id: 'server-' + item.id, label: item.name, groupChat: item.kind === 'group', select: () => chooseServer(item.id) }));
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
  const Mark = marks[group.id];
  return <span className={`server-mark ${group.color || tone(group.id)}`}>
    <Portrait src={group.avatar}>{Mark ? <Mark size={22} /> : initials(group.name)}</Portrait>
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

function AddServer({ api, isDemo, close, done }) {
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
        {!isDemo && <button type="button" className="secondary" onClick={() => {
          setJoining(!joining); setValue(''); setError(''); setStatus('');
        }}>{joining ? 'Create a server' : 'Join a server'}</button>}
        <button className="primary" disabled={busy || !value.trim() || Boolean(status)}>{joining ? 'Join server' : 'Create server'}</button>
      </div>
    </form>
  </Modal>;
}

function Workspace({ api, user, isDemo, onProfile, openAuth, openConnection, signOut, onSessionError }) {
  const { value: preferences, update: setPreferences } = usePreferences();
  const initial = useRef(isDemo ? /^#([a-z0-9-]+)\/(\d+)\/(\d+)$/.exec(location.hash) : null);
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
  const [mobileNav, setMobileNav] = useState(false);
  const [callsAvailable, setCallsAvailable] = useState(false);
  const [call, setCall] = useState(null);
  const [callVisible, setCallVisible] = useState(false);
  const { joinWithMic, joinDeafened } = preferences;
  const [membersOpen, setMembersOpen] = useState(() => !matchMedia('(max-width: 1050px)').matches);
  const [memberSearch, setMemberSearch] = useState(false);
  const [history, setHistory] = useState({ entries: [], index: -1 });
  const tabs = useRef(new Map());
  const group = groups.find(item => item.id === groupId);
  const regular = group?.kind === 'group';
  const forums = groups.filter(item => item.kind !== 'group');
  const chats = groups.filter(item => item.kind === 'group');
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
        return next.some(item => item.id === existing) ? existing : (next.find(item => item.kind !== 'group') || next[0])?.id || '';
      });
    } catch (problem) { if (version === groupGeneration.current && (!background || problem.status === 401)) handleError(problem); }
    finally {
      if (version === groupGeneration.current) { refreshingGroups.current = false; setGroupsLoading(false); }
    }
  }, [api, handleError]);

  useEffect(() => {
    void fetchGroups();
    const timer = isDemo ? null : setInterval(() => {
      if (!document.hidden) void fetchGroups(false, undefined, true);
    }, 60_000);
    return () => { clearInterval(timer); groupGeneration.current += 1; };
  }, [fetchGroups, isDemo]);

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
    const interval = isDemo ? null : setInterval(() => {
      if (!document.hidden) void fetchTopics(groupId, { background: true });
    }, 30_000);
    return () => { clearInterval(interval); generation.current += 1; };
  }, [groupId, isDemo, fetchTopics]);

  const choose = selected => {
    const chat = groups.some(item => item.id === selected && item.kind === 'group');
    if (chat) lastChat.current = selected;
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
    setTopics(previous => previous.map(item => item.id === id && item.unread ? { ...item, unread: 0 } : item));
    if (regular) setGroups(previous => previous.map(item => item.id === groupId ? { ...item, unread: 0 } : item));
  };
  const setTopicMute = (id, mutedUntil) => {
    if (activeGroupId.current !== groupId) return;
    setTopics(previous => previous.map(item => item.id === id ? { ...item, mutedUntil } : item));
    if (regular) setGroups(previous => previous.map(item => item.id === groupId ? { ...item, mutedUntil } : item));
  };

  return <>
    <div className="surface">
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
          {isDemo && <button className="mobile-sign-in" onClick={openAuth}>Sign in</button>}
        </div>
      </header>
      <div className="workspace">
        {mobileNav && <button className="mobile-backdrop" onClick={() => setMobileNav(false)} aria-label="Close channels" />}
        <div className={`navigation ${mobileNav ? 'mobile-visible' : ''}`}>
          <nav className="server-rail" aria-label="Servers">
            <div className="server-list">
              {preferences.showGroups && chats.length > 0 && <>
                <button className={`server-button group-home ${regular ? 'selected' : ''}`} aria-label="Group chats" title="Group chats" aria-pressed={regular}
                  onClick={() => { const target = chats.find(item => item.id === lastChat.current) || chats[0]; choose(target.id); setMobileNav(true); }}>
                  <span className="server-mark"><UsersRound size={22} /></span></button><div className="rail-divider" />
              </>}
              {forums.map(item => <button key={item.id} className={`server-button ${groupId === item.id ? 'selected' : ''}`} aria-label={item.name}
                title={item.name} aria-pressed={groupId === item.id} onClick={() => choose(item.id)}><ServerMark group={item} /></button>)}
              {groups.length > 0 && <div className="rail-divider" />}
              <IconButton className="rail-add" label="Add a server" onClick={() => setDialog('add-server')}><Plus size={22} /></IconButton>
              {!isDemo && <IconButton className="rail-add" label="Refresh servers" onClick={() => fetchGroups(true)}><RefreshCw size={17} /></IconButton>}
            </div>
          </nav>
          <aside className="topic-sidebar" aria-label="Channels">
            <div className="server-header">
              <button className="server-heading" onClick={() => setMenu(!menu)} aria-expanded={menu} disabled={!group}><House size={17} /><span>{group?.name || 'Servers'}</span><ChevronDown size={15} /></button>
              {group && (isDemo || group.canInvite || group.username) && <IconButton label="Invite people" onClick={() => setDialog('invite')}><UserPlus size={19} /></IconButton>}
              {menu && group && <><div className="menu-dismiss" onClick={() => setMenu(false)} /><div className="popup server-menu">
                {(isDemo || group.canInvite || group.username) && <button onClick={() => { setMenu(false); setDialog('invite'); }}><UserPlus size={16} /> Invite people</button>}
                {group.canManage && <button onClick={() => { setMenu(false); setDialog('create'); }}><Plus size={16} /> Create channel</button>}
                {group.canModerate && <button onClick={() => { setMenu(false); setDialog('bans'); }}><Shield size={16} /> Server Bans</button>}
                {group.canViewAudit && <button onClick={() => { setMenu(false); setDialog('audit'); }}><ClipboardList size={16} /> Audit Log</button>}
                <button onClick={() => { setMenu(false); void fetchTopics(group.id, { initial: true }); }}><RefreshCw size={16} /> {regular ? 'Refresh group' : 'Refresh channels'}</button>
                {group.canLeave && <button className="red" onClick={() => { setMenu(false); setDialog('leave'); }}><LogOut size={16} /> {regular ? 'Leave group' : 'Leave server'}</button>}
              </div></>}
            </div>
            <div className="topic-list">
              {group && !regular && <>
                <div className="server-shortcuts">
                  <button onClick={() => setDialog('events')}><CalendarDays />Events</button>
                  <button onClick={showMembers}><UsersRound />Members</button>
                  <button onClick={() => setDialog('boosts')}><Gem />Server Boosts</button>
                </div>
                <div className="category">
                  <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>Text Channels<ChevronDown size={13} className={expanded ? '' : 'rotated'} /></button>
                  {group.canManage && <IconButton label="Create channel" onClick={() => setDialog('create')}><Plus size={15} /></IconButton>}
                </div>
                {topicsLoading && !topics.length && <p>Loading channels…</p>}
                {expanded && topics.map(item => {
                  const unread = item.mutedUntil > Date.now() ? 0 : item.unread;
                  const selected = topicId === item.id;
                  return <div className={`topic-row ${selected ? 'selected' : ''} ${unread ? 'unread' : ''}`} key={item.id}><button
                    className="topic-button"
                    aria-current={topicId === item.id ? 'page' : undefined} onClick={() => chooseTopic(item.id)}>
                    {item.closed ? <LockKeyhole size={18} /> : <Hash size={20} />}<span>{item.name}</span>
                  </button>{selected && <div className="topic-actions">
                    {(isDemo || group.canInvite || group.username) && <IconButton label="Invite to channel" onClick={() => setDialog('invite')}><UserPlus size={15} /></IconButton>}
                    {group.canManage && <IconButton label="Edit channel" onClick={() => setDialog('manage')}><Settings size={15} /></IconButton>}
                  </div>}</div>;
                })}
                {!topicsLoading && !topics.length && !error && <p>No visible channels.</p>}
              </>}
              {preferences.showGroups && chats.length > 0 && <section className="group-list" aria-label="Group chats">
                <h2>Group chats</h2>{chats.map(item => <button key={item.id} aria-current={groupId === item.id ? 'page' : undefined}
                  onClick={() => choose(item.id)}><ServerMark group={item} /><span className="group-name">{item.name}</span>
                  {item.unread > 0 && !(item.mutedUntil > Date.now()) && <small aria-label={item.unread + ' unread'}>{Math.min(item.unread, 99)}{item.unread > 99 ? '+' : ''}</small>}
                </button>)}
              </section>}
            </div>
            <div className="account">
              {accountMenu && <><div className="menu-dismiss" onClick={() => setAccountMenu(false)} /><div className="popup account-menu">
                <button onClick={() => { setAccountMenu(false); setDialog('settings'); }}><Settings size={16} /> User settings</button>
                <button onClick={() => { setAccountMenu(false); isDemo ? openAuth() : setDialog('logout'); }}>
                  {isDemo ? <LogIn size={16} /> : <LogOut size={16} />}{isDemo ? 'Sign in with Telegram' : 'Sign out'}
                </button>
              </div></>}
              <button className="account-identity" onClick={() => setAccountMenu(!accountMenu)} aria-expanded={accountMenu} aria-label="Account menu">
                <Avatar small user={user} presence /><span><strong>{user.name}</strong><small>{isDemo ? 'Demo account' : user.username ? '@' + user.username : 'Signed in'}</small></span>
              </button>
              {isDemo && <button className="account-sign-in" onClick={openAuth}>Sign in</button>}
              <span id="voice-controls">{!call && <>
                <IconButton label={joinWithMic ? 'Mute microphone on join' : 'Enable microphone on join'} className={joinWithMic && !joinDeafened ? '' : 'voice-off'} disabled={joinDeafened}
                  aria-pressed={!joinWithMic || joinDeafened} onClick={() => setPreferences({ joinWithMic: !joinWithMic })}>{joinWithMic && !joinDeafened ? <Mic /> : <MicOff />}</IconButton>
                <IconButton label={joinDeafened ? 'Undeafen on join' : 'Deafen on join'} className={joinDeafened ? 'voice-off' : ''}
                  aria-pressed={joinDeafened} onClick={() => setPreferences({ joinDeafened: !joinDeafened })}>{joinDeafened ? <HeadphoneOff /> : <Headphones />}</IconButton>
              </>}</span>
              <IconButton label="Account settings" onClick={() => setDialog('settings')}><Settings size={19} /></IconButton>
            </div>
          </aside>
        </div>
        {group && topic ? <>
          <Channel key={`${group.id}/${topic.id}`} api={api} demo={isDemo} group={group} topic={topic} mobileNav={() => setMobileNav(true)}
            membersOpen={membersOpen} toggleMembers={() => { setMemberSearch(false); setMembersOpen(!membersOpen); }} manage={() => setDialog('manage')}
            memberPanel={<>
              {membersOpen && <button className="members-backdrop" onClick={() => setMembersOpen(false)} aria-label="Close member list" />}
              <Members key={group.id} api={api} group={group} selfId={user.id} visible={membersOpen} searchOpen={memberSearch} close={() => setMembersOpen(false)} />
            </>}
            openCall={callsAvailable ? openCall : undefined} activeCall={Boolean(call)}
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
    {dialog === 'inbox' && <Modal title="Inbox" close={() => setDialog('')}>
      <h3>{group?.name || 'Unread channels'}</h3>
      {topics.some(item => item.unread && !(item.mutedUntil > Date.now())) ? <div className="search-results">
        {topics.filter(item => item.unread && !(item.mutedUntil > Date.now())).map(item => <button key={item.id} onClick={() => { chooseTopic(item.id); setDialog(''); }}>
          {regular ? <UsersRound size={18} /> : <Hash size={18} />}<strong>{item.name}</strong><small>{item.unread} unread</small></button>)}
      </div> : <p>You’re all caught up.</p>}
    </Modal>}
    {group && ['events', 'boosts'].includes(dialog) && <ServerDetails key={dialog} api={api} group={group} kind={dialog} close={() => setDialog('')} />}
    {dialog === 'help' && <Modal title="Help" close={() => setDialog('')}>
      <p>Choose a server, then open a text channel to read and send messages. Use the channel header to search, see pins, or show members.</p>
      <p>Press Ctrl+K or Command+K to switch servers or find a channel in the current server.</p>
      <p>Telegram groups with topics appear as servers. Select Group chats in the sidebar to open a group without topics.</p>
    </Modal>}
    {dialog === 'settings' && <UserSettings api={api} user={user} demo={isDemo} close={() => setDialog('')}
      onAuth={() => { setDialog(isDemo ? '' : 'logout'); if (isDemo) openAuth(); }} onProfile={onProfile} onSessionError={onSessionError}
      openConnection={openConnection && (() => { setDialog(''); openConnection(); })} />}
    {dialog === 'logout' && <ConfirmDialog title="Sign out" text="Sign out of this Anycord session?" action="Sign out" close={() => setDialog('')} confirm={signOut} />}
    {dialog === 'add-server' && <AddServer api={api} isDemo={isDemo} close={() => setDialog('')} done={async id => {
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
  const [user, setUser] = useState(null);
  const [sampleUser, setSampleUser] = useState(demoUser);
  const [auth, setAuth] = useState(false);
  const [ready, setReady] = useState(false);
  const [authAvailable, setAuthAvailable] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [expired, setExpired] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connection, setConnection] = useState(null);

  useEffect(() => {
    let active = true;
    if (onDevice) {
      request('/mobile/connection').then(value => { if (active) setConnection(value); }).catch(() => {});
    }
    request('/auth/status').then(result => {
      if (!active) return;
      setAuthAvailable(true);
      setConfigured(result.configured);
      if (result.stage === 'signed-in') setUser(result.user);
      else if (onDevice) setAuth(true);
    }).catch(() => { if (active && onDevice) setAuth(true); }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  const onSignedIn = useCallback(profile => { setUser(profile); setAuth(false); setExpired(false); }, []);
  const onSessionError = useCallback(() => { setUser(null); setExpired(true); }, []);
  async function signOut() { await request('/auth', 'DELETE'); setUser(null); }
  const openConnection = onDevice ? () => { setAuth(false); setSettingsOpen(true); } : undefined;
  return <>
    {ready ? <Workspace key={user?.id || 'demo'} api={user ? live : sample} isDemo={!user} user={user || sampleUser}
      onProfile={user ? profile => setUser(current => current?.id === profile.id ? profile : current) : setSampleUser}
      openAuth={() => setAuth(true)} openConnection={openConnection} signOut={signOut} onSessionError={onSessionError} /> :
      <main className="boot"><img src="/icon-192.png" alt="" /><p>Opening Anycord…</p>
        {openConnection && <button className="secondary" onClick={openConnection}>Connection settings</button>}
      </main>}
    {settingsOpen && <ConnectionSettings close={() => { setSettingsOpen(false); if (!user) setAuth(true); }} />}
    {auth && !settingsOpen && <AuthDialog openConnection={openConnection} connection={connection?.url || connectionLabels[connection?.mode]} available={authAvailable} configured={configured} close={() => setAuth(false)} onSignedIn={onSignedIn} />}
    {expired && <Modal title="Session expired" close={() => setExpired(false)}>
      <p>Sign in to reopen your Telegram servers.</p><div className="dialog-actions"><button className="primary" onClick={() => {
        setExpired(false); setAuth(true);
      }}><ArrowUpRight size={16} /> Sign in</button></div>
    </Modal>}
  </>;
}
