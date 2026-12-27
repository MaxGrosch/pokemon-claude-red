// Checks how fast the game plays (src/game/tempo.js): FAST battles end exactly like NORMAL ones, holding B turns pages and
// winds scenes forward without ever choosing anything, and both stay within their time budgets.
// Plan: docs/plans/spieltempo.md        usage: node tools/tempotest.js [folder for screenshots]
'use strict';
const path = require('path'), { execFile } = require('child_process');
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
  const S = G.state = G.newState(); S.flags.EVENT_GOT_STARTER = true; Object.assign(S.options, { textSpeed: 2 }, o); S.badges = ['EARTHBADGE']; // everyone obeys: this is about the pace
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
const NORMAL = { battleSpeed: 'normal' }, FAST = { battleSpeed: 'fast', textSpeed: 4 };

// ---------------- the pace changes nothing else ----------------
{
  // NORMAL plays as it did before there was a choice: frames of the same battles, counted then
  const frames = (t, anim) => [1, 2, 3, 4].map(i => battle(i, t, { battleSpeed: 'normal', battleAnim: anim }).frames);
  eq([frames('wild', true), frames('trainer', true), frames('trainer', false)], [[411, 415, 411, 411], [513, 517, 513, 513], [503, 509, 503, 503]], 'NORMAL takes as long as ever');
}
// 200 battles, each once in NORMAL and once in FAST: result, party, money, bag and every message in the same order
function compare(from, to) {
  const diff = [], results = {};
  for (let i = from; i <= to; i++) for (const t of ['wild', 'trainer']) {
    const a = battle(i, t, NORMAL, true), b = battle(i, t, Object.assign({ turbo: i % 2 === 0, battleAnim: i % 3 > 0 }, FAST), true); results[a.res] = (results[a.res] || 0) + 1;
    if (a.res !== b.res || a.end !== b.end || JSON.stringify(a.said) !== JSON.stringify(b.said)) diff.push(`${t} ${i}: ${a.res}/${b.res}, first other message ${a.said.findIndex((x, k) => x !== b.said[k])}`);
    if (b.frames >= a.frames) diff.push(`${t} ${i} isn't faster`);
  }
  return { diff, results, bad };
}
const part = process.argv.indexOf('--battles');
if (part > 0) { console.log(JSON.stringify(compare(+process.argv[part + 1], +process.argv[part + 2]))); process.exit(); }
const parts = [[1, 34], [35, 67], [68, 100]].map(r => new Promise(done => execFile(process.execPath, [__filename, '--battles', ...r], (e, out) => { try { done(JSON.parse(out.trim().split('\n').pop())); } catch (x) { done({ diff: ['no answer: ' + out + e], results: {}, bad: 1 }); } })));
// ---------------- time budgets ----------------
const mean = (t, o, react) => { let n = 0; for (let i = 1; i <= 6; i++) n += battle(i, t, o, false, react).frames; return seconds(n / 6); };
for (const [t, most] of [['wild', 2.5], ['trainer', 3], ['gym', 11]]) { const now = mean(t, FAST), was = mean(t, { battleSpeed: 'normal', textSpeed: 3 }); console.log(`${t}: ${was} s, FAST ${now} s`); ok(now <= most, `${t} battle within ${most} s: ${now}`); ok(now < was / 2, t + ' at least twice as fast: ' + was); }

