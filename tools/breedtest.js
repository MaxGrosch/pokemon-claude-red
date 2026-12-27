// Checks breeding and eggs (src/game/breeding.js, src/scripts/breeder.js): the rules, saves, everything an egg must stay out
// of, and the way from the breeder to a hatched POKéMON by button. Any edition: EDITION=blue node tools/breedtest.js
// usage: node tools/breedtest.js [folder for screenshots]
'use strict';
const path = require('path');
const H = require('./headless.js');
const W = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }), G = W.G; G.boot();
const B = G.breeding, D = G.DATA, E = G.engine, SHOTS = process.argv[2], HOUSE = G.breederHouse.HOUSE;
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };
G.noEncounters = true;

const mon = (sp, lv, o) => new G.Mon(sp, lv || 20, o);
const egg = (sp, left) => { const e = B.makeEgg(mon(sp)); if (left !== undefined) e.egg = left; return e; };
function clear() { E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.ow.locks = 0; }
function fresh(party, map, x, y) {
  clear(); G.state = G.newState();
  Object.assign(G.state.flags, { EVENT_GOT_STARTER: true, EVENT_GOT_POKEDEX: true });
  G.state.party = party || [mon('PIKACHU')]; G.state.badges = ['BOULDERBADGE', 'CASCADEBADGE'];
  G.state.achievements = [{ id: 'starter', kind: 'starter', data: { sp: 'PIKACHU' } }];
  G.ow.load(map || 'PalletTown', x || 5, y || 6, 'down'); H.runFrames(G, 5);
  return G.state;
}
const top = () => E.top(), press = b => H.tap(G, b, 6), nm = () => top().constructor.name;
const shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 2); };
function until(pred, what, b) { for (let i = 0; i < 900; i++) { if (pred()) return true; if (b) press(b); else H.runFrames(G, 1); } ok(false, 'timeout: ' + what + ' (top ' + nm() + ')'); return false; }
const isMenu = () => top() instanceof G.ui.Menu;
const settle = () => until(() => !G.scriptRunning && E.scenes.length === 1, 'back on the map', 'b'); // B: also "no" and "cancel"
function pick(label) {
  if (!until(isMenu, 'menu for ' + label, 'a')) return;
  const i = top().items.findIndex(s => String(s).startsWith(label)); ok(i >= 0, 'menu row ' + label + ' in ' + top().items); if (i < 0) return;
  while (top().sel !== i) press('down');
  press('a');
}
function choose(i, what) { // a party slot
  if (!until(() => nm() === 'PartyScreen' && !top().busy, 'party: ' + (what || i), 'a')) return;
  while (top().sel !== i) press('down');
  press('a');
}
// steps on the spot, as onPlayerStep counts them; the script a step sets off is left running
const walk = n => { for (let i = 0; i < n && !G.scriptRunning; i++) G.ow.onPlayerStep(); };
const talk = () => { Object.assign(G.ow.player, { x: 2, y: 4, dir: 'up', moving: false }); return G.spawnScript(G.talkTo(G.S.actor('BREEDER')), 'breeder'); };
const save = () => { ok(G.saveGame(), 'saved'); return G.loadSave(); };

