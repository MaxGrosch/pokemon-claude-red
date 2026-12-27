// Checks the everyday comforts: nothing gets lost on the way to the boxes, REPEL, poison while walking, replacing HM moves,
// STRENGTH at the boulder and who can use a machine or a stone. Plan: docs/plans/alltag-und-pokedex.md
// usage: node tools/alltagtest.js [folder for screenshots]
'use strict';
const path = require('path');
const H = require('./headless.js');
const G = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }).G; G.boot();
const D = G.DATA, E = G.engine, B = G.storage, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };

function fresh(map, x, y, dir) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.closeMenus = false; G.noEncounters = true;
  const S = G.state = G.newState();
  S.flags.EVENT_GOT_STARTER = true; S.party = [new G.Mon('PIKACHU', 50)]; S.options.battleAnim = false;
  G.ow.locks = 0; G.ow.biking = G.ow.surfing = G.ow.strength = false; G.ow.load(map || 'PalletTown', x || 5, y || 6, dir || 'down');
  H.runFrames(G, 5);
  return S;
}
const mk = (sp, lv) => new G.Mon(sp || 'RATTATA', lv || 3), many = n => Array.from({ length: n }, () => mk());
const top = () => E.top(), press = b => H.tap(G, b, 6), shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
const isMenu = () => top() instanceof G.ui.Menu, isText = () => top() instanceof G.ui.TextBox;
const words = () => isText() ? top().pages.flat().join(' ') : '';
function until(pred, what, b) { for (let i = 0; i < 900; i++) { if (pred()) return true; if (b) press(b); else H.runFrames(G, 1); } ok(false, 'timeout: ' + what + ' (top ' + top().constructor.name + ')'); return false; }
function pickMenu(label) {
  if (!until(isMenu, 'menu for ' + label, 'a')) return;
  const i = top().items.findIndex(s => String(s).startsWith(label)); ok(i >= 0, 'menu row ' + label); if (i < 0) return;
  for (let g = 0; g < 200 && isMenu() && top().sel !== i; g++) press('down');
  press('a');
}
const quiet = b => until(() => !G.scriptRunning && top() === G.ow, 'back in the overworld', b || 'b');
// run a coroutine without a screen: the texts it says are collected, yes/no questions get the given answer
const run = g => { let r; do r = g.next(); while (!r.done); return r.value; };
function plain(answer, gen) {
  const said = [], keep = [G.say, G.ask, G.choose, G.nameEntry];
  G.say = function* (t) { said.push(t); }; G.ask = function* (t) { said.push(t); return typeof answer === 'function' ? answer(t) : answer; };
  try { return { result: run(gen()), said }; } finally { [G.say, G.ask, G.choose, G.nameEntry] = keep; }
}
const total = S => S.party.length + S.boxes.reduce((n, b) => n + (b || []).length, 0);
const fill = (S, except) => { S.party = [mk('PIKACHU', 50)].concat(many(5)); S.boxes = Array.from({ length: 12 }, (_, i) => many(i === except ? 19 : 20)); };

