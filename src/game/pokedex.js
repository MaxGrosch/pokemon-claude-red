// The POKéDEX: the list by number or by area, and an entry with a second page that shows where the POKéMON lives.
// What lives where comes from src/game/habitat.js, the map from src/game/townmap.js. Names of POKéMON the player hasn't
// seen are never shown. Plan: docs/plans/alltag-und-pokedex.md
(function (G) {
  'use strict';
  const { hex, shade } = G.gfx;
  const P = G.PAL, F = G.font;
  const INK = hex('#3a3a4c'), RED = hex('#c04040'), GREEN = hex('#2f8f4e'), DIM = hex('#7a7a90'), HILITE = hex('#f8e0c0');
  const dex = () => G.state.dex, seen = sp => !!dex().seen[sp], caught = sp => !!dex().caught[sp];
  const UNSEEN = '----------', nameOf = sp => seen(sp) ? G.speciesName(sp) : UNSEEN;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const blip = () => G.sfx && G.sfx('cursor');
  const small = (s, str, x, y, c) => F.drawSmall(s, str, x, y, c === undefined ? INK : c);
  const smallRight = (s, str, x, y, c) => small(s, str, x - F.measureSmall(str), y, c);
  // the row under the pointer, or -1; a click beside the rows is swallowed by the caller
  const rowAt = (x, y, w, h, n) => { for (let i = 0; i < n; i++) if (G.pointer.in(x, y + i * h, w, h)) return i; return -1; };
  const pointing = () => { const Pt = G.pointer; return Pt && Pt.inside && (Pt.moved || Pt.pressed); };

  // ---------------- words ----------------
  const HOW = { grass: () => G.T('GRASS'), cave: () => G.T('CAVE'), inside: () => G.T('INDOORS'), water: () => G.T('WATER'), static: () => G.T('ONLY ONE'), super: () => G.itemName('SUPER_ROD') };
  const levels = e => G.T('Lv{0}', e.min === e.max ? e.min : e.min + '-' + e.max);
  const percent = (lo, hi) => { const r = v => Math.max(1, Math.round(v)); return (r(lo) === r(hi) ? r(hi) : r(lo) + '-' + r(hi)) + '%'; };
  const metAs = e => HOW[e.how]() + '  ' + levels(e) + (e.how === 'static' ? '' : '  ' + percent(e.lo, e.hi));
  const town = at => G.mapDisplayName(G.maps.getMap(at));
  // a row of the habitat page: { title, sub, marks }
  function wayRow(w) {
    const marks = w.at ? [{ map: w.at }] : [];
    switch (w.kind) {
      case 'rod': return { title: G.itemName(w.item), sub: G.T('ANY WATER') + '  ' + levels(w) + '  ' + percent(w.pct, w.pct), marks };
      case 'starter': return { title: town(w.at), sub: G.T('FIRST POKéMON'), marks };
      case 'gift': return { title: town(w.at), sub: G.T('GIFT'), marks };
      case 'fossil': return { title: town(w.at), sub: G.T('FROM {0}', G.itemName(w.item)), marks };
      case 'trade': return { title: town(w.at), sub: G.T('TRADE FOR {0}', nameOf(w.give)), marks };
      case 'prize': return { title: town(w.at), sub: G.T('GAME CORNER: {0} COINS', w.cost), marks };
      case 'egg': return { title: town(w.at), sub: G.T('EGG OF {0}', nameOf(w.from)), marks };
      case 'edition': return { title: G.T(G.edition.info(w.ed).title), sub: G.T('ONLY THERE - TRADE FOR IT'), marks };
      default: return { title: nameOf(w.from), sub: w.by === 'level' ? G.T('EVOLVES AT Lv{0}', w.level) : w.by === 'item' ? G.T('EVOLVES WITH {0}', G.itemName(w.item)) : G.T('EVOLVES WHEN TRADED'), marks };
    }
  }
  function habitatRows(sp) {
    const { spots, ways } = G.habitat.of(sp);
    return spots.map(e => ({ title: e.area.name, sub: metAs(e), marks: e.area.doors })).concat(ways.map(wayRow));
  }

  // ---------------- an entry ----------------
  // tabs: leave room for them at the top right
  function drawEntry(s, sp, t, tabs) {
    const d = G.DATA.species[sp], own = caught(sp), y = tabs ? 6 : 0;
    G.menuBg(s, '#e8e0c8', '#dcd2b8', t);
    G.ui.frame(s, 4, 4, 312, 100, 'red');
    s.blit(G.pokeSprite(sp, 'front'), 16, 22);
    G.ui.text(s, G.T('No.{0}  {1}', String(d.dex).padStart(3, '0'), d.name), 100, 16 + y);
    G.ui.text(s, G.T('{0} POKéMON', d.cat || '???'), 100, 34 + (y >> 1));
    if (own) {
      const [h, w] = d.metric || [0, 0], dec = n => (n / 10).toFixed(1).replace('.', ','); // metric: src/core/i18n.js
      G.ui.text(s, d.metric ? G.T('HT  {0} m', dec(h)) : `HT  ${d.ht[0]}'${String(d.ht[1]).padStart(2, '0')}"`, 100, 54);
      G.ui.text(s, d.metric ? G.T('WT  {0} kg', dec(w)) : `WT  ${(d.wt / 10).toFixed(1)} lb`, 100, 70);
    }
    d.types.forEach((ty, i) => { const c = hex(G.TYPE_COL[ty]); s.rect(220 + i * 46, 54, 42, 12, P.outline); s.rect(221 + i * 46, 55, 40, 10, c); F.draw(s, G.typeName(ty), 223 + i * 46, 56, P.white, shade(c, -0.4)); });
    G.ui.frame(s, 4, 106, 312, 70);
    const txt = own ? ((G.DEX_TEXT && G.DEX_TEXT[sp]) || '') : G.T('No further data. Catch this POKéMON to learn more.');
    F.wrap(txt, 290).slice(0, 4).forEach((l, i) => G.ui.text(s, l, 14, 114 + i * 14));
  }
  // one page, as shown after a catch and by the story
  G.dexPage = function* (sp) {
    yield* G.engine.run({ opaque: true, t: 0, done: false, update(f) { this.t++; if (f && this.t > 10 && (G.input.pressed.a || G.input.pressed.b)) this.done = true; }, draw(s) { drawEntry(s, sp, this.t); } });
  };

  // From the list: left/right turn between the two pages, A plays the cry. On the first page up/down go to the next entry of
  // `list`, on the second they go through the places. → { sp, tab } as it was left
  const TABS = ['entry', 'habitat'], TAB_X = 186, TAB_Y = 9, TAB_W = 60, TAB_H = 13, ROWS = 5, ROW_Y = 53, ROW_H = 24;
  class Entry {
    constructor(sp, tab, list) { this.list = list; this.tab = tab; this.opaque = true; this.t = 0; this.done = false; this.show(sp); }
    show(sp) { this.sp = sp; this.rows = null; this.sel = this.top = 0; this.cryAt = this.t + 8; } // a moment later: flicking through stays quiet
    turn(i) { i = clamp(i, 0, TABS.length - 1); if (TABS[i] !== this.tab) { this.tab = TABS[i]; blip(); } }
    places() { return this.rows || (this.rows = habitatRows(this.sp)); }
    update(f) {
      this.t++; if (this.t === this.cryAt && G.cry) G.cry(this.sp);
      if (!f) return;
      const I = G.input, Pt = G.pointer, onMap = this.tab === 'habitat';
      if (Pt && Pt.pressed) for (let i = 0; i < TABS.length; i++) if (Pt.in(TAB_X + i * 62, TAB_Y - 4, TAB_W + 2, TAB_H + 8)) { Pt.consume(); this.turn(i); return; }
      if (I.pressed.left) this.turn(0); else if (I.pressed.right) this.turn(1);
      const d = I.repeat('up') ? -1 : I.repeat('down') ? 1 : 0;
      if (onMap) {
        const n = this.places().length;
        if (pointing()) { const k = rowAt(184, ROW_Y - 2, 128, ROW_H, ROWS); if (k >= 0 && this.top + k < n) this.sel = this.top + k; }
        if (d && n) { this.sel = clamp(this.sel + d, 0, n - 1); blip(); }
        this.top = clamp(this.top, this.sel - ROWS + 1, this.sel);
      } else if (d) { const i = this.list.indexOf(this.sp) + d; if (this.list[i]) { this.show(this.list[i]); blip(); } }
      if (I.pressed.b) { this.result = { sp: this.sp, tab: this.tab }; this.done = true; } else if (I.pressed.a) { this.cryAt = -1; if (G.cry) G.cry(this.sp); }
    }
    draw(s) {
      if (this.tab === 'habitat') this.drawHabitat(s);
      else {
        drawEntry(s, this.sp, this.t, true); smallRight(s, G.T('A: CRY'), 306, 88, DIM);
        const i = this.list.indexOf(this.sp); if (i > 0) F.draw(s, '▲', 16, 90, RED); if (i < this.list.length - 1) F.draw(s, '▼', 28, 90, RED);
      }
      [G.T('ENTRY'), G.T('AREA')].forEach((label, i) => {
        const x = TAB_X + i * 62, on = TABS[i] === this.tab;
        s.rect(x, TAB_Y, TAB_W, TAB_H, P.outline); s.rect(x + 1, TAB_Y + 1, TAB_W - 2, TAB_H - 2, on ? RED : hex('#e4dfd2'));
        small(s, label, x + ((TAB_W - F.measureSmall(label)) >> 1), TAB_Y + 4, on ? P.white : INK);
      });
    }
    drawHabitat(s) {
      const rows = this.places(), mx = 8, my = Math.round((180 - G.townMap.get().H) / 2);
      G.menuBg(s, '#3a5a8a', '#34527e', this.t);
      G.townMap.draw(s, mx, my);
      const mark = (d, chosen) => {
        const p = G.townMap.at(d.map, d.x, d.y); if (!p) return;
        const x = mx + p.x, y = my + p.y, r = chosen ? 4 : 3;
        s.disc(x, y, r, P.outline); s.disc(x, y, r - 1, chosen ? hex('#f04848') : hex('#f8d048')); if (chosen) s.rect(x - 1, y - 1, 2, 2, P.white);
      };
      const cur = rows[this.sel];
      if (this.t % 32 < 22) rows.forEach(r => { if (r !== cur) r.marks.forEach(d => mark(d, false)); });
      if (cur) cur.marks.forEach(d => mark(d, true)); // the chosen place stays lit, the others blink
      if (!rows.some(r => r.marks.length)) { const t = G.T('AREA UNKNOWN'), w = F.measure(t) + 20; G.ui.frame(s, mx + 80 - (w >> 1), 78, w, 24); G.ui.text(s, t, mx + 90 - (w >> 1), 86); }
      G.ui.frame(s, 180, 4, 136, 40, 'red');
      G.ui.text(s, G.speciesName(this.sp), 190, 28);
      G.ui.frame(s, 180, 46, 136, 130);
      if (!rows.length) F.wrap(G.T('Nobody knows where it lives.'), 114).forEach((l, i) => G.ui.text(s, l, 190, 56 + i * 14));
      rows.slice(this.top, this.top + ROWS).forEach((r, k) => {
        const y = ROW_Y + k * ROW_H;
        if (this.top + k === this.sel) s.rect(185, y - 2, 126, ROW_H - 1, HILITE);
        G.ui.text(s, r.title, 190, y); small(s, r.sub, 190, y + 13);
      });
      if (this.top > 0) F.draw(s, '▲', 304, 50, RED);
      if (this.top + ROWS < rows.length) F.draw(s, '▼', 304, 164, RED);
    }
  }

  // ---------------- the two lists ----------------
  const SWITCH = [188, 144, 128, 32]; // the button to the other list, for touch and mouse; SELECT does the same
  function switched() { const Pt = G.pointer, tap = Pt && Pt.pressed && Pt.in(...SWITCH); if (tap) Pt.consume(); return tap || G.input.pressed.select; }
  function drawSwitch(s, label) {
    const [x, y, w, h] = SWITCH; G.ui.frame(s, x, y, w, h, 'gray');
    G.ui.text(s, label, x + ((w - F.measure(label)) >> 1), y + 7); const b = G.T('SELECT'); small(s, b, x + ((w - F.measureSmall(b)) >> 1), y + 20, DIM);
  }
  const ball = (s, x, y) => G.drawBall(s, x, y, 'POKE_BALL', 0);
  const numbered = () => G.DATA.dexOrder.slice(1);

  // Both end with a result: 'switch', { open, list } or null
  class ByNumber {
    constructor() { this.opaque = true; this.t = 0; this.sel = this.top = 0; this.rewind(); }
    rewind() { this.done = false; this.result = null; }
    goTo(sp) { this.sel = numbered().indexOf(sp); }
    end(r) { this.result = r; this.done = true; }
    update(f) {
      this.t++; if (!f) return;
      const I = G.input, Pt = G.pointer, all = numbered(), last = all.length - 1;
      if (switched()) { this.end('switch'); return; }
      if (pointing()) { // hover/tap an entry (click opens it as A); the wheel scrolls
        const k = rowAt(9, 9, 170, 20, 8); if (k >= 0 && this.top + k <= last) this.sel = this.top + k; else if (Pt.pressed) Pt.consume();
      }
      if (I.repeat('up')) this.sel--; if (I.repeat('down')) this.sel++; if (I.repeat('left')) this.sel -= 7; if (I.repeat('right')) this.sel += 7;
      this.sel = clamp(this.sel, 0, last); this.top = clamp(this.top, this.sel - 7, this.sel);
      if (I.pressed.b) this.end(null); else if (I.pressed.a && seen(all[this.sel])) this.end({ open: all[this.sel], list: all.filter(seen) });
    }
    draw(s) {
      const all = numbered(), sp = all[this.sel];
      G.menuBg(s, '#d84848', '#c83838', 0);
      G.ui.frame(s, 4, 4, 180, 172, 'red');
      for (let i = 0; i < 8 && this.top + i < all.length; i++) {
        const n = this.top + i, y = 12 + i * 20;
        if (n === this.sel) s.rect(9, y - 3, 170, 18, HILITE);
        small(s, String(n + 1).padStart(3, '0'), 24, y + 3);
        if (caught(all[n])) ball(s, 46, y + 5);
        G.ui.text(s, nameOf(all[n]), 56, y);
      }
      G.ui.frame(s, 188, 4, 128, 88);
      if (seen(sp)) s.blit(G.pokeSprite(sp, 'front'), 220, 16 + Math.round(Math.sin(this.t / 20))); else G.ui.text(s, '?', 250, 42);
      G.ui.frame(s, 188, 94, 128, 48);
      G.ui.text(s, G.T('SEEN  {0}', Object.keys(dex().seen).length), 200, 103);
      G.ui.text(s, G.T('OWN   {0}', Object.keys(dex().caught).length), 200, 120);
      drawSwitch(s, G.T('BY AREA'));
    }
  }

  // areas on the left, what lives in the chosen one on the right; `inner` says which side the buttons move in
  const AREA_ROWS = 11, MON_ROWS = 6;
  class ByArea {
    constructor() { this.opaque = true; this.t = 0; this.sel = Math.max(0, G.habitat.here()); this.top = 0; this.mon = this.monTop = 0; this.inner = false; this.rewind(); }
    rewind() { this.done = false; this.result = null; }
    goTo(sp) { const i = this.area.species.indexOf(sp); if (i >= 0) this.mon = i; }
    end(r) { this.result = r; this.done = true; }
    get area() { return G.habitat.areas()[this.sel]; }
    pick(i) { if (i !== this.sel) { this.sel = i; this.mon = this.monTop = 0; } }
    update(f) {
      this.t++; if (!f) return;
      const I = G.input, Pt = G.pointer, n = G.habitat.areas().length;
      if (switched()) { this.end('switch'); return; }
      if (pointing()) {
        const left = rowAt(9, 8, 170, 15, AREA_ROWS), right = rowAt(192, 24, 120, 14, MON_ROWS);
        if (left >= 0 && this.top + left < n) { this.inner = false; this.pick(this.top + left); }
        else if (right >= 0 && this.monTop + right < this.area.species.length) { this.inner = true; this.mon = this.monTop + right; }
        else if (Pt.pressed) Pt.consume();
      }
      const d = I.repeat('up') ? -1 : I.repeat('down') ? 1 : 0, list = this.area.species;
      if (d) { blip(); if (this.inner) this.mon = clamp(this.mon + d, 0, list.length - 1); else this.pick((this.sel + d + n) % n); }
      this.top = clamp(this.top, this.sel - AREA_ROWS + 1, this.sel); this.monTop = clamp(this.monTop, this.mon - MON_ROWS + 1, this.mon);
      if (!this.inner) { if (I.pressed.b) this.end(null); else if (I.pressed.a || I.pressed.right) { this.inner = true; blip(); } }
      else if (I.pressed.b || I.pressed.left) { this.inner = false; blip(); }
      else if (I.pressed.a && seen(list[this.mon])) this.end({ open: list[this.mon], list: list.filter(seen) });
    }
    draw(s) {
      const all = G.habitat.areas(), list = this.area.species, count = a => a.species.filter(caught).length;
      G.menuBg(s, '#4a9a68', '#408a5c', 0);
      G.ui.frame(s, 4, 4, 180, 172, 'red');
      for (let i = 0; i < AREA_ROWS && this.top + i < all.length; i++) {
        const a = all[this.top + i], y = 11 + i * 15, got = count(a), full = got === a.species.length;
        if (this.top + i === this.sel) s.rect(9, y - 2, 170, 13, this.inner ? hex('#ece6da') : HILITE);
        if (full) ball(s, 16, y + 5);
        G.ui.text(s, a.name, 26, y); smallRight(s, got + '/' + a.species.length, 174, y + 2, full ? GREEN : INK);
      }
      G.ui.frame(s, 188, 4, 128, 138);
      G.ui.text(s, G.T('CAUGHT {0}/{1}', count(this.area), list.length), 198, 11, RED);
      for (let i = 0; i < MON_ROWS && this.monTop + i < list.length; i++) {
        const sp = list[this.monTop + i], y = 27 + i * 14;
        if (this.inner && this.monTop + i === this.mon) s.rect(193, y - 3, 118, 14, HILITE);
        if (caught(sp)) ball(s, 200, y + 5);
        G.ui.text(s, nameOf(sp), 210, y);
      }
      if (this.monTop > 0) F.draw(s, '▲', 303, 11, RED);
      if (this.monTop + MON_ROWS < list.length) F.draw(s, '▼', 303, 104, RED);
      // how to meet the chosen one, in up to two ways
      this.area.list.filter(e => e.sp === list[this.mon] && e.how !== 'static').slice(0, 2).forEach((e, i) => small(s, metAs(e), 198, 115 + i * 10, DIM));
      drawSwitch(s, G.T('BY NUMBER'));
    }
  }

  G.pokedex = function* () {
    const lists = { number: new ByNumber(), area: null }; let view = 'number', tab = 'entry';
    for (;;) {
      const list = lists[view] || (lists[view] = new ByArea()); list.rewind();
      const r = yield* G.engine.run(list);
      if (!r) return;
      if (r === 'switch') { view = view === 'number' ? 'area' : 'number'; blip(); continue; }
      if (G.sfx) G.sfx('select');
      const left = yield* G.engine.run(new Entry(r.open, tab, r.list));
      tab = left.tab; list.goTo(left.sp);
    }
  };
  G.dexScreens = { ByNumber, ByArea, Entry, habitatRows, metAs }; // for tools/dextest.js
})(window.G);
