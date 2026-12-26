// Checks the EXTRAS menu (src/game/extras.js): items, POKéMON, moves, storage limits, the screens, and double speed.
// usage: node tools/extrastest.js [folder for screenshots]
'use strict';
const path = require('path');
const H = require('./headless.js');
const W = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }), G = W.G; G.boot();
const X = G.extras, D = G.DATA, E = G.engine, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };

function fresh(starter) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.ow.locks = 0;
  G.state = G.newState();
  if (starter !== false) { G.state.flags.EVENT_GOT_STARTER = true; G.state.party = [new G.Mon('PIKACHU', 10)]; G.state.dex.seen.PIKACHU = G.state.dex.caught.PIKACHU = true; G.state.achievements = [{ id: 'starter', kind: 'starter', data: { sp: 'PIKACHU' } }]; }
  G.ow.load('PalletTown', 5, 6, 'down');
  H.runFrames(G, 5);
  return G.state;
}
const top = () => E.top();
const press = b => H.tap(G, b, 6);
const shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
const isMenu = () => top() instanceof G.ui.Menu;
function until(pred, what, b) { for (let i = 0; i < 400; i++) { if (pred()) return true; if (b) press(b); else H.runFrames(G, 1); } ok(false, 'timeout: ' + what + ' (top ' + top().constructor.name + ')'); return false; }
const read = what => until(() => !(top() instanceof G.ui.TextBox), what || 'text', 'a'); // page through dialogue
function pickMenu(label) { // move a choice menu to the row starting with label and confirm
  if (!until(isMenu, 'menu for ' + label)) return;
  const i = top().items.findIndex(s => String(s).startsWith(label)); ok(i >= 0, 'menu row ' + label); if (i < 0) return;
  while (top().sel !== i) press('down');
  press('a');
}
function pickRow(fn, what) {
  if (!until(() => top() instanceof X.ListPicker, 'list for ' + what)) return;
  const p = top(), i = p.items.findIndex(fn); ok(i >= 0, 'row ' + what);
  for (let g = 0; p.sel !== i && g < 300; g++) press(i - p.sel >= 9 ? 'right' : p.sel - i >= 9 ? 'left' : i > p.sel ? 'down' : 'up');
  press('a');
}
const open = () => { const t = G.spawnScript(X.menu(), 'extras'); until(isMenu, 'EXTRAS'); return t; };

