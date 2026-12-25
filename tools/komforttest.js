// Checks the comfort and battle rules package: type fixes, critical hits, EXP SHARE, move hints, bag pockets, lasting
// machines, the SELECT item, the move reminder and rematches. Plan: docs/plans/komfort-und-kampf.md
// usage: node tools/komforttest.js [folder for screenshots]
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const H = require('./headless.js');
const G = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }).G; G.boot();
const D = G.DATA, E = G.engine, R = G.rules, X = G.extras, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };

function fresh(map, x, y, dir) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.closeMenus = false; G.noEncounters = true;
  const S = G.state = G.newState();
  S.flags.EVENT_GOT_STARTER = true; S.party = [new G.Mon('PIKACHU', 50)]; S.options.battleAnim = false;
  S.achievements = [{ id: 'starter', kind: 'starter', data: { sp: 'PIKACHU' } }]; S.dex.caught.PIKACHU = S.dex.seen.PIKACHU = true;
  G.ow.locks = 0; G.ow.biking = G.ow.surfing = false; G.ow.load(map || 'PalletTown', x || 5, y || 6, dir || 'down');
  H.runFrames(G, 5);
  return S;
}
const top = () => E.top(), press = b => H.tap(G, b, 6), text = t => top() instanceof G.ui.TextBox && top().pages.flat().join(' ').includes(t);
const shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
const isMenu = () => top() instanceof G.ui.Menu, isBag = () => top().constructor.name === 'BagScreen';
function until(pred, what, b) { for (let i = 0; i < 900; i++) { if (pred()) return true; if (b) press(b); else H.runFrames(G, 1); } ok(false, 'timeout: ' + what + ' (top ' + top().constructor.name + ')'); return false; }
function pickMenu(label) {
  if (!until(isMenu, 'menu for ' + label)) return;
  const i = top().items.findIndex(s => String(s).startsWith(label)); ok(i >= 0, 'menu row ' + label); if (i < 0) return;
  for (let g = 0; g < 200 && isMenu() && top().sel !== i; g++) press('down');
  press('a');
}
const read = () => until(() => !(top() instanceof G.ui.TextBox), 'text', 'a');
const quiet = () => until(() => !G.scriptRunning && top() === G.ow, 'back in the overworld', 'b');
// run a battle coroutine without a screen
const ui = msgs => new Proxy({}, { get: (t, k) => k === 'msg' ? function* (m) { msgs.push(m); } : function* () {} });
const run = g => { let r; do r = g.next(); while (!r.done); return r.value; };
const battle = (foe, o) => { const b = new G.Battle(Object.assign({ type: 'wild', enemyParty: [foe] }, o)); b.msgs = []; b.ui = ui(b.msgs); return b; };

