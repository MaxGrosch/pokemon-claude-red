// Checks the game's side of the family's live channel without a browser: connecting, reporting, the strip, the screen.
//   node tools/livetest.js [folder for pictures]     (EDITION=blue for the other one; the server: tools/livetest.py, both: tools/livesync.js)
'use strict';
const fs = require('fs'), path = require('path'), H = require('./headless.js'), kanto = require('./kanto.js');
const native = Math.random; let dice = null; Math.random = () => dice ? dice() : native(); // before loading: battles keep the function they find
const { G } = H.loadGame({}), E = G.engine, I = G.input, L = G.live, out = process.argv[2], ed = G.edition.current(), other = ed === 'red' ? 'blue' : 'red';
let count = 0, bad = 0; const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL', what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
const shot = n => { if (out) H.shot(G, path.join(out, n + '.png'), 3); };
G.maps.layoutWorld(); let beeps = 0; G.sfx = n => { if (n === 'blip') beeps++; };

// a clock, a server and an account to play with
let now = 1e12, socks = [], login = 'anna', tickets = 0, ticketOk = true; L.env.now = () => now; L.env.random = () => 0.5; L.env.family = true;
L.env.open = on => { const s = { on, out: [], closed: false, send(t) { this.out.push(JSON.parse(t)); }, close() { this.closed = true; }, say(...m) { on.message(JSON.stringify(m)); }, take(t) { const l = this.out.filter(m => m.t === t); this.out = this.out.filter(m => m.t !== t); return l; } }; socks.push(s); return s; };
G.cloud = { loggedIn: () => login !== null, email: () => login, async ticket() { tickets++; return ticketOk ? 'k' + tickets : null; } };
const sock = () => socks[socks.length - 1];
function begin(map = 'PalletTown', x = 5, y = 6) {
  E.scenes.length = 0; E.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0; G.noEncounters = true;
  const S = G.state = G.newState(); S.name = 'ROT'; S.trainerId = 77; S.edition = ed; S.flags.EVENT_GOT_STARTER = true; S.party = [new G.Mon('SQUIRTLE', 12)]; S.lastOutdoor = 'PalletTown'; S.visited = { PalletTown: true, CeruleanCity: true };
  G.startGame(S); G.ow.load(map, x, y, 'down'); G.ow.banner = null; return S;
}
const after = async (ms = 1000) => { for (let t = 0; t < ms; t += 1000) { now += 1000; L.tick(); await settle(); } };
async function online(o = {}) { await after(); sock().on.opened(); sock().say({ t: 'welcome', last: o.last || 0, me: 1 }, { t: 'who', l: o.who || [] }); }
const news = (id, kind, more) => Object.assign({ id, who: 2, name: 'Tom', edition: other, age: 0, kind }, more);
const person = (who, name, edition, map, more) => Object.assign({ who, name, edition, look: {}, map, out: map, x: null, y: null, away: false }, more);

