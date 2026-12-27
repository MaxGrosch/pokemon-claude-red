// The game saves itself, in family mode only: without EARLIER STATE (tools/history.py) one wrong turn would be saved for good.
//   when    30 seconds after the last save, sooner after a battle or on another map, and then at the next safe moment: the hook
//           in Overworld.update() is only reached when the player stands still in the world and nothing else is going on
//   where   in this browser at once, in the account at most every 30 seconds. The game never waits for either
//   whose   only a game that already has its place: after CONTINUE, after SAVE, or a new one where there was none before
// It draws no random numbers and changes nothing but the save, so a game runs the same with it and without.
// The other half, sending and the question which state counts, is in src/game/cloudsave.js. Tests: tools/autosavetest.js
(function (G) {
  'use strict';
  const { hex } = G.gfx, P = G.PAL;
  const EVERY = 30000, SOON = 10000, AWAY = 120000, SHOWN = 1000;
  // what the browser brings (src/game/cloudsave.js); tests bring their own
  const env = { now: () => Date.now(), ready: () => false, vacant: async () => false, unsent: () => false, send: async () => ({ ok: false }), settle: null, tell() {}, loggedIn: () => true };

  // off: this game has no place of its own (yet) · armed: waiting for the next time · due: saves at the next safe moment
  // sending: the account is getting it, the game goes on · conflict: another device or tab has this game now, the player has to say
  const NEXT = { off: ['armed'], armed: ['due', 'conflict', 'off'], due: ['armed', 'sending', 'conflict', 'off'], sending: ['armed', 'conflict', 'off'], conflict: ['armed', 'off'] };
  let state = 'off', run = 0;       // run: which game this is about. An answer for an earlier one is dropped
  let last = 0, sentAt = 0, soon = false, place = null;
  let mine = null, known = null;    // the save as this page last wrote or loaded it; the same without its clocks
  let failing = 0, told = {}, reply = null, trouble = null, shownAt = -SHOWN; // trouble: 'away', 'full': it goes on, but the player should know

  function go(to) {
    if (state === to) return;
    if (!NEXT[state].includes(to)) throw new Error('autosave: ' + state + ' -> ' + to);
    state = to;
  }
  const slot = () => G.slots.get(G.edition.current(), 'save');
  const content = text => text.replace(/"(playTime|savedAt)":\d+/g, ''); // on the finished text: turning a full game into text is most of the work, so it's done once
  const wanted = () => !!G.state && G.state.options.autosave !== false;
  function once(what, text) { if (!told[what]) { told[what] = true; env.tell(text()); } }

  function arm() {
    if (state === 'armed') return;
    run++; reply = null; go('armed'); // whatever is still on its way was about the time before
  }
  function stop() { run++; if (state !== 'off') go('off'); mine = known = reply = trouble = null; failing = 0; soon = false; told = {}; shownAt = -SHOWN; }
  // a game starts. fresh: a NEW GAME, which only gets the place if there is none in it, here and in the account
  function begin(fresh) {
    stop(); last = env.now(); sentAt = -EVERY; place = G.state.map;
    if (!fresh) { mine = slot(); known = content(JSON.stringify(G.packSave())); arm(); return; }
    const now = run;
    env.vacant().then(ok => { if (ok && now === run && state === 'off' && !slot()) arm(); }, () => {});
  }
  // every save comes by here, also the player's own: from then on this game has its place
  function wrote(text, ok) {
    if (!ok) return;
    mine = text; known = content(text); last = env.now(); soon = false; place = G.state.map; if (trouble === 'full') trouble = null;
  }

  // what the hook doesn't rule out by itself. Moved boulders would be back where they started, and could lock the player in
  function safe() {
    const ow = G.ow, p = ow && ow.player;
    return !!p && G.engine.top() === ow && !G.scriptRunning && !(G.fadeLevel > 0) && !ow.locks && !p.moving && !p.spinning && !ow.moved && !(G.glitch && G.glitch.blocked()) && G.state.party.length > 0;
  }
  // → false when this browser isn't the place to save any more, or has no room
  function save() {
    if (slot() !== mine) { go('conflict'); once('tab', () => G.T('This game is open in another tab, too. AUTOSAVE is off here until you choose SAVE.')); return false; }
    const data = G.packSave(), text = JSON.stringify(data); if (content(text) === known) { last = env.now(); soon = false; place = G.state.map; return true; } // a phone left lying around writes nothing
    if (!G.saveTransfer.validSave(data)) return false;
    if (!G.writeSave(data, text)) { trouble = 'full'; last = env.now(); once('full', () => G.T('This browser has no room to save the game. Your game goes on, but it is not saved.')); return false; }
    shownAt = env.now(); return true;
  }
  function send() {
    const now = run; sentAt = env.now(); go('sending');
    Promise.resolve().then(() => env.send()).catch(() => null).then(r => {
      if (now !== run) return;
      if (r && r.status === 409) { reply = r; go('conflict'); return; }
      if (r && r.ok) { failing = 0; told.away = false; if (trouble === 'away') trouble = null; } else failing = failing || env.now();
      go('armed');
    });
  }
  const mayBeSent = () => env.now() - sentAt >= EVERY && env.unsent();

  // called by Overworld.update() whenever the player stands still in the world and could walk on
  function tick() {
    if (state === 'off' || !env.ready() || !wanted()) return;
    const now = env.now();
    if (state === 'conflict') { if (reply && safe()) { const r = reply, mineNow = run; reply = null; G.spawnScript((function* () { const x = yield* env.settle(r); if (x && x.ok && mineNow === run) { arm(); last = env.now(); } })(), 'autosave'); } return; }
    if (place !== G.state.map) soon = true;
    place = G.state.map;
    if (now < last) last = now; // the clock was set back
    if (failing && now - failing >= AWAY) { trouble = trouble || 'away'; once('away', () => env.loggedIn() ? G.T("The family computer can't be reached. Your game is saved on this device and sent later.") : G.T('Please log in again: choose SAVE. Until then your game is saved on this device only.')); }
    if (now - last < (soon ? SOON : EVERY)) return;
    if (state === 'armed') go('due');
    if (!safe()) return;
    const ok = save();
    if (state === 'due') { if (ok && mayBeSent()) send(); else go('armed'); }
  }
  // the page goes out of sight, maybe for good: a phone doesn't ask again
  function hide() {
    if (state === 'off' || state === 'conflict' || !env.ready() || !wanted() || !G.ow) return;
    if (safe()) save();
    if (state === 'conflict') return;
    if (state === 'sending') { if (env.unsent()) env.send(); return; } // after the one that is on its way
    if (env.unsent()) { if (state === 'armed') go('due'); send(); } else if (state === 'due') go('armed');
  }

  // before the page is loaded again (src/game/update.js) → is everything up to now saved in this browser?
  function flush() {
    if (!G.state) return true;
    if (state !== 'off' && state !== 'conflict' && env.ready() && wanted() && safe() && save()) return true;
    const s = slot(); return !!s && content(s) === content(JSON.stringify(G.packSave())); // saved by the player just now
  }

  // a disk in the corner: for a second after each save, and with a red mark for as long as something is wrong
  const DISK = ['.XXXXXXXX..', 'XbbwwwwbbX.', 'XbbwwXwbbbX', 'XbbwwXwbbbX', 'XbbwwwwbbbX', 'XbbbbbbbbbX', 'XbwwwwwwwbX', 'XbwggggwwbX', 'XbwwwwwwwbX', 'XbwggggwwbX', '.XXXXXXXXX.'];
  const INKS = { X: P.outline, b: hex('#4a78d8'), w: hex('#f8f8f0'), g: hex('#9098b0') };
  const warns = () => state === 'conflict' || !!trouble;
  function draw(s) {
    if (state === 'off' || !G.ow || G.engine.top() !== G.ow || G.fadeLevel > 0 || !wanted() || !env.ready()) return;
    const age = env.now() - shownAt, warn = warns(); if (!warn && !(age >= 0 && age < SHOWN)) return;
    DISK.forEach((r, y) => [...r].forEach((c, x) => { if (INKS[c]) s.pset(304 + x, 164 + y, INKS[c]); }));
    if (warn) { s.rect(300, 160, 8, 9, P.outline); s.rect(301, 161, 6, 7, hex('#e03838')); s.rect(303, 162, 2, 3, P.white); s.rect(303, 166, 2, 1, P.white); }
  }
  const prevPost = G.postDraw;
  G.postDraw = function (s) { draw(s); if (prevPost) prevPost(s); };
  const runBattle = G.runBattle;
  G.runBattle = function () { soon = true; return runBattle.apply(this, arguments); };
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });

  G.autosave = { env, tick, begin, arm, stop, wrote, hide, flush, safe, warns, NEXT, get state() { return state; }, get trouble() { return trouble; } };
})(window.G);
