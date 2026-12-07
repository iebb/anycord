import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { defaultPreferences, preferences } from '../server/preferences.js';
import { request } from './api.js';
import { composerBridge } from './mobileInput.js';

const key = 'anycord.preferences.v1';
const desktop = window.anycordDesktop;
const native = desktop || (import.meta.env.MODE === 'mobile' ? {
  getPreferences: () => request('/mobile/preferences'),
  savePreferences: value => request('/mobile/preferences', 'PUT', value),
} : null);
const Context = createContext(null);
export const usePreferences = () => useContext(Context);

function stored() {
  try { return preferences(JSON.parse(localStorage.getItem(key))); }
  catch { return { ...defaultPreferences }; }
}

function useSystem(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const changed = () => setMatches(media.matches);
    changed();
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [query]);
  return matches;
}

export function PreferencesProvider({ children }) {
  const [value, setValue] = useState(stored);
  const [ready, setReady] = useState(!native);
  const [saveError, setSaveError] = useState('');
  const current = useRef(value);
  const writes = useRef(Promise.resolve());
  const dark = useSystem('(prefers-color-scheme: dark)');
  const reduce = useSystem('(prefers-reduced-motion: reduce)');
  const theme = value.theme === 'system' ? (dark ? 'dark' : 'light') : value.theme;
  const reduced = value.motion === 'system' ? reduce : value.motion === 'reduced';

  useEffect(() => {
    let active = true;
    const replace = next => { current.current = next; setValue(next); };
    if (native) {
      native.getPreferences().then(next => { if (active) replace(preferences(next)); })
        .catch(() => { if (active) setSaveError('Device settings could not be loaded.'); })
        .finally(() => { if (active) setReady(true); });
    }
    const sync = event => { if (!native && (event.key === key || event.key === null)) replace(stored()); };
    window.addEventListener('storage', sync);
    return () => { active = false; window.removeEventListener('storage', sync); };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    Object.assign(root.dataset, { theme, density: value.density, motion: reduced ? 'reduced' : 'full', links: value.underlineLinks ? 'underlined' : 'default' });
    root.style.setProperty('--chat-font', value.fontSize + 'px');
    root.style.setProperty('--message-spacing', value.spacing + 'px');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--chrome').trim());
    if (ready) desktop?.setTheme(theme).catch(() => {});
  }, [theme, reduced, value.density, value.fontSize, value.spacing, value.underlineLinks, ready]);

  useLayoutEffect(() => {
    if (ready && composerBridge) composerBridge.postMessage({ action: 'theme', value: value.theme }).catch(() => {});
  }, [ready, value.theme]);

  function update(changes) {
    const next = preferences({ ...current.current, ...changes });
    current.current = next;
    setValue(next);
    setSaveError('');
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { if (!native) setSaveError('Your browser could not save these settings.'); }
    if (native) {
      writes.current = writes.current.then(() => native.savePreferences(next)).catch(() => {
        if (current.current === next) setSaveError('Your device could not save these settings. Try again.');
      });
    }
  }

  const formats = useMemo(() => {
    const clock = value.clock === 'system' ? {} : { hourCycle: value.clock === '24' ? 'h23' : 'h12' };
    return {
      time: new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', ...clock }),
      timestamp: new Intl.DateTimeFormat(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', ...clock }),
    };
  }, [value.clock]);
  return <Context.Provider value={{ value, update, saveError, reduced, ...formats }}>{ready && children}</Context.Provider>;
}
