// Playwright intercepts the same HTTP requests made by the signed-in client.
export async function serveWorkspace(page) {
  const user = { id: '17', name: 'Jamie Chen', firstName: 'Jamie', lastName: 'Chen', username: 'jamie', about: '', online: true };
  const mara = { id: '21', name: 'Mara Quinn', online: true };
  const eli = { id: '22', name: 'Eli Navarro', online: true };
  const groups = [
    { id: '10', name: 'Fieldwork Studio', canManage: true, canWrite: true },
    { id: '11', name: 'After Hours', canWrite: true },
    { id: '12', name: 'Studio Friends', canWrite: true, kind: 'group' },
  ];
  const topics = {
    10: [{ id: 1, name: 'general' }, { id: 2, name: 'design-review', unread: 3 }],
    11: [{ id: 1, name: 'general' }],
    12: [{ id: 1, name: 'Studio Friends' }],
  };
  const date = Date.now() - 5 * 60_000;
  const history = new Map();
  history.set('10/1', Array.from({ length: 24 }, (_, i) => ({ id: i + 1, topicId: 1, author: i % 2 ? eli : mara,
    date: date + i * 1000, text: ['Can we go over the new designs?', 'I’ve put the references in the project folder.'][i % 2] })));
  history.get('10/1').at(-1).embed = { title: 'Project files', site: 'Studio', url: 'https://example.org/project', image: '/test-preview.png' };
  let stage = 'signed-out';
  let nextId = 80;
  const privateReads = [];
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice(5);
    const data = req.postDataJSON?.() || {};
    const json = body => route.fulfill({ json: body });
    if (path === 'auth/status') return json({ configured: true, stage, user: stage === 'signed-in' ? user : undefined });
    if (path === 'auth' && req.method() === 'DELETE') { stage = 'signed-out'; return route.fulfill({ status: 204 }); }
    if (['auth/phone', 'auth/code', 'auth/password'].includes(path)) {
      stage = { 'auth/phone': 'code', 'auth/code': 'password', 'auth/password': 'signed-in' }[path];
      return json({ stage, configured: true, user: stage === 'signed-in' ? user : undefined });
    }
    if (stage !== 'signed-in') { privateReads.push(path); return route.fulfill({ status: 401, json: { error: 'Sign in' } }); }
    if (path === 'events') return route.fulfill({ contentType: 'text/event-stream', body: ': connected\n\n' });
    if (path === 'calls') return json({ available: false });
    if (path === 'forums') return json(groups);
    if (path.startsWith('account/')) {
      Object.assign(user, data);
      user.name = [user.firstName, user.lastName].join(' ');
      return json(user);
    }
    if (path === 'library/gifs') return json([]);
    if (path === 'library/stickers') return json([{ kind: 'stickers', id: '9', name: 'Fox', thumbnail: '/icon-192.png' }]);
    const [, group, operation, topic, action] = path.split('/');
    if (operation === 'events') return json([]);
    if (operation === 'members') {
      const members = [user, mara, eli].filter(member => member.name.toLowerCase().includes((url.searchParams.get('q') || '').toLowerCase()));
      return json({ members, count: members.length, next: null });
    }
    if (operation === 'search') return json(history.get('10/1').filter(item => item.text.includes('references')).slice(-1));
    if (operation === 'topics' && !topic) return json(topics[group]);
    if (action === 'notifications') {
      const selected = topics[group].find(item => item.id === Number(topic));
      selected.mutedUntil = data.duration === null ? 2147483647000 : data.duration ? Date.now() + data.duration * 1000 : 0;
      return json({ mutedUntil: selected.mutedUntil });
    }
    if (action === 'read') return route.fulfill({ status: 204 });
    if (action === 'messages') {
      const key = group + '/' + topic;
      if (!history.has(key)) history.set(key, []);
      const messages = history.get(key);
      if (req.method() === 'GET') return json({ messages, cursor: null });
      const item = { id: ++nextId, date: Date.now(), author: user, text: data.text || '',
        attachment: data.saved ? { name: 'Fox', image: true, url: '/icon-192.png' } : undefined };
      messages.push(item);
      return json(item);
    }
    throw new Error('Unhandled workspace request ' + req.method() + ' ' + path);
  });
  return { privateReads };
}
