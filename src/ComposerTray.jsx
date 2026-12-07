import { useEffect, useRef, useState } from 'react';
import { Apple, Camera, Clock3, Delete, Flag, Gamepad2, Hash, Heart, Images, Lamp, ListFilter, MapPin, Paperclip, PawPrint, Search, Shapes, Smile, ThumbsUp, Video } from 'lucide-react';
import { composerBridge } from './mobileInput.js';
import { ErrorText, IconButton } from './ui.jsx';

const categories = [
  ['recent', 'Frequently Used', Clock3], [0, 'Smileys & Emotion', Smile], [1, 'People & Body', ThumbsUp],
  [3, 'Animals & Nature', PawPrint], [4, 'Food & Drink', Apple], [5, 'Travel & Places', MapPin],
  [6, 'Activities', Gamepad2], [7, 'Objects', Lamp], [8, 'Symbols', Heart], [9, 'Flags', Flag],
];
const recentKey = 'anycord.recent-emoji';
function getRecent() {
  try { const list = JSON.parse(localStorage.getItem(recentKey)); return Array.isArray(list) ? list : []; }
  catch { return []; }
}

function EmojiGrid({ query, clearSearch, insert, backspace }) {
  const [catalog, setCatalog] = useState(null);
  const [recent, setRecent] = useState(getRecent);
  const [category, setCategory] = useState(() => recent.length ? 'recent' : 0);
  const [error, setError] = useState('');
  const scroll = useRef();
  useEffect(() => {
    let active = true;
    import('emojibase-data/en/compact.json').then(({ default: items }) => {
      if (active) setCatalog(items.filter(item => item.group != null && item.group !== 2));
    }, () => { if (active) setError('The emoji library could not be loaded.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [query, category]);
  const term = query.trim().toLowerCase();
  const items = !catalog ? [] : term ? catalog.filter(item =>
    item.unicode === term || item.label.toLowerCase().includes(term) || item.tags?.some(tag => tag.includes(term))) :
    category === 'recent' ? recent.map(emoji => catalog.find(item => item.unicode === emoji)).filter(Boolean) :
    catalog.filter(item => item.group === category);
  function choose(emoji) {
    if (!insert(emoji)) return;
    const next = [emoji, ...recent.filter(other => other !== emoji)].slice(0, 40);
    setRecent(next);
    try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* Optional on private browsers. */ }
  }
  return <>
    <div className="tray-scroll" ref={scroll}>
      <h3>{term ? 'Search Results' : categories.find(item => item[0] === category)[1]}</h3>
      <ErrorText>{error}</ErrorText>
      {!catalog && !error && <p role="status">Loading emoji…</p>}
      {catalog && !items.length && <p>{term ? 'No matching emoji.' : 'Emoji you use will appear here.'}</p>}
      <div className="tray-emoji-grid">{items.map(item => <button type="button" key={item.hexcode} aria-label={item.label}
        title={item.label} onMouseDown={event => event.preventDefault()} onClick={() => choose(item.unicode)}>{item.unicode}</button>)}</div>
    </div>
    <div className="tray-categories"><div>{categories.map(([id, name, Icon]) =>
      <IconButton key={id} label={name} aria-pressed={category === id && !term} onClick={() => { clearSearch(); setCategory(id); }}><Icon /></IconButton>)}</div>
      <IconButton label="Delete last character" onClick={backspace}><Delete /></IconButton>
    </div>
  </>;
}

function SavedMedia({ api, kind, query, choose, browse }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const gifs = kind === 'gifs';
  useEffect(() => {
    let active = true;
    api.mediaLibrary(kind).then(list => { if (active) setItems(list); }, e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, kind]);
  const matches = items?.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="tray-scroll">
    <h3>{gifs ? 'Saved GIFs' : 'Recent Stickers'}</h3><ErrorText>{error}</ErrorText>
    {!items && !error && <p role="status">Loading…</p>}
    {matches?.length === 0 && <p>{query ? 'No matching results.' : gifs ? 'You have no saved GIFs yet.' : 'You have no recent stickers yet.'}</p>}
    <div className="tray-media-grid">{matches?.map(item => <button type="button" key={item.id} aria-label={item.name} onClick={() => choose(item)}>
      {item.thumbnail ? <img src={item.thumbnail} alt="" loading="lazy" /> : item.name}</button>)}</div>
    <button className="secondary" onClick={() => browse(gifs ? 'image/gif' : 'image/webp,image/png')}>{gifs ? 'Upload a GIF' : 'Upload an image'}</button>
  </div>;
}

export function ExpressionTray({ api, insert, backspace, choose, browse, editing, close }) {
  const [tab, setTab] = useState('emoji');
  const [query, setQuery] = useState('');
  return <section id="composer-tray" className="input-tray expression-tray" aria-label="Expressions">
    <button className="tray-handle" aria-label="Close expressions" onClick={close} />
    <div className="tray-switch" aria-label="Expression type">{[['emoji', 'Emoji'], ['gifs', 'GIFs'], ['stickers', 'Stickers']].map(([key, name]) =>
      <button key={key} aria-pressed={key === tab} disabled={editing && key !== 'emoji'} onClick={() => { setTab(key); setQuery(''); }}>{name}</button>)}</div>
    <label className="tray-search"><Search size={18} /><input type="search" aria-label={'Search ' + tab} placeholder={tab === 'emoji' ? 'Find the perfect emoji' : 'Search ' + tab}
      value={query} onChange={event => setQuery(event.target.value)} /></label>
    {tab === 'emoji' ? <EmojiGrid query={query} clearSearch={() => setQuery('')} insert={insert} backspace={backspace} /> :
      <SavedMedia key={tab} api={api} kind={tab} query={query} choose={choose} browse={browse} />}
  </section>;
}

const duration = value => Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
export function AttachmentTray({ browse, select, close, poll, thread, apps }) {
  const [library, setLibrary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(false);
  async function load(action) {
    setError(''); setLoading(true);
    try {
      const next = await composerBridge.postMessage({ action });
      if (alive.current) setLibrary(next);
    } catch (e) { if (alive.current) setError(e.message); }
    finally { if (alive.current) setLoading(false); }
  }
  useEffect(() => {
    alive.current = true;
    if (composerBridge) void load('photos');
    return () => { alive.current = false; };
  }, []);
  async function choose(id) {
    setLoading(true); setError('');
    try {
      const data = await composerBridge.postMessage({ action: 'attachment', id });
      if (alive.current) {
        const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
        select(new File([bytes], data.name, { type: data.type }));
      }
    } catch (e) { if (alive.current) setError(e.message); }
    finally { if (alive.current) setLoading(false); }
  }
  const photos = () => browse('image/*,video/*');
  return <section id="composer-tray" className="input-tray attachment-tray" aria-label="Attachments">
    <button className="tray-handle" aria-label="Close attachments" onClick={close} />
    <div className="tray-scroll"><div className="tray-photo-grid">
      <button className="camera-tile" aria-label="Take a photo" onClick={() => browse('image/*', 'environment')}><Camera /></button>
      {library?.items.map((item, i) => <button key={item.id} disabled={loading} aria-label={(item.video ? 'Video ' : 'Photo ') + (i + 1)} onClick={() => choose(item.id)}>
        {item.thumbnail ? <img alt="" src={'data:image/jpeg;base64,' + item.thumbnail} /> : item.video ? <Video /> : <Images />}
        {item.video && <small>▶ {duration(item.duration)}</small>}</button>)}
      {!library?.items.length && <button className="library-tile" onClick={photos}><Images /><span>Photo Library</span></button>}
    </div>
      {library?.status === 'ask' && <button className="secondary gallery-access" disabled={loading} onClick={() => load('requestPhotos')}>Show recent photos</button>}
      {loading && <p role="status">Loading photos…</p>}<ErrorText>{error}</ErrorText>
    </div>
    <div className="attachment-actions">
      <button onClick={photos}><Images />Photos</button>
      {poll && <button onClick={poll}><ListFilter />Poll</button>}
      {thread && <button onClick={thread}><Hash />Thread</button>}
      <button onClick={apps}><Shapes />Apps</button>
      <button onClick={() => browse('')}><Paperclip />Files</button>
    </div>
  </section>;
}
