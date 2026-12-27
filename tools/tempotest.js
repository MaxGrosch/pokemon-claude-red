// Checks how fast the game plays (src/game/tempo.js): FAST battles end exactly like NORMAL ones, holding B turns pages and
// winds scenes forward without ever choosing anything, and both stay within their time budgets.
// Plan: docs/plans/spieltempo.md        usage: node tools/tempotest.js [folder for screenshots]
'use strict';
const path = require('path');
const H = require('./headless.js');
const G = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }).G; G.boot();
const E = G.engine, I = G.input, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };
const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const withSeed = (seed, f) => { const keep = Math.random; Math.random = seeded(seed); try { return f(); } finally { Math.random = keep; } };
const top = () => E.top(), nm = () => top().constructor.name, shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
const seconds = frames => +(frames / 60).toFixed(1);

function fresh(o, map, x, y, dir) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.noEncounters = true; for (const b of I.BTN) I.injected[b] = false;
  const S = G.state = G.newState(); S.flags.EVENT_GOT_STARTER = true; Object.assign(S.options, o); G.textSpeed = S.options.textSpeed;
  S.party = withSeed(1, () => [new G.Mon('CHARMELEON', 34, { moves: ['SLASH', 'EMBER', 'DIG'] }), new G.Mon('PIDGEOTTO', 30, { moves: ['WING_ATTACK'] }), new G.Mon('PIKACHU', 30, { moves: ['THUNDERBOLT'] })]);
  G.ow.locks = 0; G.ow.load(map || 'Route6', x || 10, y || 20, dir || 'down'); H.runFrames(G, 3);
  return S;
}

// ---------------- whole battles ----------------
const P = G.BattleScene.prototype, said = [], msg = P.msg; P.msg = function (t, o) { if (t) said.push(G.fmt(t)); return msg.call(this, t, o); };
const snapshot = () => { const S = G.state; return JSON.stringify([S.party.map(m => m.toJSON()), S.money, S.bag, S.dex, S.boxes.map(b => b.map(m => m.toJSON())), S.map]); };
// plays one battle from a seed. The choices come from the seed too, one per question, so they don't depend on the pace.
// chaos: any POKéMON with any moves, items, switches; otherwise a strong team that keeps attacking
const MOVES = G.DATA.moveList.filter(m => m !== 'STRUGGLE'), SPECIES = G.DATA.dexOrder.slice(1), CLASSES = Object.keys(G.DATA.parties).filter(k => G.DATA.parties[k].length);
function battle(seed, type, o, chaos, reaction) {
  const S = fresh(o), pick = seeded(seed * 31 + 7), any = a => a[Math.floor(pick() * a.length)];
  const mk = lv => { const m = new G.Mon(any(SPECIES), lv); m.moves = []; while (m.moves.length < 4) m.addMove(any(MOVES)); return m; };
  const opts = withSeed(seed, () => {
    if (chaos) { S.party = [mk(30), mk(28), mk(31)]; S.bag = [{ id: 'SUPER_POTION', n: 5 }, { id: 'POKE_BALL', n: 5 }]; }
    if (type === 'wild') return { type, enemyParty: [chaos ? mk(26) : new G.Mon('ODDISH', 15)] };
    const cls = chaos ? any(CLASSES) : type === 'gym' ? 'LT_SURGE' : 'JR_TRAINER_M', enemyParty = G.makeTrainerParty(cls, type === 'gym' || chaos ? 1 : 3);
    return { type: 'trainer', enemyParty, trainer: { cls, displayName: cls, money: 1000, winText: 'Oh no!' }, trainerItems: [], transition: type === 'gym' ? 'boss' : 'trainer' };
  });
  opts.rng = seeded(seed * 17 + 3); said.length = 0;
  let res = null, frames = 0, asked = null, waited = 0; const sceneOf = () => E.scenes.find(s => s instanceof G.BattleScene);
  const act = P.chooseAction, party = P.partyMenu, alive = () => S.party.findIndex(m => m.hp > 0);
  P.partyMenu = function* () { return alive(); }; const name = G.nameEntry; G.nameEntry = function* () { return ''; };
  if (chaos) P.chooseAction = function* (b) {
    yield; const r = pick(), ml = b.moveList(b.p), dis = b.p.v.disabled, can = ml.map((_, i) => i).filter(i => ml[i].pp > 0 && !(dis && dis.move === ml[i].id));
    if (r < 0.06 && b.wild) return { type: 'run' }; if (r < 0.14 && b.wild) return { type: 'item', item: 'POKE_BALL' }; if (r < 0.2) return { type: 'item', item: 'SUPER_POTION', target: b.p.idx };
    const other = S.party.findIndex((m, i) => i !== b.p.idx && m.hp > 0); if (r < 0.28 && other >= 0) return { type: 'switch', index: other };
    return { type: 'fight', slot: can.length ? any(can) : 0 };
  };
  G.spawnScript((function* () { res = yield* G.runBattle(opts); })());
  while (!(res !== null && !G.scriptRunning) && frames < 60000) {
    const t = top(), sc = sceneOf(), wants = t instanceof G.ui.Menu || t instanceof G.ui.TextBox || (sc && ((sc.box && sc.box.waiting) || sc.menu || sc.statsBox)) || t.box || (t !== sc && t !== G.ow && t.opaque);
    if (t instanceof G.ui.Menu && t !== asked) { asked = t; t.sel = Math.floor(pick() * t.items.length); }
    waited = wants ? waited + 1 : 0; I.injected.a = waited > (reaction || 0) && frames % 2 === 0; E.tick(); frames++;
  }
  I.injected.a = false; P.chooseAction = act; P.partyMenu = party; G.nameEntry = name;
  if (res === null) ok(false, `battle ${seed} ${type} got stuck`);
  return { res, frames, said: said.slice(), end: snapshot() };
}
if (process.argv.includes('--golden')) {
  for (const anim of [true, false]) for (const [t, c] of [['wild', 0], ['trainer', 0], ['gym', 0], ['wild', 1], ['trainer', 1]]) { const a = []; for (let i = 1; i <= 6; i++) a.push(battle(i, t, { battleSpeed: 'normal', battleAnim: anim }, c).frames); console.log(anim, t, c, JSON.stringify(a)); }
  process.exit();
}
