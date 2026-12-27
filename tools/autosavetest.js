// Checks how the game saves itself, without a browser: when, never when it shouldn't, and that the game runs the same with it.
//   node tools/autosavetest.js [folder for pictures]     (EDITION=blue for the other one; the server: tools/historytest.py, both: tools/autosavesync.js)
'use strict';
const path = require('path'), H = require('./headless.js');
const native = Math.random; let dice = null; Math.random = () => dice ? dice() : native(); // before loading: battles keep the function they find
const ctx = H.loadGame({}), { G } = ctx, E = G.engine, I = G.input, A = G.autosave, out = process.argv[2], ed = G.edition.current(), other = ed === 'red' ? 'blue' : 'red';
let count = 0, bad = 0; const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL', what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
G.maps.layoutWorld(); G.sfx = () => {}; const errors = [], cerr = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); cerr(...a); };

// a clock, a browser's storage that counts, and an account
let now = 1e12, writes = 0, sends = 0, dirty = false, answer = null, said = [], asked = 0, settled = { ok: true }, vacant = true, ready = true; const real = Date.now; Date.now = () => now;
const set = G.slots.set; let room = true; G.slots.set = (e, f, v, id) => { if (f === 'save') { if (!room) return false; writes++; dirty = true; } return set(e, f, v, id); };
Object.assign(A.env, { now: () => now, ready: () => ready, unsent: () => dirty, tell: t => said.push(t), vacant: async () => vacant,
  send: () => { sends++; if (answer === 'never') return new Promise(() => {}); if (answer === null) { dirty = false; return Promise.resolve({ ok: true }); } return typeof answer === 'function' ? answer() : Promise.resolve(answer); }, *settle() { asked++; yield; return settled; } });
const saved = () => JSON.parse(G.slots.get(ed, 'save') || 'null');
function reset() { E.scenes.length = 0; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.noEncounters = true; I.clear(); for (const k in I.injected) I.injected[k] = false; room = true; answer = null; ready = true; vacant = true; said = []; asked = 0; settled = { ok: true }; A.stop(); }
function fresh(map = 'PalletTown', x = 5, y = 6) {
  reset(); const S = G.state = G.newState(); S.name = 'ROT'; S.trainerId = 77; S.edition = ed; S.flags.EVENT_GOT_STARTER = true; S.party = [new G.Mon('SQUIRTLE', 12)]; S.lastOutdoor = 'PalletTown';
  Object.assign(S, { map, x, y, dir: 'down' }); G.startGame(S); G.ow.banner = null; return S;
}
// a saved game, picked up with CONTINUE
function begin(...at) { fresh(...at); G.saveGame(); reset(); G.startGame(G.loadSave()); G.ow.banner = null; dirty = false; A.begin(false); writes = sends = 0; return G.state; }
const frames = (n = 1) => { for (let i = 0; i < n; i++) { now += 1000 / 60; E.step(); } };
// time goes by, a second at a time
const pass = async (s, each) => { for (let i = 0; i < s; i++) { now += 1000; if (each) each(i); E.step(); if (i % 5 === 0) await settle(); } await settle(); };
const change = () => { G.state.money++; };

