// Checks the two editions (src/core/edition.js, src/core/slots.js, src/data/editions.js): node tools/editiontest.js
// The BLUE data is whole, RED hasn't changed, and a save never ends up in the other edition's slot. How accounts deal with
// two saves is checked in a browser: node tools/editionsync.js
'use strict';
const { loadGame, runFrames, tap } = require('./headless.js');
let checks = 0, failed = 0;
const ok = (cond, what) => { checks++; if (!cond) { failed++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}\n     got  ${JSON.stringify(a)}\n     want ${JSON.stringify(b)}`);
const SAVES = { red: 'pkmn_pixel_red_save', blue: 'pkmn_pixel_blue_save' };
const boot = () => { const ctx = loadGame({ search: '?map=Route1&x=10&y=20' }); ctx.G.boot(); runFrames(ctx.G, 5); return ctx; };
const ctx = boot(), G = ctx.G, D = G.DATA, E = G.edition, ls = ctx.localStorage;
const play = ed => { E.select(ed); G.state = G.newState(); return G.state; };
// run a script and press A at every text and menu until it's done
function script(gen, G2) { const g = G2 || G; let done = false, val; g.spawnScript((function* () { val = yield* gen; done = true; })(), 'test'); for (let i = 0; i < 400 && !done; i++) tap(g, 'a', 4); ok(done, 'the script came to an end'); return val; }

// ---- data
const base = JSON.stringify(D.wild), wildOf = ed => { play(ed); return Object.fromEntries(Object.keys(D.wild).map(m => [m, E.wild(m)])); };
const red = wildOf('red'), blue = wildOf('blue');
ok(JSON.stringify(red) === base, 'RED has the shared tables');
ok(Object.keys(D.wild).filter(m => JSON.stringify(red[m]) !== JSON.stringify(blue[m])).length === 34, '34 places differ in BLUE');
for (const [ed, tables] of [['red', red], ['blue', blue]]) for (const [m, w] of Object.entries(tables)) for (const k of ['grass', 'water']) {
  const t = w[k]; if (!t || !t.rate) continue;
  ok(t.mons.length === 10 && t.mons.every(([lv, sp]) => lv > 1 && lv <= 70 && D.species[sp] && D.species[sp].dex), `${ed} ${m} ${k}: ten real POKéMON`);
}
for (const m in red) for (const k of ['grass', 'water']) ok(((red[m] || {})[k] || {}).rate === ((blue[m] || {})[k] || {}).rate, m + ': encounters are as frequent in both');
// everything a player of one edition can get without trading: wild, with a rod, prizes, and what those grow into
const family = list => { const all = new Set(list); for (const sp of all) for (const e of D.species[sp].evos || []) all.add(e.to); return all; };
const get = (tables, ed) => { play(ed); return family([...Object.values(tables).flatMap(w => ['grass', 'water'].flatMap(k => w[k] && w[k].rate ? w[k].mons.map(m => m[1]) : [])), ...[0, 1].flatMap(i => E.prizes(i).map(p => p[0])), ...[D.goodRod, ...Object.values(D.superRod)].flatMap(l => l.map(m => m[1]))]); };
const inRed = get(red, 'red'), inBlue = get(blue, 'blue');
same([...inRed].filter(s => !inBlue.has(s)).sort(), ['ARBOK', 'ARCANINE', 'EKANS', 'ELECTABUZZ', 'GLOOM', 'GROWLITHE', 'MANKEY', 'ODDISH', 'PRIMEAPE', 'SCYTHER', 'VILEPLUME'], 'only in RED');
same([...inBlue].filter(s => !inRed.has(s)).sort(), ['BELLSPROUT', 'MAGMAR', 'MEOWTH', 'NINETALES', 'PERSIAN', 'PINSIR', 'SANDSHREW', 'SANDSLASH', 'VICTREEBEL', 'VULPIX', 'WEEPINBELL'], 'only in BLUE');
play('red'); same([0, 1].map(E.prizes), [[['ABRA', 180, 9], ['CLEFAIRY', 500, 8], ['NIDORINA', 1200, 17]], [['DRATINI', 2800, 18], ['SCYTHER', 5500, 25], ['PORYGON', 9999, 26]]], 'RED prizes');
play('blue'); same([0, 1].map(E.prizes), [[['ABRA', 120, 6], ['CLEFAIRY', 750, 12], ['NIDORINO', 1200, 17]], [['PINSIR', 2500, 20], ['DRATINI', 4600, 24], ['PORYGON', 6500, 18]]], 'BLUE prizes');
for (const ed of E.IDS) {
  play(ed); const i = E.info();
  ok([i.cover, ...i.mons].every(s => D.species[s]) && G.titleLogo(ed).sub.w > 50, ed + ': title screen');
  same([G.state.edition, G.state.name, G.state.rival], ed === 'red' ? ['red', 'RED', 'BLUE'] : ['blue', 'BLUE', 'RED'], ed + ': default names');
}
// real encounters come from the edition's own table
for (const ed of E.IDS) {
  play(ed); G.state.party = [new G.Mon('MEWTWO', 100)]; const met = new Set(), start = G.startWildBattle; G.startWildBattle = function* (sp) { met.add(sp); };
  G.startGame(Object.assign(G.state, { map: 'Route24', x: 10, y: 20 })); const map = G.ow.map; let spot = null; // the tables are read when a map is entered
  for (let y = 0; y < map.h * 2 && !spot; y++) for (let x = 0; x < map.w * 2 && !spot; x++) if (map.isGrass(x, y)) spot = [x, y];
  ok(spot, 'ROUTE 24 has grass'); for (let i = 0; spot && i < 4000; i++) { G.encounters.check(map, ...spot, false); if (i % 200 === 0) runFrames(G, 2); } runFrames(G, 20);
  ok(met.size > 2 && [...met].every(s => (ed === 'red' ? red : blue).ROUTE_24.grass.mons.some(m => m[1] === s)), ed + ' ROUTE 24: ' + [...met]);
  ok(met.has(ed === 'red' ? 'ODDISH' : 'BELLSPROUT'), ed + ' has its own POKéMON there'); G.startWildBattle = start;
}

// ---- slots
for (const k of Object.values(SAVES)) ls.removeItem(k);
play('red'); G.state.name = 'ROSA'; ok(G.saveGame() && G.hasSave('red') && !G.hasSave('blue'), 'RED is saved in its own slot');
play('blue'); G.state.name = 'BEA'; G.saveGame(); ok(G.loadSave('red').name === 'ROSA' && G.loadSave('blue').name === 'BEA' && G.loadSave().name === 'BEA', 'two saves next to each other');
// random switching, playing and saving: only the slot of the running game's edition may ever change
{
  let seed = 7; const rnd = n => (seed = seed * 48271 % 2147483647) % n; let wrong = 0, saves = 0;
  for (let i = 0; i < 600; i++) {
    const was = { red: ls.getItem(SAVES.red), blue: ls.getItem(SAVES.blue) }, act = rnd(4); let mayChange = null;
    if (act === 0) { E.select(E.IDS[rnd(2)]); G.state = G.loadSave() || G.newState(); }
    else if (act === 1) { E.select(E.IDS[rnd(2)]); G.state = G.newState(); G.state.name = 'N' + i; }
    else if (act === 2) { G.state = G.state || G.newState(); G.state.money = rnd(1e6); }
    else if (G.state) { mayChange = G.state.edition; G.saveGame(); saves++; if (JSON.parse(ls.getItem(SAVES[mayChange])).edition !== mayChange) wrong++; }
    for (const ed of E.IDS) if (ed !== mayChange && ls.getItem(SAVES[ed]) !== was[ed]) wrong++;
  }
  ok(!wrong && saves > 50, `${wrong} of ${saves} saves went astray`);
}
// a second tab switches the edition while this one plays
play('red'); G.state.name = 'TAB A'; { const was = ls.getItem(SAVES.blue); ls.setItem('claudered_edition', 'blue'); G.saveGame(); ok(ls.getItem(SAVES.blue) === was && G.loadSave('red').name === 'TAB A', 'another tab does not redirect a running game'); }
E.select('blue'); ok(G.state === null && E.current() === 'blue', 'switching leaves nothing of the last game behind'); E.select('yellow'); ok(E.selected() === 'blue', 'there is no yellow edition');
// quiz records belong to the save
play('red'); G.slots.set('red', 'wtp', '{"best":3}'); G.slots.set('blue', 'wtp', '{"best":9}'); ok(G.slots.get(E.current(), 'wtp') === '{"best":3}', 'quiz records per edition');
ok(![...Array(3)].some((_, i) => { const id = ['x', 'blue_x', 'blue'][i]; G.slots.set('red', 'parked', 'r', id); G.slots.set('blue', 'parked', 'b', 'x'); return G.slots.get('red', 'parked', id) !== 'r'; }), 'no player name leads into the other slot');

// ---- saves, links and files from before there were editions
{
  const old = JSON.parse(ls.getItem(SAVES.red)); delete old.edition; ls.setItem(SAVES.red, JSON.stringify(old));
  E.select('blue'); ok(G.loadSave('red').edition === 'red', 'a save without an edition is RED, whatever is chosen');
  ok(G.saveTransfer.validSave(old) && !G.saveTransfer.validSave({ ...old, edition: 'yellow' }) && G.saveTransfer.validSave({ ...old, edition: 'blue' }), 'only known editions are imported');
  const was = ls.getItem(SAVES.blue); script(G.saveTransfer.confirmImport({ v: 1, save: { ...old, name: 'ALT' } })); ok(G.loadSave('red').name === 'ALT' && ls.getItem(SAVES.blue) === was && E.selected() === 'red', 'an old link goes to RED and chooses it');
  script(G.saveTransfer.confirmImport({ v: 1, save: { ...old, name: 'NEU', edition: 'blue' } })); ok(G.loadSave('blue').name === 'NEU' && G.loadSave('red').name === 'ALT' && E.selected() === 'blue', 'a BLUE one goes to BLUE');
  const link = JSON.parse(G.unb64u(G.saveTransferLink().split('importsave=')[1])); ok(link.save.edition === 'blue' && link.save.name === 'NEU', 'links carry the edition');
}
// the old man's trick copies the name list out of the ROM, which starts with the other names in BLUE
play('blue'); ok(E.info().names.join() === 'BLUE,GARY,JOHN' && E.info().rivals.join() === 'RED,ASH,JACK', 'BLUE name lists');
// NEW GAME: OAK's speech with the first name on both lists
for (const ed of E.IDS) {
  const choose = G.choose, start = G.startGame, look = G.customizeLook; G.choose = function* () { return 1; }; G.startGame = () => {}; G.customizeLook = function* () { return {}; };
  E.select(ed); G.state = null; script(G.newGameIntro()); Object.assign(G, { choose, startGame: start, customizeLook: look });
  same([G.state.edition, G.state.name, G.state.rival], ed === 'red' ? ['red', 'RED', 'BLUE'] : ['blue', 'BLUE', 'RED'], ed + ': NEW GAME');
}

// ---- trades between the editions
{
  const m = play('red') && new G.Mon('EKANS', 12); m.nick = 'ZISCH'; const sent = JSON.parse(JSON.stringify(G.socialInternals.monOut(m)));
  play('blue'); const got = G.socialParse('https://x/?trade=' + G.b64u(JSON.stringify({ v: 1, k: 'offer', id: 'abc', n: 'ROT', tid: 7, mon: sent })));
  ok(got && got.offer.mon.species === 'EKANS' && got.offer.mon.nick === 'ZISCH', 'a RED POKéMON arrives in BLUE');
  // the answer to a RED offer is opened while BLUE is running: it must wait in the inbox
  play('red'); G.state.name = 'ROSA'; G.state.social = { outgoing: [{ id: 'offer1', mon: m.toJSON(), at: 1 }] }; G.saveGame();
  const reply = id => ({ type: 'reply', reply: { id, from: 'TOM', tid: 1, mon: new G.Mon('VULPIX', 12).toJSON() } });
  const enter = ed => { E.select(ed); const st = G.loadSave(ed) || G.newState(); st.party = [new G.Mon('PIKACHU', 9)]; st.map = 'SocialZone'; G.state = st; const zone = Object.keys(G.MAPDATA.maps).find(k => /social/i.test(k)); G.startGame(Object.assign(st, { map: zone, x: 11, y: 12 })); G.scripts.onEnter(G.ow.map); runFrames(G, 5); return st.social; };
  ls.setItem('claudered_social_inbox', JSON.stringify([reply('offer1'), reply('unknown')]));
  const b = enter('blue'), left = JSON.parse(ls.getItem('claudered_social_inbox'));
  ok(left.length === 1 && left[0].reply.id === 'offer1' && !(b.replies || []).some(r => r.id === 'offer1'), 'the answer waits for the RED game');
  const r = enter('red'); ok((r.replies || []).some(x => x.id === 'offer1') && ls.getItem('claudered_social_inbox') === '[]', 'and is there when RED comes in');
}
console.log(`${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
