// Only the simulator fixture serves this script. Drive the shipping UI through its buttons.
(async () => {
  const screen = new URLSearchParams(location.search).get('screen');
  const wait = async selector => {
    for (let i = 0; i < 200; i++) {
      const node = document.querySelector(selector);
      if (node && node.getClientRects().length) return node;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error('Screen never displayed ' + selector);
  };
  await wait('.topic-button');
  if (screen === 'messages') {
    (await wait('button[aria-label="Messages"]')).click();
    await wait('.dm-row time');
  } else if (screen === 'chat') {
    (await wait('.topic-button[aria-current="page"]')).click();
    await wait('.unread-divider');
    const img = await wait('.attachment-image img');
    await img.decode();
    const list = document.querySelector('.messages');
    list.scrollTop = list.scrollHeight;
  } else if (screen !== 'channels') return;
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await fetch('/ready/' + screen, { method: 'POST' });
})();
