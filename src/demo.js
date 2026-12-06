export const demoUser = { id: 'me', name: 'Jamie Chen', firstName: 'Jamie', lastName: 'Chen', about: '', aboutLimit: 70, username: 'jamie', color: 'sage', online: true };
const members = [
  { id: 'mara', name: 'Mara Quinn', username: 'mara', color: 'sage', online: true, role: 'Owner' },
  { id: 'eli', name: 'Eli Navarro', username: 'eli', color: 'gold', online: true, role: 'Admin' },
  { id: 'noor', name: 'Noor Park', username: 'noor', color: 'mauve', online: true },
  demoUser,
  { id: 'rowan', name: 'Rowan Ellis', username: 'rowan', color: 'blue', online: true },
  { id: 'ari', name: 'Ari Brooks', username: 'ari', color: 'rust' },
  { id: 'sasha', name: 'Sasha Kim', username: 'sasha', color: 'violet' },
  { id: 'theo', name: 'Theo Miller', username: 'theo', color: 'gold' },
];
const privileges = { canManage: true, canWrite: true, canPin: true, canDelete: true, canModerate: true, canViewAudit: true };
for (const member of members) member.avatar = '/demo-art/' + member.id + '.png';
const knownMembers = new Map(members.map(member => [member.id, member]));
const forums = [
  { id: 'fieldwork', name: 'Fieldwork Studio', short: 'F', color: 'sage', ...privileges },
  { id: 'afterhours', name: 'After Hours', short: 'A', color: 'mauve', ...privileges },
  { id: 'offgrid', name: 'Off Grid', short: 'O', color: 'gold', ...privileges },
];
const topics = {
  fieldwork: [
    { id: 1, name: 'general', description: 'Studio conversation, work in progress, and everything in between.' },
    { id: 2, name: 'announcements', description: 'Studio updates and upcoming events.', pinned: true },
    { id: 3, name: 'introductions', description: 'Say hello and tell us what you’re working on.' },
    { id: 4, name: 'design-review', description: 'Share work in progress and leave feedback.', unread: 3 },
    { id: 5, name: 'inspiration', description: 'References worth keeping around.', unread: 1 },
    { id: 6, name: 'off-topic', description: 'Anything outside the studio.' },
  ],
  afterhours: [{ id: 1, name: 'general', description: 'A place to wind down.' }, { id: 2, name: 'music' }],
  offgrid: [{ id: 1, name: 'general', description: 'Plans for time away from the screen.' }, { id: 2, name: 'weekend-plans' }],
};
const date = (hours, minutes) => {
  const now = new Date();
  now.setHours(hours, minutes, 0, 0);
  return +now;
};
const initial = {
  'fieldwork/1': [
    { id: 100, date: date(9, 24), author: members[0], text: 'Morning everyone! A quick reminder that we’re doing a studio walkthrough on Friday. Drop anything you want feedback on in #design-review before then.', pinned: true, reactions: [{ emoji: '👍', count: 4, chosen: true }, { emoji: '✨', count: 2 }] },
    { id: 101, date: date(9, 31), author: members[1], text: 'I pulled together a few references from the coast last weekend. The muted tones here feel right for the direction we talked about.', attachment: { url: '/coast.webp', image: true, name: 'big-sur-study.webp' }, reactions: [{ emoji: '❤️', count: 3 }, { emoji: '🌿', count: 2 }] },
    { id: 102, date: date(9, 38), author: members[2], text: 'That light is beautiful. The blue-grey would make a great secondary color.', reply: { id: 101, text: 'I pulled together a few references from the coast last weekend.' } },
    { id: 103, date: date(9, 46), author: members[4], text: 'Agreed. I’ll bring a couple of palette options to the walkthrough.' },
    { id: 104, date: date(10, 12), author: members[0], text: 'Here’s the artwork we used for the emoji set.\nhttps://github.com/microsoft/fluentui-emoji',
      embed: { site: 'GitHub', title: 'microsoft/fluentui-emoji', description: 'A collection of familiar, friendly, and modern emoji from Microsoft.',
        url: 'https://github.com/microsoft/fluentui-emoji', image: '/demo-art/fluent-emoji.webp' } },
  ],
  'fieldwork/2': [{ id: 200, date: date(8, 0), author: members[0], text: 'Studio walkthrough on Friday. Add your work in #design-review.' }],
  'fieldwork/3': [{ id: 300, date: date(8, 10), author: members[0], text: 'Welcome to the studio! Tell us a little about yourself.' }],
  'fieldwork/4': [{ id: 400, date: date(8, 20), author: members[1], text: 'Share your latest draft here. I’ll take a pass this afternoon.' }],
  'fieldwork/5': [{ id: 500, date: date(8, 30), author: members[4], text: 'What’s inspiring you this week?' }],
  'afterhours/1': [{ id: 700, date: date(8, 40), author: members[5], text: 'Anyone working on a good playlist this week?' }],
  'offgrid/1': [{ id: 800, date: date(8, 50), author: members[6], text: 'I’m thinking about a trail walk this weekend. Anyone in?' }],
};

