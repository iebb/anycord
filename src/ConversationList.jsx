import { useState } from 'react';
import { MessageCircle, Search, UserRound } from 'lucide-react';
import { Avatar, ErrorText, Modal } from './ui.jsx';

export function badgeCount(chat) {
  if (!chat || chat.mutedUntil > Date.now()) return 0;
  return (chat.kind === 'direct' ? chat.unread : chat.mentions) || 0;
}

export function UnreadBadge({ count }) {
  if (!count) return null;
  return <span className="unread-badge" aria-label={count + ' unread notifications'}>{count > 99 ? '99+' : count}</span>;
}

function age(date) {
  const minutes = Math.max(0, Math.floor((Date.now() - date) / 60000));
  if (!minutes) return 'now';
  if (minutes < 60) return minutes + 'm';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h';
  const days = Math.floor(hours / 24);
  return days < 30 ? days + 'd' : days < 365 ? Math.floor(days / 30) + 'mo' : Math.floor(days / 365) + 'y';
}

export function ConversationList({ chats, selected, choose }) {
  return <section className="dm-list" aria-label="Conversations">
    {chats.map(chat => <button key={chat.id} className={'dm-row' + (chat.unread && !(chat.mutedUntil > Date.now()) ? ' unread' : '')}
      aria-label={chat.name} aria-current={selected === chat.id ? 'page' : undefined} onClick={() => choose(chat.id)}>
      <Avatar user={chat} presence={chat.kind === 'direct'} />
      <span className="dm-copy"><strong>{chat.name}</strong>{chat.preview && <span>{chat.preview}</span>}</span>
      <span className="dm-trailing">{chat.lastDate > 0 && <time dateTime={new Date(chat.lastDate).toISOString()}>{age(chat.lastDate)}</time>}
        <UnreadBadge count={badgeCount(chat)} /></span>
    </button>)}
  </section>;
}

export function DirectDialog({ mode, api, chats, choose, opened, close }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const adding = mode === 'friends';
  const searching = mode === 'find-chat';
  const needle = query.trim().replace(/^@/, '').toLowerCase();
  const matches = chats.filter(chat => [chat.name, chat.username, searching && chat.preview].some(text => text && text.toLowerCase().includes(needle)));
  const valid = /^@?[a-z][a-z0-9_]{0,31}$/i.test(query.trim());
  async function submit(event) {
    event.preventDefault();
    if (searching) { if (matches.length === 1) choose(matches[0].id); return; }
    if (!valid || busy) return;
    setBusy(true); setError('');
    try { opened(await api.openDirect(query.trim(), adding)); }
    catch (problem) { setError(problem.message); setBusy(false); }
  }
  return <Modal title={adding ? 'Add Friends' : searching ? 'Search Messages' : 'New Message'} close={close}>
    <form onSubmit={submit}><label>{adding ? 'Telegram username' : 'Find a conversation'}
      <input autoFocus autoCapitalize="none" autoCorrect="off" value={query} onChange={event => setQuery(event.target.value)}
        placeholder={adding ? '@username' : 'Name or @username'} /></label>
      <ErrorText>{error}</ErrorText>
      {adding || (!searching && valid) ? <button className="primary" disabled={!valid || busy}>{adding ? 'Add contact' : 'Open @' + needle}</button> : null}
    </form>
    {!adding && <div className="search-results">{matches.map(chat => <button key={chat.id} onClick={() => choose(chat.id)}>
      {chat.kind === 'direct' ? <UserRound size={17} /> : <MessageCircle size={17} />}<strong>{chat.name}</strong></button>)}
      {!matches.length && <p><Search size={15} /> No matching conversations.</p>}</div>}
  </Modal>;
}
