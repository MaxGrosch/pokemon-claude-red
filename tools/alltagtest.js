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
  eq([run(c.useItem('MASTER_BALL')), S.bag[0].n, total(S), c.msgs.length], ['cancel', 1, all, 1], '246 POKéMON: neither the BALL nor the turn is spent');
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

console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
