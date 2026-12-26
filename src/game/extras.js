// EXTRAS menu: a move reminder, EXP SHARE and double speed. GET POKéMON (any species, level, moves) and GET ITEM are
// switched off for now: G.extras.giveaways, at the end of this file.
// The functions that read or change the save (itemList, giveItem, moveOptions, findMonRoom) hold no dialogue, so
// tools/extrastest.js can check them without the screens. Plan and reasoning: docs/plans/extras-menu.md
(function (G) {
  'use strict';
  const { hex, shade } = G.gfx;
  const P = G.PAL, F = G.font;
  const RED = hex('#c04040'), DIM = hex('#8a7a60'), HILITE = hex('#f8e0c0');
  const BOXES = 12, BOX_SIZE = 20, PARTY_SIZE = 6;

  // ---------------- items ----------------
  // rows of the item table that aren't things you can carry (badges, elevator floors, table padding), and four that
  // do nothing in the bag: coins live in state.coins, the POKéDEX is a flag, SURFBOARD is unused, SAFARI BALLs are lent
  const NOT_ITEMS = /BADGE$|^FLOOR_|^ITEM_|^TM_definitions$|^(COIN|POKEDEX|SURFBOARD|SAFARI_BALL)$/;
  const CATS = ['BALLS', 'ITEMS', 'STONES', 'TM / HM', 'STORY'];
  const isMachine = id => /^(TM|HM)_/.test(id);
  const catOf = id => /_BALL$/.test(id) ? 'BALLS' : isMachine(id) ? 'TM / HM' : G.bag.isKey(id) ? 'STORY' : /_STONE$/.test(id) ? 'STONES' : 'ITEMS';
  const itemList = () => Object.keys(G.DATA.items).filter(id => !NOT_ITEMS.test(id)).map(id => ({ id, cat: catOf(id), story: catOf(id) === 'STORY' }));
  // null when the item can be handed over; asked before the dialogue starts and again by giveItem
  function itemRefusal(id) {
    // Oak only looks for the parcel in the bag: a second one would replay the scene that hands out the POKéDEX
    if (id === 'OAKS_PARCEL' && G.flag('EVENT_OAK_GOT_PARCEL')) return 'blocked';
    // bag.add reports success for a key item you already carry, and never looks in the PC
    if (G.bag.isKey(id) && G.bag.owns(id)) return 'have';
    return null;
  }
  // → 'bag' | 'pc' | 'have' | 'blocked'. An amount that doesn't fit in the bag goes to the PC whole, as bag.add is all or nothing
  function giveItem(id, n) {
    const no = itemRefusal(id); if (no) return no;
    n = G.bag.isKey(id) ? 1 : Math.max(1, Math.min(99, n | 0));
    if (G.bag.add(id, n)) return 'bag';
    const e = G.state.pc.find(x => x.id === id);
    if (e) e.n += n; else G.state.pc.push({ id, n });
    return 'pc';
  }

  // ---------------- POKéMON ----------------
  let preEvos = null; // species → [{ from, evo }]
  function preEvosOf(sp) {
    if (!preEvos) {
      preEvos = {};
      for (const id of G.DATA.dexOrder.slice(1)) for (const evo of G.DATA.species[id].evos || []) (preEvos[evo.to] = preEvos[evo.to] || []).push({ from: id, evo });
    }
    return preEvos[sp] || [];
  }
  // every move the species could know by level lv without machines: its own, then those only its earlier forms learn
  function moveOptions(sp, lv) {
    const out = [], seen = new Set();
    (function visit(id, cap) {
      if (seen.has(id)) return; seen.add(id);
      const d = G.DATA.species[id], add = (mv, at) => { if (G.DATA.moves[mv] && !out.some(o => o.id === mv)) out.push({ id: mv, lv: at, from: id }); };
      for (const mv of d.moves1) add(mv, 1);
      for (const [at, mv] of d.learn) if (at <= cap) add(mv, at);
      for (const { from, evo } of preEvosOf(id)) visit(from, evo.type === 'level' ? Math.min(cap, evo.level) : cap);
    })(sp, lv);
    return out;
  }
  // where the next POKéMON goes: 'party', a box index, or -1 when all is full. Changes nothing
  function findMonRoom() {
    const S = G.state;
    if (S.party.length < PARTY_SIZE) return 'party';
    for (let k = 0; k < BOXES; k++) { const i = (S.box + k) % BOXES; if ((S.boxes[i] || []).length < BOX_SIZE) return i; }
    return -1;
  }

  // ---------------- screens ----------------
  // A long list on the left, details of the highlighted row on the right. Left/right jump a page.
  // o: { items, label(row, i), detail(s, row, i, t), onPick(row, i) → true keeps the list open, checked(row), sel, title }
  const ROWS = 9, ROW_H = 16, LIST_Y = 26;
  class ListPicker {
    constructor(o) {
      this.o = o; this.items = o.items; this.opaque = true; this.t = 0; this.done = false; this.result = -1;
      this.sel = Math.max(0, Math.min(this.items.length - 1, o.sel || 0)); this.top = 0; this.follow();
    }
    follow() { this.top = Math.max(0, Math.min(this.top, this.sel, this.items.length - ROWS), this.sel - ROWS + 1); }
    update(focused) {
      this.t++; if (!focused) return;
      const I = G.input, Pt = G.pointer, n = this.items.length, was = this.sel;
      if (!n) { if (I.pressed.a || I.pressed.b) this.done = true; return; }
      if (Pt && (Pt.moved || Pt.pressed) && Pt.inside) { // hover/tap a row (the click itself arrives as A)
        let hit = -1;
        for (let k = 0; k < ROWS && this.top + k < n; k++) if (Pt.in(8, LIST_Y + k * ROW_H - 3, 172, ROW_H)) hit = this.top + k;
        if (hit >= 0) this.sel = hit; else if (Pt.pressed) Pt.consume();
      }
      if (I.repeat('up')) this.sel = (this.sel + n - 1) % n;
      if (I.repeat('down')) this.sel = (this.sel + 1) % n;
      if (I.repeat('left')) this.sel = Math.max(0, this.sel - ROWS);
      if (I.repeat('right')) this.sel = Math.min(n - 1, this.sel + ROWS);
      this.follow();
      if (this.sel !== was && G.sfx) G.sfx('cursor');
      if (I.pressed.a) {
        if (G.sfx) G.sfx('select');
        if (!(this.o.onPick && this.o.onPick(this.items[this.sel], this.sel))) { this.result = this.sel; this.done = true; }
      } else if (I.pressed.b) this.done = true;
    }
    draw(s) {
      G.menuBg(s, '#6a9ae0', '#5a88d0', this.t);
      G.ui.frame(s, 4, 4, 180, 172);
      G.ui.text(s, this.o.title, 14, 9, RED);
      for (let k = 0; k < ROWS && this.top + k < this.items.length; k++) {
        const i = this.top + k, y = LIST_Y + k * ROW_H;
        if (i === this.sel) { s.rect(8, y - 3, 172, ROW_H - 1, HILITE); G.ui.cursor(s, 12, y, this.t); }
        const on = this.o.checked && this.o.checked(this.items[i]); // true/false: a tick box; undefined: none
        if (on !== undefined) { s.rect(24, y + 1, 9, 9, P.outline); s.rect(25, y + 2, 7, 7, G.ui.PAPER); if (on) s.rect(26, y + 3, 5, 5, RED); }
        G.ui.text(s, this.o.label(this.items[i], i), on === undefined ? 24 : 38, y);
      }
      if (this.top > 0) F.draw(s, '▲', 170, 9, RED);
      if (this.top + ROWS < this.items.length) F.draw(s, '▼', 170, 165, RED);
      G.ui.frame(s, 188, 4, 128, 172, 'gray');
      if (this.items.length) this.o.detail(s, this.items[this.sel], this.sel, this.t);
    }
  }
  function lines(s, str, y, color) { F.wrap(str, 108).forEach((l, i) => G.ui.text(s, l, 198, y + i * 14, color)); }
  function typeTag(s, t, x, y) {
    const c = hex(G.TYPE_COL[t]);
    s.rect(x, y, 46, 12, P.outline); s.rect(x + 1, y + 1, 44, 10, c); F.draw(s, G.typeName(t), x + 3, y + 2, P.white, shade(c, -0.4));
  }
  const dexNo = sp => G.T('No.{0}', String(G.DATA.species[sp].dex).padStart(3, '0'));
  function monDetail(s, sp, t) {
    s.blit(G.pokeSprite(sp, 'front'), 220, 16 + Math.round(Math.sin(t / 20)));
    G.ui.text(s, dexNo(sp), 198, 90, DIM); G.ui.text(s, G.speciesName(sp), 198, 106);
    [...new Set(G.DATA.species[sp].types)].forEach((ty, i) => typeTag(s, ty, 198 + i * 52, 124));
  }

  function* pickSpecies(sel) {
    return yield* G.engine.run(new ListPicker({ title: G.label('GET POKéMON'), items: G.DATA.dexOrder.slice(1), sel,
      label: sp => String(G.DATA.species[sp].dex).padStart(3, '0') + '  ' + G.speciesName(sp), detail: (s, sp, i, t) => monDetail(s, sp, t) }));
  }
  // → 1..100, or 0 when cancelled
  function* pickLevel(sp, lv) {
    return yield* G.engine.run({ opaque: true, t: 0, done: false, result: 0, update(f) {
      this.t++; if (!f) return;
      const I = G.input, was = lv;
      if (I.repeat('up')) lv = lv >= 100 ? 1 : lv + 1; if (I.repeat('down')) lv = lv <= 1 ? 100 : lv - 1;
      if (I.repeat('right')) lv = Math.min(100, lv + 10); if (I.repeat('left')) lv = Math.max(1, lv - 10);
      if (lv !== was && G.sfx) G.sfx('cursor');
      if (I.pressed.a) { if (G.sfx) G.sfx('select'); this.result = lv; this.done = true; } else if (I.pressed.b) this.done = true;
    }, draw(s) {
      G.menuBg(s, '#6a9ae0', '#5a88d0', this.t);
      G.ui.frame(s, 4, 4, 180, 172);
      G.ui.text(s, G.T('CHOOSE A LEVEL'), 14, 9, RED);
      const str = 'Lv ' + lv;
      G.ui.text(s, str, 94 - (F.measure(str) >> 1), 70);
      F.draw(s, '▲', 91, 54, RED); F.draw(s, '▼', 91, 86, RED);
      G.ui.text(s, G.T('UP / DOWN: 1'), 24, 124, DIM); G.ui.text(s, G.T('LEFT / RIGHT: 10'), 24, 140, DIM);
      G.ui.frame(s, 188, 4, 128, 172, 'gray'); monDetail(s, sp, this.t);
    } });
  }
  function moveDetail(s, o, sp) {
    const m = G.DATA.moves[o.id];
    G.ui.text(s, m.name, 198, 34); typeTag(s, m.type, 198, 50);
    [['POWER', m.power || '-'], ['ACCURACY', m.acc || '-'], ['PP', m.pp]].forEach(([a, b], i) => { G.ui.text(s, G.T(a), 198, 68 + i * 14, DIM); G.ui.text(s, String(b), 306 - F.measure(String(b)), 68 + i * 14); });
    G.ui.text(s, o.from === sp ? G.T('Learnt at Lv {0}', o.lv) : G.T('{0} Lv {1}', G.speciesName(o.from), o.lv), 198, 112, DIM);
  }
  // starts from the last four moves learnt; → list of move ids in the order they were chosen, or null
  function* pickMoves(sp, lv) {
    const opts = moveOptions(sp, lv), chosen = new G.Mon(sp, lv).moves.map(m => m.id), DONE = { done: true };
    let note = '';
    const r = yield* G.engine.run(new ListPicker({ title: G.T('CHOOSE 1-4 MOVES'), items: opts.concat(DONE), sel: opts.length,
      label: o => o.done ? G.T('DONE') : G.moveName(o.id), checked: o => o.done ? undefined : chosen.includes(o.id),
      onPick(o) {
        note = '';
        if (o.done) { if (chosen.length) return false; note = G.T('Choose at least one move!'); return true; }
        const at = chosen.indexOf(o.id);
        if (at >= 0) chosen.splice(at, 1); else if (chosen.length < 4) chosen.push(o.id); else note = G.T('Only 4 moves! Remove one first.');
        return true;
      },
      detail(s, o) {
        G.ui.text(s, G.T('{0} Lv{1}', G.speciesName(sp), lv), 198, 12, RED);
        if (o.done) chosen.forEach((id, i) => G.ui.text(s, G.moveName(id), 198, 34 + i * 15));
        else moveDetail(s, o, sp);
        if (note) lines(s, note, 132, RED); else G.ui.text(s, G.T('{0} / 4 CHOSEN', chosen.length), 198, 132);
      } }));
    return r < 0 ? null : chosen;
  }
  // species → level → moves; B goes one step back
  function* getMon() {
    if (findMonRoom() === -1) { yield* G.say(G.T("There's no more room for POKéMON!\fEvery BOX on the PC is full.")); return; }
    let sel = 0, lv = 5;
    for (;;) {
      sel = yield* pickSpecies(sel); if (sel < 0) return;
      const sp = G.DATA.dexOrder[sel + 1];
      for (;;) {
        const l = yield* pickLevel(sp, lv); if (!l) break;
        lv = l;
        const moves = yield* pickMoves(sp, lv); if (!moves) continue;
        if (!(yield* G.ask(G.T("Get {0} at Lv {1}? It won't count for the POKéDEX or the scoreboard.", G.speciesName(sp), lv)))) continue;
        const S = G.fixBoxes(G.state), room = findMonRoom();
        if (typeof room === 'number' && room !== S.box) { S.box = room; G.fixBoxes(S); yield* G.say(G.T('The BOX was full. Switched to BOX {0}.', room + 1)); }
        const m = new G.Mon(sp, lv, { moves, extra: true });
        if (G.sfx) G.sfx('get_mon');
        yield* G.say(G.T('{0} got {1}!', S.name, G.speciesName(sp)));
        yield* G.receiveMon(m, null); // nickname, then the party or the PC, as after a catch, but not the POKéDEX
        return;
      }
    }
  }

  function* getItem() {
    const all = itemList();
    let cat = 0;
    for (;;) {
      cat = yield* G.choose(CATS.concat('CANCEL'), { x: 190, y: 20, w: 124, sel: cat });
      if (cat < 0 || cat === CATS.length) return;
      const ids = all.filter(e => e.cat === CATS[cat]).map(e => e.id);
      let sel = 0;
      for (;;) {
        sel = yield* G.engine.run(new ListPicker({ title: G.label(CATS[cat]), items: ids, sel, label: G.bag.label, detail(s, id) {
          G.ui.text(s, G.itemName(id), 198, 12, RED); lines(s, G.bag.desc(id), 32);
          G.ui.text(s, G.T('IN BAG'), 198, 140, DIM); const n = String(G.bag.count(id)); G.ui.text(s, n, 306 - F.measure(n), 140);
        } }));
        if (sel < 0) break;
        yield* takeItem(ids[sel]);
      }
    }
  }
  function* takeItem(id) {
    const name = G.itemName(id), no = itemRefusal(id);
    if (no === 'blocked') { yield* G.say(G.T('PROF.OAK already has his parcel.')); return; }
    if (no === 'have') { yield* G.say(G.T('You already have the {0}.', name)); return; }
    if (catOf(id) === 'STORY' && !(yield* G.ask(G.T('This is a story item. It may skip or confuse events. Take it anyway?')))) return;
    const n = G.bag.isKey(id) ? 1 : yield* G.quantity(99);
    if (!n) return;
    const to = giveItem(id, n), what = (n > 1 ? n + ' ' : '') + name;
    if (G.sfx) G.sfx(isMachine(id) ? 'get_tm' : G.bag.isKey(id) ? 'get_key' : 'get_item');
    if (to === 'bag') yield* G.say(G.T('{0} put {1} in the BAG.', G.state.name, what));
    else yield* G.say(G.T("There's no room in the BAG.\f{0} went to the PC.{1}", what, G.bag.isKey(id) ? G.T('\fIt only works once you take it out!') : ''));
  }

  // ---------------- move reminder ----------------
  const remindOptions = m => moveOptions(m.species, m.level).filter(o => !m.moves.some(x => x.id === o.id));
  function* remind() {
    const i = yield* G.partyScreen({ msg: G.T('Remind which POKéMON?'), pick: function* () { return true; } });
    if (i < 0) return;
    const m = G.state.party[i], opts = m.sp.glitch ? [] : remindOptions(m); // MISSINGNO. & co. have no list to go by
    if (!opts.length) { yield* G.say(G.T('{0} has nothing to remember.', m.name)); return; }
    const r = yield* G.engine.run(new ListPicker({ title: G.label('REMIND MOVE'), items: opts, label: o => G.moveName(o.id), detail(s, o) {
      G.ui.text(s, G.T('{0} Lv{1}', m.name, m.level), 198, 12, RED); moveDetail(s, o, m.species);
    } }));
    if (r >= 0) yield* G.learnMoveFlow(m, opts[r].id, null, { keepPP: true });
  }

  function* menu() {
    let sel = 0;
    for (;;) {
      const O = G.state.options;
      const rows = [...(G.extras.giveaways ? [['GET POKéMON', getMon], ['GET ITEM', getItem]] : []), ['REMIND MOVE', remind],
        ['EXP SHARE: ' + (O.expShare !== false ? 'ON' : 'OFF'), () => { O.expShare = O.expShare === false; }, 'switch'],
        ['SPEED ×2: ' + (O.turbo ? 'ON' : 'OFF'), () => { O.turbo = !O.turbo; }, 'switch'], ['CANCEL']];
      const r = yield* G.choose(rows.map(x => x[0]), { x: 190, y: 20, w: 124, sel });
      if (r < 0 || !rows[r][1]) return;
      sel = r;
      if (rows[r][2]) { rows[r][1](); continue; }
      // the lab only puts the starters back on the table for an empty party: a POKéMON from here first could strand the player
      if (!G.flag('EVENT_GOT_STARTER')) { yield* G.say(G.T('Choose your first POKéMON at PROF.OAK\'s lab before using this!')); continue; }
      yield* rows[r][1]();
    }
  }

  // ---------------- double speed ----------------
  // Asked by the engine after every step (src/core/engine.js). Only the scenes named here speed up, so menus stay
  // steerable and anything new runs at normal speed; whatever talks to other players keeps the shared 60 steps a second
  G.turboActive = function () {
    const S = G.state, top = G.engine.top(), L = G.lounge;
    if (!S || !S.options || !S.options.turbo || !top) return false;
    if (G.ow && G.ow.map && G.ow.map.name === G.socialInternals.ZONE) return false;
    if (L && (L.link || L.net.want)) return false;
    if (top === G.ow || top instanceof G.ui.TextBox) return true;
    return top instanceof G.BattleScene && !top.menu;
  };
  const prevPost = G.postDraw;
  G.postDraw = function (s) {
    if (G.turboActive()) F.drawOutlined(s, '▶▶', 306, 3, P.white, P.outline);
    if (prevPost) prevPost(s);
  };

  // giveaways: true brings GET POKéMON and GET ITEM back into the menu. What was made with them stays in the saves, and
  // POKéMON keep their mark (Mon.extra), so they never start to count for the POKéDEX or the scoreboard
  G.extras = { giveaways: false, itemList, giveItem, moveOptions, remindOptions, findMonRoom, ListPicker, menu, getItem, getMon };
})(window.G);