const storageKey = 'anycord.demo.v1';
let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch { /* Use sample data. */ }
const state = saved?.topics && saved?.messages ? saved : { topics, messages: initial, nextId: 1000 };
state.forums ||= forums;
if (!state.groupChatsAdded) {
  const chat = { id: 'studio-friends', name: 'Studio Friends', kind: 'group', color: 'violet', canWrite: true, canPin: true };
  state.forums = [...state.forums, chat];
  state.topics[chat.id] = [{ id: 1, name: chat.name }];
  state.messages[chat.id + '/1'] = [{ id: 900, date: date(10, 20), author: members[2], text: 'Is anyone free for lunch after the walkthrough?' }];
  state.groupChatsAdded = true;
}
if (state.profile) Object.assign(demoUser, state.profile);
state.moderation ||= {};
state.audit ||= {};
const blobs = new Map();
const replies = new Map();
const key = (group, topic) => `${group}/${topic}`;
const persist = () => {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* Continue with in-memory demo state. */ }
};
const list = (group, topic) => state.messages[key(group, topic)] ||= [];
const find = (group, topic, id) => list(group, topic).find(message => message.id === id);
const demoMembers = (group) => group.startsWith('demo-') ? [demoUser] : members;
function log(group, text) {
  const events = state.audit[group] ||= [];
  events.unshift({ id: String(state.nextId++), date: Date.now(), actor: demoUser, text });
  if (events.length > 300) events.pop();
}

function show(message) {
  if (message.author.id === demoUser.id || (!message.author.avatar && knownMembers.has(message.author.id))) message = { ...message, author: knownMembers.get(message.author.id) };
  if (!message.attachment?.local) return message;
  return { ...message, attachment: { ...message.attachment, url: blobs.get(message.id) } };
}

function updateProfile(fields) {
  Object.assign(demoUser, fields);
  state.profile = { ...demoUser };
  persist();
  return { ...demoUser };
}