// ---------------- a place for every POKéMON ----------------
{
  // any filling of party and boxes, gaps included: exactly one more, or a refusal that changes nothing
  fresh(); let wrong = 0; const seen = { party: 0, box: 0, full: 0 };
  for (let n = 0; n < 500; n++) {
    const S = G.state, r = k => Math.floor(Math.random() * k), tight = n % 5 === 0;
    S.party = many(tight ? 6 : 1 + r(6)); S.box = r(12);
    S.boxes = Array.from({ length: tight ? 12 : 1 + r(12) }, () => tight || r(2) ? many(20) : r(6) ? many(r(21)) : null); S.boxes[0] = S.boxes[0] || [];
    const before = total(S), box = S.box, was = S.boxes.map(b => (b || []).length), m = mk('MEW', 7), res = B.store(m); seen[res.where]++;
    const home = [S.party, ...S.boxes].filter(l => l && l.includes(m)).length;
    if (res.where === 'full' ? total(S) !== before || home || S.box !== box : total(S) !== before + 1 || home !== 1) wrong++;
    if (S.boxes.some((b, i) => b && b.length > 20 && was[i] <= 20) || S.party.length > 6 || S.boxes.length > 12) wrong++;
    if (res.where === 'box' && (S.box !== res.box || res.switched !== (box !== res.box))) wrong++;
  }
  eq(wrong, 0, '500 random fillings'); ok(seen.party && seen.box && seen.full, 'all three outcomes tried: ' + JSON.stringify(seen));
}
const wild = (sp, o) => { // a wild battle without a screen
  const b = new G.Battle(Object.assign({ type: 'wild', enemyParty: [mk(sp, 20)] }, o)); b.msgs = [];
  b.ui = new Proxy({}, { get: (t, k) => k === 'msg' ? function* (m) { b.msgs.push(m); } : function* () {} });
  return b;
};
{
  const S = fresh(); S.party = many(6); S.boxes = [many(20)]; S.bag = [{ id: 'MASTER_BALL', n: 2 }];
  const b = wild('MEWTWO'); eq(run(b.useItem('MASTER_BALL')), 'caught', 'caught with a full active box');
  eq([S.box, S.boxes[1].map(m => m.species), S.bag[0].n], [1, ['MEWTWO'], 1], 'it waits in BOX 2, which is active now'); ok(b.msgs.includes(G.T('The BOX was full. Switched to BOX {0}.', 2)), 'and the player is told');
  fill(S); const all = total(S), c = wild('MEWTWO');
  eq([run(c.useItem('MASTER_BALL')), G.bag.count('MASTER_BALL'), total(S), c.msgs.length], ['cancel', 1, all, 1], '246 POKéMON: neither the BALL nor the turn is spent');
  ok(!run(wild('MEW').useItem('MASTER_BALL')).includes('caught') && !S.dex.caught.MEW, 'and the POKéDEX stays as it was');
  const t = wild('MEW', { type: 'trainer', trainer: { displayName: 'X' } }); eq(run(t.useItem('MASTER_BALL')), 'used', 'a trainer still blocks the BALL first');
  // the SAFARI ZONE lends its balls out of a counter
  S.bag = []; S.safariBalls = 5; const z = wild('TAUROS', { safari: true }); eq([run(z.safariAction('ball')), S.safariBalls], ['cancel', 5], 'SAFARI BALL kept');
  let asked = 0; z.ui = new Proxy({}, { get: (_, k) => k === 'chooseAction' ? function* () { return asked++ ? { type: 'safari', what: 'run' } : { type: 'safari', what: 'ball' }; } : function* () {} });
  z.safari = true; eq([run(z.playerAction()).type, asked, S.safariBalls], ['fled', 2, 5], 'and the player chooses again');
  // presents
  fill(S, 7); S.box = 2; let r = plain(false, () => G.S.giftMon('LAPRAS', 15, 'GOT_IT')); eq([r.result, S.box, S.boxes[7].length, S.boxes[7][19].species, S.flags.GOT_IT], [true, 7, 20, 'LAPRAS', true], 'a gift finds the last free place');
  r = plain(false, () => G.S.giftMon('EEVEE', 25, 'NEXT')); eq([r.result, S.flags.NEXT, total(S)], [false, undefined, 246], 'with none left it waits for later');
}
{ // trades by link: received ones and offers taken back
  const S = fresh(), SI = G.socialInternals; S.party = many(6); S.boxes = [many(20)];
  plain(false, () => SI.receive(mk('PORYGON', 20))); eq([S.boxes[0].length, S.boxes[1].length, S.box], [20, 1, 1], 'a traded POKéMON goes to the next box');
  const desk = SI.talk.SOCIAL_TRADE_CLERK, so = SI.S(), open = (row, times) => { G.state.boxes.forEach((b, i) => { G.state.boxes[i] = b.filter(Boolean); }); G.spawnScript(desk(), 'desk'); for (let i = 0; i < times; i++) press('a'); pickMenu(row); };
  const offer = { id: 'abc', mon: mk('ABRA', 12).toJSON(), at: 1 };
  so.outgoing = [offer]; fill(S); open('MY OFFERS', 1); pickMenu(G.speciesName('ABRA')); pickMenu('TAKE BACK'); until(() => isText() || !so.outgoing.length, 'an answer', null); ok(words().includes(G.T("There's no more room for POKéMON!\fEvery BOX on the PC is full.").split('\f')[0]), 'refused: ' + words());
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; eq([so.outgoing.length, total(S)], [1, 246], 'an offer stays open while there is no room');
  so.replies = [{ id: 'abc', from: 'X', mon: mk('GEODUDE', 12).toJSON() }]; open('COMPLETE', 1); pickMenu('X: '); until(isText, 'an answer'); H.runFrames(G, 10); eq([so.outgoing.length, so.replies.length, total(S)], [1, 1, 246], 'so does the reply');
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; S.boxes[4].pop(); S.box = 0; open('MY OFFERS', 1); pickMenu(G.speciesName('ABRA')); pickMenu('TAKE BACK'); until(() => !so.outgoing.length, 'taken back', 'a'); eq([S.box, S.boxes[4][19].species], [4, 'ABRA'], 'back in the box with room');
}

