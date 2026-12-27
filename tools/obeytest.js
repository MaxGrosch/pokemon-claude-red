// Checks obedience by BADGE (src/game/rules.js, src/game/battle.js): the limits, how often an order is ignored, what that
// costs, who is never asked, and that everyone in the game who names a level names the right one. Also the five MASTER BALLs.
// Any edition: EDITION=blue node tools/obeytest.js        Plan: docs/plans/gehorsam-und-meisterbaelle.md
// usage: node tools/obeytest.js [folder for screenshots]
'use strict';
const path = require('path'), H = require('./headless.js');
const native = Math.random; let dice = null; Math.random = () => dice ? dice() : native(); // before loading: battles keep the function they find
const { G } = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }); G.boot();
const E = G.engine, R = G.rules, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };
const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const BADGES = ['BOULDERBADGE', 'CASCADEBADGE', 'THUNDERBADGE', 'RAINBOWBADGE', 'SOULBADGE', 'MARSHBADGE', 'VOLCANOBADGE', 'EARTHBADGE'];
const LIMIT = { BOULDERBADGE: 25, CASCADEBADGE: 30, THUNDERBADGE: 35, RAINBOWBADGE: 50, MARSHBADGE: 55, EARTHBADGE: 999 }; // SOUL and VOLCANO raise nothing
const mon = (sp, lv, o) => new G.Mon(sp, lv, o);
function fresh(party, badges, map, x, y, dir) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.noEncounters = true;
  const S = G.state = G.newState(); S.trainerId = 77; S.flags.EVENT_GOT_STARTER = true; S.options.battleAnim = false; S.party = party || [mon('PIKACHU', 20)]; S.badges = badges || [];
  G.ow.locks = 0; G.ow.load(map || 'PalletTown', x || 5, y || 6, dir || 'down'); H.runFrames(G, 3); return S;
}
const NO = ['{0} is slacking off.', '{0} refuses to obey!', '{0} looked away instead!', '{0} paid no attention to orders!'];
// one battle without a screen
function battle(foe, o) {
  const b = new G.Battle(Object.assign({ type: 'wild', enemyParty: [foe || mon('CHANSEY', 50)] }, o)); b.msgs = [];
  b.ui = new Proxy({}, { get: (t, k) => k === 'msg' ? function* (m) { b.msgs.push(m); } : function* () {} }); return b;
}
const run = g => { let r; do r = g.next(); while (!r.done); return r.value; };
const refused = b => b.msgs.filter(m => NO.some(t => m === G.T(t, b.label(b.p)))).length;
const rolling = (f, g) => { dice = f; try { return g(); } finally { dice = null; } };