// ---------------- what keeps its full length ----------------
const drain = g => { let n = 0; while (!g.next().done && n < 9999) n++; return n; };
{
  const inBattle = (o, opts, f) => { const S = fresh(o), b = new G.Battle(Object.assign({ type: 'wild', enemyParty: [new G.Mon('PIDGEY', 5)] }, opts)), sc = new G.BattleScene({ bg: 'grass' }); sc.b = b; b.ui = sc; sc.show.p = sc.show.e = true; return f(sc, b, S); };
  const both = (f, opts) => [NORMAL, FAST].map(o => inBattle(o, opts, f));
  let [n, q] = both(sc => drain(sc.ballThrow('POKE_BALL', 3, true))); ok(n === q && n > 150, `throwing a BALL: ${n}, FAST ${q}`);
  [n, q] = both(sc => { sc.entrance = true; return drain(sc.slideIn(sc.b)); }); eq([n, q], [40, 40], 'the entrance of a leader');
  [n, q] = both(sc => drain(sc.slideIn(sc.b))); eq([n, q], [40, 8], 'anyone else');
  const len = (o, kind) => { const S = fresh(o); let k = 0; G.spawnScript(G.runBattle({ type: 'trainer', enemyParty: [new G.Mon('PIDGEY', 5)], trainer: { cls: 'BROCK', displayName: 'BROCK', money: 0 }, trainerItems: [], transition: kind })); while (!(top() instanceof G.BattleScene) && k < 200) { E.tick(); k++; } let slid = 0; while (!top().box && slid < 200) { E.tick(); slid++; } return [k, slid]; };
  eq(len(FAST, 'boss'), len(NORMAL, 'boss'), 'a leader comes in at full length'); ok(len(FAST, 'trainer')[0] < 20, 'a trainer quickly');
  eq(both((sc, b) => G.tempo.fast(b), { pvp: { rng: Math.random } }), [false, false], 'never in a link battle');
  eq(both((sc, b) => { sc.disp.p = 0; const k = drain(sc.syncHp(b.p)); return [k < 15, sc.disp.p === b.mon(b.p).hp]; }), [[false, true], [true, true]], 'the HP bar ends in the same place');
  // evolving: as long as ever, and B held down since before doesn't stop it
  const evo = (o, hold) => { const S = fresh(o); S.party = [new G.Mon('PIDGEY', 18)]; let k = 0, res = null; I.injected.b = hold; H.runFrames(G, 2); G.spawnScript((function* () { res = yield* G.evolve(S.party[0], 'PIDGEOTTO'); })()); while (res === null && k < 3000) { I.injected.a = k % 20 === 19; E.tick(); k++; } I.injected.a = I.injected.b = false; return [res, S.party[0].species, k]; };
  const e = evo(NORMAL, false); eq(e.slice(0, 2), [true, 'PIDGEOTTO'], 'evolves'); eq([evo(FAST, false), evo(FAST, true)], [e, e], 'evolution, FAST and with B held');
  // level up: twice a box for everyone, or once for whoever fought
  const boxes = o => inBattle(o, {}, (sc, b, S) => { E.push(sc); const old = { maxhp: 1, atk: 1, def: 1, spd: 1, spc: 1 }; return [0, 1].map(i => { const g = sc.levelStats(S.party[i], old); let k = 0, seen = 0, r = g.next(); while (!r.done && k++ < 50) { if (sc.statsBox) seen++; if (o === FAST && k === 1) { E.draw(G.gfx.screen); shot('level-up'); } I.pressed.a = true; r = g.next(); I.pressed.a = false; } return k; }); });
  eq([boxes(NORMAL), boxes(FAST)], [[2, 2], [1, 0]], 'stat boxes to press away');
}

// ---------------- one press, one page ----------------
const tapA = () => { I.injected.a = true; E.tick(); I.injected.a = false; for (let i = 0; i < 3; i++) E.tick(); };
for (const o of [NORMAL, FAST, Object.assign({ turbo: true }, FAST)]) {
  const what = JSON.stringify(o); fresh(o); const tb = E.push(new G.ui.TextBox('One\fTwo\fThree')); for (let i = 0; i < 10; i++) E.tick(); eq(tb.page, 0, 'waits ' + what); tapA(); eq(tb.page, 1, 'a page ' + what);
  I.injected.pointer = { x: 5, y: 5, click: true }; for (let i = 0; i < 12; i++) E.tick(); eq(tb.page, 2, 'a click ' + what); I.injected.pointer = null; E.pop(tb);
  // in battle: messages one after the other, each needs its own press
  fresh(o); const sc = new G.BattleScene({ bg: 'grass' }); sc.b = new G.Battle({ type: 'wild', enemyParty: [new G.Mon('PIDGEY', 5)] }); E.push(sc); let at = 0; G.spawnScript((function* () { for (at = 1; at < 6; at++) yield* sc.msg('Message ' + at); })());
  for (let i = 0; i < 40; i++) E.tick(); eq(at, 1, 'a message waits ' + what); for (let k = 2; k < 5; k++) { tapA(); for (let i = 0; i < 20; i++) E.tick(); eq(at, k, 'one message a press ' + what); }
}
{
  fresh(FAST); let tb = E.push(new G.ui.TextBox('A whole page of text, all there at once.')); eq(tb.chars, tb.total(), 'INSTANT: the page is there'); E.pop(tb);
  fresh({ textSpeed: 1 }); tb = E.push(new G.ui.TextBox('A whole page of text, letter by letter.')); for (let i = 0; i < 6; i++) E.tick(); eq(tb.chars, 6, 'SLOW: a letter a frame'); E.pop(tb);
  const S = fresh({}); delete S.options.textSpeed; delete S.options.battleSpeed; tb = E.push(new G.ui.TextBox('An old save.')); E.tick(); E.tick(); eq(tb.chars, 4, 'no setting: MID'); ok(G.tempo.fast({ o: {} }), 'and FAST battles'); E.pop(tb);
  eq(G.newState().options.textSpeed, 4, 'a new game starts with INSTANT');
}

