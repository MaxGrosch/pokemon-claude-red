// Inventory model, item effects and the bag screen.
(function (G) {
  'use strict';
  const { hex, shade } = G.gfx;
  const P = G.PAL, F = G.font;
  const KEY = new Set(['TOWN_MAP', 'BICYCLE', 'SURFBOARD', 'POKEDEX', 'OLD_AMBER', 'DOME_FOSSIL', 'HELIX_FOSSIL', 'SECRET_KEY', 'BIKE_VOUCHER', 'CARD_KEY',
    'S_S_TICKET', 'GOLD_TEETH', 'COIN_CASE', 'OAKS_PARCEL', 'ITEMFINDER', 'SILPH_SCOPE', 'POKE_FLUTE', 'LIFT_KEY', 'EXP_ALL', 'OLD_ROD', 'GOOD_ROD', 'SUPER_ROD']);
  const HEAL = { POTION: 20, SUPER_POTION: 50, HYPER_POTION: 200, MAX_POTION: 9999, FULL_RESTORE: 9999, FRESH_WATER: 50, SODA_POP: 60, LEMONADE: 80 };
  const CURE = { ANTIDOTE: ['PSN'], BURN_HEAL: ['BRN'], ICE_HEAL: ['FRZ'], AWAKENING: ['SLP'], PARLYZ_HEAL: ['PAR'], FULL_HEAL: ['PSN', 'BRN', 'FRZ', 'SLP', 'PAR'], FULL_RESTORE: ['PSN', 'BRN', 'FRZ', 'SLP', 'PAR'] };
  const VITAMIN = { HP_UP: 'hp', PROTEIN: 'atk', IRON: 'def', CARBOS: 'spd', CALCIUM: 'spc' };
  const X_ITEM = { X_ATTACK: 'atk', X_DEFEND: 'def', X_SPEED: 'spd', X_SPECIAL: 'spc', X_ACCURACY: 'acc' };
  const DESC = {
    POTION: 'Restores 20 HP to one POKéMON.', SUPER_POTION: 'Restores 50 HP to one POKéMON.', HYPER_POTION: 'Restores 200 HP to one POKéMON.',
    MAX_POTION: 'Fully restores the HP of one POKéMON.', FULL_RESTORE: 'Fully restores HP and cures all status problems.', ANTIDOTE: 'Cures a poisoned POKéMON.',
    BURN_HEAL: 'Heals a burned POKéMON.', ICE_HEAL: 'Thaws a frozen POKéMON.', AWAKENING: 'Wakes up a sleeping POKéMON.', PARLYZ_HEAL: 'Cures paralysis.',
    FULL_HEAL: 'Cures any status problem.', REVIVE: 'Revives a fainted POKéMON with half its HP.', MAX_REVIVE: 'Revives a fainted POKéMON with full HP.',
    POKE_BALL: 'A device for catching wild POKéMON.', GREAT_BALL: 'A good BALL with a higher catch rate.', ULTRA_BALL: 'A very high-performance BALL.',
    MASTER_BALL: 'The ultimate BALL. It never fails.', SAFARI_BALL: 'A special BALL used only in the SAFARI ZONE.', ESCAPE_ROPE: 'Escape instantly from a cave or dungeon.',
    REPEL: 'Keeps weak wild POKéMON away for 100 steps.', SUPER_REPEL: 'Keeps weak wild POKéMON away for 200 steps.', MAX_REPEL: 'Keeps weak wild POKéMON away for 250 steps.',
    RARE_CANDY: 'Raises the level of a POKéMON by one.', ETHER: 'Restores 10 PP to one move.', MAX_ETHER: 'Fully restores the PP of one move.',
    ELIXER: 'Restores 10 PP to all moves.', MAX_ELIXER: 'Fully restores the PP of all moves.', PP_UP: 'Raises the max PP of one move.',
    NUGGET: 'A nugget of pure gold. Sells for a high price.', POKE_DOLL: 'An attractive doll. Lets you escape any wild battle.',
    FRESH_WATER: 'Mineral water. Restores 50 HP.', SODA_POP: 'A fizzy soda. Restores 60 HP.', LEMONADE: 'Very sweet. Restores 80 HP.',
    BICYCLE: 'A folding bike. Ride it for faster travel.', TOWN_MAP: 'A map of the KANTO region.', ITEMFINDER: 'Detects hidden items nearby.',
    OLD_ROD: 'An old fishing rod.', GOOD_ROD: 'A decent fishing rod.', SUPER_ROD: 'An excellent fishing rod.', EXP_ALL: 'Shares EXP. among the party while EXP SHARE is off.',
    POKE_FLUTE: 'Its tune awakens sleeping POKéMON.', COIN_CASE: 'A case for holding GAME CORNER coins.', SILPH_SCOPE: 'Lets you see through ghostly disguises.',
  };
  // The bag is one flat list (scripts only ask has/add/remove); pockets are a view on it.
  const POCKETS = ['ITEMS', 'BALLS', 'TM / HM', 'KEY'], ITEMS = 0, BALLS = 1, MACHINES = 2, KEYS = 3;
  const isMachine = id => /^(TM|HM)_/.test(id);
  // items that can be set to SELECT
  const QUICK = new Set(['BICYCLE', 'OLD_ROD', 'GOOD_ROD', 'SUPER_ROD', 'ITEMFINDER', 'TOWN_MAP', 'POKE_FLUTE', 'COIN_CASE']);
  const bag = {
    POCKETS,
    pocketOf: id => /_BALL$/.test(id) ? BALLS : isMachine(id) ? MACHINES : KEY.has(id) ? KEYS : ITEMS,
    label: id => G.itemName(id) + (isMachine(id) ? ' ' + G.moveName(G.DATA.items[id].move) : ''),
    // in the bag or stored in the PC: a second key item or machine would be of no use
    owns: id => bag.has(id) || G.state.pc.some(e => e.id === id),
    items() { return G.state.bag; },
    count(id) { const e = G.state.bag.find(x => x.id === id); return e ? e.n : 0; },
    has(id) { return bag.count(id) > 0; },
    // any number of different items, 99 per stack; anything that won't fit is refused whole rather than lost
    canAdd(id, n) { return bag.isKey(id) || bag.count(id) + (n || 1) <= 99; },
    add(id, n) {
      n = n || 1;
      if (!bag.canAdd(id, n)) return false;
      const e = G.state.bag.find(x => x.id === id);
      if (e) { if (!bag.isKey(id)) e.n += n; return true; }
      G.state.bag.push({ id, n: bag.isKey(id) ? 1 : n });
      return true;
    },
    remove(id, n) {
      const i = G.state.bag.findIndex(x => x.id === id); if (i < 0) return false;
      if (KEY.has(id) && id !== 'OAKS_PARCEL' && !n) return false;
      G.state.bag[i].n -= (n || 1);
      if (G.state.bag[i].n <= 0) G.state.bag.splice(i, 1);
      return true;
    },
    // one of a kind: can't be tossed or sold. Machines count, as they last forever
    isKey: id => KEY.has(id) || isMachine(id),
    // what a machine or a stone would do for a POKéMON: 'can' | 'cannot' | 'knows', or null when the question makes no sense
    fit(id, m) {
      if (m.isEgg) return null;
      if (isMachine(id)) { const mv = G.DATA.items[id].move; return m.moves.some(x => x.id === mv) ? 'knows' : m.canLearnTM(mv) ? 'can' : 'cannot'; }
      return /_STONE$/.test(id) ? (m.evoByItem(id) ? 'can' : 'cannot') : null;
    },
    desc: id => {
      if (DESC[id]) return G.T(DESC[id]);
      const it = G.DATA.items[id];
      if (it && it.move) return G.T('Teaches {0} to a POKéMON. Can be used again and again.', G.moveName(it.move));
      if (/STONE$/.test(id)) return G.T('A peculiar stone that makes certain POKéMON evolve.');
      if (VITAMIN[id]) return G.T('A nutritious drink that raises a base stat.');
      if (X_ITEM[id]) return G.T('Raises a stat during battle.');
      if (/BADGE/.test(id)) return G.T('A badge.');
      return G.T('An item.');
    },
  };
  G.bag = bag;

  // ---------- item effects on a party member (field and battle) ----------
  function* applyToMon(id, m, say, battle) {
    const name = m.name;
    if (HEAL[id] !== undefined || CURE[id]) {
      if (m.hp <= 0) { yield* say(G.T("It won't have any effect.")); return false; }
      const heals = HEAL[id] !== undefined && m.hp < m.maxhp, cures = CURE[id] && m.status && CURE[id].includes(m.status);
      if (!heals && !cures) { yield* say(G.T("It won't have any effect.")); return false; }
      const before = m.hp;
      if (heals) m.hp = Math.min(m.maxhp, m.hp + HEAL[id]);
      if (cures) { m.status = null; m.sleep = 0; if (battle && battle.mon(battle.p) === m) { battle.p.v.toxic = 0; if (id === 'FULL_RESTORE' || id === 'FULL_HEAL') battle.p.v.confused = 0; } }
      G.sfx && G.sfx('heal');
      if (heals) yield* say(G.T('{0} recovered by {1}!', name, m.hp - before));
      else yield* say(G.T('{0} was cured!', name));
      return true;
    }
    if (id === 'REVIVE' || id === 'MAX_REVIVE') {
      if (m.hp > 0) { yield* say(G.T("It won't have any effect.")); return false; }
      m.hp = id === 'REVIVE' ? Math.floor(m.maxhp / 2) : m.maxhp; m.status = null;
      G.sfx && G.sfx('heal'); yield* say(G.T('{0} is revitalized!', name)); return true;
    }
    if (VITAMIN[id]) {
      const k = VITAMIN[id];
      if (m.sexp[k] >= 25600) { yield* say(G.T("It won't have any effect.")); return false; }
      m.sexp[k] = Math.min(25600, m.sexp[k] + 2560); m.recalc();
      yield* say(G.T("{0}'s {1} rose.", name, { hp: 'HEALTH', atk: 'ATTACK', def: 'DEFENSE', spd: 'SPEED', spc: 'SPECIAL' }[k])); return true;
    }
    if (id === 'RARE_CANDY') {
      if (m.level >= 100) { yield* say(G.T("It won't have any effect.")); return false; }
      const old = { maxhp: m.maxhp, atk: m.atk, def: m.def, spd: m.spd, spc: m.spc };
      m.level++; m.exp = Math.max(m.exp, m.expThis()); m.recalc();
      G.sfx && G.sfx('levelup');
      yield* say(G.T('{0} grew to level {1}!', name, m.level));
      for (const mv of m.movesAtLevel(m.level)) yield* G.learnMoveFlow(m, mv, null);
      const evo = m.evoByLevel(); if (evo) yield* G.evolve(m, evo);
      return true;
    }
    if (/STONE$/.test(id)) {
      const evo = m.evoByItem(id);
      if (!evo) { yield* say(G.T("It won't have any effect.")); return false; }
      yield* G.evolve(m, evo, true); return true;
    }
    if (['ETHER', 'MAX_ETHER', 'PP_UP'].includes(id)) {
      const r = yield* G.choose(m.moves.map(x => G.moveName(x.id) + ' ' + x.pp + '/' + x.max), { x: 150, y: 40 });
      if (r < 0) return false;
      const mv = m.moves[r];
      if (id === 'PP_UP') { if (mv.ups >= 3) { yield* say(G.T("It won't have any effect.")); return false; } const base = G.DATA.moves[mv.id].pp; mv.ups++; mv.max = base + Math.floor(base / 5) * mv.ups; yield* say(G.T("{0}'s PP increased.", G.moveName(mv.id))); return true; }
      if (mv.pp >= mv.max) { yield* say(G.T("It won't have any effect.")); return false; }
      mv.pp = id === 'ETHER' ? Math.min(mv.max, mv.pp + 10) : mv.max; yield* say(G.T('PP was restored.')); return true;
    }
    if (id === 'ELIXER' || id === 'MAX_ELIXER') {
      if (m.moves.every(x => x.pp >= x.max)) { yield* say(G.T("It won't have any effect.")); return false; }
      for (const x of m.moves) x.pp = id === 'ELIXER' ? Math.min(x.max, x.pp + 10) : x.max;
      yield* say(G.T('PP was restored.')); return true;
    }
    const it = G.DATA.items[id];
    if (it && it.move) {
      const mv = it.move;
      yield* say(G.T('Booted up a {0}!\fIt contained {1}!', it.hm ? G.T('HM') : G.T('TM'), G.moveName(mv)));
      if (!m.canLearnTM(mv)) { yield* say(G.T("{0} is not compatible with {1}.\fIt can't learn {2}.", name, G.moveName(mv), G.moveName(mv))); return false; }
      if (m.moves.find(x => x.id === mv)) { yield* say(G.T('{0} already knows {1}!', name, G.moveName(mv))); return false; }
      return yield* G.learnMoveFlow(m, mv, null, { keepPP: true });
    }
    yield* say(G.T("It won't have any effect."));
    return false;
  }
  G.applyItemToMon = applyToMon;
  const needsTarget = id => HEAL[id] !== undefined || CURE[id] || /REVIVE|RARE_CANDY|STONE$|ETHER|ELIXER|PP_UP/.test(id) || VITAMIN[id] || /^(TM|HM)_/.test(id);

  // Battle item use (called by Battle.useItem). Returns 'cancel' | 'used'
  G.useItemInBattle = function* (id, target, b, ui) {
    const say = t => ui.msg(t);
    if (id === 'POKE_DOLL') { if (!b.wild) { yield* say(G.T("It won't have any effect.")); return 'cancel'; } bag.remove(id); yield* say(G.T('Got away safely!')); b.result = 'run'; return 'fled'; }
    if (X_ITEM[id]) {
      bag.remove(id);
      yield* say(G.T('{0} used {1}!', G.state.name, G.itemName(id)));
      if (id === 'X_ACCURACY') { b.p.v.xacc = true; yield* say(G.T('{0} became more accurate!', b.mon(b.p).name)); }
      else yield* b.statChange(b.p, X_ITEM[id], 1, false);
      return 'used';
    }
    if (id === 'GUARD_SPEC') { bag.remove(id); b.p.v.mist = true; yield* say(G.T('{0} used GUARD SPEC.!', G.state.name)); yield* say(G.T('{0} is shrouded in mist!', b.mon(b.p).name)); return 'used'; }
    if (id === 'DIRE_HIT') { bag.remove(id); b.p.v.focus = true; yield* say(G.T('{0} used DIRE HIT!', G.state.name)); yield* say(G.T("{0}'s getting pumped!", b.mon(b.p).name)); return 'used'; }
    if (id === 'POKE_FLUTE') { let any = false; for (const s of [b.p, b.e]) { const m = b.mon(s); if (m.status === 'SLP') { m.status = null; any = true; } } yield* say(G.T('Played the POKé FLUTE.')); yield* say(any ? G.T('All sleeping POKéMON woke up!') : G.T('Now, that\'s a catchy tune!')); return 'used'; }
    if (target === undefined || target === null) { yield* say(G.T("That can't be used now.")); return 'cancel'; }
    const m = G.state.party[target];
    const ok = yield* applyToMon(id, m, say, b);
    if (!ok) return 'cancel';
    bag.remove(id);
    if (m === b.mon(b.p)) { yield* ui.syncHp(b.p); }
    return 'used';
  };

  // ---------- bag screen ----------
  class BagScreen {
    constructor(o) { this.o = o || {}; this.pockets = this.o.pockets || [ITEMS, BALLS, MACHINES, KEYS]; this.pocket = this.pockets.includes(G.state.bagPocket) ? G.state.bagPocket : ITEMS; this.places = {}; this.opaque = true; this.sel = 0; this.scroll = 0; this.done = false; this.result = null; this.t = 0; this.busy = false; this.msg = null; }
    list() { const l = bag.items().filter(e => bag.pocketOf(e.id) === this.pocket && (!this.o.filter || this.o.filter(e.id))); return l.concat([{ id: 'CANCEL', n: 0 }]); }
    turn(d) { // to the next pocket; each remembers its row while the bag is open
      this.places[this.pocket] = [this.sel, this.scroll];
      const l = this.pockets; this.pocket = G.state.bagPocket = l[(l.indexOf(this.pocket) + d + l.length) % l.length];
      [this.sel, this.scroll] = this.places[this.pocket] || [0, 0];
      G.sfx && G.sfx('cursor');
    }
    update(f) {
      this.t++; if (!f || this.busy) return;
      const I = G.input, Pt = G.pointer;
      if (Pt && Pt.pressed && Pt.in(4, 4, 104, 118)) { Pt.consume(); this.turn(Pt.x < 40 ? -1 : 1); return; } // tap the picture
      if (I.repeat('left')) this.turn(-1); else if (I.repeat('right')) this.turn(1);
      const l = this.list();
      this.sel = Math.min(this.sel, l.length - 1); // the last of an item was just used up
      if (Pt && (Pt.moved || Pt.pressed) && Pt.inside) { // hover/tap a row; the click arrives as A, the wheel scrolls
        let i = -1;
        for (let k = 0; k < 7 && this.scroll + k < l.length; k++) if (Pt.in(114, 9 + k * 15, 200, 15)) i = this.scroll + k;
        if (i >= 0) this.sel = i; else if (Pt.pressed) Pt.consume();
      }
      if (I.repeat('up')) { this.sel = Math.max(0, this.sel - 1); G.sfx && G.sfx('cursor'); }
      if (I.repeat('down')) { this.sel = Math.min(l.length - 1, this.sel + 1); G.sfx && G.sfx('cursor'); }
      if (this.sel < this.scroll) this.scroll = this.sel; if (this.sel > this.scroll + 6) this.scroll = this.sel - 6;
      if (I.pressed.b) { this.done = true; return; }
      if (I.pressed.select && this.o.swap !== false) { // reorder with SELECT
        const i = this.sel; if (i > 0 && i < l.length - 1) { const a = G.state.bag, x = a.indexOf(l[i - 1]), y = a.indexOf(l[i]); [a[x], a[y]] = [a[y], a[x]]; this.sel--; }
      }
      if (I.pressed.a) {
        const e = l[this.sel];
        if (e.id === 'CANCEL') { this.done = true; return; }
        G.sfx && G.sfx('select');
        this.busy = true;
        G.spawnScript((function* (self) { try { yield* self.o.onPick(e.id, self); } finally { self.busy = false; } })(this), 'bag');
      }
    }
    *say(t) { this.msg = t; yield; while (!G.input.pressed.a && !G.input.pressed.b) yield; this.msg = null; }
    draw(s) {
      G.menuBg(s, '#e0a860', '#d49850', this.t);
      // bag illustration
      G.ui.frame(s, 4, 4, 104, 118, 'red', hex('#f8e8c8'));
      drawBagArt(s, 56, 64, this.t);
      { const name = G.T(POCKETS[this.pocket]); G.ui.text(s, name, 56 - (F.measure(name) >> 1), 98); }
      F.draw(s, '▶', 96, 98, hex('#d04a4a')); // more pockets
      this.pockets.forEach((k, i) => { const x = 57 - this.pockets.length * 5 + i * 10; s.rect(x, 112, 6, 4, P.outline); s.rect(x + 1, 113, 4, 2, k === this.pocket ? hex('#d04a4a') : P.white); });
      G.ui.frame(s, 112, 4, 204, 118);
      const l = this.list();
      for (let i = 0; i < 7 && this.scroll + i < l.length; i++) {
        const e = l[this.scroll + i], y = 12 + i * 15;
        G.ui.text(s, e.id === 'CANCEL' ? G.T('CANCEL') : bag.label(e.id), 132, y);
        if (e.id === G.state.registered) F.drawSmall(s, G.T('SELECT'), 304 - F.measureSmall(G.T('SELECT')), y + 2, hex('#d04a4a'));
        if (e.id !== 'CANCEL' && !bag.isKey(e.id)) { if (e.n > 99 && G.drawGlitchQty) G.drawGlitchQty(s, e.n, 304, y); else { const n = '×' + e.n; G.ui.text(s, n, 304 - F.measure(n), y); } }
        if (this.scroll + i === this.sel) G.ui.cursor(s, 120, y, this.t);
      }
      if (this.scroll > 0) F.draw(s, '▲', 210, 5, hex('#d04a4a'));
      if (this.scroll + 7 < l.length) F.draw(s, '▼', 210, 114, hex('#d04a4a'));
      G.ui.frame(s, 4, 124, 312, 52, 'gray');
      const e = l[this.sel];
      const txt = this.msg || (e.id === 'CANCEL' ? 'Close the BAG.' : bag.desc(e.id));
      F.wrap(txt, 290).slice(0, 2).forEach((ln, i) => G.ui.text(s, ln, 14, 134 + i * 15));
    }
  }
  function drawBagArt(s, cx, cy, t) {
    const B = [hex('#6a3a1a'), hex('#8a5028'), hex('#b0703a'), hex('#d09050'), hex('#e8b070')];
    const sway = Math.round(Math.sin(t / 30));
    for (let y = -26; y <= 24; y++) for (let x = -24; x <= 24; x++) {
      const w = y < -14 ? 14 + (y + 26) * 0.4 : 24 - Math.max(0, y - 14) * 0.6;
      if (Math.abs(x) > w) continue;
      let c = B[2];
      if (Math.abs(x) > w - 2) c = B[0]; else if (x < -w * 0.5) c = B[3]; else if (x > w * 0.5) c = B[1];
      if (y === -14 || y === -13) c = B[0];
      if (y > -10 && y < 2 && Math.abs(x) < 10) c = y === -9 || y === 1 || Math.abs(x) === 9 ? B[0] : B[4];
      s.pset(cx + x + sway, cy + y, c);
    }
    s.disc(cx + sway, cy - 4, 2.5, hex('#e8c040'));
  }

  const fitNote = (id, m) => ({
    can: { text: G.T('ABLE'), color: '#2f8f4e' }, knows: { text: G.T('KNOWS IT'), color: '#a8741a' }, cannot: { text: G.T('NOT ABLE'), color: '#6a6a80' },
  })[bag.fit(id, m)] || null;
  // field bag (from start menu)
  G.bagScreen = function* () {
    yield* G.engine.run(new BagScreen({
      onPick: function* (id, scr) {
        const S = G.state, quick = QUICK.has(id) ? [S.registered === id ? 'DESELECT' : 'SELECT'] : [];
        const opts = ['USE'].concat(quick, ['TOSS', 'CANCEL']);
        const pick = opts[yield* G.choose(opts, { x: 320 - 6 - (quick.length ? 86 : 64), y: 60 })];
        if (pick === 'USE') yield* G.useItemField(id, scr);
        if (pick === 'DESELECT') S.registered = null;
        if (pick === 'SELECT') { S.registered = id; yield* scr.say(G.T('Press SELECT any time to use the {0}.', G.itemName(id))); }
        if (pick === 'TOSS') {
          if (bag.isKey(id)) { yield* scr.say(G.T("That's too important to toss!")); return; }
          if (yield* G.ask(G.T('Throw away {0}?', G.itemName(id)))) { bag.remove(id, bag.count(id)); }
        }
      },
    }));
  };
  // battle bag: returns {item, target} or null
  G.bagMenuBattle = function* (bsc) {
    let res = null;
    yield* G.engine.run(new BagScreen({
      pockets: [ITEMS, BALLS, KEYS], filter: id => bag.pocketOf(id) !== KEYS || id === 'POKE_FLUTE',
      onPick: function* (id, scr) {
        if (bag.isKey(id) && id !== 'POKE_FLUTE') { yield* scr.say(G.T("That can't be used here.")); return; }
        if (/STONE$|RARE_CANDY|^TM_|^HM_|REPEL|ESCAPE_ROPE|VITAMIN/.test(id) || VITAMIN[id]) { yield* scr.say(G.T("That can't be used here.")); return; }
        if (needsTarget(id)) {
          const t = yield* G.partyScreen({ msg: G.T('Use on which POKéMON?'), pick: function* (m) { return true; } });
          if (t < 0) return;
          res = { item: id, target: t }; scr.done = true; return;
        }
        res = { item: id }; scr.done = true;
      },
    }));
    return res;
  };
  // SELECT while walking. Set before lounge.js, which wraps it: in the Social Zone the button lists who's there
  G.onSelect = function () {
    const id = G.state.registered;
    if (G.glitch && G.glitch.blocked()) return; // as START: off while an escaped trainer's script waits
    if (id && bag.has(id)) G.spawnScript(useRegistered(id), 'select-item');
    else if (bag.items().some(e => QUICK.has(e.id))) G.spawnScript(G.say(G.T('Open a KEY item in the BAG and choose SELECT to use it with this button.')), 'select-item');
  };
  function* useRegistered(id) {
    yield* G.useItemField(id, { say: t => G.say(t), done: false }); // stands in for the bag screen field items talk to
    G.closeMenus = false; // they ask the START menu to close, and none is open
  }
  G.useItemField = function* (id, scr) {
    const say = t => scr ? scr.say(t) : G.say(t);
    if (needsTarget(id)) {
      yield* G.partyScreen({ msg: G.T('Use on which POKéMON?'), note: m => fitNote(id, m), pick: function* (m, i, ps) {
        const ok = yield* applyToMon(id, m, t => ps.say(t), null);
        if (ok && !isMachine(id)) bag.remove(id);
        return true;
      } });
      return;
    }
    if (G.fieldItems && G.fieldItems[id]) { const r = yield* G.fieldItems[id](scr); return r; }
    if (/BALL$/.test(id) || X_ITEM[id] || id === 'POKE_DOLL' || id === 'GUARD_SPEC' || id === 'DIRE_HIT') { yield* say(G.T("That can't be used now.")); return; }
    yield* say(G.T('OAK: {PLAYER}! This isn\'t the time to use that!'));
  };
})(window.G);