// ---------------- the limits ----------------
{
  for (let set = 0; set < 256; set++) { // every combination, in both orders
    const have = BADGES.filter((b, i) => set >> i & 1), want = Math.max(20, ...have.map(b => LIMIT[b] || 0));
    for (const l of [have, have.slice().reverse()]) { const got = R.obeyLevel(l); ok(want === 999 ? got === Infinity : got === want, have + ': ' + got); }
  }
  eq(BADGES.map((b, i) => R.disobeys(56, BADGES.slice(0, i + 1))), [0.7, 0.7, 0.7, 0.6, 0.6, 0.1, 0.1, 0], 'Lv 56 on the way through the gyms');
  for (const have of [[], ['BOULDERBADGE'], ['MARSHBADGE']]) { const n = R.obeyLevel(have); eq([-19, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 45].map(k => R.disobeys(n + k, have)), [0, 0, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.7, 0.7], 'step by step above ' + n); }
  eq([0, 100, 132, 255].map(l => [R.disobeys(l, []), R.disobeys(l, BADGES)]), [[0, 0], [0.7, 0], [0.7, 0], [0.7, 0]], 'also the levels of glitches');
}
// ---------------- an ignored order ----------------
{
  // the first number drawn decides; the second picks the message
  const turn = (lv, first, o = {}) => { const S = fresh([mon('PIKACHU', lv, { moves: ['TACKLE'] })], o.badges); const b = battle(null, o.opts); if (o.prepare) o.prepare(b, S.party[0]); let n = 0; rolling(() => { n++; return n === 1 ? first : 0.5; }, () => run(b.doMove(b.p, o.move || 'TACKLE'))); return { b, n, pp: S.party[0].moves[0].pp, foe: b.mon(b.e), m: S.party[0] }; };
  let t = turn(24, 0.399); eq([refused(t.b), t.b.msgs.length, t.pp, t.foe.hp === t.foe.maxhp, t.b.p.v.moved], [1, 1, 35, true, true], 'Lv 24 at 0.399: one message, no PP, nothing happens');
  ok(!t.b.p.v.lastMove && !t.b.p.v.lastUsed, 'no move for MIRROR MOVE to copy');
  t = turn(24, 0.401); eq([refused(t.b), t.pp], [0, 34], 'at 0.401 it obeys'); ok(t.foe.hp < t.foe.maxhp, 'and hits');
  t = turn(27, 0.699); eq(refused(t.b), 1, 'Lv 27 at 0.699'); t = turn(100, 0.701); eq(refused(t.b), 0, 'even Lv 100 obeys at 0.701');
  const seen = new Set(); for (const p of [0, 0.3, 0.6, 0.9]) { fresh([mon('PIKACHU', 30, { moves: ['TACKLE'] })]); const b = battle(); let n = 0; rolling(() => n++ ? p : 0, () => run(b.doMove(b.p, 'TACKLE'))); seen.add(b.msgs[0]); }
  eq([...seen].sort(), NO.map(x => G.T(x, 'PIKACHU')).sort(), 'four ways to say no'); ok([...seen].every(x => !/is slacking|refuses|looked away|paid no/.test(x)), 'in German: ' + [...seen]);
  // up to the limit nothing is drawn: such a battle runs as it did before there was a rule
  const drawn = (lv, badges, off) => { const keep = R.disobeys; if (off) R.disobeys = () => 0; const S = fresh([mon('PIKACHU', lv, { dvs: { atk: 8, def: 8, spd: 8, spc: 8 }, moves: ['TACKLE'] })], badges); const foe = mon('CHANSEY', 50, { dvs: { atk: 8, def: 8, spd: 8, spc: 8 } }), b = battle(foe), r = seeded(4); let n = 0; rolling(() => { n++; return r(); }, () => { for (let i = 0; i < 20; i++) run(b.doMove(b.p, 'TACKLE')); }); R.disobeys = keep; return [n, foe.hp, S.party[0].moves[0].pp]; };
  for (const [lv, badges] of [[20, []], [25, ['BOULDERBADGE']], [55, ['MARSHBADGE']], [100, ['EARTHBADGE']]]) eq(drawn(lv, badges), drawn(lv, badges, true), 'the same battle at Lv ' + lv);
  ok(drawn(21, [])[0] !== drawn(21, [], true)[0], 'and one level above it is another');
}
// ---------------- how often ----------------
{
  for (const [lv, want] of [[20, 0], [21, 0.1], [24, 0.4], [27, 0.7], [90, 0.7]]) { const r = seeded(lv); let no = 0; const N = 6000; fresh([mon('PIKACHU', lv, { moves: ['SPLASH'] })]); rolling(r, () => { for (let i = 0; i < N; i++) { const b = battle(); run(b.doMove(b.p, 'SPLASH')); no += refused(b); } }); ok(Math.abs(no / N - want) < 0.02 && (want || !no), `Lv ${lv}: ${no / N}, want ${want}`); }
}
// ---------------- whoever it came from ----------------
{
  const caught = mon('PIKACHU', 27), egg = G.breeding.makeEgg(mon('PIKACHU', 27)); delete egg.egg; egg.level = 27; egg.recalc(); egg.healFull();
  for (const [what, m] of [['raised', mon('PIKACHU', 27)], ['traded', mon('PIKACHU', 27, { ot: 'TOM', otId: 5 })], ['caught', G.Mon.from(JSON.parse(JSON.stringify(caught)))], ['hatched', egg]]) {
    fresh([m]); let b = battle(); rolling(() => 0.69, () => run(b.doMove(b.p, m.moves[0].id))); eq(refused(b), 1, what + ': ignores');
    G.state.badges = ['BOULDERBADGE', 'CASCADEBADGE']; b = battle(); rolling(() => 0, () => run(b.doMove(b.p, m.moves[0].id))); eq(refused(b), 0, what + ': obeys after the next BADGE');
  }
}
// ---------------- moves over several turns, and other reasons to lose a turn ----------------
{
  for (const mv of ['SOLARBEAM', 'THRASH', 'BIDE', 'WRAP', 'RAGE', 'FLY']) {
    fresh([mon('PIKACHU', 60, { moves: [mv] })]); const m = G.state.party[0]; let b = battle(mon('CHANSEY', 100)); rolling(() => 0, () => run(b.doMove(b.p, mv))); eq([refused(b), m.moves[0].pp], [1, m.moves[0].max], mv + ': starting it can fail');
    b = battle(mon('CHANSEY', 100)); let n = 0; rolling(() => n++ ? 0.4 : 0.99, () => run(b.doMove(b.p, mv))); const v = b.p.v, on = v.charging || v.thrash || v.bide || v.trapping || v.rage; ok(on, mv + ': started'); if (!on) continue;
    b.msgs.length = 0; rolling(() => 0, () => run(b.doMove(b.p, mv))); eq(refused(b), 0, mv + ': going on never does');
  }
  const why = (prep, first) => { fresh([mon('PIKACHU', 60, { moves: ['TACKLE'] })]); const b = battle(); prep(b.mon(b.p), b.p.v); rolling(() => first, () => run(b.doMove(b.p, 'TACKLE'))); return [refused(b), b.msgs.length]; };
  eq(why(m => { m.status = 'SLP'; m.sleep = 3; }, 0), [0, 1], 'asleep: one reason'); eq(why(m => { m.status = 'FRZ'; }, 0), [0, 1], 'frozen'); eq(why(m => { m.status = 'PAR'; }, 0), [0, 1], 'paralyzed'); eq(why((m, v) => { v.flinch = true; }, 0), [0, 1], 'flinched');
  eq(why((m, v) => { v.confused = 3; }, 0), [0, 2], 'hurt itself in confusion'); eq(why((m, v) => { v.confused = 3; }, 0.6), [1, 2], 'confused, but able to: then it may refuse');
  fresh([mon('PIKACHU', 60, { moves: ['TACKLE'] })]); let b = battle(); rolling(() => 0, () => run(b.doMove(b.p, 'STRUGGLE'))); eq(refused(b), 1, 'STRUGGLE is an order, too');
}
// ---------------- who is never asked ----------------
{
  fresh([mon('PIKACHU', 100, { moves: ['TACKLE'] })]); let b = battle(mon('MEWTWO', 100)); rolling(() => 0, () => run(b.doMove(b.e, 'TACKLE'))); eq([refused(b), b.msgs.some(m => NO.some(t => m.includes(G.T(t, '').trim())))], [0, false], 'the other side always obeys');
  b = battle(null, { type: 'trainer', trainer: { cls: 'LASS', displayName: 'X', money: 0 }, noBadgeBoost: true, noExp: true }); rolling(() => 0, () => run(b.doMove(b.p, 'TACKLE'))); eq(refused(b), 0, 'where BADGEs do not count');
  // the places that start such battles say so, all of them
  for (const f of ['src/game/social.js', 'src/game/lounge.js']) { const src = require('fs').readFileSync(path.join(__dirname, '..', f), 'utf8'), n = (src.match(/runBattle\(\{/g) || []).length; ok(n > 0 && (src.match(/noBadgeBoost: true/g) || []).length === n, f + ': ' + n); }
}
// ---------------- in a real battle, by button ----------------
{
  const P = G.BattleScene.prototype, act = P.chooseAction, msg = P.msg, rule = R.disobeys, said = []; let k = 0, asked = 0, res = null, snapped = false;
  const S = fresh([mon('PIKACHU', 100, { moves: ['SPLASH'] }), mon('ABRA', 100)]); S.bag = [{ id: 'POTION', n: 3 }]; S.party[0].hp = 50; G.autoBattleText = true;
  R.disobeys = (l, b) => { asked++; return rule(l, b) && 1; }; // refuses every time
  P.msg = function (t, o) { said.push(String(t)); return msg.call(this, t, o); };
  P.chooseAction = function* () { return [{ type: 'fight', slot: 0 }, { type: 'item', item: 'POTION', target: 0 }, { type: 'switch', index: 1 }, { type: 'fight', slot: 0 }, { type: 'run' }][k++] || { type: 'run' }; };
  G.spawnScript((function* () { res = yield* G.runBattle({ type: 'wild', enemyParty: [mon('MAGIKARP', 5, { moves: ['SPLASH'] })] }); })());
  for (let i = 0; i < 6000 && res === null; i++) { E.tick(); if (!snapped && NO.some(x => said[said.length - 1] === G.T(x, 'PIKACHU'))) { for (let j = 0; j < 20; j++) E.tick(); snapped = true; if (SHOTS) H.shot(G, path.join(SHOTS, 'refused.png'), 3); } }
  ok(snapped, 'refused on screen'); eq([res, k, asked, S.party[0].moves[0].pp], ['run', 5, 2, 40], 'two orders refused; the item, the switch and running are no orders'); ok(S.party[0].hp > 50, 'the POTION worked'); eq(said.filter(t => /KARPADOR.*PLATSCHER/.test(t)).length >= 3, true, 'the other side had all its turns');
  P.chooseAction = act; P.msg = msg; R.disobeys = rule; G.autoBattleText = false;
  // running and throwing a BALL take no order either
  fresh([mon('PIKACHU', 100)]); let b = battle(mon('MAGIKARP', 5)); const r = rolling(() => 0, () => run(b.tryRun())); ok(r && !refused(b), 'running'); G.state.bag = [{ id: 'POKE_BALL', n: 1 }]; b = battle(mon('MAGIKARP', 5)); rolling(() => 0, () => run(b.throwBall('MASTER_BALL'))); ok(!refused(b), 'a BALL');
}
/*TEXTS*/
console.log(count + ' checks, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