// ---------------- holding B ----------------
const ticks = n => { for (let i = 0; i < n; i++) E.tick(); }, holdB = on => { I.injected.b = on; };
{
  const LONG = 'One\fTwo\fThree\fFour\fFive\fSix', S = fresh(FAST), box = () => E.push(new G.ui.TextBox(LONG));
  let tb = box(); ticks(3); ok(G.tempo.skipHint(), 'says how, until it was used'); E.draw(G.gfx.screen); shot('hint'); holdB(true); ticks(8); holdB(false); ticks(3); eq(tb.page, 1, 'a tap on B turns one page'); holdB(true); ticks(80); ok(tb.done, 'held: all pages'); holdB(false); E.pop(tb); eq(G.tempo.skipHint(), '', 'and the hint is gone'); eq(S.options.skipKnown, true, 'for good');
  ticks(2); holdB(true); ticks(30); tb = box(); ticks(120); eq(tb.page, 0, 'B down since before: nothing is skipped'); holdB(false); ticks(2); holdB(true); ticks(80); ok(tb.done, 'pressed again: it goes'); holdB(false); E.pop(tb);
  tb = box(); I.injected.a = true; ticks(120); eq(tb.page, 1, 'holding A turns one page only'); I.injected.a = false; E.pop(tb);
  // each page stays up a moment, however many steps a frame runs
  G.spawnScript(G.say(LONG)); ticks(2); tb = top(); holdB(true); const up = {}; for (let i = 0; i < 200 && !tb.done; i++) { up[tb.page] = (up[tb.page] || 0) + 1; E.tick(); } holdB(false); ticks(3); ok([2, 3, 4].every(p => up[p] >= 6 && up[p] <= 8), 'about a tenth of a second a page: ' + JSON.stringify(up));
  // it stops at every question and never answers one
  const stops = (what, gen, isIt) => { fresh(FAST); G.state.bag = [{ id: 'POTION', n: 3 }]; let r = 'open'; G.spawnScript((function* () { yield* G.say('Well...'); r = yield* gen(); })()); ticks(2); holdB(true); ticks(400); const t = top(); ok(r === 'open' && isIt(t), `${what} waits with B held (${r}, ${t.constructor.name})`); holdB(false); };
  const isMenu = t => t instanceof G.ui.Menu;
  stops('YES/NO', () => G.ask('One\fTwo\fReally?'), isMenu); stops('a list', () => G.choose(['A', 'B', 'CANCEL']), isMenu); stops('the shop', () => G.mart(['POTION', 'POKE_BALL']), isMenu); stops('the PC', () => G.usePC(), isMenu);
  stops('forgetting a move', () => G.learnMoveFlow(new G.Mon('PIDGEY', 20, { moves: ['GUST', 'TACKLE', 'SURF', 'CUT'] }), 'FLY'), isMenu); stops('a nickname', () => G.nameEntry('Name?', 'X', 10), t => t !== G.ow); stops('the party', () => G.partyScreen({}), t => t.constructor.name === 'PartyScreen');
  stops('the battle menu', () => G.runBattle({ type: 'wild', enemyParty: [new G.Mon('PIDGEY', 5)] }), t => t instanceof G.BattleScene && t.menu && t.menu.kind === 'action' && t.menu.sel === 0);
  { fresh(FAST); G.spawnScript(G.runBattle({ type: 'wild', enemyParty: [new G.Mon('PIDGEY', 5)] })); ticks(2); holdB(true); ticks(200); I.injected.a = true; ticks(1); I.injected.a = false; ticks(200); ok(top().menu && top().menu.kind === 'moves', 'and the moves'); holdB(false); }
}
// ---------------- steps a frame ----------------
{
  const steps = () => { const f = G.frame; E.tick(); return G.frame - f; }, S = fresh(FAST);
  eq(steps(), 1, 'walking'); holdB(true); ticks(40); eq(steps(), 1, 'running with B'); holdB(false); ticks(2);
  G.spawnScript(E.wait(100000)); ticks(1); holdB(true); ticks(12); eq(steps(), 1, 'a scene, B just pressed'); ticks(10); eq(steps(), 4, 'held: winds forward'); E.draw(G.gfx.screen); shot('winding'); let pt = S.playTime; ticks(60); eq(S.playTime - pt, 60, 'play time stays real');
  const m = E.push(new G.ui.Menu(['A', 'B'], { y: 20 })); eq(steps(), 1, 'a menu on top'); E.pop(m); const x = E.push({ update() {}, draw() {} }); eq(steps(), 1, 'a scene nobody listed'); E.pop(x);
  G.lounge.net.want = true; eq(steps(), 1, 'online'); ok(!G.tempo.fast({ o: {} }), 'no FAST online'); G.lounge.net.want = false; G.ow.load(G.socialInternals.ZONE, 5, 5, 'down'); eq(steps(), 1, 'Social Zone'); ok(!G.tempo.fast({ o: {} }), 'nor there');
  holdB(false); G.ow.load('PalletTown', 5, 6, 'down'); ticks(1); eq(steps(), 1, 'let go');
}

