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
  } else if (screen === 'chat' || screen === 'expressions' || ['attachments', 'photo-selection'].includes(screen) || screen?.startsWith('keyboard-')) {
    (await wait('.topic-button[aria-current="page"]')).click();
    await wait('.unread-divider');
    const img = await wait('.attachment-image img');
    await img.decode();
    const list = document.querySelector('.messages');
    list.scrollTop = list.scrollHeight;
    if (screen === 'expressions') {
      (await wait('button[aria-label="Insert emoji"]')).click();
      await wait('.tray-emoji-grid button');
    } else if (screen === 'attachments' || screen === 'photo-selection') {
      (await wait('button[aria-label="Add attachment"]')).click();
      const photo = await wait('.tray-photo-grid img');
      if (screen === 'photo-selection') {
        photo.closest('button').click();
        await wait('.composer-context');
        await wait('.send-button:not([disabled])');
        if (document.querySelector('.attachment-tray')) throw new Error('The selected photo was not attached to the draft.');
      }
    } else if (screen.startsWith('keyboard-')) {
      const report = () => {
        const area = document.querySelector('.composer-row textarea').getBoundingClientRect();
        const header = document.querySelector('.channel-header').getBoundingClientRect();
        const bottom = document.querySelector('.composer').getBoundingClientRect().bottom;
        return fetch('/geometry/' + screen, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          x: area.x + area.width / 2, y: area.y + area.height / 2, header: header.top, bottom, theme: document.documentElement.dataset.theme,
          open: document.documentElement.hasAttribute('data-keyboard'), viewport: visualViewport.height, offset: visualViewport.offsetTop,
        }) });
      };
      await report();
      window.addEventListener('anycord-keyboard', () => setTimeout(report, 650));
      window.addEventListener('resize', () => setTimeout(report, 450));
      new MutationObserver(report).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
  } else if (screen !== 'channels') return;
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await fetch('/ready/' + screen, { method: 'POST' });
})().catch(error => fetch('/capture-error', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ screen: new URLSearchParams(location.search).get('screen'), message: error.message }) }));
