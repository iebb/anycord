export function workspaceFixture({ signedIn = false, theme = 'dark' } = {}) {
  const user = { id: '17', name: 'Jamie Chen', firstName: 'Jamie', lastName: 'Chen', username: 'jamie', about: '', online: true };
  const mara = { id: '21', name: 'Mara Quinn', online: true, nameColor: 5 };
  const eli = { id: '22', name: 'Eli Navarro', online: true };
  const groups = [
    { id: '10', name: 'Fieldwork Studio', canManage: true, canWrite: true, canInvite: true, memberCount: 164 },
    { id: '11', name: 'After Hours', canWrite: true, mentions: 2, unread: 4 },
    { id: '12', name: 'Studio Friends', canWrite: true, kind: 'group', preview: 'Mara: See you there', lastDate: Date.now() - 86400000 },
    { ...mara, id: 'user-21', username: 'mara_test', kind: 'direct', canWrite: true, unread: 2, preview: 'Mara Quinn: Here are the photos', lastDate: Date.now() - 10000 },
  ];
  const topics = {
    10: [{ id: 1, name: 'general' }, { id: 2, name: 'design-review', unread: 3, mentions: 1 },
      { id: 3, name: '📌｜announcements', pinned: true }, { id: 4, name: '🎨｜工作室', closed: true }],
    11: [{ id: 1, name: 'general' }],
    12: [{ id: 1, name: 'Studio Friends' }],
    'user-21': [{ id: 1, name: 'Mara Quinn', unread: 2, readInboxMaxId: 60 }],
  };
  const date = Date.now() - 5 * 60_000;
  const history = new Map();
  history.set('user-21/1', [
    { id: 60, topicId: 1, author: user, own: true, text: 'Did you get the prints?', date: date - 86400000 },
    { id: 61, topicId: 1, author: mara, text: 'They turned out great.', date },
    { id: 62, topicId: 1, author: mara, text: 'Here are the photos', date: date + 1000, reactions: [{ emoji: '❤️', count: 1 }] },
  ]);
  history.set('10/1', Array.from({ length: 24 }, (_, i) => ({ id: i + 1, topicId: 1, author: i % 2 ? eli : mara,
    date: date + i * 1000, text: ['Can we go over the new designs?', 'I’ve put the references in the project folder.'][i % 2] })));
  history.get('10/1').at(-1).embed = { title: 'Project files', site: 'Studio', url: 'https://example.org/project', image: '/test-preview.png' };
  if (signedIn) {
    const now = Date.now();
    for (const [index, name] of ['Open Studio', 'North Loop', 'Round Table', 'Audio Club', 'The Post Room', 'Design Lab', 'Night Bus', 'Print Exchange', 'Corner Store', 'Book Club'].entries()) {
      const id = String(100 + index);
      groups.push({ id, name, kind: 'forum', memberCount: 12 + index, unread: index % 3 === 0 ? 4 : 0, mentions: index === 0 ? 2 : 0 });
      topics[id] = [{ id: 1, name: 'general' }];
    }
    for (const [index, [name, preview]] of [
      ['Eli Navarro', 'The prints are ready for pickup.'], ['Rowan Hale', 'I sent the updated sketch.'],
      ['Kai Ito', '金曜日に会いましょう。'], ['Nora West', 'See you on Tuesday'], ['Dev Patel', 'You: Thanks!'],
      ['Mei Lin', 'Here’s the timetable'], ['Alex Reed', 'That looks good to me.'], ['June Park', 'Talk soon.'],
    ].entries()) {
      const id = 'user-' + (30 + index);
      groups.push({ id, name, kind: 'direct', canWrite: true, online: index === 1, lastDate: now - (index + 2) * 86400000, preview });
      topics[id] = [{ id: 1, name }];
    }
    for (const [index, name] of ['introductions', '📅｜events', '🎥｜screenings', 'print-room', 'photography', 'after-hours', 'questions', 'field-notes', 'links', 'archive'].entries()) {
      topics[10].push({ id: 10 + index, name, unread: index === 3 ? 5 : 0, mentions: index === 3 ? 2 : 0 });
    }
    topics[10][0] = { id: 1, name: 'general', unread: 1, readInboxMaxId: 27 };
    history.set('10/1', [
      { id: 16, author: eli, text: 'What time does the print room open?', date: now - 12 * 86400000 },
      { id: 17, author: user, text: 'Nine on weekdays.', own: true, date: now - 12 * 86400000 + 3600000 },
      { id: 19, author: mara, text: 'I’ll share the next round of sketches here.', date: now - 8 * 86400000 },
      { id: 21, author: mara, text: 'Some colour studies from this week.', date: now - 6 * 86400000 },
      { id: 22, author: eli, text: '', attachment: { url: '/welcome.webp', name: 'Studio illustration', image: true }, date: now - 6 * 86400000 + 60000 },
      { id: 23, author: user, text: '印刷の準備ができました。', date: now - 3 * 86400000, own: true, authorTitle: 'Studio', reactions: [{ emoji: '❤️', count: 2 }] },
      { id: 25, author: eli, text: '🙌', date: now - 2 * 86400000 },
      { id: 27, author: mara, text: 'See you at the studio!', date: now - 3600000 },
      { id: 28, author: eli, text: 'I’ll bring the prints.', date: now - 1200000 },
    ]);
  }
  let settings = { theme };
  let stage = signedIn ? 'signed-in' : 'signed-out';
  let nextId = 80;
  const privateReads = [];
  function respond(method, url, data = {}) {
    const path = url.pathname.slice(5);
    const json = body => ({ json: body });
    if (path === 'mobile/preferences') {
      if (method === 'PUT') settings = { ...settings, ...data };
      return json(settings);
    }
    if (path === 'mobile/connection') return json({ mode: 'direct' });
    if (path === 'auth/status') return json({ configured: true, stage, user: stage === 'signed-in' ? user : undefined });
    if (path === 'auth' && method === 'DELETE') { stage = 'signed-out'; return { status: 204 }; }
    if (['auth/phone', 'auth/code', 'auth/password'].includes(path)) {
      stage = { 'auth/phone': 'code', 'auth/code': 'password', 'auth/password': 'signed-in' }[path];
      return json({ stage, configured: true, user: stage === 'signed-in' ? user : undefined });
    }
    if (stage !== 'signed-in') { privateReads.push(path); return { status: 401, json: { error: 'Sign in' } }; }
    if (path === 'events') return { contentType: 'text/event-stream', body: ': connected\n\n' };
    if (path === 'calls') return json({ available: false });
    if (path === 'forums') return json(groups);
    if (path === 'direct') {
      if (data.username.replace(/^@/, '') !== 'mara_test') return { status: 404, json: { error: 'No Telegram user has that username.' } };
      return json(groups.find(item => item.id === 'user-21'));
    }
    if (path.startsWith('account/')) {
      Object.assign(user, data);
      user.name = [user.firstName, user.lastName].join(' ');
      return json(user);
    }
    if (path === 'library/gifs') return json([]);
    if (path === 'library/stickers') return json([{ kind: 'stickers', id: '9', name: 'Fox', thumbnail: '/icon-192.png' }]);
    const [, group, operation, topic, action] = path.split('/');
    if (operation === 'summary') return json({ memberCount: groups.find(item => item.id === group)?.memberCount, onlineCount: 7 });
    if (action === 'apps') return json({ queryId: '8123', items: [{ id: '1', name: 'Studio schedule' }] });
    if (path.endsWith('/vote')) {
      const item = history.get(group + '/' + topic).find(message => message.id === Number(path.split('/').at(-2)));
      item.poll.answers.forEach(answer => { if (data.options.includes(answer.option)) { answer.chosen = true; answer.count++; } });
      item.poll.total++; return json(item);
    }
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
    if (action === 'read') {
      const entry = topics[group].find(item => item.id === Number(topic));
      entry.unread = 0; entry.mentions = 0;
      if (group.startsWith('user-')) groups.find(item => item.id === group).unread = 0;
      return { status: 204 };
    }
    if (path.endsWith('/react')) {
      const item = history.get(group + '/' + topic)?.find(item => item.id === Number(path.split('/').at(-2)));
      if (!item) return { status: 404, json: { error: 'Message not found' } };
      item.reactions ||= [];
      item.reactions.push({ emoji: data.emoji, count: 1, chosen: true });
      return json(item);
    }
    if (action === 'messages') {
      const key = group + '/' + topic;
      if (!history.has(key)) history.set(key, []);
      const messages = history.get(key);
      if (method === 'GET') return json({ messages, cursor: null });
      const item = { id: ++nextId, date: Date.now(), author: user, own: true, text: data.text || '',
        attachment: data.saved ? { name: 'Fox', image: true, url: '/icon-192.png' } : undefined };
      if (data.saved?.kind === 'poll') {
        delete item.attachment;
        item.poll = { question: data.saved.question, total: 0, answers: data.saved.options.map((text, i) => ({ option: String(i), text, count: 0 })) };
      }
      if (data.saved?.kind === 'inline') { delete item.attachment; item.text = 'Studio schedule'; }
      messages.push(item);
      return json(item);
    }
    throw new Error('Unhandled workspace request ' + method + ' ' + path);
  }
  return { privateReads, respond };
}

export async function serveWorkspace(page) {
  const fixture = workspaceFixture();
  await page.route('**/api/**', async route => {
    const req = route.request();
    const data = req.headers()['content-type']?.includes('application/json') ? req.postDataJSON() : {};
    await route.fulfill(fixture.respond(req.method(), new URL(req.url()), data));
  });
  return fixture;
}
