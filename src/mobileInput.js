export const composerBridge = import.meta.env.MODE === 'mobile' ? window.webkit?.messageHandlers?.anycordComposer : null;

export function observeKeyboard() {
  const root = document.documentElement;
  function setKeyboard(height) {
    root.toggleAttribute('data-keyboard', height > 0);
    if (height >= 150) root.style.setProperty('--last-keyboard-height', Math.round(height) + 'px');
  }
  if (composerBridge) {
    // UIKit already sizes the web view to the space above the docked keyboard.
    window.addEventListener('anycord-keyboard', event => setKeyboard(event.detail));
    return;
  }
  const viewport = window.visualViewport;
  if (!viewport || !matchMedia('(any-pointer: coarse)').matches) return;
  let width = window.innerWidth;
  let restingHeight = viewport.height;
  function measure() {
    const editable = document.activeElement?.matches('input:not([type=button]):not([type=file]), textarea, [contenteditable=true]');
    if (width !== window.innerWidth) { width = window.innerWidth; restingHeight = window.innerHeight; }
    const height = Math.max(window.innerHeight, restingHeight) - viewport.height;
    const open = viewport.scale === 1 && height > 90 && (editable || root.hasAttribute('data-keyboard'));
    if (!open && !editable) restingHeight = viewport.height;
    setKeyboard(open ? height : 0);
    if (open) {
      root.style.setProperty('--input-viewport', Math.round(viewport.height) + 'px');
      root.style.setProperty('--input-top', Math.round(viewport.pageTop) + 'px');
    } else {
      root.style.removeProperty('--input-viewport');
      root.style.removeProperty('--input-top');
    }
  }
  viewport.addEventListener('resize', measure);
  viewport.addEventListener('scroll', measure);
  window.addEventListener('resize', measure);
  document.addEventListener('focusin', measure);
  document.addEventListener('focusout', () => requestAnimationFrame(measure));
}