// ---------------- poison ----------------
{
  const S = fresh(), walk = n => { for (let i = 0; i < n && !G.scriptRunning; i++) G.ow.onPlayerStep(); }, sick = (sp, hp) => { const m = mk(sp, 20); m.status = 'PSN'; m.hp = hp; return m; };
  S.party = [sick('PIKACHU', 3), sick('PIDGEY', 2), mk('EEVEE', 20), sick('RATTATA', 0)]; const hp = () => S.party.map(m => m.hp), full = S.party[2].hp;
  walk(3); eq(hp(), [3, 2, full, 0], 'nothing before the fourth step'); walk(1); eq(hp(), [2, 1, full, 0], '1 HP on the fourth');
  eq(S.party.map(m => m.status), ['PSN', null, null, 'PSN'], 'over at 1 HP; a fainted one is left alone'); until(isText, 'a message'); ok(words().includes(G.speciesName('PIDGEY')), 'and says so'); quiet('a');
  walk(4); eq([S.party[0].hp, S.party[0].status], [1, null], 'the next one three steps later'); quiet('a'); walk(40); eq(hp(), [1, 1, full, 0], 'and that was it');
  S.party = [sick('PIKACHU', 1), sick('PIDGEY', 2)]; S.steps = 3; walk(1); eq([hp(), S.party.map(m => m.status)], [[1, 1], [null, null]], 'two at once, one of them out of battle with 1 HP'); quiet('a'); ok(S.money === 3000 && G.ow.map.name === 'PalletTown', 'nobody blacks out');
  S.party = [sick('PIKACHU', 2)]; S.steps = 3; G.ow.player.scripted = true; walk(1); eq([S.party[0].hp, G.scriptRunning], [2, 0], 'a scene that moves the player is not interrupted'); G.ow.player.scripted = false;
}
{ // the message on a doorstep must not swallow the door
  const S = fresh('PalletTown', 5, 6, 'up'), w = G.ow.map.warps.find(w => w.to === 'RedsHouse1F'); G.ow.load('PalletTown', w.x, w.y + 1, 'up'); S.steps = 3; S.party[0].hp = 2; S.party[0].status = 'PSN';
  H.hold(G, ['up'], 14); until(isText, 'the message at the door'); until(() => G.ow.map.name === 'RedsHouse1F', 'inside', 'a'); quiet('a');
}

