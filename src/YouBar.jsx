import { useRef } from 'react';
import { Bell, Phone } from 'lucide-react';
import { Avatar, IconButton } from './ui.jsx';

export function YouBar({ user, profile, settings, notifications, switchView, activeCall }) {
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  function start(event) {
    suppressClick.current = false;
    gesture.current = { x: event.clientX, y: event.clientY, time: performance.now(), avatar: !!event.target.closest('.avatar') };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function end(event) {
    const start = gesture.current;
    gesture.current = null;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 45 && Math.abs(event.clientY - start.y) < 24) {
      suppressClick.current = true;
      switchView();
    } else if (performance.now() - start.time >= 500) {
      suppressClick.current = true;
      if (start.avatar) settings(); else profile();
    }
  }
  return <nav className="you-bar" aria-label="Your account">
    <button className="you-profile" aria-label="Open your profile" onPointerDown={start} onPointerUp={end}
      onPointerCancel={() => { gesture.current = null; }} onClick={() => { if (!suppressClick.current) profile(); suppressClick.current = false; }}>
      <Avatar user={user} presence /><span><strong>{user.name}</strong><small>{user.online ? 'Online' : user.username ? '@' + user.username : 'Telegram account'}</small></span>
    </button>
    {activeCall && <IconButton label="Open active call" onClick={activeCall}><Phone /></IconButton>}
    <IconButton label="Notifications" onClick={notifications}><Bell size={23} /></IconButton>
  </nav>;
}
