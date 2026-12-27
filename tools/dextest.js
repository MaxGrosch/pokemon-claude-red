// Checks the POKéDEX and where POKéMON live (src/game/habitat.js, pokedex.js): every species in both editions, against the
// game's own encounters, the marks on the map, what stays hidden, and the screens by button and by touch.
// Plan: docs/plans/alltag-und-pokedex.md        usage: node tools/dextest.js [folder for screenshots]
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./headless.js');
const G = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }).G; G.boot();
const D = G.DATA, E = G.engine, HB = G.habitat, X = G.dexScreens, SHOTS = process.argv[2], ALL = D.dexOrder.slice(1), EDS = G.edition.IDS;
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const none = (list, what) => ok(!list.length, `${what}: ${list.length} · ${list.slice(0, 8).join(' | ')}`);
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };
const MAPS = Object.keys(G.MAPDATA.maps), show = m => G.mapDisplayName(G.maps.getMap(m));
function fresh(map, x, y, ed) {
  E.scenes.length = 1; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.noEncounters = true;
  const S = G.state = G.newState(); S.edition = ed || 'red'; S.flags.EVENT_GOT_STARTER = true; S.party = [new G.Mon('PIKACHU', 50)];
  G.ow.locks = 0; G.ow.load(map || 'PalletTown', x || 5, y || 6, 'down'); H.runFrames(G, 5);
  return S;
}