// ---------------- types ----------------
{
  const raw = { window: {} }; raw.window.G = raw.G = {}; vm.createContext(raw);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/data/pokedata.js'), 'utf8'), raw);
  const before = (raw.window.G.DATA || raw.G.DATA).typeChart, at = (c, a, d) => (c.find(r => r[0] === a && r[1] === d) || [0, 0, 1])[2];
  const types = [...new Set(before.flatMap(r => [r[0], r[1]]))], diff = [];
  eq(types.length, 15, '15 types');
  for (const a of types) for (const d of types) if (at(before, a, d) !== at(D.typeChart, a, d)) diff.push(a + '>' + d + ' ' + G.typeMult(a, [d]));
  eq(diff.sort(), ['BUG>POISON 0.5', 'GHOST>PSYCHIC_TYPE 2', 'ICE>FIRE 0.5', 'POISON>BUG 1'], 'exactly four changes');
  for (const id of ['LICK', 'CONFUSE_RAY', 'NIGHT_SHADE', 'DREAM_EATER']) eq(D.moves[id].type, 'GHOST', id);
  fresh(); G.state.party = [new G.Mon('GENGAR', 50)];
  const dmg = (foe, mv, spc) => { const b = battle(new G.Mon(foe, 50, { dvs: { atk: 8, def: 8, spd: 8, spc: 8 } })); if (spc) G.state.party[0].spc = spc; let t = 0; for (let i = 0; i < 400; i++) t += b.calcDamage(b.p, b.e, D.moves[mv], false).dmg; return t / 400; };
  ok(dmg('ALAKAZAM', 'LICK') > 5, 'LICK hurts ALAKAZAM'); eq(dmg('SNORLAX', 'DREAM_EATER'), 0, 'DREAM EATER does nothing to NORMAL types');
  ok(dmg('MEWTWO', 'DREAM_EATER', 200) > 1.7 * dmg('MEWTWO', 'DREAM_EATER', 100), 'DREAM EATER still runs on SPECIAL');
  ok(R.isPhysical(D.moves.LICK) && !R.isPhysical(D.moves.PSYCHIC_M), 'other categories untouched');
}
// ---------------- critical hits ----------------
{
  fresh();
  eq([[0, 0], [0, 1], [1, 0], [1, 1]].map(([h, f]) => Math.round(R.critChance(h, f) / 2.56)), [10, 17, 25, 33], 'stages in percent');
  const rate = (sp, mv, focus) => { G.state.party = [new G.Mon(sp, 50)]; const b = battle(new G.Mon('MEW', 50)); b.p.v.focus = !!focus; let n = 0; for (let i = 0; i < 40000; i++) if (b.calcDamage(b.p, b.e, D.moves[mv], true).crit) n++; return n / 400; };
  for (const sp of ['ELECTRODE', 'SLOWPOKE']) ok(Math.abs(rate(sp, 'TACKLE') - 10.2) < 0.8, sp + ' crits 10% of the time');
  ok(Math.abs(rate('PERSIAN', 'SLASH') - 25) < 1.2, 'SLASH 25%'); ok(Math.abs(rate('PERSIAN', 'TACKLE', true) - 16.8) < 1.1, 'FOCUS ENERGY 17%');
}
// ---------------- EXP SHARE ----------------
{
  const S = fresh(), mk = (sp, lv) => new G.Mon(sp, lv, { ot: S.name, otId: S.trainerId || 0 });
  const p = [1, 2, 3, 4, 5, 6].map(() => mk('PIDGEY', 10)), amts = l => l.map(r => [p.indexOf(r.mon), r.amt, r.bench]);
  eq(amts(R.expShares(p, [p[2]], 100, 'modern')), [[2, 100, false], [0, 25, true], [1, 25, true], [3, 25, true], [4, 25, true], [5, 25, true]], 'one fighter');
  eq(R.expShares(p, [p[0], p[1]], 100, 'modern').map(r => r.amt), [100, 100, 25, 25, 25, 25], 'two fighters');
  eq(R.expShares(p, p, 100, 'modern').map(r => r.amt), [100, 100, 100, 100, 100, 100], 'six fighters');
  eq(R.expShares(p, [p[0], p[1]], 101, 'classic').map(r => r.amt), [50, 50], 'classic splits');
  eq(R.expShares(p, [p[0], p[1]], 101, 'expall').map(r => r.amt), [33, 33, 8, 8, 8, 8], 'EXP.ALL as before');
  p[5].hp = 0; eq(R.expShares(p, [p[0], p[5]], 1, 'modern').map(r => r.amt), [1, 1, 1, 1, 1], 'fainted get none, others at least 1');
  eq(R.expShares(p, [p[5]], 100, 'modern'), [], 'no fighter left');
  eq(R.expMode(), 'modern', 'on by default'); S.options.expShare = false; eq(R.expMode(), 'classic', 'off'); G.bag.add('EXP_ALL', 1); eq(R.expMode(), 'expall', 'off with the item'); S.options.expShare = true;
  S.party = [mk('PIKACHU', 50), mk('CATERPIE', 6), mk('MEWTWO', 100), mk('RATTATA', 5)]; S.party[3].hp = 0;
  const b = battle(new G.Mon('CHANSEY', 40)); b.participants.add(S.party[0]); run(b.giveExp());
  eq(b.msgs.filter(m => /Rest deines Teams/.test(m)).length, 1, 'one line for the bench'); ok(S.party[1].level > 7 && S.party[1].leveledInBattle, 'the bench levels up');
  eq(S.party[3].level, 5, 'fainted stay'); eq(S.party[2].level, 100, 'Lv 100 stays');
  const b2 = battle(new G.Mon('CHANSEY', 40), { noExp: true }); b2.participants.add(S.party[0]); run(b2.giveExp()); eq(b2.msgs, [], 'none in link battles');
}
// ---------------- move hints ----------------
{
  fresh(); let wrong = 0;
  for (const sp of D.dexOrder.slice(1)) {
    const b = battle(new G.Mon(sp, 50));
    for (const id of D.moveList) {
      const m = D.moves[id], x = G.typeMult(m.type, b.types(b.e)), h = b.moveHint(b.p, m);
      const none = !m.power || ['SPECIAL_DAMAGE', 'SUPER_FANG'].includes(m.effect) || id === 'COUNTER' || (m.effect === 'OHKO' && x);
      if (h !== (none ? null : x)) wrong++;
    }
  }
  eq(wrong, 0, 'hints match the type chart for every move and species');
  const b = battle(new G.Mon('GYARADOS', 50)); eq(b.moveHint(b.p, D.moves.THUNDERBOLT), 4, '×4');
  b.e.v.types = ['GROUND']; eq(b.moveHint(b.p, D.moves.THUNDERBOLT), 0, 'follows CONVERSION');
  eq(battle(new G.Mon('GASTLY', 20), { ghost: true }).moveHint(b.p, D.moves.TACKLE), null, 'a disguised GHOST is not given away');
  const S = fresh();
  const show = (foe, moves, n) => {
    S.party = [new G.Mon('MEW', 60)]; S.party[0].moves = []; moves.forEach(m => S.party[0].addMove(m));
    const t = G.spawnScript(G.startWildBattle(foe, 5), 'battle');
    until(() => top() instanceof G.BattleScene && top().menu && top().menu.kind === 'action', 'battle menu', 'a'); press('a'); H.runFrames(G, 4); shot(n);
    ok(top().menu && top().menu.kind === 'moves', 'move menu'); G.engine.tasks.length = 0; return t;
  };
  show('GYARADOS', ['THUNDERPUNCH', 'FLAMETHROWER', 'EARTHQUAKE', 'THUNDERSHOCK'], 'hints-1'); E.scenes.length = 1; G.scriptRunning = 0; G.ow.locks = 0;
  show('PARASECT', ['FIRE_BLAST', 'SOLARBEAM', 'EARTHQUAKE', 'SWORDS_DANCE'], 'hints-2');
}
// ---------------- the bag ----------------
{
  const S = fresh(), all = X.itemList().map(e => e.id), per = [0, 0, 0, 0];
  for (const id of all) { per[G.bag.pocketOf(id)]++; eq(X.giveItem(id, 1), 'bag', id + ' fits'); }
  eq(per, [45, 4, 55, 20], 'items per pocket'); eq(S.bag.length, 124, 'no slot limit'); eq(S.pc.length, 1, 'nothing in the PC');
  G.bag.add('TM_BIDE', 5); eq(G.bag.count('TM_BIDE'), 1, 'one of each machine'); ok(!G.bag.add('POTION', 99) && G.bag.count('POTION') === 1, 'stacks end at 99');
  const t = G.spawnScript(G.bagScreen(), 'bagtest'); until(isBag, 'bag');
  const b = top(), ids = () => b.list().map(e => e.id);
  for (let k = 0; k < 4; k++) { eq(b.pocket, k, 'pocket ' + k); ok(ids().slice(0, -1).every(id => G.bag.pocketOf(id) === k), 'only its own items'); shot('bag-' + k); press('down'); press('right'); }
  eq([b.pocket, b.sel], [0, 1], 'round trip keeps the row'); press('left'); eq(b.pocket, 3, 'left wraps');
  press('left'); for (let g = 0; g < 9 && b.sel < 3; g++) press('down');
  const was = S.bag.map(e => e.id), rows = ids(); press('select'); eq(ids().slice(0, 4), [rows[0], rows[1], rows[3], rows[2]], 'SELECT moves a machine up');
  eq(S.bag.map(e => e.id).filter(id => G.bag.pocketOf(id) !== 2), was.filter(id => G.bag.pocketOf(id) !== 2), 'other pockets keep their order');
  G.input.injected.pointer = { x: 80, y: 60, click: true }; H.runFrames(G, 3); G.input.injected.pointer = null; H.runFrames(G, 3); eq(b.pocket, 3, 'a tap on the bag turns it');
  press('b'); quiet(); eq(S.bagPocket, 3, 'the pocket is remembered'); ok(t.done, 'closed');
  // an emptied pocket
  S.bag = [{ id: 'POKE_BALL', n: 1 }]; S.bagPocket = 1; G.spawnScript(G.bagScreen(), 'bagtest'); until(isBag, 'bag'); press('a'); pickMenu('TOSS'); pickMenu('YES'); H.runFrames(G, 10);
  eq([S.bag.length, top().list().length], [0, 1], 'last item gone'); H.runFrames(G, 5); eq(top().sel, 0, 'cursor on CANCEL'); press('b'); quiet();
  // in battle: no machines, no key items but the flute
  S.bag = ['POTION', 'POKE_BALL', 'TM_BIDE', 'BICYCLE', 'POKE_FLUTE'].map(id => ({ id, n: 1 })); S.bagPocket = 2;
  G.spawnScript(G.bagMenuBattle(null), 'bagtest'); until(isBag, 'battle bag'); const seen = []; for (let k = 0; k < 3; k++) { seen.push(top().list().map(e => e.id)); press('right'); }
  eq(seen, [['POTION', 'CANCEL'], ['POKE_BALL', 'CANCEL'], ['POKE_FLUTE', 'CANCEL']], 'battle pockets'); eq(top().pocket, 0, 'three pockets in battle'); press('b'); quiet();
}
// ---------------- machines last ----------------
{
  const S = fresh(); S.party = [new G.Mon('PIKACHU', 50), new G.Mon('RAICHU', 50)]; for (const m of S.party) m.moves = [{ id: 'GROWL', pp: 5, max: 40, ups: 0 }];
  G.bag.add('TM_THUNDERBOLT', 1);
  for (const i of [0, 1]) {
    G.spawnScript(G.useItemField('TM_THUNDERBOLT', null), 'tm'); until(() => top().constructor.name === 'PartyScreen', 'party'); for (let k = 0; k < i; k++) press('down');
    press('a'); for (let k = 0; k < 60 && !S.party[i].moves[1]; k++) press('a'); ok(S.party[i].moves[1] && S.party[i].moves[1].id === 'THUNDERBOLT', S.party[i].name + ' learned it'); quiet();
  }
  eq(G.bag.count('TM_THUNDERBOLT'), 1, 'the machine is still there');
  const m = new G.Mon('PIKACHU', 50); m.moves[0] = { id: 'GROWL', pp: 5, max: 40, ups: 0 }; m.replaceMove(0, 'THUNDERBOLT', true); eq([m.moves[0].pp, m.moves[0].max], [5, 15], 'PP carry over');
  m.moves[0] = { id: 'GROWL', pp: 40, max: 40, ups: 0 }; m.replaceMove(0, 'THUNDERBOLT', true); eq(m.moves[0].pp, 15, 'never above the maximum'); m.moves[0].pp = 0; m.replaceMove(0, 'SURF'); eq(m.moves[0].pp, 15, 'full PP when levelling up');
  // shops don't take money for a second one
  S.money = 99999; G.spawnScript(G.mart(['TM_THUNDERBOLT', 'TM_BIDE']), 'mart'); until(isMenu, 'mart', 'a'); pickMenu('BUY'); pickMenu(G.bag.label('TM_THUNDERBOLT')); read(); eq(S.money, 99999, 'not sold twice');
  pickMenu(G.bag.label('TM_BIDE')); pickMenu('YES'); read(); eq([S.money, G.bag.count('TM_BIDE')], [99999 - D.items.TM_BIDE.price, 1], 'sold once'); quiet();
  S.coins = 9999; G.bag.add('COIN_CASE', 1); G.bag.add('TM_DRAGON_RAGE', 1); G.spawnScript(G.prizeMenu(2), 'prize'); until(() => isMenu(), 'prizes', 'a'); press('a'); until(() => text('hast bereits'), 'prize refused'); quiet(); eq(S.coins, 9999, 'coins kept');
}
// ---------------- SELECT item ----------------
{
  const S = fresh('PalletTown', 5, 9); press('select'); H.runFrames(G, 5); ok(top() === G.ow, 'nothing to set: nothing happens');
  G.bag.add('BICYCLE', 1); press('select'); until(() => top() instanceof G.ui.TextBox, 'tip'); ok(text('SELECT, um es'), 'told how to set it'); quiet();
  S.bagPocket = 3; G.spawnScript(G.bagScreen(), 'bagtest'); until(isBag, 'bag'); press('a'); until(isMenu, 'item menu'); shot('bag-register'); pickMenu('SELECT'); H.runFrames(G, 5); shot('bag-registered'); press('a'); press('b'); quiet();
  eq(S.registered, 'BICYCLE', 'set'); press('select'); read(); quiet(); ok(G.ow.biking, 'on the BICYCLE'); ok(!G.closeMenus, 'no menu left to close');
  press('select'); read(); quiet(); ok(!G.ow.biking, 'and off');
  ok(G.saveGame() && G.loadSave().registered === 'BICYCLE', 'saved');
  G.ow.load('RedsHouse1F', 3, 5, 'down'); H.runFrames(G, 5); press('select'); until(() => text('Radfahren ist'), 'refused indoors'); quiet();
  for (const id of ['OLD_ROD', 'ITEMFINDER', 'TOWN_MAP', 'POKE_FLUTE', 'COIN_CASE']) { G.bag.add(id, 1); S.registered = id; press('select'); H.runFrames(G, 10); ok(G.scriptRunning || top() !== G.ow, id + ' runs'); quiet(); }
  S.registered = 'BICYCLE'; S.pc.push({ id: 'BICYCLE', n: 1 }); G.bag.remove('BICYCLE', 1); press('select'); H.runFrames(G, 5); ok(!G.ow.biking, 'not from the PC'); quiet();
}
// ---------------- move reminder ----------------
{
  for (const sp of D.dexOrder.slice(1)) for (const lv of [1, 50, 100]) { const m = new G.Mon(sp, lv), o = X.remindOptions(m).map(x => x.id); if (new Set(o).size !== o.length || m.moves.some(x => o.includes(x.id))) ok(false, 'reminder ' + sp + lv); }
  const S = fresh(); S.party = [new G.Mon('CHARIZARD', 50)]; S.party[0].moves[0].pp = 1;
  const open = () => { G.spawnScript(X.menu(), 'extras'); pickMenu('REMIND'); until(() => top().constructor.name === 'PartyScreen', 'party'); press('a'); until(() => top() instanceof X.ListPicker, 'moves'); };
  const before = JSON.stringify(S.party[0]); open(); shot('remind'); press('b'); until(isMenu, 'EXTRAS'); shot('extras'); press('b'); quiet(); eq(JSON.stringify(S.party[0]), before, 'cancelling changes nothing');
  open(); const want = top().items[0].id; press('a'); until(isMenu, 'delete?', 'a'); pickMenu('YES'); until(() => isMenu() && top().items.length === 4, 'which', 'a'); press('a'); until(isMenu, 'EXTRAS', 'a');
  eq([S.party[0].moves[0].id, S.party[0].moves[0].pp], [want, 1], 'remembered, PP carried over'); quiet();
  G.spawnScript(X.menu(), 'extras'); pickMenu('EXP SHARE'); eq(S.options.expShare, false, 'EXP SHARE off'); pickMenu('EXP SHARE: OFF'); eq(S.options.expShare, true, 'and on'); quiet();
}
// ---------------- rematches ----------------
{
  let n = 0;
  for (const cls in D.parties) D.parties[cls].forEach((_, i) => { for (const s of [0, 20, 60, 99]) for (const m of G.makeTrainerParty(cls, i + 1, s)) { n++; if (!m.moves.length || m.moves.length > 4 || m.level > 100 || !(m.maxhp > 0) || (s && m.evoByLevel())) ok(false, 'rematch party ' + cls + i); } });
  ok(n > 1000, 'every party at every shift');
  eq(G.makeTrainerParty('BROCK', 1, 40).map(m => [m.species, m.level, m.moves.some(x => x.id === 'BIDE')]), [['GOLEM', 52, false], ['ONIX', 54, true]].map((r, i) => [i ? 'ONIX' : 'GRAVELER', r[1], r[2]]), 'BROCK grown');
  let S = fresh(); S.party = [new G.Mon('MEWTWO', 50)]; eq(G.rematch.shiftFor('BROCK', 1, S.party), 34, 'ace two levels below yours'); S.party = [new G.Mon('MEWTWO', 5)]; eq(G.rematch.shiftFor('BROCK', 1, S.party), 0, 'never weaker');
  const talkTo = id => { const a = G.ow.actors.find(o => o.obj && o.obj.id === id); ok(a, id + ' is here'); G.spawnScript(G.talkTo(a), 'talk'); };
  // win or lose the fight without playing it
  const oRun = G.runBattle; let fought = null, result = 'win';
  const stub = () => { const st = G.startTrainerBattle; G.startTrainerBattle = function* (cls, k, o) { fought = { cls, k, o }; return result; }; return () => { G.startTrainerBattle = st; }; };
  const undo = stub();
  S = fresh('Route3', 10, 7); const T = G.MAPDATA.maps.Route3.objs.find(o => o.id === 'ROUTE3_YOUNGSTER1'), key = T.th.flag;
  S.flags[key] = true; const flags = JSON.stringify(S.flags);
  talkTo('ROUTE3_YOUNGSTER1'); until(isMenu, 'asked', 'a'); shot('rematch'); pickMenu('NO'); quiet(); eq(fought, null, 'declined');
  talkTo('ROUTE3_YOUNGSTER1'); until(isMenu, 'asked', 'a'); pickMenu('YES'); quiet();
  ok(fought && fought.cls === T.trainer.cls && Math.max(...fought.o.enemyParty.map(m => m.level)) === 48, 'fights at Lv 48'); eq(JSON.stringify(S.flags), flags, 'story flags untouched');
  fought = null; talkTo('ROUTE3_YOUNGSTER1'); quiet(); eq([fought, S.rematch[key]], [null, S.steps + 300], 'needs a rest');
  S.steps += 300; result = 'lose'; talkTo('ROUTE3_YOUNGSTER1'); until(isMenu, 'asked again', 'a'); pickMenu('YES'); quiet(); ok(fought && G.rematch.ready(key), 'no rest after a loss'); result = 'win';
  ok(!G.ow.trainerInSight(), 'beaten trainers never start it themselves');
  const LEADERS = [['PewterGym', 'PEWTERGYM_BROCK', 'BROCK', 'EVENT_BEAT_BROCK', 'EVENT_GOT_TM34'], ['CeruleanGym', 'CERULEANGYM_MISTY', 'MISTY', 'EVENT_BEAT_MISTY', 'EVENT_GOT_TM11'], ['VermilionGym', 'VERMILIONGYM_LT_SURGE', 'LT_SURGE', 'EVENT_BEAT_LT_SURGE', 'EVENT_GOT_TM24'],
    ['CeladonGym', 'CELADONGYM_ERIKA', 'ERIKA', 'EVENT_BEAT_ERIKA', 'EVENT_GOT_TM21'], ['FuchsiaGym', 'FUCHSIAGYM_KOGA', 'KOGA', 'EVENT_BEAT_KOGA', 'EVENT_GOT_TM06'], ['SaffronGym', 'SAFFRONGYM_SABRINA', 'SABRINA', 'EVENT_BEAT_SABRINA', 'EVENT_GOT_TM46'], ['CinnabarGym', 'CINNABARGYM_BLAINE', 'BLAINE', 'EVENT_BEAT_BLAINE', 'EVENT_GOT_TM38']];
  for (const [map, id, cls, beat, tm] of LEADERS) {
    S = fresh(map, 5, 5); S.flags[beat] = S.flags[tm] = true; S.badges = G.BADGES.slice(); const f = JSON.stringify([S.flags, S.badges, S.bag]); fought = null;
    talkTo(id); until(isMenu, cls + ' asks', 'a'); pickMenu('YES'); quiet(); eq(fought && fought.cls, cls, cls + ' fights again'); eq(JSON.stringify([S.flags, S.badges, S.bag]), f, cls + ' gives nothing twice');
  }
  undo(); ok(G.runBattle === oRun, 'battles restored');
  S = fresh('PewterGym', 4, 4); S.flags.EVENT_BEAT_BROCK = S.flags.EVENT_GOT_TM34 = true; S.party = [new G.Mon('MEWTWO', 100)]; S.party[0].moves = []; S.party[0].addMove('SURF'); // a real one
  talkTo('PEWTERGYM_BROCK'); until(isMenu, 'asked', 'a'); pickMenu('YES'); const money = S.money;
  for (let i = 0; i < 4000 && (G.scriptRunning || top() !== G.ow); i++) press('a');
  ok(S.money > money && !G.rematch.ready('BROCK'), 'a played rematch pays out'); eq(S.badges, [], 'and no badge');
}
{ // MISSINGNO.'s sixth item is the sixth of the ITEMS pocket
  const S = fresh(); for (const id of ['TM_BIDE', 'POTION', 'POKE_BALL', 'ANTIDOTE', 'NUGGET', 'REPEL', 'ETHER', 'RARE_CANDY', 'REVIVE']) G.bag.add(id, 1);
  const g = Object.keys(D.species).find(s => D.species[s].glitch); if (g) { G.dexSeen(g); eq(S.bag.filter(e => e.n > 99).map(e => e.id), ['RARE_CANDY'], 'glitched stack'); } else ok(false, 'a glitch species');
}
console.log(count + ' checks, ' + bad + ' failed');
process.exit(bad ? 1 : 0);
