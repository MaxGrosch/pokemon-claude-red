// CONTROLS: which keys press which button, and how the on-screen pad is laid out. The settings belong to the player, not to
// the adventure: with an account they live on the server (GET/PUT api/settings) and follow to any device, without one they
// stay in this browser. Each player keeps a copy here, so the game starts with the right keys before, or without, an answer.
// Keys are stored by position (KeyboardEvent.code) and shown as the letter printed on them, so QWERTZ players read "Y".
(function (G) {
  'use strict';
  const { hex } = G.gfx, P = G.PAL, F = G.font;
  const RED = hex('#c04040'), DIM = hex('#8a7a60'), HILITE = hex('#f8e0c0');
  const BTN = G.input.BTN, SLOTS = 3;
  const NAME = { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', a: 'A: TALK, OK', b: 'B: BACK, RUN', start: 'START: MENU', select: 'SELECT' };
  const nameOf = b => G.T(b.toUpperCase());
  const FIXED = G.input.FIXED; // code → button: always work and can't be given away, so nobody can lock themselves out
  const NEEDED = ['a', 'select']; // buttons without a fixed key must keep one of their own
  // Ctrl, Alt and Meta belong to the browser's shortcuts, T opens the chat in the SOCIAL ZONE
  const allowed = c => typeof c === 'string' && /^(Key[A-Z]|Digit\d|Numpad\w{1,14}|F\d{1,2}|Shift(Left|Right)|Space|Tab|Backspace|CapsLock|Insert|Delete|Home|End|PageUp|PageDown|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash|Intl\w{1,12})$/.test(c) && c !== 'KeyT' && !/^F(5|11|12)$/.test(c);

  const PRESETS = {
    STANDARD: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], a: ['KeyZ', 'KeyJ', 'Space'], b: ['KeyX', 'KeyK', 'Backspace'], start: [], select: ['KeyC', 'ShiftLeft', 'ShiftRight'] },
    WASD: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], a: ['KeyK', 'Space', 'KeyE'], b: ['KeyJ', 'ShiftLeft'], start: ['KeyI'], select: ['KeyL', 'KeyQ'] },
    'LEFT-HANDED': { up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'], a: ['KeyF', 'Space'], b: ['KeyD', 'ShiftLeft'], start: ['KeyE'], select: ['KeyS'] },
  };
  const SIZES = ['S', 'M', 'L'];
  const defaults = () => ({ v: 1, keys: JSON.parse(JSON.stringify(PRESETS.STANDARD)), touch: { size: 'M', left: false, buzz: true } });

  // anything → settings that can be played with: known buttons and keys only, no key twice, no needed button left without one
  function normalise(s) {
    const out = defaults(), t = (s && s.touch) || {}, used = new Set();
    if (s && s.keys && typeof s.keys === 'object') {
      for (const b of BTN) out.keys[b] = (Array.isArray(s.keys[b]) ? s.keys[b] : []).filter(c => allowed(c) && !used.has(c) && used.add(c)).slice(0, SLOTS);
      if (NEEDED.some(b => !out.keys[b].length)) out.keys = defaults().keys;
    }
    if (SIZES.includes(t.size)) out.touch.size = t.size;
    out.touch.left = t.left === true; out.touch.buzz = t.buzz !== false;
    return out;
  }
  const ownerOf = (keys, code) => BTN.find(b => keys[b].includes(code)) || null;
  // Put a key in a slot. A key already in use swaps places with the one it replaces, or moves over into an empty slot.
  // → { keys, from } with `from` the button it came from, or { error }. Changes nothing itself
  function assign(keys, btn, slot, code) {
    if (typeof FIXED[code] === 'string') return { error: 'fixed' };
    if (!allowed(code)) return { error: 'reserved' };
    const k = JSON.parse(JSON.stringify(keys)), from = ownerOf(k, code), old = k[btn][slot] || null;
    if (old === code) return { keys: k, from: null };
    if (from) {
      const at = k[from].indexOf(code);
      if (old) k[from][at] = old; else k[from].splice(at, 1);
      if (from !== btn && !k[from].length && NEEDED.includes(from)) return { error: 'needed', from };
    }
    if (old) k[btn][slot] = code; else k[btn].push(code);
    return { keys: k, from: from === btn ? null : from };
  }
  function remove(keys, btn, slot) {
    const k = JSON.parse(JSON.stringify(keys));
    if (NEEDED.includes(btn) && k[btn].length < 2) return { error: 'needed' };
    k[btn].splice(slot, 1); return { keys: k };
  }

  // ---------------- what a key is called ----------------
  // The browser only tells what a key prints when it's pressed (or, on https and localhost, all at once): remember it
  const LABELS = 'claudered_keylabels';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  let labels = {}; try { labels = JSON.parse(ls.get(LABELS) || '{}') || {}; } catch (e) {}
  const german = typeof navigator !== 'undefined' && /^de/i.test(navigator.language || '');
  const GUESS = german ? { KeyY: 'Z', KeyZ: 'Y', Semicolon: 'Ö', Quote: 'Ä', BracketLeft: 'Ü', Minus: 'ß', Slash: '-' } : {};
  const WORDS = { Space: 'SPACE', Backspace: 'BACKSP', ShiftLeft: 'L SHIFT', ShiftRight: 'R SHIFT', CapsLock: 'CAPS', PageUp: 'PG UP', PageDown: 'PG DN', Insert: 'INS', Delete: 'DEL', ArrowUp: '▲', ArrowDown: '▼', Enter: 'ENTER', Escape: 'ESC' };
  function learn(code, key) {
    if (!/^(Key|Digit|Minus|Equal|Bracket|Semicolon|Quote|Back[qs]|Comma|Period|Slash|Intl)/.test(code) || !key || key.length !== 1) return;
    const up = key === 'ß' ? key : key.toUpperCase();
    if (!/^[A-ZÄÖÜß0-9.,\-+]$/.test(up) || labels[code] === up) return; // the game's font has no other signs
    labels[code] = up; ls.set(LABELS, JSON.stringify(labels));
  }
  const keyName = code => WORDS[code] || labels[code] || GUESS[code] || (/^Key|^Digit/.test(code) ? code.slice(-1) : code.replace('Numpad', 'NUM ').replace('Bracket', 'BR ').toUpperCase().slice(0, 9));
  if (typeof navigator !== 'undefined' && navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => m.forEach((key, code) => learn(code, key)), () => {});
  G.input.onCode = learn;

  // ---------------- whose settings ----------------
  const CACHE = id => 'claudered_controls_' + id; // '' = playing without an account
  let id = '', api = null, dirty = false, cur = defaults(), timer = null, sending = false, seq = 0;
  function apply() { G.input.setBindings(cur.keys); G.touchPrefs = cur.touch; if (G.relayout) G.relayout(); }
  function read(who) { try { const c = JSON.parse(ls.get(CACHE(who)) || 'null'); return c && c.s ? { s: normalise(c.s), dirty: !!c.dirty } : null; } catch (e) { return null; } }
  function store() { ls.set(CACHE(id), JSON.stringify({ s: cur, dirty })); }
  function use(c) { cur = c ? c.s : defaults(); dirty = !!(c && c.dirty); apply(); }

  // One upload at a time, a moment after the last change. `seq` tells whether something changed while it was on its way;
  // what doesn't arrive stays marked and is sent at the next start or login
  function send(delay) {
    clearTimeout(timer);
    if (!api || !dirty) return;
    timer = setTimeout(() => { if (sending) send(300); else upload(); }, delay);
  }
  async function upload() {
    const who = id, n = seq; sending = true;
    const r = await api('settings', 'PUT', { settings: cur });
    sending = false;
    if (who !== id) return;
    if (r.ok && n === seq) { dirty = false; store(); } else if (r.ok) send(300);
  }
  async function flush() { clearTimeout(timer); if (api && dirty) await upload(); } // before logging out
  function change(part) { cur = normalise(Object.assign({}, cur, part)); seq++; dirty = true; store(); apply(); send(700); }

  // called by cloudsave.js at the start and whenever somebody logs in or out. fresh: the account was made just now
  async function player(who, call, fresh) {
    clearTimeout(timer);
    const guest = id === '' ? cur : null, guestChanged = guest && JSON.stringify(guest) !== JSON.stringify(defaults());
    id = who || ''; api = who ? call : null; seq++;
    if (fresh && guestChanged) { cur = guest; dirty = true; store(); apply(); return send(0); } // set up before signing up: it's theirs
    use(read(id));
    if (!api) return;
    if (dirty) return send(0); // changed here and never sent: that's the latest
    const n = seq, r = await api('settings', 'GET');
    if (who !== id || n !== seq || !r.ok) return; // someone else by now, or a change made while waiting
    use({ s: normalise(r.settings), dirty: false }); store();
  }
  use(read(''));
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', () => send(0));

  // ---------------- the keyboard screen ----------------
  const COLS = [130, 192, 254], ROW0 = 27, RH = 13;
  class KeysScreen {
    constructor() { this.opaque = true; this.done = false; this.t = 0; this.row = 4; this.col = 0; this.wait = null; this.busy = false; this.note = ''; }
    rows() { return BTN.length + 1; }
    update(f) {
      this.t++; if (!f || this.busy) return;
      const I = G.input, Pt = G.pointer;
      if (this.wait) { // the next key goes to the chosen slot, whatever it does otherwise
        const c = this.wait.code; if (!c) { if (Pt && (Pt.pressed || Pt.rpressed)) { Pt.consume(); this.stop(G.T('Nothing changed.')); } if (I.pressed.a || I.pressed.b) this.stop(G.T('Nothing changed.')); return; } // the touch pad or a gamepad: no key is coming
        this.stop(''); if (c !== 'Escape') this.put(c); return;
      }
      if (Pt && (Pt.moved || Pt.pressed) && Pt.inside) {
        const r = Math.floor((Pt.y - ROW0 + 2) / RH), c = COLS.findIndex(x => Pt.x >= x - 4 && Pt.x < x + 58);
        if (r >= 0 && r < BTN.length && c >= 0) { this.row = r; this.col = c; }
        else if (Pt.in(100, 134, 120, 14)) this.row = BTN.length;
        else if (Pt.pressed) Pt.consume();
      }
      const was = this.row * 9 + this.col, n = this.rows();
      if (I.repeat('up')) this.row = (this.row + n - 1) % n; if (I.repeat('down')) this.row = (this.row + 1) % n;
      if (I.repeat('left')) this.col = (this.col + SLOTS - 1) % SLOTS; if (I.repeat('right')) this.col = (this.col + 1) % SLOTS;
      if (this.row * 9 + this.col !== was) { this.note = ''; if (G.sfx) G.sfx('cursor'); }
      if (I.pressed.b) { this.done = true; return; }
      if (!I.pressed.a) return;
      if (G.sfx) G.sfx('select');
      if (this.row === BTN.length) { this.done = true; return; }
      if (cur.keys[BTN[this.row]][this.col]) { this.busy = true; G.spawnScript(this.edit(), 'keys'); } else this.listen();
    }
    *edit() {
      try {
        const r = yield* G.choose(['CHANGE', 'REMOVE', 'CANCEL'], { x: 214, y: 60, w: 100 });
        if (r === 0) this.listen();
        if (r === 1) { const x = remove(cur.keys, BTN[this.row], this.col); if (x.error) this.note = G.T('This button needs at least one key.'); else { change({ keys: x.keys }); this.note = G.T('Removed.'); } }
      } finally { this.busy = false; }
    }
    listen() { const w = this.wait = { code: null }; this.note = ''; G.input.capture(c => { w.code = c; }); }
    stop(note) { this.wait = null; this.note = note; G.input.capture(null); }
    put(code) {
      const btn = BTN[this.row], x = assign(cur.keys, btn, this.col, code), k = keyName(code);
      if (x.error) { this.note = x.error === 'fixed' ? G.T('{0} always does the same. Pick another key.', k) : x.error === 'needed' ? G.T('{0} is the last key of {1}.', k, nameOf(x.from)) : G.T("That key can't be used. Pick another one."); if (G.sfx) G.sfx('cursor'); return; }
      change({ keys: x.keys }); this.col = Math.max(0, cur.keys[btn].indexOf(code));
      this.note = x.from ? G.T('{0} was {1} before. Swapped!', k, nameOf(x.from)) : G.T('{0} is set.', k); if (G.sfx) G.sfx('select');
    }
    draw(s) {
      G.menuBg(s, '#6a9ae0', '#5a88d0', this.t);
      G.ui.frame(s, 4, 4, 312, 146); G.ui.text(s, G.T('KEYBOARD'), 14, 10, RED);
      BTN.forEach((b, r) => {
        const y = ROW0 + r * RH; G.ui.text(s, G.T(NAME[b]), 14, y);
        COLS.forEach((x, c) => {
          const on = r === this.row && c === this.col, code = cur.keys[b][c], str = on && this.wait ? (Math.floor(this.t / 16) % 2 ? '...' : '') : code ? keyName(code) : '-';
          if (on) { s.rect(x - 4, y - 2, 60, RH, HILITE); G.ui.cursor(s, x - 3, y, this.t); }
          G.ui.text(s, str, x + 6, y, code ? undefined : DIM);
        });
      });
      const last = this.row === BTN.length; if (last) { s.rect(130, 133, 60, 13, HILITE); G.ui.cursor(s, 134, 135, this.t); } G.ui.text(s, G.T('DONE'), 146, 135);
      G.ui.frame(s, 4, 152, 312, 25, 'gray');
      G.ui.text(s, this.wait ? G.T('Press the new key for {0}. ESC: cancel', nameOf(BTN[this.row])) : this.note || G.T('Arrows, ENTER and ESC always work, too.'), 12, 160, this.note ? RED : undefined);
    }
  }

  function* pad() {
    let sel = 0;
    for (;;) {
      const t = cur.touch, rows = [['SIZE: ' + { S: 'SMALL', M: 'NORMAL', L: 'LARGE' }[t.size], () => ({ size: SIZES[(SIZES.indexOf(t.size) + 1) % 3] })],
        ['LEFT-HANDED: ' + (t.left ? 'ON' : 'OFF'), () => ({ left: !t.left })]];
      if (typeof navigator !== 'undefined' && navigator.vibrate) rows.push(['VIBRATION: ' + (t.buzz ? 'ON' : 'OFF'), () => ({ buzz: !t.buzz })]);
      rows.push(['BACK']);
      const r = yield* G.choose(rows.map(x => x[0]), { x: 120, y: 30, w: 190, sel });
      if (r < 0 || !rows[r][1]) return;
      sel = r; change({ touch: Object.assign({}, t, rows[r][1]()) });
    }
  }
  function* presets() {
    const names = Object.keys(PRESETS), r = yield* G.choose(names.concat('CANCEL'), { x: 170, y: 40, w: 140 });
    if (r < 0 || r === names.length || !(yield* G.ask(G.T('Replace your keys with {0}?', names[r])))) return;
    change({ keys: PRESETS[names[r]] });
  }
  G.controlsMenu = function* () {
    let sel = 0;
    for (;;) {
      const keys = [['KEYBOARD', () => G.engine.run(new KeysScreen())], ['KEY PRESETS', presets]], touch = [['TOUCH PAD', pad]];
      const rows = (G.touchUI ? touch.concat(keys) : keys.concat(touch)).concat([['RESET ALL', function* () { if (yield* G.ask(G.T('Back to the original controls?'))) change(defaults()); }], ['BACK']]);
      const r = yield* G.choose(rows.map(x => x[0]), { x: 120, y: 30, w: 190, sel });
      if (r < 0 || !rows[r][1]) return;
      sel = r; yield* rows[r][1]();
    }
  };

  // the first key of a button, for hints on screen
  const hint = btn => cur.keys[btn].length ? keyName(cur.keys[btn][0]) : 'ENTER';
  G.controls = { PRESETS, normalise, assign, remove, allowed, keyName, learn, hint, player, flush, change, KeysScreen, get: () => cur, state: () => ({ id, dirty }) };
})(window.G);