// ---------------- every species, both editions ----------------
for (const ed of EDS) {
  const lost = ALL.filter(sp => { const h = HB.of(sp, ed); return !h.spots.length && !h.ways.length; });
  eq(lost, [], ed + ': every one has a place or another way');
  const raw = {}; // species → areas, straight from the tables
  const note = (sp, map) => (raw[sp] = raw[sp] || new Set()).add(show(map));
  for (const m of MAPS) {
    const c = G.MAPDATA.maps[m].cnst, t = G.EDITIONS[ed].wild[c] || D.wild[c];
    if (t) for (const k of ['grass', 'water']) if (t[k] && t[k].rate) t[k].mons.forEach(e => note(e[1], m));
    if (m !== 'CeruleanCave2F') (D.superRod[c] || []).forEach(e => note(e[1], m));
    for (const o of G.maps.getMap(m).objs) if (o.mon) note(o.mon.species, m);
  }
  note('SNORLAX', 'Route12'); note('SNORLAX', 'Route16');
  none(ALL.filter(sp => [...new Set(HB.of(sp, ed).spots.map(s => s.area.name))].sort().join() !== [...(raw[sp] || [])].sort().join()), ed + ': areas differ from the tables');
  const off = []; for (const m of MAPS) { const sum = {}; for (const e of HB.onMap(m, ed)) sum[e.how] = (sum[e.how] || 0) + e.pct; for (const k in sum) if (Math.abs(sum[k] - 100) > 1e-6) off.push(m + ' ' + k); } none(off, ed + ': shares that do not add up to 100%');
  eq(HB.areas(ed).length, 45, ed + ': 45 areas');
  none(HB.areas(ed).filter(a => a.species.some(sp => !a.list.some(e => e.sp === sp && e.how !== 'static')) || new Set(a.species).size !== a.species.length || !a.species.length).map(a => a.name), ed + ': odd species lists');
  for (const a of HB.areas(ed)) for (const e of a.list) if (!(e.min <= e.max && e.min >= 1 && e.max <= 100 && e.lo <= e.hi && e.hi <= 100)) ok(false, a.name + ' ' + e.sp);
}
ok(!HB.areas('red').some(a => a.maps.includes('CeruleanCave2F') && HB.onMap('CeruleanCave2F', 'red').some(e => e.how === 'super')), 'no fishing where there is no water');
{ // what the game really rolls
  const start = G.startWildBattle, spawn = G.spawnScript;
  for (const [map, ed] of [['Route22', 'red'], ['MtMoonB1F', 'red'], ['Route24', 'red'], ['Route24', 'blue'], ['ViridianForest', 'blue']]) {
    fresh(map, 5, 5, ed); G.noEncounters = false; const m = G.maps.getMap(map), hits = {}; let n = 0, spot = null;
    for (let y = 0; y < m.h && !spot; y++) for (let x = 0; x < m.w && !spot; x++) if (m.ts.grass >= 0 ? m.isGrass(x, y) && m.quad(x, y)[3] === m.ts.grass && m.quad(x, y)[2] !== 0x14 : m.passable(x, y)) spot = [x, y];
    G.startWildBattle = function* (sp, lv) { n++; const h = hits[sp] = hits[sp] || { n: 0, lv: new Set() }; h.n++; h.lv.add(lv); }; G.spawnScript = g => { for (const _ of g); };
    for (let i = 0; i < 400000 && n < 6000; i++) G.encounters.check(m, ...spot, false);
    G.startWildBattle = start; G.spawnScript = spawn; G.noEncounters = true;
    const want = HB.onMap(map, ed).filter(e => e.how !== 'super' && e.how !== 'water'); eq(Object.keys(hits).sort(), want.map(e => e.sp).sort(), `${map} ${ed}: the same POKéMON`);
    for (const e of want) { const h = hits[e.sp] || { n: 0, lv: new Set([0]) }; ok(Math.abs(100 * h.n / n - e.pct) < 3 && Math.min(...h.lv) === e.min && Math.max(...h.lv) === e.max, `${map} ${ed} ${e.sp}: ${(100 * h.n / n).toFixed(1)}% Lv${[...h.lv]} against ${e.pct.toFixed(1)}% Lv${e.min}-${e.max}`); }
  }
}
{ // the hand-written part against the scripts
  const src = fs.readdirSync(path.join(__dirname, '../src/scripts')).map(f => fs.readFileSync(path.join(__dirname, '../src/scripts', f), 'utf8')).join('\n');
  const used = [...new Set([...src.matchAll(/\b(?:trade|inGameTrade)\((\d+)/g)].map(m => +m[1]))].sort(); eq(Object.keys(HB.TRADES_AT).map(Number), used, 'every trade partner in the scripts');
  const gifts = [...new Set([...src.matchAll(/giftMon\('(\w+)'/g)].map(m => m[1]))]; none(gifts.filter(sp => !HB.SPECIAL[sp] && sp !== 'MAGIKARP'), 'gifts not listed');
  none(Object.values(HB.SPECIAL).flat().map(w => w.at).concat(Object.values(HB.TRADES_AT)).filter(m => !G.townMap.at(m)), 'places that are not on the map');
}
// ---------------- editions ----------------
{
  const kinds = (sp, ed) => HB.of(sp, ed).ways.map(w => w.kind + (w.ed ? ':' + w.ed : '') + (w.from ? ':' + w.from : ''));
  eq([kinds('SANDSHREW', 'red'), HB.of('SANDSHREW', 'red').spots.length, HB.of('SANDSHREW', 'blue').spots.length > 0], [['edition:blue'], 0, true], 'SANDSHREW'); eq(kinds('EKANS', 'blue'), ['edition:red'], 'EKANS');
  const only = ed => ALL.filter(sp => kinds(sp, ed).some(k => k.startsWith('edition'))); ok(!only('red').some(sp => only('blue').includes(sp)), 'nothing is missing from both');
  eq([kinds('ARBOK', 'blue'), kinds('EEVEE', 'red'), kinds('OMASTAR', 'red'), kinds('ALAKAZAM', 'red')], [['evolve:EKANS', 'edition:red'], ['gift'], ['evolve:OMANYTE'], ['evolve:KADABRA']], 'other ways');
  fresh(null, null, null, 'blue'); eq(HB.of('SANDSHREW').spots.length, HB.of('SANDSHREW', 'blue').spots.length, 'the running edition is the default');
}
// ---------------- marks ----------------
{
  const { W, H: MH } = G.townMap.get(), at = n => HB.areas('red').find(a => a.name === show(n)).doors.map(d => d.map).sort();
  none(EDS.flatMap(ed => HB.areas(ed)).filter(a => !a.doors.length || a.doors.some(d => { const p = G.townMap.at(d.map, d.x, d.y); return !p || p.x < 0 || p.y < 0 || p.x >= W || p.y >= MH; })).map(a => a.name), 'areas without a mark on the map');
  eq([at('DiglettsCave'), at('ViridianForest'), at('RockTunnelB1F'), at('SafariZoneNorth'), at('Route1')], [['Route11', 'Route2'], ['Route2', 'Route2'], ['Route10', 'Route10'], ['FuchsiaCity'], ['Route1']], 'caves are where their entrances are');
}
// ---------------- words: they fit, and the small font has every sign ----------------
for (const lang of ['de', 'en']) {
  const L = lang === 'de' ? G : H.loadGame({ lang }).G; if (L !== G) { L.boot(); } const F = L.font, wide = new Set(), odd = new Set(), keep = L.state;
  for (const ed of EDS) {
    L.state = L.newState(); L.state.edition = ed; for (const sp of ALL) L.state.dex.seen[sp] = true;
    for (const sp of ALL) for (const r of L.dexScreens.habitatRows(sp)) { if (F.measureSmall(r.sub) > 118) wide.add(r.sub); if (F.measure(r.title) > 118) wide.add(r.title); for (const c of r.sub) if (c !== ' ' && !F.hasSmall(c)) odd.add(c + ' in ' + r.sub); }
    for (const a of L.habitat.areas(ed)) if (F.measure(a.name) > 120) wide.add(a.name);
  }
  for (const sp of ALL) if (100 + F.measure(L.T('No.{0}  {1}', '000', L.speciesName(sp))) > 300) wide.add(sp);
  none([...wide], lang + ': too wide'); none([...odd], lang + ': not in the small font'); L.state = keep;
}

// ---------------- screens ----------------
const top = () => E.top(), name = () => top().constructor.name, press = b => H.tap(G, b, 5), shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
let cries = []; G.cry = sp => { cries.push(sp); };
const drawn = () => { const out = [], keep = [G.font.draw, G.font.drawSmall]; G.font.draw = (s, t) => { out.push(String(t)); }; G.font.drawSmall = (s, t) => { out.push(String(t)); }; const ui = G.ui.text; G.ui.text = (s, t) => { out.push(String(t)); }; try { top().draw(new G.gfx.Surface(320, 180)); } finally { [G.font.draw, G.font.drawSmall] = keep; G.ui.text = ui; } return out; };
const names = new Map(ALL.map(sp => [G.speciesName(sp), sp])), named = () => [...new Set(drawn().flatMap(t => t.split(' ')).filter(w => names.has(w)))].map(w => names.get(w));
const see = (S, list, own) => { for (const sp of list) { S.dex.seen[sp] = true; if (own) S.dex.caught[sp] = true; } };
{
  const S = fresh('ViridianForest', 17, 40); see(S, ['PIDGEY', 'PIKACHU'], true); see(S, ['CATERPIE', 'RAICHU', 'JYNX']); const before = JSON.stringify(S.dex);
  G.spawnScript(G.pokedex(), 'dex'); H.runFrames(G, 3); eq(name(), 'ByNumber', 'by number first'); press('a'); eq(name(), 'ByNumber', 'an unseen one does not open'); eq(named(), [], 'BULBASAUR stays hidden');
  for (let i = 0; i < 24; i++) press('down'); eq(top().sel, 24, 'on number 25'); shot('dex-number'); press('a'); H.runFrames(G, 12);
  eq([name(), top().sp, top().tab], ['Entry', 'PIKACHU', 'entry'], 'PIKACHU opens'); eq(cries, ['PIKACHU'], 'with its cry'); press('a'); eq([cries.length, name()], [2, 'Entry'], 'A: once more'); shot('dex-entry');
  press('down'); eq(top().sp, 'RAICHU', 'down: the next one seen'); press('up'); press('up'); eq(top().sp, 'PIDGEY', 'up: the one before'); eq(cries.length, 2, 'flicking through stays quiet'); H.runFrames(G, 12); eq(cries.slice(2), ['PIDGEY'], 'until it rests'); press('up'); press('up'); press('up'); eq(top().sp, 'CATERPIE', 'stops at the first');
  press('down'); press('down'); press('right'); eq([top().tab, top().sp], ['habitat', 'PIKACHU'], 'right: where it lives'); ok([show('ViridianForest'), show('PowerPlant')].every(a => drawn().includes(a)), 'the forest and the POWER PLANT'); shot('dex-habitat');
  press('down'); eq([top().sel, top().sp], [1, 'PIKACHU'], 'down goes through the places here'); press('left'); eq(top().tab, 'entry', 'left: back'); press('right'); press('b'); H.runFrames(G, 3); eq([name(), top().sel], ['ByNumber', 24], 'back in the list, on the same one');
  press('a'); H.runFrames(G, 3); eq(top().tab, 'habitat', 'the page is remembered'); press('b'); H.runFrames(G, 3);
  press('select'); H.runFrames(G, 3); eq([name(), top().area.name], ['ByArea', show('ViridianForest')], 'SELECT: by area, starting where the player is'); shot('dex-area');
  const row = drawn(), n = top().area.species.length; ok(row.includes(G.T('CAUGHT {0}/{1}', 1, n)), 'PIKACHU of ' + n + ' caught'); eq(named().sort(), ['CATERPIE', 'PIKACHU'], 'only seen ones are named'); see(S, ['CATERPIE'], true); ok(drawn().includes('2/' + n), 'counts at once'); delete S.dex.caught.CATERPIE;
  press('a'); eq(top().inner, true, 'A: into the area'); const l = top().area.species, unseen = l.findIndex(sp => !S.dex.seen[sp]); while (top().mon < unseen) press('down'); while (top().mon > unseen) press('up'); press('a'); eq(name(), 'ByArea', 'an unseen one does not open here either');
  while (top().mon < l.indexOf('PIKACHU')) press('down'); while (top().mon > l.indexOf('PIKACHU')) press('up'); press('a'); H.runFrames(G, 3); eq([name(), top().sp, top().list.slice().sort()], ['Entry', 'PIKACHU', ['CATERPIE', 'PIKACHU']], 'opens with the seen ones of the area'); press('b'); H.runFrames(G, 3);
  eq([name(), top().inner], ['ByArea', true], 'and back'); press('b'); eq(top().inner, false, 'B: to the areas'); press('up'); ok(top().area.name !== show('ViridianForest'), 'another area'); press('b'); H.runFrames(G, 5); ok(top() === G.ow, 'closed'); eq(JSON.stringify(S.dex), before, 'looking changes nothing');
}
{ // nothing seen but one: no other name on any page
  const S = fresh(); see(S, ['VENUSAUR', 'JYNX', 'MEW']); const leak = [];
  for (const sp of ['VENUSAUR', 'JYNX', 'MEW']) for (const tab of ['entry', 'habitat']) { E.scenes.length = 1; E.push(new X.Entry(sp, tab, [sp])); H.runFrames(G, 2); leak.push(...named().filter(x => x !== sp)); }
  E.scenes.length = 1; const list = new X.ByArea(); E.push(list); for (let i = 0; i < HB.areas().length; i++) { list.sel = i; H.runFrames(G, 1); leak.push(...named().filter(x => !S.dex.seen[x])); } none(leak, 'names given away');
}
{ // MEW: from an egg. Whose, is only told to those who have seen it
  const S = fresh(), page = () => { E.scenes.length = 1; E.push(new X.Entry('MEW', 'habitat', ['MEW'])); H.runFrames(G, 2); return drawn(); }; see(S, ['MEW']);
  let t = page(); ok(t.includes(show('CeruleanCity')) && t.some(x => /^EI VON/.test(x)) && !t.join().includes('MEWTU'), 'an egg, but not whose: ' + t); see(S, ['MEWTWO']); t = page(); ok(t.includes('EI VON MEWTU'), 'now it is told'); shot('dex-mew');
}
{ // by touch: rows, tabs and the button
  const S = fresh(); see(S, ALL, true); const tap = (x, y) => { G.input.injected.pointer = { x, y, click: true }; H.runFrames(G, 1); G.input.injected.pointer = { x, y }; H.runFrames(G, 4); G.input.injected.pointer = null; };
  G.spawnScript(G.pokedex(), 'dex'); H.runFrames(G, 3); tap(80, 58); eq([name(), top().sp], ['Entry', 'VENUSAUR'], 'a tapped row opens'); H.runFrames(G, 12); cries = []; tap(280, 14); eq([top().tab, cries.length], ['habitat', 0], 'a tapped tab turns the page'); const s = top().sel; tap(240, 60 + 24); ok(name() === 'Entry' && top().sel >= s, 'places can be tapped'); tap(210, 14); eq(top().tab, 'entry', 'and back');
  press('b'); H.runFrames(G, 3); tap(250, 160); eq(name(), 'ByArea', 'the button: by area'); tap(80, 14 + 15); ok(top().inner, 'a tapped area'); tap(250, 30); H.runFrames(G, 2); eq(name(), 'Entry', 'a tapped POKéMON'); press('b'); H.runFrames(G, 3); tap(250, 160); eq(name(), 'ByNumber', 'the button: by number'); press('b'); H.runFrames(G, 3); ok(top() === G.ow, 'closed');
}
{ // the single page after a catch and in the story closes with A or B and has no tabs
  for (const b of ['a', 'b']) { fresh(); see(G.state, ['ABRA']); G.spawnScript(G.dexPage('ABRA'), 'page'); H.runFrames(G, 12); ok(!drawn().includes(G.T('AREA')), 'no tabs'); press(b); H.runFrames(G, 3); ok(top() === G.ow, b + ' closes it'); }
}

console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
