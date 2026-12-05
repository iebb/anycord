import { useEffect, useRef, useState } from 'react';
import { Search, ShieldCheck, UsersRound, X } from 'lucide-react';
import { live } from './api.js';
import { Avatar, ConfirmDialog, ErrorText, IconButton, Modal } from './ui.jsx';

const durations = [
  [60, '1 minute'], [300, '5 minutes'], [600, '10 minutes'],
  [3600, '1 hour'], [86400, '1 day'], [604800, '1 week'],
];

function useMembers(api, groupId, { visible = true, banned = false } = {}) {
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState(false);
  const sequence = useRef(0);
  const q = query.trim();

  useEffect(() => {
    if (!visible) return;
    const current = ++sequence.current;
    const refresh = async () => {
      try {
        const next = await api.members(groupId, { q, banned });
        if (current === sequence.current) {
          setData(previous => previous?.members.length > next.members.length && previous.q === q
            ? previous : { ...next, q });
          setError('');
        }
      } catch (problem) {
        if (current === sequence.current) setError(problem.message);
      }
    };
    const first = setTimeout(refresh, q ? 200 : 0);
    const interval = api === live && !banned ? setInterval(refresh, 60_000) : null;
    return () => {
      sequence.current += 1;
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [api, groupId, q, version, visible, banned]);

  const matches = data?.q === q ? data : null;
  async function more() {
    if (matches?.next == null || pending) return;
    setPending(true);
    const current = sequence.current;
    try {
      const page = await api.members(groupId, { q, banned, offset: matches.next });
      if (current === sequence.current) {
        setData({ ...page, q, members: [...new Map([...matches.members, ...page.members].map(user => [user.id, user])).values()] });
        setError('');
      }
    } catch (problem) {
      if (current === sequence.current) setError(problem.message);
    } finally {
      setPending(false);
    }
  }

  function reload() {
    setData(null);
    setError('');
    setVersion(value => value + 1);
  }

  return { matches, query, setQuery, error, more, pending, reload };
}

function TimeoutDialog({ user, submit, close }) {
  const [duration, setDuration] = useState(600);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Modal title={`Timeout ${user.name}`} close={close}>
    <p>{user.name} can read channels during the timeout.</p>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true); setError('');
      try { await submit(duration); }
      catch (problem) { setError(problem.message); setBusy(false); }
    }}>
      <label>Duration<select value={duration} onChange={event => setDuration(Number(event.target.value))}>
        {durations.map(([seconds, label]) => <option key={seconds} value={seconds}>{label}</option>)}
      </select></label>
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="danger" disabled={busy}>Timeout</button>
      </div>
    </form>
  </Modal>;
}

function MemberActions({ target, selfId, group, moderate, close }) {
  const [action, setAction] = useState('');
  const actions = {
    kick: ['Kick member', `Remove ${target.name} from ${group.name}? They can rejoin with a valid invite.`],
    ban: ['Ban member', `Ban ${target.name} from ${group.name}? An admin can lift the ban in Server Bans.`],
    'remove-timeout': ['Remove timeout', `Allow ${target.name} to post again?`],
  };
  const timeout = target.timedOutUntil > Date.now();
  const canAct = group.canModerate && target.id !== selfId && !target.role;

  if (action === 'timeout') return <TimeoutDialog user={target} submit={duration => moderate(target.id, 'timeout', duration)} close={() => setAction('')} />;
  if (action) return <ConfirmDialog title={actions[action][0]} action={actions[action][0]} text={actions[action][1]}
    confirm={() => moderate(target.id, action)} close={() => setAction('')} />;

  return <Modal close={close} title="Member profile">
    <div className="profile"><Avatar user={target} presence /><div>
      <strong>{target.name}</strong>
      {target.username && <p>@{target.username}</p>}
      {target.role && <span className="role">{target.role}</span>}
      {timeout && <span className="role">Timed out until {new Date(target.timedOutUntil).toLocaleString()}</span>}
    </div></div>
    {canAct && <div className="dialog-actions">
      {timeout ? <button className="secondary" onClick={() => setAction('remove-timeout')}>Remove timeout</button> :
        !target.restricted && <button className="secondary" onClick={() => setAction('timeout')}>Timeout</button>}
      <button className="secondary" onClick={() => setAction('kick')}>Kick</button>
      <button className="danger" onClick={() => setAction('ban')}>Ban</button>
    </div>}
  </Modal>;
}