export const demo = {
  account: async () => ({ ...demoUser }),
  updateAccount: async fields => updateProfile({ ...fields, name: [fields.firstName, fields.lastName].filter(Boolean).join(' ') }),
  updateUsername: async username => updateProfile({ username }),
  updateAvatar: async file => {
    const avatar = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The image could not be read.'));
      reader.readAsDataURL(file);
    });
    return updateProfile({ avatar });
  },
  forums: async () => state.forums.map(group => ({
    ...group, canModerate: group.kind !== 'group', canViewAudit: group.kind !== 'group', canLeave: !group.id.startsWith('demo-'),
    avatar: forums.some(item => item.id === group.id) && !group.id.startsWith('demo-') ? '/demo-art/' + group.id + '.png' : undefined,
  })),
  events: async () => [],
  boosts: async () => ({ level: 0, boosts: 0 }),
  mediaLibrary: async kind => kind === 'stickers' ? members.map(member => ({
    kind, id: member.id, name: ({ mara: 'Fox', eli: 'Panda', noor: 'Cat', me: 'Frog', rowan: 'Penguin', ari: 'Lion', sasha: 'Koala', theo: 'Otter' })[member.id],
    thumbnail: member.avatar,
  })) : [],
  createForum: async name => {
    const id = 'demo-' + state.nextId++;
    state.forums.push({ id, name, ...privileges });
    state.topics[id] = [{ id: 1, name: 'general' }];
    persist();
    return { id };
  },
  joinForum: async () => {
    throw new Error('Sign in to join a live server.');
  },
  leaveForum: async group => {
    state.forums = state.forums.filter(item => item.id !== group);
    persist();
  },
  topics: async group => [...(state.topics[group] || [])],
  members: async (group, { q = '', banned = false } = {}) => {
    const matches = demoMembers(group).map(user => {
      const record = state.moderation[group]?.[user.id] || {};
      return { ...user, ...record, timedOutUntil: record.timedOutUntil > Date.now() ? record.timedOutUntil : null };
    }).filter(user => (banned ? user.banned : !user.banned && !user.kicked) &&
      `${user.name} ${user.username}`.toLowerCase().includes(q.toLowerCase()));
    return { count: matches.length, members: matches, next: null };
  },
  moderate: async (group, id, action, duration) => {
    const user = demoMembers(group).find(user => user.id === id);
    if (!user || user.id === demoUser.id || user.role) throw new Error('This member cannot be moderated.');
    const records = state.moderation[group] ||= {};
    if (action === 'timeout') records[id] = { timedOutUntil: Date.now() + duration * 1000 };
    if (action === 'kick') records[id] = { kicked: true };
    if (action === 'ban') records[id] = { banned: true };
    if (action === 'unban' || action === 'remove-timeout') delete records[id];
    const actions = {
      timeout: 'Timed out', kick: 'Removed', ban: 'Banned', unban: 'Unbanned', 'remove-timeout': 'Removed the timeout for',
    };
    log(group, `${actions[action]} ${user.name}`);
    persist();
  },
  audit: async (group, before) => {
    const items = (state.audit[group] || []).filter(event => !before || Number(event.id) < Number(before));
    const entries = items.slice(0, 30);
    return { entries, next: items.length > entries.length ? entries.at(-1).id : null };
  },
  history: async (group, topic, before) => {
    const records = list(group, topic).filter(item => !before || item.id < before);
    const messages = records.slice(-40).map(show);
    return { messages, cursor: records.length > 40 ? messages[0].id : null };
  },
  search: async (group, topic, query, pinned) => list(group, topic).filter(item =>
    pinned ? item.pinned : item.text.toLowerCase().includes(query.toLowerCase())).reverse().map(show),
  searchServer: async (group, query) => (state.topics[group] || []).flatMap(topic => list(group, topic.id)
    .filter(item => item.text.toLowerCase().includes(query.toLowerCase())).map(item => ({ ...show(item), topicId: topic.id })))
    .sort((a, b) => b.date - a.date).slice(0, 50),
  send: async (group, topic, { text, reply, file, nonce, saved }) => {
    if (replies.has(nonce)) return;
    const id = state.nextId++;
    const reference = reply && find(group, topic, reply);
    const attachment = saved ? { name: saved.name, url: saved.thumbnail, image: true } :
      file ? { name: file.name, size: file.size, image: /^image\/(jpeg|png|gif|webp)$/.test(file.type), local: true } : undefined;
    if (file) blobs.set(id, URL.createObjectURL(file));
    const messages = list(group, topic);
    messages.push({
      id, date: Date.now(), author: demoUser, own: true, text, attachment,
      reply: reference ? { id: reference.id, text: reference.text } : null,
    });
    replies.set(nonce, id);
    persist();
  },
  edit: async (group, topic, id, text) => {
    Object.assign(find(group, topic, id), { text, edited: true });
    persist();
  },
  remove: async (group, topic, id) => {
    state.messages[key(group, topic)] = list(group, topic).filter(message => message.id !== id);
    if (blobs.has(id)) URL.revokeObjectURL(blobs.get(id));
    blobs.delete(id);
    persist();
  },
  react: async (group, topic, id, emoji) => {
    const item = find(group, topic, id);
    const reactions = (item.reactions || []).map(reaction => ({ ...reaction }));
    const reaction = reactions.find(reaction => reaction.emoji === emoji);
    if (reaction) {
      reaction.count += reaction.chosen ? -1 : 1;
      reaction.chosen = !reaction.chosen;
    } else reactions.push({ emoji, count: 1, chosen: true });
    item.reactions = reactions.filter(reaction => reaction.count);
    persist();
    return show(item);
  },
  pin: async (group, topic, id) => {
    const item = find(group, topic, id);
    item.pinned = !item.pinned;
    persist();
    return show(item);
  },
  read: async (group, topic) => {
    const item = state.topics[group]?.find(item => item.id === topic);
    if (item?.unread) {
      Object.assign(item, { unread: 0 });
      persist();
    }
  },
  createTopic: async (group, name) => {
    const id = state.nextId++;
    state.topics[group].push({ id, name });
    log(group, `Created #${name}`);
    persist();
    return { id };
  },
  updateTopic: async (group, id, patch) => {
    const topic = state.topics[group].find(item => item.id === id);
    Object.assign(topic, patch);
    log(group, `Updated #${topic.name}`);
    persist();
  },
  muteTopic: async (group, id, duration) => {
    const mutedUntil = duration === null ? 2147483647000 : duration ? Date.now() + duration * 1000 : 0;
    const topic = state.topics[group].find(item => item.id === id);
    topic.mutedUntil = mutedUntil;
    persist();
    return { mutedUntil };
  },
  deleteTopic: async (group, id) => {
    const topic = state.topics[group].find(item => item.id === id);
    state.topics[group] = state.topics[group].filter(topic => topic.id !== id);
    delete state.messages[key(group, id)];
    log(group, `Deleted #${topic.name}`);
    persist();
  },
  invite: async () => { throw new Error('Sign in to create a live server invite.'); },
  link: async (group, topic, id) => ({ url: `${location.origin}/#${group}/${topic}/${id}` }),
};