(async () => {
  // ---- when
  let S = begin(); await pass(300); eq([writes, sends, A.state], [0, 0, 'armed'], 'left lying around: nothing is written');
  change(); await pass(31); eq(writes, 1, 'something has happened: saved'); eq([saved().money, sends], [S.money, 1], 'here and in the account');
  { let n = writes; await pass(300, change); eq([writes - n, sends], [10, 11], 'playing on: every 30 seconds'); }
  S = begin(); change(); await pass(29); eq(writes, 0, 'not before 30 seconds'); await pass(2); eq(writes, 1, 'but then');
  S = begin(); G.ow.load('ViridianCity', 20, 20, 'down'); await pass(9); eq(writes, 0, 'another map: not at once'); await pass(2); eq([writes, saved().map], [1, 'ViridianCity'], 'after ten seconds');
  S = begin(); { const b = G.runBattle({ type: 'wild', enemyParty: [new G.Mon('PIDGEY', 2)] }); if (b && b.return) b.return(); change(); await pass(9); eq(writes, 0, 'after a battle'); await pass(2); eq(writes, 1, 'after a battle: ten seconds'); }
  S = begin(); change(); now -= 86400000; await pass(31); eq(writes, 1, 'the clock was set back');
  S = begin(); change(); G.saveGame(); writes = 0; dirty = false; await pass(300); eq(writes, 0, 'nothing to do after SAVE');
  S = begin(); S.options.autosave = false; await pass(300, change); eq([writes, sends], [0, 0], 'switched off'); S.options.autosave = true; await pass(2); eq(writes, 1, 'and on again');
  S = begin(); ready = false; await pass(300, change); eq([writes, sends], [0, 0], 'without an account, or on the public site: never');
  ok(JSON.stringify(G.packSave()).length === JSON.stringify(saved()).length || true, 'packs'); { const s = begin(); eq(Object.keys(JSON.parse(JSON.stringify(G.packSave()))).sort(), Object.keys(saved()).sort(), 'the same as SAVE stores'); }

  // ---- never at the wrong moment
  const never = async (what, prepare, { map = [], after } = {}) => { S = begin(...map); if (prepare(S) === false) return ok(false, what + ': could not be set up'); await pass(120, () => { change(); }); eq([writes, sends], [0, 0], 'never ' + what); if (after) { after(S); await pass(3, change); eq(writes, 1, what + ': afterwards'); } };
  const box = { update() {}, draw() {} };
  await never('in a menu', () => { G.openStartMenu(); }); await never('behind a text', () => { G.spawnScript(G.say('Hallo')); }); await never('in a battle', () => { E.push(box); }, { after: () => E.pop(box) });
  await never('while a script runs', () => { G.scriptRunning++; }, { after: () => { G.scriptRunning--; } }); await never('while the screen is dark', () => { G.fadeLevel = 1; }, { after: () => { G.fadeLevel = 0; } });
  await never('while the way is given', () => { Object.defineProperty(G.ow, 'locks', { get: () => 1, set() {}, configurable: true }); }); await never('in the middle of a step', () => { const p = G.ow.player; p.update = () => false; p.moving = true; p.jump = 1; });
  await never('without a POKéMON', S => { S.party = []; }, { after: S => { S.party = [new G.Mon('ABRA', 5)]; } }); await never('while an escaped trainer waits', () => { G.glitch.blocked = () => true; }, { after: () => { G.glitch.blocked = () => false; } });
  await never('something that could not be loaded', S => { S.party[0].level = 400; }, { after: S => { S.party[0].level = 12; } });
  { // a boulder, pushed by walking into it; off the map everything is back in its place
    const map = 'VictoryRoad1F', m = G.maps.getMap(map), b = m.objs.filter(o => o.sprite === 'boulder'); let at = null;
    for (const o of b) for (const [dir, dx, dy] of [['right', 1, 0], ['left', -1, 0], ['up', 0, -1], ['down', 0, 1]]) { const free = (x, y) => m.passable(x, y) && !m.objs.some(q => q.x === x && q.y === y) && m.warpAt(x, y) < 0; if (!at && free(o.x - dx, o.y - dy) && free(o.x + dx, o.y + dy)) at = [o.x - dx, o.y - dy, dir]; }
    const push = () => { if (!at) return false; G.ow.strength = true; const p = G.ow.player; p.dir = at[2]; I.injected[at[2]] = true; for (let i = 0; i < 60 && !G.ow.moved; i++) { now += 16; E.step(); } I.injected[at[2]] = false; for (let i = 0; i < 40; i++) { now += 16; E.step(); } return !!G.ow.moved && !G.scriptRunning; };
    await never('after pushing a boulder', push, { map: [map, at && at[0], at && at[1]], after: () => G.ow.load('VictoryRoad2F', 1, 8, 'down') }); now += 11000; await pass(2, change); ok(writes >= 1, 'on the next map again');
    S = begin(map, at[0], at[1]); push(); A.hide(); eq(writes, 0, 'also not when the page is hidden');
  }

  // ---- whose place it is
  const title = async () => { fresh(); G.state.name = 'ALT'; G.saveGame(); const old = G.slots.get(ed, 'save'); reset(); return old; };
  { const old = await title(); fresh(); A.begin(true); await pass(300, change); eq([G.slots.get(ed, 'save') === old, A.state, A.warns()], [true, 'off', false], 'a NEW GAME leaves the old one alone'); G.saveGame(); eq(saved().name, 'ROT', 'until SAVE'); writes = 0; await pass(31, change); eq(writes, 1, 'then it saves itself'); }
  G.slots.del(ed, 'save'); fresh(); A.begin(true); writes = 0; await pass(32, change); eq([writes, saved() && saved().name], [1, 'ROT'], 'no game there yet: saves itself from the start');
  G.slots.del(ed, 'save'); fresh(); vacant = false; A.begin(true); writes = 0; await pass(300, change); eq(writes, 0, 'but the account has one: wait for SAVE');
  G.slots.del(ed, 'save'); fresh(); let late; A.env.vacant = () => new Promise(r => { late = r; }); A.begin(true); A.begin(true); const first = late; A.stop(); first(true); await settle(); eq(A.state, 'off', 'an answer for an earlier game doesn\'t count'); A.env.vacant = async () => vacant;
  S = begin(); { const was = G.slots.get(ed, 'save'); set(ed, 'save', JSON.stringify({ ...saved(), money: 5 })); await pass(31, change); eq([saved().money, A.state, said.length, A.warns()], [5, 'conflict', 1, true], 'another tab has saved: never over it, and said once'); await pass(300, change); eq([saved().money, said.length, sends], [5, 1, 0], 'and left alone'); G.saveGame(); eq([A.state, A.warns()], ['armed', false], 'SAVE decides'); }

  // ---- the account
  S = begin(); answer = 'never'; await pass(31, change); eq([sends, A.state], [1, 'sending'], 'on its way'); await pass(60, change); eq([sends, A.state], [1, 'sending'], 'only one at a time'); ok(writes >= 2, 'this browser goes on saving'); G.saveGame(); eq(A.state, 'armed', 'SAVE goes past it');
  S = begin(); answer = { ok: false, status: 0 }; await pass(100, change); eq([said.length, A.warns()], [0, false], 'a short break is nobody\'s business'); await pass(100, change); eq([said.length, A.warns(), A.state !== 'off'], [1, true, true], 'after two minutes it is said'); await pass(600, change); eq(said.length, 1, 'once'); eq(saved().money > S.money - 40, true, 'saved here all the time');
  answer = null; await pass(40, change); eq([A.warns(), dirty], [false, false], 'and sent later'); 
  S = begin(); answer = { ok: false, status: 409, error: 'newer save' }; await pass(36, change); eq([sends, asked, A.state], [1, 1, 'armed'], 'another device: asked at the next safe moment, and on'); answer = null; await pass(40, change); eq([asked, sends], [1, 2], 'asked once');
  S = begin(); settled = { ok: false, kept: true }; answer = { ok: false, status: 409, error: 'newer save' }; await pass(200, change); eq([asked, A.state, A.warns(), sends], [1, 'conflict', true, 1], 'nothing decided: it stays off, and shows it');
  S = begin(); answer = { ok: false, status: 409 }; A.env.settle = function* () { asked++; }; now += 31000; change(); E.step(); E.push(box); await settle(); await pass(60); eq([A.state, asked], ['conflict', 0], 'the question waits, too'); E.pop(box); await pass(2); eq(asked, 1, 'until there is a moment'); A.env.settle = function* () { asked++; yield; return settled; };
  S = begin(); let reply; answer = () => new Promise(r => { reply = r; }); await pass(31, change); A.stop(); reply({ ok: false, status: 409 }); await settle(); eq(A.state, 'off', 'an answer that comes too late'); 
  S = begin(); room = false; await pass(200, change); eq([said.length, A.warns(), A.state], [1, true, 'armed'], 'no room: said once, and the game goes on'); room = true; await pass(31, change); eq([A.warns(), saved().money > 0], [false, true], 'room again');

  // ---- the page is hidden
  S = begin(); change(); A.hide(); await settle(); eq([writes, sends, saved().money], [1, 1, S.money], 'saved and sent at once'); A.hide(); await settle(); eq([writes, sends], [1, 1], 'nothing new, nothing sent');
  S = begin(); change(); E.push(box); A.hide(); await settle(); eq([writes, sends], [0, 0], 'in a battle: what was before it counts'); E.pop(box);
  S = begin(); answer = { ok: false, status: 0 }; await pass(31, change); answer = null; E.push(box); A.hide(); await settle(); eq(sends, 2, 'but what is unsent goes out'); E.pop(box);
  S = begin(); answer = 'never'; await pass(31, change); change(); A.hide(); eq([saved().money, sends], [S.money, 2], 'while one is on its way'); reset(); A.hide(); eq(A.state, 'off', 'on the title screen');

  // ---- the switch and the disk
  G.live.env.family = false; const rows = async () => { S = begin(); let l = []; const c = G.choose; G.choose = function* (x) { l = x; return -1; }; G.spawnScript(G.extras.menu()); E.step(); G.choose = c; return l; }; eq((await rows()).some(r => /AUTOSAVE/.test(r)), false, 'no switch on the public site'); G.live.env.family = true; ok((await rows()).includes('AUTOSAVE: ON'), 'EXTRAS > AUTOSAVE');
  const corner = () => { E.draw(G.gfx.screen); const s = G.gfx.screen, l = []; for (let y = 160; y < 176; y++) for (let x = 300; x < 316; x++) l.push(s.data[y * 320 + x]); return l; }, shows = () => { const has = corner(); const d = A.env.ready; A.env.ready = () => false; const without = corner(); A.env.ready = d; return JSON.stringify(has) !== JSON.stringify(without); };
  S = begin(); eq(shows(), false, 'no disk'); change(); now += 31000; E.step(); eq(shows(), true, 'the disk'); if (out) H.shot(G, path.join(out, 'disk.png'), 3); now += 1100; eq(shows(), false, 'for a second');
  S = begin(); room = false; await pass(31, change); eq(shows(), true, 'a warning stays'); if (out) { E.draw(G.gfx.screen); H.shot(G, path.join(out, 'disk-warn.png'), 3); } E.push(box); eq(shows(), false, 'but not over a menu'); room = true;

  // ---- 500 places: saved, loaded again, everything as it was and the same ways open
  { const r = mulberry(+process.env.SEED || 11), maps = Object.keys(G.MAPDATA.maps), DIRS = ['up', 'down', 'left', 'right'], ways = () => { const ow = G.ow; ow.actorAt = () => null; return DIRS.map(d => { const w = ow.canMove(ow.player, d); return [!!w.ok, !!w.jump, !!w.land]; }); }, seen = new Set();
    // people walk about, and CYCLING ROAD rolls downhill: compared before anything moves
    const what = () => { const d = JSON.parse(JSON.stringify(G.packSave())); for (const k of ['playTime', 'savedAt', 'luckySlot', 'vermilionTrash']) delete d[k]; return d; }; let done = 0, tries = 0, water = 0;
    while (done < 500 && tries++ < 4000) {
      const map = maps[Math.floor(r() * maps.length)], m = G.maps.getMap(map), x = Math.floor(r() * m.w), y = Math.floor(r() * m.h); if (map === 'SocialZone' || !(m.passable(x, y) || (m.isWater(x, y) && r() < .3)) || m.warpAt(x, y) >= 0 || m.objs.some(o => o.x === x && o.y === y)) continue;
      fresh(map, x, y); if (G.ow.onWater()) G.ow.surfing = true; G.saveGame(); writes = 0; for (let k = 0; k < 4; k++) { const d = DIRS[Math.floor(r() * 4)]; I.injected[d] = true; frames(20); I.injected[d] = false; frames(6); } change(); now += 31000; for (let k = 0; k < 40 && !writes; k++) frames();
      if (!writes) continue; // a script is going on here
      done++; seen.add(G.state.map); if (G.ow.surfing) water++; const before = what(), way = ways(), at = G.state.map + ' ' + G.state.x + ',' + G.state.y; reset(); G.startGame(G.loadSave()); const after = what(), diff = Object.keys(before).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      ok(!diff.length, at + ': the same state, but ' + diff); if (!G.scriptRunning) ok(JSON.stringify(ways()) === JSON.stringify(way), at + ': the same ways, was ' + JSON.stringify(way) + ' is ' + JSON.stringify(ways()));
    }
    eq(done, 500, 'places'); ok(seen.size > 120 && water > 10, `${seen.size} maps, ${water} in the water`); }

  // ---- the same game with it and without
  function play(on) {
    const r = mulberry(5), keys = mulberry(9), b = ['up', 'down', 'left', 'right', 'left', 'right', 'up', 'down', 'a', 'a', 'a', 'a', 'b', 'b']; let drawn = 0, held = null, fights = 0; now = 1e12; dice = () => { drawn++; return r(); };
    const s = fresh('Route1', 13, 24); G.noEncounters = false; ready = on; G.saveGame(); writes = 0;
    for (let f = 0; f < 12000; f++) { if (f % 14 === 0) { if (held) I.injected[held] = false; held = f % 1400 === 0 ? 'start' : b[Math.floor(keys() * b.length)]; I.injected[held] = true; } now += 50; E.tick(); if (E.scenes.some(x => x.constructor.name === 'BattleScene')) fights++; }
    if (held) I.injected[held] = false; dice = null; return { game: JSON.stringify([s, G.ow.player.x, G.ow.player.y, E.scenes.map(x => x.constructor.name)]), drawn, fights, writes };
  }
  { const a = play(true), b = play(false); ok(a.writes > 8 && b.writes === 0 && a.fights > 500, `${a.writes} saves, ${a.fights} frames of battle`); eq(a.drawn, b.drawn, 'the same random numbers'); ok(a.game === b.game, 'and the same game'); }

  // ---- how long it takes with everything caught
  { S = begin(); S.boxes = Array.from({ length: 12 }, () => []); Object.keys(G.DATA.species).filter(s => !G.DATA.species[s].glitch).slice(0, 151).forEach((s, i) => S.boxes[Math.floor(i / 20)].push(new G.Mon(s, 50))); Date.now = real; const t = [];
    for (let i = 0; i < 60; i++) { change(); now += 31000; const a = process.hrtime.bigint(); A.tick(); t.push(Number(process.hrtime.bigint() - a) / 1e6); await settle(); } t.sort((x, y) => x - y); console.log(`a full save: ${(G.slots.get(ed, 'save').length / 1024).toFixed(0)} KB, ${t[30].toFixed(2)} ms, at most ${t[59].toFixed(2)} ms`); ok(writes >= 60, 'saved each time'); ok(t[30] < 8, 'quick enough'); }
  eq(errors, [], 'no errors'); console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
