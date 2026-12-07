export async function request(path, method = 'GET', data) {
  const options = { method, credentials: 'same-origin', cache: 'no-store' };
  if (data instanceof FormData) options.body = data;
  else if (data !== undefined) {
    options.body = JSON.stringify(data);
    options.headers = { 'Content-Type': 'application/json' };
  }
  const response = await fetch('/api' + path, options);
  if (response.status === 204) return;
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'The request could not be completed.'), { status: response.status });
  return result;
}

const groupPath = group => `/forums/${group}`;
const topicPath = (group, topic) => `${groupPath(group)}/topics/${topic}`;
const messagePath = (group, topic, id) => `${topicPath(group, topic)}/messages/${id}`;

export const live = {
  account: () => request('/account/profile'),
  updateAccount: fields => request('/account/profile', 'PATCH', fields),
  updateUsername: username => request('/account/username', 'PUT', { username }),
  updateAvatar: file => {
    const body = new FormData();
    body.append('avatar', file);
    return request('/account/avatar', 'POST', body);
  },
  createForum: name => request('/forums', 'POST', { name }),
  joinForum: invite => request('/forums/join', 'POST', { invite }),
  leaveForum: group => request(groupPath(group) + '/leave', 'POST'),
  forums: refresh => request(refresh ? '/forums?refresh=1' : '/forums'),
  openDirect: (username, addContact = false) => request('/direct', 'POST', { username, addContact }),
  summary: group => request(groupPath(group) + '/summary'),
  topics: group => request(groupPath(group) + '/topics'),
  events: group => request(groupPath(group) + '/events'),
  boosts: group => request(groupPath(group) + '/boosts'),
  callStatus: () => request('/calls'),
  mediaLibrary: kind => request('/library/' + kind),
  inlineResults: (g, t, bot, query) => request(topicPath(g, t) + '/apps', 'POST', { bot, query }),
  vote: (g, t, id, options) => request(messagePath(g, t, id) + '/vote', 'POST', { options }),
  joinCall: (group, topic) => request(topicPath(group, topic) + '/call', 'POST'),
  members: (group, { offset = 0, q = '', banned = false } = {}) =>
    request(groupPath(group) + '/members?' + new URLSearchParams({ offset, q, banned: banned ? '1' : '0' })),
  moderate: (group, member, action, duration) =>
    request(groupPath(group) + `/members/${member}/moderation`, 'POST', { action, duration }),
  audit: (group, before) => request(groupPath(group) + '/audit' + (before ? `?before=${before}` : '')),
  history: (group, topic, before) => request(topicPath(group, topic) + '/messages' + (before ? `?before=${before}` : '')),
  search: (group, topic, query, pinned) => request(topicPath(group, topic) + '/search?' + (pinned ? 'pinned=1' : new URLSearchParams({ q: query }))),
  searchServer: (group, q) => request(groupPath(group) + '/search?' + new URLSearchParams({ q })),
  send: (group, topic, { text, reply, file, nonce, saved, voiceDuration }) => {
    const path = topicPath(group, topic) + '/messages';
    if (!file) return request(path, 'POST', { text, reply, nonce, saved });
    const input = new FormData();
    input.append('text', text);
    input.append('nonce', nonce);
    if (reply) input.append('reply', reply);
    if (voiceDuration) input.append('voiceDuration', String(voiceDuration));
    input.append('file', file);
    return request(path, 'POST', input);
  },
  edit: (g, t, id, text) => request(messagePath(g, t, id), 'PATCH', { text }),
  remove: (g, t, id) => request(messagePath(g, t, id), 'DELETE'),
  react: (g, t, id, emoji) => request(messagePath(g, t, id) + '/react', 'POST', { emoji }),
  pin: (g, t, id) => request(messagePath(g, t, id) + '/pin', 'POST'),
  read: (g, t, id) => request(topicPath(g, t) + '/read', 'POST', { id }),
  createTopic: (g, name) => request(groupPath(g) + '/topics', 'POST', { name }),
  updateTopic: (g, t, changes) => request(topicPath(g, t), 'PATCH', changes),
  muteTopic: (g, t, duration) => request(topicPath(g, t) + '/notifications', 'PUT', { duration }),
  deleteTopic: (g, t) => request(topicPath(g, t), 'DELETE'),
  invite: g => request(groupPath(g) + '/invite', 'POST'),
  link: (g, t, id) => request(messagePath(g, t, id) + '/link'),
};