// ---------------- REPEL ----------------
{
  const S = fresh('Route1', 10, 20), R = G.repel, spot = [10, 20]; S.bag = [{ id: 'REPEL', n: 3 }, { id: 'MAX_REPEL', n: 1 }];
  const step = () => G.encounters.check(G.ow.map, ...spot, false), scr = { say: function* (t) { scr.t = t; } };
  run(G.useItemField('REPEL', scr)); eq([S.repel, S.repelItem, G.bag.count('REPEL')], [100, 'REPEL', 2], 'REPEL: 100 steps');
  for (let i = 0; i < 60; i++) step(); run(G.useItemField('MAX_REPEL', scr)); eq([S.repel, S.repelItem, G.bag.count('MAX_REPEL')], [40, 'REPEL', 1], 'a second one is refused and kept'); ok(scr.t.includes('40'), 'with the steps left: ' + scr.t);
  for (let i = 0; i < 39; i++) ok(!step(), 'still working'); eq(step(), true, 'step 100 ends it'); until(isText, 'worn off');
  until(isMenu, 'another?', 'a'); ok(top().sel === 0, 'YES is preselected'); shot('repel'); press('a'); quiet('a'); eq([S.repel, S.repelItem, G.bag.count('REPEL')], [100, 'REPEL', 1], 'YES uses the same kind');
  S.repel = 1; step(); until(isMenu, 'another?', 'a'); press('b'); quiet('b'); eq([S.repel, S.repelItem, G.bag.count('REPEL')], [0, null, 1], 'NO keeps it');
  const last = plain(true, function* () { S.repel = 0; S.bag = [{ id: 'MAX_REPEL', n: 1 }]; R.use('MAX_REPEL'); eq(S.repel, 250, 'MAX REPEL'); S.repel = 0; yield* R.wornOff(); }); eq(last.said.length, 1, 'none left of that kind: no question');
  S.repel = 1; delete S.repelItem; S.bag = [{ id: 'REPEL', n: 1 }]; ok(R.tick() && plain(true, R.wornOff).said.length === 1 && G.bag.has('REPEL'), 'a save from before: just the message');
  ok(!R.tick() && S.repel === 0, 'and it stays at 0');
  S.bag = [{ id: 'SUPER_REPEL', n: 1 }]; R.use('SUPER_REPEL'); G.saveGame(); const l = G.loadSave(); eq([l.repel, l.repelItem], [200, 'SUPER_REPEL'], 'saved and loaded');
  const link = (o) => { const p = JSON.parse(G.slots.get(S.edition, 'save')); Object.assign(p, o); return R.valid(p); };
  eq([link({}), link({ repel: undefined, repelItem: undefined }), link({ repel: 9999 }), link({ repel: -1 }), link({ repel: 1.5 }), link({ repel: '5' }), link({ repelItem: 'MASTER_BALL' }), link({ repelItem: 'toString' })], [true, true, false, false, false, false, false, false], 'imported saves are checked');
}
{ // places without wild POKéMON, asked through the check the game really uses
  const S = fresh(), spawn = G.spawnScript; let hits = 0; G.noEncounters = false; G.spawnScript = g => { hits++; g.return(); };
  const roll = (map, x, y, n) => { hits = 0; const m = G.maps.getMap(map); for (let i = 0; i < n; i++) G.encounters.check(m, x, y, false); return hits; };
  try {
    ok(roll('MtMoonB2F', 12, 6, 2000) > 0, 'MT.MOON before the fossils'); S.flags.EVENT_BEAT_MT_MOON_EXIT_SUPER_NERD = true; eq(roll('MtMoonB2F', 12, 6, 2000), 0, 'quiet at the fossils after the SUPER NERD'); ok(roll('MtMoonB2F', 20, 20, 2000) > 0, 'but not elsewhere');
    eq(roll('PokemonTower5F', 10, 8, 2000), 0, 'the purified zone is quiet'); ok(roll('PokemonTower5F', 5, 8, 2000) > 0, 'the rest of the floor is not');
    S.repel = 10; roll('MtMoonB2F', 12, 6, 5); eq(S.repel, 10, 'and REPEL does not run down there'); S.repel = 0;
  } finally { G.spawnScript = spawn; G.noEncounters = true; }
}

