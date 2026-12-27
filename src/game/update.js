// Tells players of the family server that there's a new version. A page only gets one when it's loaded, and an app on a
// phone may stay open for days. tools/family.py writes the same content hash into the page and into version.json.
// The page is never reloaded by itself: it could be in the middle of a battle. A tap saves first, then loads.
(function (G) {
  'use strict';
  if (typeof document === 'undefined' || !document.querySelector) return;
  const meta = document.querySelector('meta[name="version"]'), box = document.getElementById('update'); if (!meta || !box) return;
  const EVERY = 5 * 60000, WAIT = 4000, SURE = 8000;
  const [go, later] = box.querySelectorAll('button'), lead = box.querySelector('span'), text = box.querySelector('b');
  let found = false, put = false, busy = false, sure = 0, timer = null; // put: put off until the player comes back; sure: until then a second tap loads unsaved
  const wait = ms => new Promise(r => setTimeout(r, ms));

  const playing = () => !!G.ow && G.engine.top() === G.ow && !G.scriptRunning;
  const atTitle = () => { const s = G.engine.scenes; return !!s.length && s.length < 3 && !!s[0].isTitle; }; // the title or its menu
  function show() {
    const on = found && !put && (busy || playing() || atTitle()); // never over a battle, a text or a quiz
    if (sure && Date.now() > sure) sure = 0;
    lead.textContent = sure ? G.T('Not everything is saved. Choose SAVE first!') : G.T('New version of the game');
    text.textContent = busy ? G.T('Saving...') : sure ? G.T('Load anyway') : G.T('Tap to load');
    box.hidden = !on; if (!on) sure = 0;
    if (found && !timer) timer = setInterval(show, 500);
    if (!found) { clearInterval(timer); timer = null; }
  }
  async function check() {
    try {
      const r = await fetch('version.json', { cache: 'no-store' }), v = r.ok && (await r.json()).version;
      if (typeof v === 'string' && v) { found = v !== meta.content; show(); }
    } catch (e) {} // the server is away or just starting: next time
  }

  async function load() {
    if (busy) return;
    const A = G.autosave;
    if (!sure && G.ow) {
      busy = true; show();
      let ok = false; for (let i = 0; i < 20 && !(ok = A.flush()); i++) await wait(50); // a step to the next square may have to end first
      // the account gets it now if it's quick; otherwise the new page sends it
      if (ok && A.env.ready() && A.env.unsent()) { await Promise.race([Promise.resolve(A.env.send()).catch(() => null), wait(WAIT)]); ok = A.flush(); for (let i = 0; i < 20 && !ok; i++) { await wait(50); ok = A.flush(); } }
      busy = false;
      if (!ok) { sure = Date.now() + SURE; show(); return; }
    }
    location.reload();
  }
  go.addEventListener('click', () => { go.blur(); load(); });
  later.setAttribute('aria-label', G.T('Close'));
  later.addEventListener('click', () => { put = true; show(); });
  for (const ev of ['pointerdown', 'pointermove']) box.addEventListener(ev, e => e.stopPropagation()); // not the game's pointer

  const back = () => { if (!document.hidden) { put = false; show(); check(); } };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', e => { if (e.persisted) back(); });
  setInterval(() => { if (!document.hidden) check(); }, EVERY);
  G.update = { check };
})(window.G);