export function Members({ api, group, selfId, close, visible, searchOpen }) {
  const list = useMembers(api, group.id, { visible });
  const [person, setPerson] = useState(null);
  useEffect(() => { if (!searchOpen) list.setQuery(''); }, [searchOpen, list.setQuery]);
  if (!visible) return null;
  const { matches, query, setQuery, error, more, pending, reload } = list;
  return <aside className="members" aria-label="Member list">
    <div className="members-title">
      <div><UsersRound size={17} /><h2>Members</h2>{matches && <span>{matches.count}</span>}</div>
      <IconButton label="Close members" className="members-close" onClick={close}><X size={18} /></IconButton>
    </div>
    {searchOpen && <label className="member-search"><Search size={14} />
      <input aria-label="Search members" placeholder="Search members" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} />
    </label>}
    <div className="members-list">
      {!matches && !error && <p>Loading members…</p>}
      <ErrorText>{error}</ErrorText>
      {matches?.count === 0 && <p>{query ? 'No matching members.' : 'No members are visible.'}</p>}
      {[true, false].map(online => {
        const items = matches?.members.filter(member => Boolean(member.online) === online) || [];
        return items.length ? <section key={String(online)}>
          <h3>{online ? 'Online' : 'Offline'} <span>— {items.length}</span></h3>
          {items.map(user => <button className={`member ${online ? '' : 'offline'}`} key={user.id} onClick={() => setPerson(user)}>
            <Avatar user={user} small presence /><span><strong>{user.name}</strong>
              {user.role ? <small>{user.role}</small> : user.timedOutUntil > Date.now() && <small>Timed out</small>}
            </span>
          </button>)}
        </section> : null;
      })}
      {matches?.next != null && <button className="secondary member-more" disabled={pending} onClick={more}>Load more members</button>}
    </div>
    {person && <MemberActions target={person} group={group} selfId={selfId} close={() => setPerson(null)}
      moderate={async (id, action, duration) => { await api.moderate(group.id, id, action, duration); setPerson(null); reload(); }} />}
  </aside>;
}

export function BannedMembers({ api, group, close }) {
  const { matches, query, setQuery, error, more, pending, reload } = useMembers(api, group.id, { banned: true });
  const [target, setTarget] = useState(null);
  if (target) return <ConfirmDialog title="Unban member" action="Unban member"
    text={`Allow ${target.name} to rejoin ${group.name}?`} close={() => setTarget(null)}
    confirm={async () => { await api.moderate(group.id, target.id, 'unban'); reload(); }} />;
  return <Modal title="Server Bans" wide close={close}>
    <label>Search banned members<input value={query} maxLength={100} onChange={event => setQuery(event.target.value)} /></label>
    <ErrorText>{error}</ErrorText>
    {!matches && !error && <p>Loading banned members…</p>}
    {matches?.count === 0 && <p>{query ? 'No matching bans.' : 'No members are banned.'}</p>}
    {matches && <div className="search-results">{matches.members.map(user =>
      <button key={user.id} onClick={() => setTarget(user)}>
        <Avatar small user={user} /><span><strong>{user.name}</strong>{user.username && <small>@{user.username}</small>}</span>
        <ShieldCheck size={16} className="member-unban-icon" />
      </button>)}</div>}
    {matches?.next != null && <button className="secondary member-more" disabled={pending} onClick={more}>Load more bans</button>}
  </Modal>;
}

export function AuditLog({ api, group, close }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api.audit(group.id).then(result => { if (active) setData(result); },
      problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [api, group.id]);

  async function more() {
    setBusy(true);
    setError('');
    try {
      const next = await api.audit(group.id, data.next);
      setData({ ...next, entries: [...new Map([...data.entries, ...next.entries].map(item => [item.id, item])).values()] });
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="Audit Log" wide close={close}>
    {!data && !error && <p>Loading server activity…</p>}
    <ErrorText>{error}</ErrorText>
    {data?.entries.length === 0 && <p>No recent activity.</p>}
    {!!data?.entries.length && <ul className="audit-entries">
      {data.entries.map(item => <li key={item.id}>
        <Avatar small user={item.actor} />
        <div><strong>{item.actor.name}</strong> <span>{item.text}</span></div>
        <time dateTime={new Date(item.date).toISOString()}>{new Date(item.date).toLocaleString()}</time>
      </li>)}
    </ul>}
    {data?.next && <button className="secondary member-more" disabled={busy} onClick={more}>Load older activity</button>}
  </Modal>;
}