// ---------------- scenes: wound forward they leave the same world behind ----------------
{
  const world = () => { const S = G.state, p = G.ow.player; return JSON.stringify([S.flags, S.toggles, S.bag, S.money, S.badges, S.party.map(m => m.toJSON()), S.boxes.length, S.dex, G.ow.map.name, p.x, p.y, p.dir, S.pc, S.lastHeal]); };
  const FIGHTS = ['runBattle', 'startTrainerBattle', 'startWildBattle'], real = FIGHTS.map(k => G[k]), fights = on => FIGHTS.forEach((k, i) => { G[k] = on ? real[i] : function* () { yield; return 'win'; }; }), ALLFLAGS = m => [...new Set((String(m.step || '') + String(m.enter || '')).match(/EVENT_\w+/g) || [])];
  // starts the scene, then reads it with A or with B held; menus get their first answer. → [world, frames]
  function scene(map, x, y, dir, prep, begin, wind) {
    return withSeed(99, () => {
      const S = fresh(FAST, map, x, y, dir); prep(S); G.ow.load(map, x, y, dir); H.runFrames(G, 5); for (let i = 0; i < 3000 && G.scriptRunning; i++) { I.injected.a = i % 4 === 0; E.tick(); } I.injected.a = false; H.runFrames(G, 3);
      fights(false); begin(S); let n = 0; if (!G.scriptRunning) { fights(true); return null; }
      for (; n < 12000 && (G.scriptRunning || top() !== G.ow); n++) { const t = top(); I.injected.b = wind; I.injected.a = (!wind || !(t === G.ow || t instanceof G.ui.TextBox)) && n % 4 === 0; E.tick(); }
      holdB(false); I.injected.a = false; fights(true); if (n >= 12000) return ['stuck', n]; ticks(3); return [world(), n];
    });
  }
  const pair = (what, ...a) => { const r = scene(...a, false), w = scene(...a, true); if (!r || !w) { ok(false, what + ': did not start'); return [0, 0]; } ok(r[0] === w[0] && r[0] !== 'stuck', what + ' ends in the same place'); return [r[1], w[1]]; };
  const oak = pair('OAK', 'PalletTown', 10, 1, 'up', S => { S.party = []; S.flags = {}; }, () => G.scripts.onStep(G.ow.map, 10, 1)); console.log(`OAK's scene: ${seconds(oak[0])} s, wound forward ${seconds(oak[1])} s`); ok(oak[1] <= 300, 'within 5 s');
  const heal = pair('the nurse', 'ViridianPokecenter', 3, 3, 'up', S => { S.party[0].hp = 1; }, () => { G.ow.player.dir = 'up'; G.ow.interact(); }); console.log(`healing: ${seconds(heal[0])} s, wound forward ${seconds(heal[1])} s`); ok(heal[1] < heal[0] / 2, 'healing is quicker too');
  // every step script in the game: the first cell that sets it off, with no story flags and with all of them
  let fired = 0; const slow = [];
  for (const name of Object.keys(G.MAPSCRIPTS).filter(n => G.MAPDATA.maps[n] && G.MAPSCRIPTS[n].step).sort()) for (const all of [false, true]) {
    const ms = G.MAPSCRIPTS[name], prep = S => { S.starter = 'CHARMANDER'; S.money = 5000; if (all) { ALLFLAGS(ms).forEach(f => G.setFlag(f)); S.badges = ['BOULDERBADGE', 'CASCADEBADGE', 'THUNDERBADGE', 'RAINBOWBADGE']; } };
    fresh(FAST, name, 0, 0); prep(G.state); G.ow.load(name, 0, 0, 'down'); const m = G.ow.map; let cell = null;
    for (let y = 0; y < m.h && !cell; y++) for (let x = 0; x < m.w && !cell; x++) if (m.passable(x, y)) { E.tasks.length = 0; G.scriptRunning = 0; G.ow.locks = 0; Object.assign(G.ow.player, { x, y }); let g = null; try { g = ms.step(x, y); } catch (e) {} if (g && g.next) cell = [x, y]; }
    if (!cell) continue; fired++;
    const [a, b] = pair(`${name} ${cell}${all ? ', all flags' : ''}`, name, cell[0], cell[1], 'down', prep, () => { const g = ms.step(...cell); if (g) G.spawnScript(g); }); if (a > 120 && b > a) slow.push(`${name} ${a}/${b}`);
  }
  ok(fired > 25, 'scenes found: ' + fired); ok(!slow.length, 'slower when wound: ' + slow.join(', '));
}
// ---------------- the options ----------------
{
  const S = fresh(NORMAL); G.spawnScript(G.optionsMenu()); ticks(3); E.draw(G.gfx.screen); shot('options'); eq(top().rows, top().items.length, 'all rows fit'); const row = n => top().items.findIndex(i => i.startsWith(n)), hit = n => { top().sel = row(n); tapA(); };
  hit('BATTLE SPEED'); eq([S.options.battleSpeed, top().sel], ['fast', row('BATTLE SPEED')], 'FAST, the cursor stays'); hit('BATTLE SPEED'); eq(S.options.battleSpeed, 'normal', 'and back'); const seen = []; for (let i = 0; i < 4; i++) { hit('TEXT SPEED'); seen.push(S.options.textSpeed); } eq(seen, [3, 4, 1, 2], 'four text speeds');
  for (const k of ['BATTLE ANIM', 'BATTLE STYLE', 'SOUND', 'DAY/NIGHT', 'FOLLOWER']) { const was = top().items[row(k)]; hit(k); ok(top().items[row(k)] !== was, k + ' changes'); hit(k); eq(top().items[row(k)], was, k + ' and back'); } hit('CANCEL'); ticks(3); ok(top() === G.ow, 'closed');
  S.options.battleSpeed = 'fast'; S.options.textSpeed = 4; ok(G.saveGame(), 'saved'); const l = G.loadSave().options; eq([l.battleSpeed, l.textSpeed], ['fast', 4], 'survives save and load');
}
Promise.all(parts).then(list => {
  const diff = list.flatMap(r => r.diff), sum = k => list.reduce((n, r) => n + (r.results[k] || 0), 0), ends = ['win', 'lose', 'caught', 'run'].map(sum);
  ok(!diff.length && !list.some(r => r.bad), `battles that end differently when FAST: ${diff.length} · ${diff.slice(0, 5).join(' | ')}`); ok(ends.every(n => n > 3), 'every way to end is among them: ' + ends);
  console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
});