(async () => {
  // ---- when there is a connection
  E.scenes.length = 0; await after(3000); eq(socks.length, 0, 'none on the title screen');
  let S = begin(); login = null; await after(3000); eq(socks.length, 0, 'none without a login'); login = 'anna'; L.env.family = false; await after(2000); eq(socks.length, 0, 'none on the public site'); L.env.family = true;
  await after(); eq([socks.length, L.net.state], [1, 'connecting'], 'one try'); await after(3000); eq(socks.length, 1, 'and only one'); sock().on.opened();
  eq(sock().out, [{ t: 'hello', v: 1, ticket: 'k1', since: 0, trainer: 77, look: S.look, at: { map: 'PalletTown', out: 'PalletTown', x: 5, y: 6, away: false } }], 'hello'); sock().say({ t: 'welcome', last: 0, me: 1 }); eq(L.net.state, 'online', 'online');
  sock().out = []; G.ow.player.x = 7; await after(); G.ow.player.x = 8; await after(); eq(sock().take('at').length <= 1, true, 'not at every step'); await after(3000); const at = sock().take('at'); eq([at.length, at[0].x], [1, 8], 'but where you are now'); await after(9000); eq(sock().out, [], 'standing still says nothing');
  { const keep = [G.ow.map, G.ow.player.x]; G.ow.map = G.maps.getMap('MtMoon1F'); S.lastOutdoor = 'Route3'; await after(3000); eq(sock().take('at').map(a => [a.map, a.out, a.x, a.y]), [['MtMoon1F', 'Route3', null, null]], 'indoors: the place outside'); G.ow.map = keep[0]; }
  for (const [what, change] of [['the title screen', () => { E.scenes.length = 0; }], ['a logout', () => { login = null; }], ['the other edition', () => { G.edition.current = () => other; }], ['a NEW GAME', () => { G.state.trainerId = 5; }], ['another player', () => { login = 'tom'; }]]) {
    const s = sock(), n = socks.length, was = G.edition.current; change(); await after(); eq([s.closed, s.out.pop()], [true, { t: 'bye' }], what + ' says goodbye');
    s.say({ t: 'who', l: [person(9, 'X', 'red', null)] }); s.on.closed(); eq([L.net.who.length, L.net.state !== 'waiting'], [0, true], what + ': the old connection is ignored');
    G.edition.current = was; login = 'anna'; S = begin(); await after(); await online(); ok(socks.length > n, what + ': and back');
  }
  // ---- trouble
  { const waits = []; for (let i = 0; i < 7; i++) { sock().on.closed(); eq(L.net.state, 'waiting', 'lost'); const n = socks.length, t = now; for (let k = 0; k < 30 && socks.length === n; k++) await after(); waits.push((now - t) / 1000); } eq(waits, [1, 2, 4, 8, 15, 15, 15], 'patience grows'); }
  sock().on.opened(); sock().say({ t: 'welcome', last: 0, me: 1 }); sock().on.closed(); { const n = socks.length; await after(); eq(socks.length, n + 1, 'and starts over after a success'); }
  await online(); { const s = sock(); await after(49000); eq(s.closed, false, 'quiet for a while'); s.on.message('[]'); await after(49000); eq(s.closed, false, 'a heartbeat keeps it'); await after(3000); eq(s.closed, true, 'silence is a dead connection'); }
  await after(20000); { const s = sock(); eq(L.net.state !== 'online', true, 'never answered'); await after(16000); ok(s.closed, 'given up'); }
  ticketOk = false; await after(40000); { const n = socks.length; await after(30000); eq(socks.length, n, 'no ticket, no connection'); } ticketOk = true; await after(16000); sock().on.opened(); for (const m of ['x', '5', 'null', '{}']) sock().on.message(m); sock().say({ t: 'welcome', last: 0, me: 1 }); eq(L.net.state, 'online', 'nonsense is ignored');
  sock().say({ t: 'error', why: 'version' }); { const n = socks.length; await after(60000); eq([L.net.state, socks.length], ['old', n], 'an old page stays quiet'); E.scenes.length = 0; await after(); begin(); await after(5000); eq(socks.length, n, 'also in the next game'); L.net.state = 'off'; }

  // ---- reporting
  const real = Date.now; Date.now = () => now; S = begin(); S.trainerId = 78; await online(); sock().out = [];
  eq(G.achieve('leader_BROCK', 'leader', { cls: 'BROCK', badge: 'BOULDERBADGE' }).id, 'leader_BROCK', 'the wrapped function'); now += 5000; G.dexCaught('PIDGEY'); G.dexCaught('PIDGEY'); G.achieve('rival_X', 'rival', { cls: 'RIVAL1' }); G.achieve('champion', 'champion', { cls: 'RIVAL3' }); G.achieve('hof_2', 'hof', { team: [] }); G.achieve('giovanni_SilphCo11F', 'giovanni', { cls: 'GIOVANNI' }); G.achieve('dex_10', 'dex', { n: 10 });
  S.achievements.push({ id: 'elite_LANCE', kind: 'elite', data: { cls: 'LANCE' }, date: now - 90000000 }, { id: 'mon_MEW', kind: 'got', data: { sp: 'MEW' }, date: now + 90000000 });
  await after(); const did = sock().take('did'); eq(did.length, 1, 'one message');
  eq(did[0].list.map(d => [d.i, d.kind, d.sp || d.cls || d.n, d.map || '', d.age]), [['leader_BROCK', 'leader', 'BROCK', '', 6], ['mon_PIDGEY', 'starter', 'PIDGEY', '', 1], ['hof_2', 'hof', 2, '', 1], ['giovanni_SilphCo11F', 'giovanni', 'GIOVANNI', 'SilphCo11F', 1], ['dex_10', 'dex', 10, '', 1], ['mon_MEW', 'got', 'MEW', '', 0]].map(r => r[0] === 'mon_PIDGEY' ? ['starter', 'starter', 'PIDGEY', '', 1] : r), 'what is reported, and how old');
  await after(30000); sock().on.message('[]'); eq(sock().take('did'), [], 'not again at once'); sock().say({ t: 'ack', l: ['leader_BROCK', 'starter', 'hof_2', 'giovanni_SilphCo11F', 'mon_MEW'] }); await after(35000); eq(sock().take('did').map(d => d.list.map(x => x.i)), [['dex_10']], 'what was not confirmed goes again');
  sock().on.closed(); await after(2000); await online(); await after(); eq(sock().take('did').map(d => d.list.map(x => x.i)), [['dex_10']], 'also on the next connection'); sock().say({ t: 'ack', l: ['dex_10'] });
  for (let i = 0; i < 70; i++) S.achievements.push({ id: 'mon_' + i, kind: 'caught', data: { sp: 'PIDGEY' }, date: now }); await after(3000); eq(sock().take('did').map(d => d.list.length), [30, 30, 10], 'in portions'); S.achievements.length = 0; Date.now = real;

  // ---- the strip
  const draw = (ms, step = 100) => { for (let t = 0; t < ms; t += step) { now += step; E.draw(G.gfx.screen); } }, text = () => L.strip.showing && L.strip.showing.text;
  const calm = () => { for (let i = 0; i < 5000 && G.shareToast(); i++) { E.step(); } G.ow.banner = null; }; calm(); let id = 100; const say = (...l) => sock().say({ t: 'news', l }); L.strip.reset(); beeps = 0;
  say(news(++id, 'leader', { cls: 'LT_SURGE' })); draw(2000); eq([text(), beeps], ['Tom hat MAJOR BOB besiegt!', 1], 'a leader'); shot('strip'); draw(1900); ok(text(), 'four seconds'); draw(300); eq(text(), null, 'and gone');
  say(news(++id, 'caught', { sp: 'PIDGEY' }), news(++id, 'got', { sp: 'EEVEE' }), news(++id, 'evolved', { sp: 'BUTTERFREE' })); draw(14000); eq(text(), null, 'a pause in between'); draw(1500); eq(text(), 'Tom hat 3 neue POKéMON: TAUBSI, EVOLI, SMETTBO', 'small ones together'); shot('strip-bundle'); draw(4200);
  say(news(++id, 'caught', { sp: 'RATTATA', who: 3, name: 'Eva' }), news(++id, 'dex', { n: 50 }), news(++id, 'caught', { sp: 'MEWTWO', who: 3, name: 'Eva' })); draw(15200); eq(text(), 'Tom hat schon 50 POKéMON gefangen!', 'big ones first'); draw(19000); eq(text(), 'Eva hat MEWTU gefangen!', 'a legendary one is big'); draw(19000); eq(text(), 'Eva hat RATTFRATZ gefangen!', 'then the small one'); draw(20000);
  say(news(++id, 'got', { sp: 'EEVEE' }), news(++id, 'got', { sp: 'MEW' })); draw(2000); eq(text(), 'Tom erhält MEW!', 'a hatched MEW is big, so it goes first'); draw(40000);
  say(news(++id, 'caught', { sp: 'PIDGEY', who: 1 }), news(++id, 'caught', { sp: 'PIDGEY', age: 700 }), news(id, 'dex', { n: 10 })); eq([L.strip.waiting.length, new Set(L.net.news.map(n => n.id)).size], [0, L.net.news.length], 'nothing of this waits'); draw(20000); eq([text(), L.strip.waiting.length], [null, 0], 'not your own, not old ones, none twice'); eq(L.net.news[0].id, id, 'but they are in the list');
  for (let i = 0; i < 5; i++) say(news(++id, 'leader', { cls: 'BROCK', who: 5 + i, name: 'N' + i })); draw(600); eq([text(), L.strip.waiting.length], ['5 Neuigkeiten · EXTRAS: FAMILIE', 0], 'a pile is one hint'); shot('strip-pile'); draw(20000);
  // hidden and going on
  say(news(++id, 'hof', { n: 1 })); const cover = { draw() {}, update() {} };
  for (const [what, on, off] of [['a menu', () => E.push(cover), () => E.pop(cover)], ['a script', () => G.scriptRunning++, () => G.scriptRunning--], ['a fade', () => { G.fadeLevel = 0.4; }, () => { G.fadeLevel = 0; }], ['the name of the place', () => { G.ow.banner = { text: 'X', t: -1e9 }; }, () => { G.ow.banner = null; }]]) { on(); draw(5000); eq(text(), null, 'waits for ' + what); off(); }
  draw(1000); const left = L.strip.showing.t; E.push(cover); draw(10000); eq(L.strip.showing.t, left, 'stops when covered'); E.draw(G.gfx.screen); const covered = Buffer.from(G.gfx.screen.data.buffer).toString('base64'), keep = L.strip.showing; E.pop(cover); draw(1000); ok(L.strip.showing === keep && keep.t > left, 'and goes on');
  draw(4000); G.state.options.news = false; say(news(++id, 'dex', { n: 25 })); draw(20000); eq([text(), L.strip.waiting.length], [null, 0], 'NEWS: OFF'); G.state.options.news = true; draw(20000); eq(text(), null, 'nothing piles up meanwhile');
  G.achieve('tower_5', 'tower', { n: 5 }); say(news(++id, 'dex', { n: 75 })); draw(3000); eq(text(), null, 'your own success first'); calm(); draw(500); ok(text(), 'then the others'); draw(20000);
  say(news(++id, 'dex', { n: 100 })); E.push(cover); draw(11 * 60000, 1000); E.pop(cover); draw(500); eq(text(), null, 'after a long battle it is old'); 
  // every sentence fits, whatever the name
  const wide = 'WWWWWWWWWWWWWWWWWWWW', kinds = Object.keys(G.DATA.species).filter(s => G.DATA.species[s].dex > 0);
  for (const name of ['Tom', 'Jörg Peter', '日本😀<b>', wide]) for (const n of [...['BROCK', 'LT_SURGE', 'GIOVANNI'].map(cls => ({ kind: 'leader', cls })), { kind: 'elite', cls: 'LORELEI' }, { kind: 'giovanni', cls: 'GIOVANNI' }, { kind: 'hof', n: 1 }, { kind: 'dex', n: 10 }, { kind: 'dex', n: 151 }, ...['starter', 'caught', 'got', 'evolved'].map(kind => ({ kind, sp: 'BUTTERFREE' }))]) {
    const t = L.sentence(news(1, n.kind, Object.assign({ name }, n))); ok(!/[{}]|undefined|[A-Z]_/.test(t) && [...t].every(c => G.font.has(c)), 'a proper sentence: ' + t); if (name !== wide) ok(G.font.measure(t) <= L.WIDE, 'fits: ' + t);
  }
  for (const n of [2, 5, 40]) for (const name of ['Eva', wide]) { const t = L.bundle(kinds.slice(0, n).map(sp => news(1, 'caught', { sp, name }))); ok(G.font.measure(t) <= L.WIDE && !/,$|\.\.\./.test(t) || name === wide, 'whole names: ' + t); if (n === 40 && name === 'Eva') ok(/ und \d+ weitere$/.test(t), t); }
  G.ow.map = G.maps.getMap('SocialZone'); L.strip.reset(); say(news(++id, 'dex', { n: 125 })); draw(1000); shot('strip-zone'); G.ow.map = G.maps.getMap('PalletTown'); L.strip.reset();

  // ---- R3: the same game with and without news. Everything the player does and all chance is repeated exactly
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  function play(withNews) {
    const D = Date.now, r = mulberry(5); let drawn = 0, steps = 0, clock = 1e12, shown = 0, fights = 0; const keys = mulberry(9);
    dice = () => { drawn++; return r(); }; Date.now = () => clock; begin(); E.draw(G.gfx.screen); /* another map, so no fireflies are left from the run before */ const s = begin('Route1', 13, 24); G.noEncounters = false; L.strip.reset(); const b = ['up', 'down', 'left', 'right', 'left', 'right', 'up', 'down', 'a', 'a', 'a', 'a', 'b', 'b']; let held = null;
    for (let f = 0; f < 9000; f++) {
      if (f % 14 === 0) { if (held) I.injected[held] = false; held = f % 1400 === 0 ? 'start' : b[Math.floor(keys() * b.length)]; I.injected[held] = true; }
      if (withNews && f % 18 === 0) { say(news(++id, f % 5 ? 'caught' : 'dex', { sp: 'PIDGEY', n: 10 })); sock().say({ t: 'who', l: [person(2, 'Tom', 'blue', 'Route3')] }); }
      clock += 1000 / 60; now += 1000 / 60; const n = G.frame; E.tick(); steps += G.frame - n; if (f % 3 === 0) { E.draw(G.gfx.screen); if (L.strip.showing) shown++; } if (E.scenes.some(x => x.constructor.name === 'BattleScene')) fights++;
      if (withNews && f % 60 === 0) L.tick();
    }
    if (held) I.injected[held] = false; dice = null; Date.now = D; return { save: JSON.stringify([s, G.ow.player.x, G.ow.player.y, G.ow.map.name, E.scenes.map(x => x.constructor.name)]), drawn, steps, shown, fights };
  }
  for (const hour of [12, 22]) { G.forceHour = hour; const a = play(false); begin(); await after(); await online(); const b = play(true); ok(b.shown > 20 && a.shown === 0 && a.fights > 100, `the test shows news (${b.shown}) and battles (${a.fights})`); eq([b.drawn, b.steps, b.fights], [a.drawn, a.steps, a.fights], 'same chance, same steps'); ok(a.save === b.save, 'same save at ' + hour); } delete G.forceHour;

  // ---- the option
  S = begin(); L.strip.reset(); const top = () => E.top(), until = (f, what) => { for (let i = 0; i < 400; i++) { if (f()) return; H.runFrames(G, 1); } ok(false, 'never: ' + what); }, isMenu = () => top() instanceof G.ui.Menu;
  const press = k => { H.tap(G, k, 4); }, pickRow = name => { const i = top().items.findIndex(r => String(r).startsWith(name)); ok(i >= 0, 'row ' + name); while (top().sel !== i) press('down'); press('a'); };
  const openStart = () => { press('b'); press('start'); until(isMenu, 'START'); }; calm(); openStart(); pickRow('OPTION'); until(() => isMenu() && top().items.some(r => /^NEWS/.test(r)), 'NEWS'); shot('options'); ok(top().y + top().h <= 180, 'the menu fits'); pickRow('NEWS'); until(() => isMenu() && top().items.includes('NEWS: OFF'), 'off'); eq(S.options.news, false, 'kept in the save'); pickRow('NEWS'); until(() => isMenu() && top().items.includes('NEWS: ON'), 'on again');
  press('b'); H.runFrames(G, 5); L.env.family = false; while (E.top() !== G.ow) press('b'); openStart(); pickRow('OPTION'); until(() => isMenu() && top().items.some(r => /^SOUND/.test(r)), 'OPTION'); ok(!top().items.some(r => /NEWS/.test(r)), 'no NEWS without a family'); while (E.top() !== G.ow) press('b'); openStart(); pickRow('EXTRAS'); until(() => isMenu() && top().items.includes('CANCEL') && top().items.length === 4, 'EXTRAS'); ok(!top().items.includes('FAMILY'), 'no FAMILY either'); L.env.family = true; while (E.top() !== G.ow) press('b');

  // ---- the screen
  const screen = () => top().constructor.name === 'FamilyScreen', openFamily = () => { openStart(); pickRow('EXTRAS'); until(() => isMenu() && top().items.includes('FAMILY'), 'EXTRAS'); pickRow('FAMILY'); until(screen, 'the screen'); H.runFrames(G, 2); };
  const crowd = [person(1, 'Anna', ed, 'PalletTown', { x: 5, y: 6 }), person(2, 'Tom', other, 'CeruleanGym', { out: 'CeruleanCity', look: { hair: '#f0d060', shirt: '#30a050' } }), person(3, 'Oma Gerda', 'red', 'Route3', { x: 30, y: 8, away: true, look: { hair: '#d0d0d8' } })];
  delete S.flags.EVENT_GOT_STARTER; L.net.state = 'online'; L.net.me = 1; L.net.who = crowd; openFamily(); ok(true, 'open before the first POKéMON'); shot('family'); const scr = top();
  eq(scr.at(), 0, 'yourself first'); press('down'); eq(scr.at(), 1, 'down'); press('up'); press('up'); eq(scr.at(), 2, 'around'); L.net.who = [person(9, 'Aaron', 'red', 'Route1'), ...crowd]; H.runFrames(G, 1); eq(scr.at(), 3, 'the choice stays with the player'); L.net.who = crowd.slice(0, 2); H.runFrames(G, 1); eq(scr.at(), 0, 'gone: back to the first');
  L.net.who = [...crowd, ...Array.from({ length: 9 }, (_, i) => person(20 + i, 'Gast ' + i, i % 2 ? 'red' : 'blue', i < 6 ? 'SaffronCity' : i === 6 ? 'SocialZone' : null))]; H.runFrames(G, 1); while (scr.at() !== 8) press('down'); shot('family-crowd'); eq([scr.at() >= scr.top, scr.at() < scr.top + 5], [true, true], 'scrolls along'); ok(scr.hits.some(h => h.id === '25|red'), 'the chosen one is among the heads shown');
  eq(L.clusters(L.net.who).map(c => c.list.length).sort(), [1, 1, 1, 6], 'one group per place, none for the SOCIAL ZONE');
  const click = (x, y) => { G.input.injected.pointer = { x, y, click: true }; H.runFrames(G, 1); G.input.injected.pointer = null; H.runFrames(G, 3); };
  L.net.who = crowd; H.runFrames(G, 2); click(200, 45); eq([scr.at(), scr.news], [1, false], 'a tap on a row'); { const h = scr.hits.find(h => h.id === '1|' + ed); click(h.x + 5, h.y + 5); eq(scr.at(), 0, 'a tap on a head'); } click(210, 165); ok(scr.news, 'a tap on A: NEWS'); shot('news'); press('down'); press('down'); eq(scr.ntop, 2, 'scrolling the news'); for (let i = 0; i < 30; i++) press('down'); eq(scr.ntop, L.net.news.length - 6, 'to the end'); click(300, 165); H.runFrames(G, 4); ok(!screen(), 'a tap on B closes');
  while (E.top() !== G.ow) press('b');
  for (const [name, set, want] of [['login', () => { login = null; }, 'no login'], ['offline', () => { login = 'anna'; L.net.state = 'waiting'; }, 'no connection'], ['old', () => { L.net.state = 'old'; }, 'old page'], ['alone', () => { L.net.state = 'online'; L.net.who = crowd.slice(0, 1); L.net.news = []; }, 'alone']]) { set(); openFamily(); shot('family-' + name); press('a'); H.runFrames(G, 2); if (name === 'alone') shot('news-none'); press('b'); H.runFrames(G, 3); ok(!screen(), want + ' closes'); while (E.top() !== G.ow) press('b'); }

  // ---- the map's file for the scoreboard
  const none = Object.keys(G.MAPDATA.maps).filter(m => G.maps.getMap(m).outdoor && !L.point(person(1, 'X', 'red', m))); eq(none.filter(m => m !== 'SocialZone'), [], 'every place outside has a point'); eq(L.point(person(1, 'X', 'red', 'SocialZone')), null, 'the SOCIAL ZONE has none');
  { const k = kanto.make(), tmp = path.join(require('os').tmpdir(), `kanto-${process.pid}.png`); H.savePNG(k.pic, tmp, 1); ok(fs.readFileSync(tmp).equals(fs.readFileSync(kanto.FILES.png)), 'tools/kanto.png is up to date (node tools/kanto.js)'); fs.unlinkSync(tmp); ok(k.json === fs.readFileSync(kanto.FILES.json, 'utf8'), 'tools/kanto.json is up to date (node tools/kanto.js)');
    const j = JSON.parse(k.json), tm = G.townMap.get(); eq(Object.keys(j.maps).length, Object.keys(G.MAPDATA.maps).length, 'all maps'); for (const m in j.maps) { const e = j.maps[m]; if (e.o) { const x = 3, y = 5, p = G.townMap.at(m, x, y); eq([Math.floor((e.o[0] + x) / j.scale) + 4, Math.floor((e.o[1] + y) / j.scale) + 4], [p.x, p.y], 'the same point on both: ' + m); ok(p.x >= 0 && p.x < tm.W, m); } } }
  { const icons = require('./icons.js'), now = icons.make(G); for (const f of icons.FILES) ok(now[f].equals(fs.readFileSync(path.join(icons.DIR, f))), `tools/icons/${f} is up to date (node tools/icons.js)`); }
  // ---- the scoreboard's own logic (tools/scoreboard.js)
  { const B = require('./scoreboard.js'), names = JSON.parse(fs.readFileSync(kanto.FILES.json, 'utf8'));
    for (const n of [{ kind: 'leader', cls: 'LT_SURGE' }, { kind: 'giovanni', cls: 'GIOVANNI' }, { kind: 'elite', cls: 'AGATHA' }, { kind: 'hof', n: 1 }, { kind: 'dex', n: 10 }, { kind: 'dex', n: 151 }, ...['starter', 'caught', 'got', 'evolved'].flatMap(kind => Object.keys(names.species).map(sp => ({ kind, sp })))]) ok(!/undefined|null/.test(B.sentence(Object.assign({ name: 'Eva' }, n), names)), 'a sentence for ' + JSON.stringify(n));
    for (const m of Object.keys(names.maps)) for (const p of [person(1, 'X', 'red', m), person(1, 'X', 'red', m, { x: 4, y: 7 })]) { const a = L.point(p), b = B.point(p, names); eq(a && [a.x, a.y], b && [b.x, b.y], 'game and TV agree on ' + m); }
    const r = mulberry(3); for (let i = 0; i < 300; i++) { const l = Array.from({ length: 1 + i % 12 }, () => ({ x: r() * 632, y: r() * 664, w: 60 + r() * 200, h: 32 })), at = B.arrange(l, 632, 664); ok(at.every((a, k) => a.left >= 0 && a.top >= 0 && a.left + a.w <= 632 && a.top + a.h <= 664 && at.every((b, j) => j <= k || a.left + a.w <= b.left || b.left + b.w <= a.left || a.top + a.h <= b.top || b.top + b.h <= a.top)), 'plates never overlap ' + i); }
    { const l = Array.from({ length: 12 }, () => ({ x: 300, y: 300, w: 120, h: 32 })), at = B.arrange(l, 632, 664); eq(new Set(at.map(a => a.left + ',' + a.top)).size, 12, 'twelve at one place'); }
    eq([0, 1, 10, 11, 20, 21].map(B.pages), [1, 1, 1, 2, 2, 3], 'pages'); eq([B.onPage([...Array(14).keys()], 1).length, B.onPage([...Array(14).keys()], 2).length, B.onPage([1, 2], 5).length], [4, 10, 2], 'and around again'); eq([0, 59, 60, 1439, 1440, 2880, -5].map(B.ago), ['gerade eben', 'vor 59 min', 'vor 1 h', 'vor 23 h', 'gestern', 'vor 2 Tagen', 'gerade eben'], 'ages'); }
  console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ERROR', e); process.exit(1); });