// ---------------- the menu as it ships: nothing to give away ----------------
{
  const rows = () => top().items.map(r => String(r).split(':')[0]), SHIPPED = ['REMIND MOVE', 'EXP SHARE', 'SPEED ×2', 'CANCEL'];
  eq(X.giveaways, false, 'giveaways are off by default');
  const S = fresh(), had = JSON.stringify([S.party, S.boxes, S.bag, S.pc, S.dex]);
  press('start'); pickMenu('EXTRAS'); until(() => isMenu() && rows()[0] === 'REMIND MOVE', 'EXTRAS from START'); eq(rows(), SHIPPED, 'only the harmless rows'); shot('extras-off');
  pickMenu('SPEED'); until(isMenu, 'still open'); ok(S.options.turbo && String(top().items[top().sel]).startsWith('SPEED'), 'speed on, cursor stays'); pickMenu('SPEED'); eq(S.options.turbo, false, 'speed off');
  pickMenu('EXP SHARE'); eq(S.options.expShare, false, 'EXP SHARE off'); pickMenu('EXP SHARE'); eq(S.options.expShare, true, 'EXP SHARE on');
  pickMenu('REMIND'); until(() => top().constructor.name === 'PartyScreen', 'party for the reminder'); press('b'); until(isMenu, 'back'); eq(rows(), SHIPPED, 'back in the same menu');
  eq(JSON.stringify([S.party, S.boxes, S.bag, S.pc, S.dex]), had, 'nothing was handed out');
}
X.giveaways = true; // the rest keeps the switched-off functions working, for the day they come back
// ---------------- items ----------------
{
  const S = fresh(), l = X.itemList();
  eq(l.length, 124, 'item count');
  const by = {}; for (const e of l) by[e.cat] = (by[e.cat] || 0) + 1;
  eq(by, { BALLS: 4, STORY: 20, STONES: 5, ITEMS: 40, 'TM / HM': 55 }, 'items per category');
  eq(new Set(l.map(e => G.itemName(e.id))).size, 124, 'item names are unique');
  eq(X.giveItem('POTION', 95), 'bag', 'fits'); eq(X.giveItem('POTION', 10), 'pc', 'stack over 99');
  eq([G.bag.count('POTION'), S.pc], [95, [{ id: 'POTION', n: 11 }]], 'the whole amount joins the PC stack');
  eq(X.giveItem('TOWN_MAP', 5), 'bag', 'story item'); eq(G.bag.count('TOWN_MAP'), 1, 'one only'); eq(X.giveItem('TOWN_MAP', 1), 'have', 'story item twice');
  eq(X.giveItem('OAKS_PARCEL', 1), 'bag', 'parcel before delivery'); G.bag.remove('OAKS_PARCEL', 1);
  G.setFlag('EVENT_OAK_GOT_PARCEL'); eq(X.giveItem('OAKS_PARCEL', 1), 'blocked', 'parcel after delivery');
  S.pc.push({ id: 'HM_FLASH', n: 1 }); eq(X.giveItem('HM_FLASH', 1), 'have', 'already in the PC');
}
// ---------------- POKéMON ----------------
{
  fresh();
  for (let i = 1; i <= 151; i++) for (const lv of [1, 5, 50, 100]) {
    const sp = D.dexOrder[i], o = X.moveOptions(sp, lv).map(m => m.id), def = new G.Mon(sp, lv).moves.map(m => m.id);
    if (new Set(o).size !== o.length || !def.length || !def.every(m => o.includes(m))) ok(false, 'moves of ' + sp + ' Lv' + lv);
  }
  const has = (sp, lv, m) => X.moveOptions(sp, lv).some(o => o.id === m);
  ok(['SCRATCH', 'GROWL', 'EMBER'].every(m => has('CHARIZARD', 50, m)), 'forgotten moves offered');
  ok(!has('CHARIZARD', 50, 'FIRE_SPIN') && has('CHARIZARD', 55, 'FIRE_SPIN'), 'no moves above the level');
  const ag = D.species.PIKACHU.learn.find(l => l[1] === 'AGILITY')[0];
  ok(has('RAICHU', ag, 'AGILITY') && !has('RAICHU', ag - 1, 'AGILITY'), 'moves of the earlier form');
  const S = fresh(), mk = () => new G.Mon('RATTATA', 3);
  eq(G.storage.room(), 'party', 'room in the party');
  while (S.party.length < 6) S.party.push(mk());
  eq(G.storage.room(), 0, 'party full → current box');
  S.boxes = [Array.from({ length: 20 }, mk)]; eq(G.storage.room(), 1, 'box full → next box'); eq(S.box, 0, 'looking changes nothing');
  S.box = 11; S.boxes = Array.from({ length: 12 }, (_, i) => i === 3 ? [] : Array.from({ length: 20 }, mk)); eq(G.storage.room(), 3, 'wraps past BOX 12');
  S.boxes[3] = Array.from({ length: 20 }, mk); eq(G.storage.room(), -1, 'everything full');
}
// ---------------- list screen ----------------
for (const n of [0, 1, 8, 151]) {
  fresh();
  const p = E.push(new X.ListPicker({ title: 'T', items: Array.from({ length: n }, (_, i) => i), label: String, detail() {} }));
  H.runFrames(G, 2);
  for (const b of ['up', 'down', 'right', 'right', 'left', 'left', 'left', 'up']) { press(b); if (n) ok(p.sel >= 0 && p.sel < n && p.top >= 0 && p.sel >= p.top && p.sel < p.top + 9, 'list of ' + n + ' stays in range'); }
  if (n) eq(p.sel, n - 1, 'list of ' + n + ' wraps to the last row');
  press('b'); ok(p.done && p.result === -1, 'B leaves a list of ' + n);
  E.pop(p);
}
{ // mouse: a click on a row picks it, a click beside the list does nothing
  fresh();
  const p = E.push(new X.ListPicker({ title: 'T', items: [1, 2, 3], label: String, detail() {} })); H.runFrames(G, 2);
  G.input.injected.pointer = { x: 250, y: 90, click: true }; H.runFrames(G, 3); ok(!p.done, 'click beside the list');
  G.input.injected.pointer = { x: 60, y: 62, click: true }; H.runFrames(G, 3); eq(p.result, 2, 'click on the third row'); E.pop(p);
}
// ---------------- whole flows, by button ----------------
{ // before the starter
  const S = fresh(false), t = open(); shot('extras');
  pickMenu('GET POK'); ok(top() instanceof G.ui.TextBox, 'told to get a starter first'); read(); eq(S.party.length, 0, 'nothing given');
  pickMenu('SPEED'); eq(S.options.turbo, true, 'speed works without a starter'); pickMenu('SPEED'); eq(S.options.turbo, false, 'speed off');
  pickMenu('CANCEL'); H.runFrames(G, 5); ok(t.done && E.scenes.length === 1 && !G.scriptRunning, 'menu leaves nothing behind');
}
{ // reached from the START menu
  fresh(); press('start'); shot('startmenu'); pickMenu('EXTRAS'); until(isMenu, 'EXTRAS from START'); ok(top().items[0] === 'GET POKéMON', 'START → EXTRAS');
}
function getCharizard(S) {
  const t = open();
  pickMenu('GET POK'); H.runFrames(G, 5);
  pickRow(sp => sp === 'CHARIZARD', 'CHARIZARD'); H.runFrames(G, 5); shot('level');
  for (let i = 0; i < 5; i++) press('right');
  for (let i = 0; i < 5; i++) press('down');                       // 5 + 50 - 5 = 50
  press('a'); shot('moves');
  pickRow(o => o.id === 'EMBER', 'EMBER as a fifth'); shot('moves-full');
  pickRow(o => o.id === 'LEER', 'LEER off'); pickRow(o => o.id === 'EMBER', 'EMBER on');
  pickRow(o => o.done, 'DONE');
  until(isMenu, 'confirm'); shot('confirm'); pickMenu('YES');
  read('got'); pickMenu('NO'); read('sent to PC');                    // no nickname
  until(isMenu, 'back in EXTRAS'); press('b'); H.runFrames(G, 5); ok(t.done && E.scenes.length === 1, 'flow closed');
  ok(!S.dex.caught.CHARIZARD && !S.dex.seen.CHARIZARD, 'stays out of the POKéDEX');
}
{ // a made POKéMON stays marked wherever it goes: saved, evolved, traded by link or with someone in the game
  const S = fresh(), mk = (sp, lv) => new G.Mon(sp, lv, { extra: true }), round = m => G.Mon.from(JSON.parse(JSON.stringify(m)));
  ok(round(mk('ABRA', 9)).extra === true && !('extra' in JSON.parse(JSON.stringify(new G.Mon('ABRA', 9)))), 'the mark is saved, and only for made ones');
  const SI = G.socialInternals; ok(SI.monIn(JSON.parse(JSON.stringify(SI.monOut(mk('ABRA', 9))))).extra === true && !SI.monIn(SI.monOut(new G.Mon('ABRA', 9))).extra, 'the mark goes along in a trade');
  const evolve = m => { let done = false; G.spawnScript((function* () { yield* G.evolve(m, 'CHARMELEON'); done = true; })(), 'evo'); for (let i = 0; i < 600 && !done; i++) press('a'); ok(done && m.species === 'CHARMELEON', 'evolved'); };
  evolve(mk('CHARMANDER', 16)); ok(!S.dex.caught.CHARMELEON, 'its evolution stays out of the POKéDEX'); evolve(new G.Mon('CHARMANDER', 16)); ok(S.dex.caught.CHARMELEON, 'a real one counts');
}
const isWanted = m => m && m.species === 'CHARIZARD' && m.level === 50 && m.moves.map(x => x.id).join() === 'RAGE,SLASH,FLAMETHROWER,EMBER';
{ const S = fresh(); getCharizard(S); ok(isWanted(S.party[1]), 'CHARIZARD joined the party with the chosen moves'); }
{
  const S = fresh(); while (S.party.length < 6) S.party.push(new G.Mon('RATTATA', 3));
  S.boxes = [Array.from({ length: 20 }, () => new G.Mon('RATTATA', 3))];
  getCharizard(S); eq([S.party.length, S.boxes[0].length, S.box], [6, 20, 1], 'full BOX 1 → BOX 2'); ok(isWanted(S.boxes[1][0]), 'CHARIZARD is in BOX 2');
  S.options.turbo = true; ok(G.saveGame(), 'saved'); const l = G.loadSave();
  ok(isWanted(l.boxes[1][0]) && l.options.turbo === true, 'survives save and load');
}
{ // B on every screen, and an empty choice of moves is refused
  const S = fresh(), before = JSON.stringify([S.party, S.boxes, S.bag, S.pc, S.box, S.dex]), t = open();
  pickMenu('GET POK'); H.runFrames(G, 5); shot('species'); press('a'); press('a');
  const p = top();
  for (const o of p.items.filter(o => !o.done)) pickRow(r => r === o, 'toggle ' + o.id);
  pickRow(o => o.done, 'DONE with no moves'); ok(top() === p && !p.done, 'no moves refused');
  press('b'); press('b'); press('b'); until(isMenu, 'back out');
  pickMenu('GET ITEM'); H.runFrames(G, 5); pickMenu('ITEMS'); H.runFrames(G, 5); press('a'); press('b'); press('b'); until(isMenu, 'categories'); press('b'); until(isMenu, 'EXTRAS'); press('b'); H.runFrames(G, 5);
  ok(t.done, 'backed out'); eq(JSON.stringify([S.party, S.boxes, S.bag, S.pc, S.box, S.dex]), before, 'cancelling changes nothing');
}
{ // items by button
  const S = fresh(); open();
  pickMenu('GET ITEM'); H.runFrames(G, 5); pickMenu('BALLS'); H.runFrames(G, 5); shot('items');
  pickRow(i => i === 'ULTRA_BALL', 'ULTRA BALL'); press('right'); press('a'); read(); eq(G.bag.count('ULTRA_BALL'), 11, 'eleven ULTRA BALLs');
  press('b'); pickMenu('TM'); H.runFrames(G, 5); shot('tms'); press('b'); pickMenu('STORY'); H.runFrames(G, 5);
  pickRow(i => i === 'BICYCLE', 'BICYCLE'); until(isMenu, 'warning'); shot('warning'); pickMenu('NO'); ok(!G.bag.has('BICYCLE'), 'warning declined');
  pickRow(i => i === 'BICYCLE', 'BICYCLE'); pickMenu('YES'); read(); ok(G.bag.has('BICYCLE'), 'warning accepted');
  ok(S.pc.length === 1, 'PC untouched');
}
// ---------------- double speed ----------------
{
  const S = fresh(), steps = () => { const f = G.frame; E.tick(); return G.frame - f; };
  eq(steps(), 1, 'off: one step');
  S.options.turbo = true; eq(steps(), 2, 'overworld'); shot('turbo');
  let pt = S.playTime; for (let i = 0; i < 100; i++) E.tick(); eq(S.playTime - pt, 100, 'play time stays real');
  const tb = E.push(new G.ui.TextBox('One\fTwo\fThree')); eq(steps(), 2, 'text box');
  for (let i = 0; i < 20; i++) E.tick();
  G.input.injected.a = true; for (let i = 0; i < 10; i++) E.tick(); G.input.injected.a = false; eq(tb.page, 1, 'one press turns one page'); E.pop(tb);
  E.tick(); G.input.injected.pointer = { x: 5, y: 5, click: true };
  const tb2 = new G.ui.TextBox('One\fTwo\fThree'); E.push(tb2); G.input.injected.pointer = null; for (let i = 0; i < 20; i++) E.tick();
  G.input.injected.pointer = { x: 5, y: 5, click: true }; for (let i = 0; i < 12; i++) E.tick(); eq(tb2.page, 1, 'one click turns one page'); E.pop(tb2);
  const m = E.push(new G.ui.Menu(['A', 'B'], { y: 20 })); eq(steps(), 1, 'menu'); E.pop(m);
  const unknown = E.push({ update() {}, draw() {} }); eq(steps(), 1, 'a scene nobody listed'); E.pop(unknown);
  G.lounge.net.want = true; eq(steps(), 1, 'online'); G.lounge.net.want = false;
  G.ow.load(G.socialInternals.ZONE, 5, 5, 'down'); eq(steps(), 1, 'Social Zone'); G.ow.load('PalletTown', 5, 6, 'down');
  // a whole battle: double speed while it plays, normal speed while it asks
  G.spawnScript(G.startWildBattle('PIDGEY', 3), 'battle'); let anim = 0, ask = 0;
  for (let i = 0; i < 4000 && !(top() instanceof G.BattleScene && top().menu); i++) { if (top() instanceof G.BattleScene && steps() === 2) anim++; else E.tick(); G.input.injected.a = i % 8 === 0; }
  G.input.injected.a = false; for (let i = 0; i < 10; i++) { if (steps() === 1) ask++; }
  ok(anim > 10, 'battle animations at double speed'); eq(ask, 10, 'battle menu at normal speed'); shot('battle-menu');
}
console.log(count + ' checks, ' + bad + ' failed');
process.exit(bad ? 1 : 0);