// ---------------- rules ----------------
{
  const real = D.dexOrder.slice(1).filter(s => !D.species[s].glitch), NONE = ['ARTICUNO', 'DITTO', 'MEW', 'MOLTRES', 'ZAPDOS'];
  eq(real.length, 151, 'species');
  eq(real.filter(s => !B.canBreed(mon(s))).sort(), NONE, 'no eggs from');
  ok(!Object.keys(D.species).filter(s => D.species[s].glitch).some(s => B.canBreed(mon(s))), 'nor from glitches');
  const roots = new Set(real.filter(s => !NONE.includes(s) && s !== 'MEWTWO').map(B.baseForm)); // MEWTWO's is below
  eq(roots.size, 73, 'base forms');
  ok([...roots].every(r => !real.some(s => D.species[s].evos.some(e => e.to === r))), 'nothing evolves into a base form');
  const by = {}; for (const r of roots) by[B.hatchSteps(r)] = (by[B.hatchSteps(r)] || 0) + 1;
  eq(by, { 640: 1, 1280: 3, 1920: 7, 2560: 45, 3200: 9, 3840: 2, 4480: 2, 5120: 4 }, 'species per hatching time');
  for (const [s, base, steps] of [['CHARIZARD', 'CHARMANDER', 2560], ['VAPOREON', 'EEVEE', 4480], ['NIDOQUEEN', 'NIDORAN_F', 2560], ['NIDORINO', 'NIDORAN_M', 2560], ['GYARADOS', 'MAGIKARP', 640], ['ALAKAZAM', 'ABRA', 2560], ['RAICHU', 'PIKACHU', 1280], ['DRAGONITE', 'DRATINI', 5120]]) eq([B.baseForm(s), B.hatchSteps(s)], [base, steps], s);
  for (const s of real.filter(x => !NONE.includes(x) && x !== 'MEWTWO')) { const e = B.makeEgg(mon(s)); ok(e.isEgg && e.hp === 0 && e.level === 5 && e.moves.length > 0 && e.species === B.baseForm(s) && B.validEgg(e), 'egg of ' + s); }
}
// ---------------- MEWTWO's egg: a MEW, once per save ----------------
{
  const S = fresh(), p = mon('MEWTWO', 70, { dvs: { atk: 1, def: 14, spd: 2, spc: 9 } });
  for (let i = 0; i < 20; i++) { const e = B.makeEgg(p); eq([e.species, e.level, e.hp, e.egg, e.dv.def, e.dv.spc, e.moves.map(m => m.id), B.validEgg(e)], ['MEW', 5, 0, 10240, 14, 9, ['POUND'], true], 'the egg'); }
  eq([B.baseForm('MEWTWO'), B.baseForm('MEW'), D.species.MEW.evos.length], ['MEWTWO', 'MEW', 0], 'it is no evolution');
  const glitch = Object.keys(D.species).find(s => D.species[s].glitch), why = m => B.refusal(m);
  eq([why(p), why(mon('MEW')), why(mon('ZAPDOS')), why(mon(glitch)), why(egg('ABRA')), why(egg('MEWTWO')), why(mon('ABRA'))], [null, 'never', 'never', 'never', 'never', 'never', null], 'who is turned down');
  p.extra = true; eq(why(p), 'never', 'not from EXTRAS: its MEW would never count, and the only egg would be gone'); delete p.extra;
  B.taken(egg('ABRA')); eq(why(p), null, 'another egg changes nothing'); B.taken(egg('MEWTWO')); eq([why(p), why(mon('MEWTWO', 5)), why(mon('ABRA'))], ['again', 'again', null], 'once, whichever MEWTWO it is');
  p.extra = true; eq(why(p), 'never', 'and the reason stays'); G.state = Object.assign(G.newState(), { party: S.party }); eq(why(mon('MEWTWO')), null, 'another save has its own');
  S.party = [mon('PIKACHU'), egg('MEWTWO')]; S.boxes = [[egg('MEWTWO')]]; S.breeder = { mon: null, egg: egg('MEWTWO').toJSON(), steps: 500 }; const can = f => { const s = JSON.parse(JSON.stringify(S)); f(s); return G.saveTransfer.validSave(s); };
  ok(can(() => {}), 'a save with one in the party, in a box and with the breeder');
  for (const n of [10241, -1, 0.5]) for (const at of [s => s.party[1], s => s.boxes[0][0], s => s.breeder.egg]) ok(!can(s => { at(s).egg = n; }), 'refused: ' + n + ' steps');
}
// ---------------- what it inherits ----------------
{
  fresh();
  const p = mon('PIDGEOT', 50, { dvs: { atk: 1, def: 13, spd: 2, spc: 7 }, nick: 'BIRDY', ot: 'BLUE', otId: 7 }), seen = new Set();
  for (let i = 0; i < 60; i++) { const d = B.makeEgg(p).dv; ok(d.def === 13 && d.spc === 7, 'DEFENSE and SPECIAL from the parent'); eq(d.hp, (d.atk & 1) << 3 | 4 | (d.spd & 1) << 1 | 1, 'HP follows the others'); seen.add(d.atk + '/' + d.spd); }
  ok(seen.size > 20, 'the others are rolled');
  const e = B.makeEgg(p); eq([e.nick, e.ot, e.extra], [null, G.state.name, undefined], 'it is the player\'s own, without a name');
  eq(p.dv, { atk: 1, def: 13, spd: 2, spc: 7, hp: p.dv.hp }, 'the parent is unchanged');
  eq(B.makeEgg(mon('PIDGEOT', 50, { extra: true })).extra, true, 'a POKéMON from EXTRAS passes its mark on');
}
// ---------------- saves ----------------
{
  const S = fresh([mon('PIKACHU'), egg('PIDGEOTTO', 77)]); S.boxes = [[egg('EEVEE')]]; S.breeder = { mon: mon('ABRA').toJSON(), egg: egg('ABRA').toJSON(), steps: 123 };
  const before = JSON.stringify([S.party, S.boxes, S.breeder]), d = save();
  eq(JSON.stringify([d.party, d.boxes, d.breeder]), before, 'party, box and breeder survive a save');
  ok(d.party[1].isEgg && d.party[1].hp === 0 && d.boxes[0][0].isEgg && !d.party[0].isEgg, 'still eggs');
  ok(!('egg' in JSON.parse(JSON.stringify(mon('ABRA')))), 'no new field on other POKéMON');
  const old = JSON.parse(JSON.stringify(d)); delete old.breeder; old.party.pop(); old.boxes = [[]];
  ok(G.saveTransfer.validSave(old), 'a save from before there were eggs');
  const with_ = f => { const s = JSON.parse(before), o = JSON.parse(JSON.stringify(d)); f(o, s); return G.saveTransfer.validSave(o); };
  ok(with_(() => {}), 'a save with eggs');
  for (const [what, f] of [['negative steps', o => { o.party[1].egg = -1; }], ['too many steps', o => { o.party[1].egg = 99999; }], ['text for steps', o => { o.party[1].egg = '5'; }], ['null', o => { o.party[1].egg = null; }], ['an egg with HP', o => { o.party[1].hp = 5; }],
    ['a box egg', o => { o.boxes[0][0].egg = 1.5; }], ['breeder steps', o => { o.breeder.steps = 1e9; }], ['an empty breeder', o => { o.breeder = { mon: null, egg: null, steps: 0 }; }], ['breeder text', o => { o.breeder = 'x'; }], ['a hatched egg at the breeder', o => { delete o.breeder.egg.egg; }], ['an egg left with the breeder', o => { o.breeder.mon.egg = 5; }], ['an unknown species', o => { o.breeder.egg.species = 'X'; }]]) ok(!with_(f), 'refused: ' + what);
}
// ---------------- what an egg stays out of ----------------
{
  let S = fresh([egg('CHANSEY'), mon('PIKACHU', 20), egg('EEVEE', 0)]); const [e1, pika, e2] = S.party;
  for (const m of S.party) m.healFull();
  ok(e1.hp === 0 && e2.hp === 0 && pika.hp === pika.maxhp, 'healing');
  eq([e1.name, G.hatched().length, G.canPartWith(pika), G.canPartWith(e1)], [G.T('EGG'), 1, false, true], 'names and the last POKéMON');
  e1.species = 'BULBASAUR'; ok(!G.S.partyHas('BULBASAUR') && G.S.partyHas('PIKACHU'), 'partyHas');
  e1.moves = [{ id: 'CUT', pp: 5, max: 5, ups: 0 }]; eq(G.fieldMovesFor(e1), [], 'no field moves');
  eq(G.rules.expShares(S.party, [pika], 100, 'modern').map(x => x.mon === pika), [true], 'no EXP.');
  eq(G.rules.expShares(S.party, [pika], 100, 'expall').length, 1, 'nor with EXP.ALL');
  ok(!G.follower.actor || G.follower.actor.hidden, 'no egg walks behind you');
  // battle: the first that can fight goes out, and an egg can't be sent
  const b = new G.Battle({ type: 'wild', enemyParty: [mon('RATTATA', 3)] }); eq(b.p.idx, 1, 'a battle starts with the first POKéMON');
  G.spawnScript(G.partyScreen({ battle: true, forced: true, activeIdx: 1 })); choose(0); H.runFrames(G, 10); eq([nm(), top().msg], ['PartyScreen', G.T("That doesn't work with an EGG!")], 'an egg is turned down'); shot('egg-refused');
  // every item for one POKéMON
  S = fresh([mon('PIKACHU'), egg('GLOOM')]); const shell = JSON.stringify(S.party[1]);
  for (const it of ['POTION', 'REVIVE', 'MAX_REVIVE', 'RARE_CANDY', 'LEAF_STONE', 'HP_UP', 'TM_MEGA_DRAIN', 'FULL_RESTORE', 'PP_UP']) {
    if (!D.items[it]) { ok(false, 'no such item ' + it); continue; }
    G.bag.add(it, 1); G.spawnScript(G.useItemField(it, null)); choose(1, it); H.runFrames(G, 8); eq(top().msg, G.T("That doesn't work with an EGG!"), it); eq([JSON.stringify(S.party[1]), G.bag.count(it)], [shell, 1], it + ' unused'); settle();
  }
  // link teams and trades
  S = fresh([mon('PIKACHU'), egg('EEVEE'), mon('ABRA')]); let team = null;
  const run = g => { let r; G.spawnScript((function* () { r = yield* g; team = r; })()); H.runFrames(G, 10); };
  run(G.socialInternals.pickTeam(3, 'Pick')); eq(team && team.map(m => m.species), ['PIKACHU', 'ABRA'], 'a link team leaves the egg out');
  team = null; run(G.socialInternals.pickTeam(1, 'Pick')); choose(1); H.runFrames(G, 8); ok(team === null && nm() === 'PartyScreen', 'nor can it be traded'); press('b'); choose(2); H.runFrames(G, 8); eq(team && team[0].species, 'ABRA', 'the others can');
  // the PC
  S = fresh([mon('PIKACHU'), egg('EEVEE')]);
  G.spawnScript(G.usePC()); pick("SOMEONE's PC"); pick('DEPOSIT'); choose(0); H.runFrames(G, 8); eq([S.party.length, top().msg], [2, G.T("That's your last POKéMON!")], 'the last POKéMON stays'); press('a'); choose(1); until(() => S.party.length === 1, 'egg in the box', 'a');
  ok(S.boxes[0][0].isEgg, 'an egg can be stored'); const left = S.boxes[0][0].egg;
  pick('RELEASE'); until(() => isMenu() && top().items[0] === G.T('EGG'), 'box list', 'a'); press('a'); H.runFrames(G, 30); eq(S.boxes[0].length, 1, 'but not released'); settle();
  walk(5); eq(S.boxes[0][0].egg, left, 'and sleeps in there');
  G.spawnScript(G.usePC()); pick("SOMEONE's PC"); pick('WITHDRAW'); until(() => isMenu() && top().items[0] === G.T('EGG'), 'box list', 'a'); press('a'); settle(); ok(S.party[1].isEgg, 'and taken out again');
  // black out
  S = fresh([mon('PIKACHU'), egg('EEVEE', 9)]); S.party[0].hp = 0; G.spawnScript(G.blackout()); H.runFrames(G, 200); settle(); eq([S.party[0].hp > 0, S.party[1].hp, S.party[1].isEgg], [true, 0, true], 'after blacking out');
  // walking poisoned next to an egg: the poison ends at 1 HP, so there is nothing to black out from
  S = fresh([mon('PIKACHU'), egg('EEVEE')]); S.party[0].status = 'PSN'; S.party[0].hp = 2; S.steps = 3; walk(1); ok(G.scriptRunning > 0, 'getting over the poison ends the walk'); H.runFrames(G, 30); settle(); eq([S.party[0].hp, S.party[0].status, S.party[1].hp, S.party[1].isEgg, S.money], [1, null, 0, true, 3000], 'nobody faints, the egg is untouched');
}
// ---------------- the house ----------------
{
  const city = G.MAPDATA.maps.CeruleanCity, w = city.warps.findIndex(x => x.to === HOUSE);
  eq([w, city.warps[8].to], [10, 'CeruleanBadgeHouse'], 'the new door is the last one, the others keep their numbers');
  ok(G.MAPDATA.maps.CeruleanTradeHouse.objs[0].id !== 'BREEDER', 'the house it is modelled on is unchanged');
  const S = fresh(undefined, 'CeruleanCity', 31, 27); G.ow.player.dir = 'up'; Object.assign(G.ow.player, { y: 26 });
  H.hold(G, ['up'], 40); H.runFrames(G, 60); eq(G.ow.map.name, HOUSE, 'in through the door'); shot('house');
  H.hold(G, ['down'], 100); H.runFrames(G, 80); eq([G.ow.map.name, G.ow.player.x], ['CeruleanCity', 31], 'and out again');
  ok(G.mapDisplayName({ name: HOUSE }) !== 'CERULEAN BREEDER HOUSE', 'it has a German name');
  ok(G.saveTransfer.validSave(JSON.parse(JSON.stringify(Object.assign({}, S, { map: HOUSE })))), 'a save made inside');
}
// ---------------- the breeder, by button ----------------
{
  let S = fresh([mon('PIDGEOTTO', 30, { dvs: { atk: 0, def: 9, spd: 0, spc: 11 } }), mon('ABRA')], HOUSE, 2, 4);
  S.badges = ['BOULDERBADGE']; talk(); settle(); eq([S.breeder, S.party.length], [null, 2], 'nothing without the CASCADEBADGE'); S.badges.push('CASCADEBADGE');
  S.party.pop(); talk(); pick('YES'); settle(); eq([S.breeder, S.party.length], [null, 1], 'the only POKéMON stays');
  S.party.push(egg('EEVEE')); talk(); pick('YES'); settle(); eq(S.breeder, null, 'also with an egg beside it');
  S.party[1] = mon('ARTICUNO', 70); talk(); pick('YES'); choose(1); H.runFrames(G, 8); eq(top().msg, G.T("{0} won't find an EGG here.", 'ARKTOS'), 'no eggs from ARTICUNO'); ok(G.font.measure(top().msg) <= 212, 'the line fits'); press('a'); settle(); eq([S.breeder, S.party.length], [null, 2], 'nothing was taken');
  talk(); pick('YES'); choose(0); settle(); eq([S.breeder.mon.species, S.breeder.steps, S.party.length, S.money], ['PIDGEOTTO', 0, 1, 3000], 'left with the breeder');
  ok(S.breeder.egg.species === 'PIDGEY' && S.breeder.egg.dv.def === 9, 'the egg is settled'); const laid = JSON.stringify(S.breeder.egg);
  walk(499); eq(S.breeder.steps, 499, '499 steps');
  talk(); until(isMenu, 'back early?', 'a'); shot('waiting'); pick('NO'); settle(); ok(S.breeder && S.breeder.mon, 'too early: still there');
  G.state = S = save(); G.ow.load(HOUSE, 2, 4, 'up'); eq(JSON.stringify(S.breeder.egg), laid, 'loading does not reroll it');
  walk(3); eq(S.breeder.steps, 500, 'counted no further than needed');
  talk(); until(isMenu, 'pickup', 'a'); eq(top().items, ['TAKE BOTH', 'TAKE POKéMON', 'TAKE EGG', 'CANCEL'], 'choices'); shot('pickup'); pick('CANCEL'); settle(); ok(S.breeder.mon && S.breeder.egg, 'nothing lost by leaving');
  S.money = 499; talk(); pick('TAKE EGG'); settle(); eq([S.money, !!S.breeder.egg], [499, true], 'too poor for the egg');
  talk(); pick('TAKE BOTH'); settle(); ok(S.breeder.mon && S.breeder.egg, 'nor both'); S.money = 500;
  while (S.party.length < 5) S.party.push(mon('RATTATA')); talk(); pick('TAKE BOTH'); settle(); eq([S.party.length, S.money], [5, 500], 'both need two places');
  talk(); pick('TAKE POKéMON'); settle(); eq([S.party.length, S.party[5].species, S.money, S.breeder.mon], [6, 'PIDGEOTTO', 500, null], 'the POKéMON alone, for free');
  talk(); pick('TAKE EGG'); settle(); ok(S.breeder.egg && S.party.length === 6, 'no room for the egg'); ok(G.saveTransfer.validSave(JSON.parse(JSON.stringify(save()))), 'a save with only the egg left there');
  S.party.length = 2; talk(); pick('TAKE EGG'); settle(); eq([S.breeder, S.party.length, S.money, S.party[2].isEgg, S.party[2].egg], [null, 3, 0, true, 1920], 'then the egg');
  eq(S.dex.caught.PIDGEY, undefined, 'the POKéDEX knows nothing yet');
  // changed their mind before 500 steps
  S.party = [mon('PIKACHU'), mon('ABRA')]; talk(); pick('YES'); choose(1); settle(); walk(10); talk(); pick('YES'); settle(); eq([S.breeder, S.party.length, S.party[1].species, S.money], [null, 2, 'ABRA', 0], 'back early: free, no egg');
  // both at once
  S.money = 900; talk(); pick('YES'); choose(1); settle(); walk(500); talk(); pick('TAKE BOTH'); settle(); eq([S.breeder, S.party.map(m => m.isEgg), S.money], [null, [false, false, true], 400], 'both at once');
  for (const id of ['BREEDER_DITTO1', 'BREEDER_DITTO2']) { ok(G.S.actor(id), id); G.spawnScript(G.talkTo(G.S.actor(id))); settle(); }
}
// ---------------- MEWTWO at the breeder ----------------
{
  let S = fresh([mon('PIKACHU'), mon('MEWTWO', 70, { nick: 'FEUERTEUFEL' })], HOUSE, 2, 4); const FLAG = 'EVENT_GOT_MEW_EGG', saved = [];
  // everything shown on the way: nothing may say what's inside
  const keep = G.say, texts = []; G.say = function* (t, o) { texts.push(t); return yield* keep(t, o); }; const draw = G.font.draw; G.font.draw = (...a) => { if (texts.on) texts.push(String(a[1])); return draw(...a); }; texts.on = true;
  const leave = i => { talk(); pick('YES'); choose(i); settle(); }, idx = () => S.party.findIndex(m => m.species === 'MEWTWO');
  leave(1); eq([S.breeder.egg.species, G.flag(FLAG)], ['MEW', false], 'left there: nothing is used up'); walk(100); talk(); pick('YES'); settle(); eq([S.breeder, idx(), G.flag(FLAG)], [null, 1, false], 'back early');
  leave(1); ok(S.breeder && S.breeder.egg, 'and left again'); walk(500); S.money = 499; talk(); pick('TAKE EGG'); settle(); ok(!G.flag(FLAG) && S.breeder.egg && S.money === 499, 'too poor: still there'); S.money = 1200;
  while (S.party.length < 6) S.party.push(mon('RATTATA')); talk(); pick('TAKE EGG'); settle(); ok(!G.flag(FLAG) && S.breeder.egg && S.money === 1200, 'no room: still there'); S.party.length = 1;
  texts.length = 0; talk(); until(() => isMenu(), 'the wonder', 'a'); ok(texts.some(t => t.includes("never seen one like it")), 'she wonders'); shot('odd-egg'); pick('TAKE POKéMON'); settle(); eq([G.flag(FLAG), S.party.length], [false, 2], 'MEWTWO alone uses nothing up');
  talk(); ok(until(() => texts.some(t => t.includes('still here')), 'only the egg left', 'a')); const wasSay = G.say; let half = null;
  G.say = function* (t, o) { if (!half) half = [G.flag(FLAG), S.money, S.party.length, S.breeder && S.breeder.egg]; return yield* wasSay(t, o); }; pick('TAKE EGG'); settle(); G.say = wasSay;
  eq(half, [true, 700, 3, null], 'flag, money, party and breeder change together'); eq([S.breeder, S.party[2].isEgg, S.party[2].egg, S.party[2].species], [null, true, 10240, 'MEW'], 'the egg');
  G.spawnScript(G.partyScreen({})); H.runFrames(G, 10); shot('egg-party'); choose(2); H.runFrames(G, 10); if (isMenu()) pick(String(top().items[0])); H.runFrames(G, 20); shot('egg-report'); ok(texts.some(t => t.includes(B.hint(S.party[2]))) || texts.some(t => /lange dauern/.test(t)), 'the report was seen'); settle();
  texts.push(...G.saveTransfer.summary(JSON.parse(JSON.stringify(S)), 200)); eq(texts.filter(t => /\bMEW\b/i.test(t)), [], 'nobody says what is inside'); texts.on = false;
  // no second one: also with a nickname, another MEWTWO, and after loading
  G.state = S = save(); G.ow.load(HOUSE, 2, 4, 'up'); S.party.push(mon('MEWTWO', 5)); for (const i of [1, 3]) { talk(); pick('YES'); choose(i); H.runFrames(G, 8); eq(top().msg, G.T("{0} won't find another EGG.", S.party[i].name), 'once only'); ok(G.font.measure(top().msg) <= 212, 'the line fits'); shot('again-' + i); press('a'); settle(); eq([S.breeder, S.party.length], [null, 4], 'nothing was taken'); }
  G.state.flags = Object.assign({}, S.flags); delete S.flags[FLAG]; S.party[3].extra = true; talk(); pick('YES'); choose(3); H.runFrames(G, 8); eq(top().msg, G.T("{0} won't find an EGG here.", 'MEWTU'), 'not from EXTRAS'); press('a'); settle(); ok(!S.breeder && !G.flag(FLAG), 'and nothing is used up');
  // hatching
  S.party[2].egg = 2; walk(1); ok(S.party[2].isEgg, 'one more step'); walk(1); until(() => nm() === 'HatchScene' && top().open, 'MEW comes out', 'a'); H.runFrames(G, 45); shot('mew-hatched'); settle(); const mew = S.party[2];
  eq([mew.species, mew.isEgg, mew.level, mew.hp === mew.maxhp, S.dex.caught.MEW], ['MEW', false, 5, true, true], 'a MEW, in the POKéDEX'); eq(B.refusal(mew), 'never', 'it lays none itself'); eq((S.achievements || []).filter(a => a.id === 'mon_MEW').map(a => [a.kind, a.data.sp]), [['got', 'MEW']], 'and the family hears of it');
  G.say = keep; G.font.draw = draw;
}
// ---------------- hatching ----------------
{
  let S = fresh([mon('PIKACHU'), egg('PIDGEOTTO', 3), egg('MAGIKARP', 3)]);
  walk(2); eq([S.party[1].egg, G.scriptRunning], [1, 0], 'two steps'); ok(!G.breeding.ready(), 'not yet');
  walk(1); ok(G.scriptRunning === 1, 'the third step hatches them'); until(() => nm() === 'HatchScene', 'scene', 'a'); shot('hatching');
  settle(); eq(S.party.map(m => [m.species, m.isEgg, m.level, m.hp === m.maxhp]), [['PIKACHU', false, 20, true], ['PIDGEY', false, 5, true], ['MAGIKARP', false, 5, true]], 'one after the other');
  ok(S.dex.caught.PIDGEY && S.dex.caught.MAGIKARP && !('egg' in S.party[1]), 'in the POKéDEX, no trace of the egg'); eq(S.party[1].name, G.speciesName('PIDGEY'), 'its own name');
  walk(3); eq(G.scriptRunning, 0, 'and that was that');
  S = fresh([mon('PIKACHU'), egg('PIDGEY', 1)]); S.party[1].extra = true; walk(1); settle(); ok(S.party[1].extra && !S.dex.caught.PIDGEY, 'an egg from EXTRAS never counts');
  // not in someone else's way
  S = fresh([mon('PIKACHU'), egg('PIDGEY', 1)]); G.ow.player.scripted = true; walk(1); eq([G.scriptRunning, S.party[1].egg], [0, 0], 'waits while a scene moves the player'); G.ow.player.scripted = false; walk(1); eq(G.scriptRunning, 1, 'and hatches on the next step'); settle();
  S = fresh([mon('PIKACHU'), egg('PIDGEY', 1)]); G.ow.load('SocialZone', 11, 10, 'up'); walk(2); eq(G.scriptRunning, 0, 'waits in the SOCIAL ZONE'); ok(S.party[1].isEgg, 'still an egg');
  S = fresh([mon('PIKACHU'), egg('PIDGEY', 1)], 'CeruleanCity', 31, 26); Object.assign(G.ow.player, { x: 31, y: 25 }); walk(1); until(() => G.ow.map.name === HOUSE, 'the door goes first'); H.runFrames(G, 60); ok(S.party[1].isEgg, 'it went through as an egg'); Object.assign(G.ow.player, { x: 4, y: 6, moving: false }); walk(1); settle(); ok(!S.party[1].isEgg, 'and hatches inside');
  const encounters = G.encounters.check; G.encounters.check = () => true; S = fresh([mon('PIKACHU'), egg('PIDGEY', 1)]); walk(1); eq(G.scriptRunning, 0, 'wild POKéMON go first'); G.encounters.check = encounters;
  // by walking for real
  S = fresh([mon('PIKACHU'), egg('PIDGEY', 4)]); H.hold(G, ['down'], 20); for (let i = 0; i < 6 && !G.scriptRunning; i++) H.hold(G, [i % 2 ? 'left' : 'right'], 34); until(() => nm() === 'HatchScene', 'hatches while walking', 'a'); settle(); ok(!S.party[1].isEgg, 'hatched');
}
// ---------------- a real battle with an egg in front, and the screens ----------------
{
  const S = fresh([egg('EEVEE', 700), mon('MEWTWO', 90, { moves: ['PSYCHIC_M'] }), egg('ABRA', 100)]); G.autoBattleText = true; S.options.battleAnim = false; let res = null;
  G.spawnScript((function* () { res = yield* G.runBattle({ type: 'wild', enemyParty: [mon('RATTATA', 3)] }); })());
  for (let i = 0; i < 4000 && res === null; i++) { G.input.injected.a = i % 3 === 0; E.step(); if (i === 260) shot('battle'); } G.input.injected.a = false;
  eq(res, 'win', 'won with an egg in front'); eq(S.party.map(m => [m.isEgg, m.hp > 0]), [[true, false], [false, true], [true, false]], 'the eggs slept through it'); G.autoBattleText = false; settle();
  G.spawnScript(G.partyScreen({})); H.runFrames(G, 8); shot('party'); choose(0); eq(top().items, ['SUMMARY', 'SWITCH', 'CANCEL'], 'an egg in the party'); pick('SUMMARY'); until(() => nm() === 'Summary', 'summary'); press('right'); eq(top().page, 0, 'one page'); shot('summary'); press('down'); press('right'); eq([top().idx, top().page], [1, 1], 'the next POKéMON has all three'); press('up'); H.runFrames(G, 5); settle();
}
for (const l of ["That doesn't work with an EGG!", "That's your last POKéMON!"]) ok(G.font.measure(G.T(l)) <= 212, 'fits the party screen: ' + G.T(l) + ' ' + G.font.measure(G.T(l)));
for (const f of [3000, 2000, 500, 50]) ok(G.font.wrap(B.hint({ egg: f }), 290).length <= 2, 'hint fits: ' + f);
console.log(`${count} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
