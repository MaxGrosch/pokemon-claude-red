// The full screen button of the touch layout. src/game/touchpad.js gives it a place, the browser decides about the rest:
// it only allows full screen straight from a tap, so this is a real button and no row in a menu, which the game loop reads
// a frame later. iPhones have no full screen for pages: there the button tells how to install the game as an app instead.
(function (G) {
  'use strict';
  if (typeof document === 'undefined' || !document.getElementById) return;
  const btn = document.getElementById('fs-btn'), hint = document.getElementById('fs-hint'); if (!btn || !hint) return;
  const root = document.documentElement, lead = hint.querySelector('span'), text = hint.querySelector('b'), close = hint.querySelector('button');
  const mq = m => window.matchMedia ? matchMedia('(display-mode: ' + m + ')') : { matches: false };
  const standalone = mq('standalone'), full = mq('fullscreen');
  // display-mode is "fullscreen" for the installed app, but also after a tap on this very button
  const isApp = () => navigator.standalone === true || standalone.matches || (full.matches && !document.fullscreenElement);

  function say(a, b) { lead.textContent = a; text.textContent = b; hint.hidden = false; }
  const refused = () => say('', G.T("Full screen isn't available here."));
  function toggle() {
    if (!hint.hidden) { hint.hidden = true; return; }
    if (!document.fullscreenElement && !root.requestFullscreen) return say(G.T('Full screen as an app:'), G.T('Share → Add to Home Screen'));
    try {
      const p = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: 'hide' });
      if (p && p.catch) p.catch(refused);
    } catch (e) { refused(); }
  }
  btn.addEventListener('click', () => { toggle(); btn.blur(); }); // without the focus, ENTER and SPACE stay the game's
  close.setAttribute('aria-label', G.T('Close'));
  close.addEventListener('click', () => { hint.hidden = true; });
  // the hint lies over the screen: fingers on it are not the game's pointer
  for (const e of [btn, hint]) for (const ev of ['pointerdown', 'pointermove']) e.addEventListener(ev, x => x.stopPropagation());

  function update() {
    const on = !!document.fullscreenElement;
    btn.classList.toggle('on', on); btn.setAttribute('aria-label', G.T(on ? 'Exit full screen' : 'Full screen'));
    if (on) hint.hidden = true;
  }
  document.addEventListener('fullscreenchange', update); update(); // also when the back gesture ended it
  for (const m of [standalone, full]) if (m.addEventListener) m.addEventListener('change', () => G.relayout && G.relayout());

  G.fullscreenButton = {
    W: 40, H: 32,
    // whether the layout needs a place for it
    shown() { const on = !!G.touchUI && !isApp(); btn.hidden = !on; if (!on) hint.hidden = true; return on; },
    put(x, y) { btn.style.left = Math.round(x) + 'px'; btn.style.top = Math.round(y) + 'px'; },
  };
})(window.G);