// ---------------- replacing HM moves ----------------
{
  const HMS = { CUT: 'HM_CUT', FLY: 'HM_FLY', SURF: 'HM_SURF', STRENGTH: 'HM_STRENGTH', FLASH: 'HM_FLASH' }; eq(Object.keys(HMS).sort(), D.hmMoves.slice().sort(), 'five of them');
  const knows = (m, id) => m.moves.some(x => x.id === id), fits = id => D.dexOrder.find(sp => sp && D.species[sp].tmhm.includes(id) && D.species[sp].tmhm.includes('REST'));
  for (const id in HMS) {
    const S = fresh(), m = mk(fits(id), 30); m.moves = []; [id, 'TACKLE', 'GROWL', 'TAIL_WHIP'].forEach(x => m.addMove(x)); m.moves[0].pp = 2; S.party = [m];
    const teach = mv => plain(true, function* () { // YES to everything; the first move is chosen once, then B
      let first = true; G.choose = function* () { if (first) { first = false; return 0; } return -1; }; return yield* G.learnMoveFlow(m, mv, null, { keepPP: true }); });
    S.pc = [{ id: HMS[id], n: 1 }]; let r = teach('REST'); ok(knows(m, id) && !knows(m, 'REST') && r.said.some(t => t.includes(G.moveName(id)) && t.includes(G.T('BAG'))), id + ' stays while its HM is in the PC');
    S.pc = []; S.bag = [{ id: HMS[id], n: 1 }]; r = teach('REST'); eq([r.result, knows(m, id), knows(m, 'REST'), m.moves[0].pp], [true, false, true, 2], id + ' can go with the HM in the BAG');
    teach(id); eq([knows(m, id), m.moves[0].pp], [true, 2], id + ' comes back, without fresh PP');
  }
  const S = fresh(), odd = mk('RATTATA', 30); S.bag = [{ id: 'HM_SURF', n: 1 }]; odd.moves = [{ id: 'SURF', pp: 5, max: 15, ups: 0 }]; ok(!G.canForget(odd, 'SURF') && G.canForget(odd, 'TACKLE'), 'one that could never relearn it keeps it');
}

// ---------------- STRENGTH at the boulder ----------------
{
  const isRock = a => a.sprite === 'boulder' && !a.hidden, map = 'VictoryRoad1F';
  const at = () => { // next to a boulder with room behind it
    const S = fresh(map, 8, 17, 'up'), ow = G.ow, free = (x, y) => ow.map.inside(x, y) && ow.map.passable(x, y) && !ow.actorAt(x, y);
    for (const b of ow.actors.filter(isRock)) for (const d of ['up', 'down', 'left', 'right']) { const [dx, dy] = G.DIRS[d]; if (free(b.x - dx, b.y - dy) && free(b.x + dx, b.y + dy)) { Object.assign(ow.player, { x: b.x - dx, y: b.y - dy, dir: d }); H.runFrames(G, 10); return { S, b, d, x: b.x, y: b.y }; } }
    ok(false, 'a boulder to push'); return null;
  };
  let p = at(); press('a'); until(isText, 'text'); eq(words(), G.TEXT.BoulderText, 'without STRENGTH: the old text'); quiet('b');
  const strong = () => { const m = mk('MACHOP', 40); m.moves = []; m.addMove('STRENGTH'); return m; };
  p = at(); p.S.party = [strong()]; press('a'); until(isText, 'text'); eq(words(), G.TEXT.BoulderText, 'without the badge, too'); quiet('b');
  p.S.badges = ['RAINBOWBADGE']; press('a'); until(isMenu, 'question', 'a'); shot('boulder'); press('b'); quiet('b'); ok(!G.ow.strength, 'NO changes nothing');
  press('a'); until(isMenu, 'question', 'a'); press('a'); quiet('a'); ok(G.ow.strength, 'YES'); H.runFrames(G, 10);
  press('a'); until(isText, 'text'); eq(words(), G.T('The boulders can be moved now.'), 'told only once'); quiet('b');
  H.hold(G, [p.d], 30); H.runFrames(G, 40); ok(p.b.x !== p.x || p.b.y !== p.y, 'and it moves');
}

// ---------------- who can use it ----------------
{
  const S = fresh(), fit = G.bag.fit; S.party = [mk('PIKACHU', 50), mk('CATERPIE', 5), mk('EEVEE', 20), mk('GYARADOS', 40), Object.assign(mk('ODDISH', 25), { hp: 0 }), mk('ABRA', 10)];
  S.party[5].egg = 500; S.party[5].hp = 0; S.party[3].addMove('SURF') || S.party[3].replaceMove(0, 'SURF');
  eq(S.party.map(m => fit('HM_SURF', m)), ['cannot', 'cannot', 'cannot', 'knows', 'cannot', null], 'SURF');
  eq(S.party.map(m => fit('THUNDER_STONE', m)), ['can', 'cannot', 'can', 'cannot', 'cannot', null], 'THUNDER STONE');
  eq([fit('POTION', S.party[0]), fit('RARE_CANDY', S.party[0])], [null, null], 'nothing to say about other items');
  let wrong = 0; for (const id in D.items) if (/^(TM|HM)_/.test(id) && D.items[id].move) for (const sp of D.dexOrder) if (sp) { const m = mk(sp, 5); if ((fit(id, m) === 'cannot') !== (!m.canLearnTM(D.items[id].move) && !m.moves.some(x => x.id === D.items[id].move))) wrong++; } eq(wrong, 0, 'every machine with every species');
  for (const [id, name] of [['HM_SURF', 'machine'], ['THUNDER_STONE', 'stone'], ['POTION', 'potion']]) { S.bag = [{ id, n: 1 }]; G.spawnScript(G.useItemField(id, null), 'use'); until(() => top().constructor.name === 'PartyScreen', 'party screen'); H.runFrames(G, 5); ok(!!(top().o.note(S.party[0])) === (name !== 'potion'), name + ' note'); shot('party-' + name); press('b'); quiet('b'); }
  const F = G.font; for (const lang of ['ABLE', 'NOT ABLE', 'KNOWS IT']) for (const w of [lang, G.T(lang)]) ok(F.measureSmall(w) <= 62, w + ' fits the tag');
}

// ---- a game saved on the water goes on SURFing (the save itself doesn't say so)
{
  const run = n => { while (n--) E.tick(); }; // without drawing: this looks at some 400 places
  const again = () => { G.saveGame(); const l = G.loadSave(); E.scenes.length = 0; E.tasks.length = 0; G.scriptRunning = 0; G.startGame(l); run(6); }, music = G.music, heard = [], actorAt = G.Overworld.prototype.actorAt;
  const at = () => [G.ow.map.name, G.ow.player.x, G.ow.player.y].join(), m0 = (x, y) => G.ow.map.isWater(x, y) && G.ow.map.passable(x, y), STEP = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }; let wet = 0, dry = 0, kinds = 0;
  G.music = t => { heard.push(t); if (music) music(t); }; G.Overworld.prototype.actorAt = () => null; // people wander about and would be in the way now and then
  for (const name of Object.keys(G.MAPDATA.maps)) {
    const m = G.maps.getMap(name), water = [], land = [];
    for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) if (m.warpAt(x, y) < 0) (m.isWater(x, y) && !m.passable(x, y) ? water : m.passable(x, y) ? land : []).push([x, y]);
    if (!water.length) continue; kinds++;
    for (const [list, swims] of [[water, true], [land, false]]) for (const f of [.1, .5, .9]) {
      const c = list[Math.floor(list.length * f)]; if (!c) continue; const [x, y] = c; fresh(name, x, y); if (G.scriptRunning || at() !== [name, x, y].join()) continue; // a scene or a current took over
      G.ow.surfing = swims; const ways = Object.keys(STEP).filter(d => G.ow.canMove(G.ow.player, d).ok); heard.length = 0; again(); if (G.scriptRunning || at() !== [name, x, y].join()) continue;
      swims ? wet++ : dry++; eq([!!G.ow.surfing, Object.keys(STEP).filter(d => G.ow.canMove(G.ow.player, d).ok)], [swims, ways], `${name} ${x},${y} after loading`); eq(heard[heard.length - 1] === 'surf', swims, `${name} ${x},${y}: music`);
      if (swims && ways.length) { const was = at(); G.input.injected[ways[0]] = true; run(24); G.input.injected[ways[0]] = false; run(20); ok(at() !== was, `${name} ${x},${y}: swims on`); }
    }
  }
  ok(kinds > 20 && wet > 50 && dry > 40, `enough places: ${kinds} maps, ${wet} in the water, ${dry} on land`); G.music = music; G.Overworld.prototype.actorAt = actorAt;
  fresh('VermilionDock', 14, 1); again(); eq([m0(14, 1), at(), !!G.ow.surfing], [true, 'VermilionDock,14,1', false], 'the gangway to the S.S.ANNE is water you can walk on: no SURFing there');
  fresh('Route20', 0, 0); const m = G.maps.getMap('Route20'); for (let y = 2, hit = false; y < m.h && !hit; y++) for (let x = 6; x < m.w - 6 && !hit; x++) if (m.isWater(x, y)) { G.ow.load('Route20', x, y, 'left'); again(); shot('surf-loaded'); hit = true; }
}

console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
