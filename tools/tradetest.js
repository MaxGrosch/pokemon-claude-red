// Checks the game's side of trades without a browser: what travels, what happens on arrival, whom you can meet.
//   node tools/tradetest.js      (the server: tools/tradetest.py, both together: tools/tradesync.js)
'use strict';
const H = require('./headless.js');
const { G } = H.loadGame({}), E = G.engine, I = G.input, SI = G.socialInternals;
let count = 0, bad = 0; const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL', what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const wait = () => new Promise(r => setImmediate(r));
G.maps.layoutWorld(); G.nameEntry = function* (p, d) { return d; };

// a server that does what tools/trade.py does, and answers as told
let saves, calls, plan, server; const stamp = () => 'v' + (++stamp.n); stamp.n = 0;
function fakeCloud() {
  saves = {}; calls = []; plan = []; server = { twin: null, why: 'none' };
  G.cloud = {
    loggedIn: () => true, async sendOther() {}, opened() {}, *fresh() {}, adopt(ed, got) { calls.push(['adopt', ed]); G.slots.set(ed, 'save', JSON.stringify(got.save.save)); },
    *commitSave(quiet) { calls.push(['save', !!quiet]); if (G.cloud.offline) return null; G.saveGame(); const ed = G.edition.current(), at = stamp(); saves[ed] = { save: { save: JSON.parse(G.slots.get(ed, 'save')) }, updatedAt: at }; return at; },
    async api(path, method, body) {
      if (path.startsWith('twin')) return Object.assign({ ok: true }, server);
      calls.push([path, body.op]); const p = plan.shift(); if (p) return p;
      const a = saves[body.edition], b = saves.blue; const x = a.save.save.party, y = b.save.save.party, i = body.slot, j = body.twin.slot, was = x[i];
      x[i] = Object.assign({}, y[j], { arrived: { op: body.op, from: 'BLAU', edition: 'blue', gave: was.species } }); y[j] = Object.assign({}, was, { arrived: { op: body.op, from: 'ROT', edition: 'red', gave: y[j].species } });
      for (const s of [a, b]) s.save.save.swaps = (s.save.save.swaps || 0) + 1; return { ok: true, state: 'done', saves: JSON.parse(JSON.stringify({ red: a, blue: b })) };
    },
  };
}
function fresh(mons, map) { E.scenes.length = 0; E.tasks.length = 0; G.scriptRunning = 0; G.noEncounters = true; const S = G.state = G.newState(); S.edition = 'red'; S.name = 'ROT'; S.flags.EVENT_GOT_STARTER = true; S.party = mons; G.startGame(S); G.ow.load(map || 'SocialZone', 11, 11, 'up'); return S; }
// plays on, pressing A every few frames (or holding B), until the script has ended
async function play(gen, o = {}) { let r, over = false; G.spawnScript((function* () { r = yield* gen; over = true; })()); let n = 0; for (; !over && n < (o.most || 6000); n++) { I.injected.b = !!o.b; I.injected.a = !o.idle && n % 8 === 0; E.step(); if (n % 4 === 0) await wait(); } I.injected.a = I.injected.b = false; E.step(); if (!over && !o.most) ok(false, 'hangs: ' + (E.top() && E.top().constructor.name)); return r; }
const came = (sp, lv, more) => Object.assign(new G.Mon(sp, lv, { ot: 'BLAU', otId: 7 }), { arrived: { op: 'op-1', from: 'BLAU', edition: 'blue', gave: 'PIDGEY' } }, more);

(async () => {
  // ---- what a link or an offer carries
  const m = new G.Mon('KADABRA', 30); m.exp += 500; m.nick = 'LÖFFEL'; const t = SI.monIn(JSON.parse(JSON.stringify(SI.monOut(m, false))), 'X', 0); eq([t.exp, t.level, t.nick], [m.exp, 30, 'LÖFFEL'], 'EXP travels');
  const o = SI.monOut(m, false), start = G.expForLevel(m.sp.growth, 30), end = G.expForLevel(m.sp.growth, 31) - 1; for (const [e, want] of [[undefined, start], [0, start], [1e9, end], ['x', start], [NaN, start], [-5, start]]) eq(SI.monIn(Object.assign({}, o, { e }), 'X', 0).exp, want, 'EXP ' + e + ' fits the level');
  eq(SI.monOut(m, true).e, undefined, 'a link team carries none');

  // ---- arriving
  for (const [from, to] of [['KADABRA', 'ALAKAZAM'], ['MACHOKE', 'MACHAMP'], ['GRAVELER', 'GOLEM'], ['HAUNTER', 'GENGAR']]) for (const b of [false, true]) {
    fakeCloud(); const S = fresh([new G.Mon('PIDGEY', 9), came(from, 30, { nick: 'NICK' })]), exp = S.party[1].exp; if (b) { I.injected.b = true; H.runFrames(G, 3); }
    let said = ''; const say = G.say; G.say = function* (t, o) { said += t + '|'; yield* say(t, o); }; await play(G.trade.arrive(true), { b }); G.say = say; const x = S.party[1];
    eq([x.species, x.nick, x.exp, x.arrived, x.ot, S.dex.caught[from], S.dex.caught[to], S.social.trades], [to, 'NICK', exp, undefined, 'BLAU', true, true, 1], `${from} evolves${b ? ', B held' : ''}`); ok(/NICK ist von BLAU angekommen/.test(said), said);
    const saved = G.loadSave('red'); eq([saved.party[1].species, saved.party[1].arrived], [to, undefined], 'and that is saved');
  }
  fakeCloud(); let S = fresh([came('PIDGEOT', 40), came('KADABRA', 20, { extra: true }), new G.Mon('ABRA', 5)]); await play(G.trade.arrive(true)); eq([S.party.map(m => m.species), S.party.some(m => m.arrived), S.dex.caught.PIDGEOT, S.dex.caught.KADABRA, S.dex.caught.ALAKAZAM], [['PIDGEOT', 'ALAKAZAM', 'ABRA'], false, true, undefined, undefined], 'two at once; one from EXTRAS never counts');
  calls = []; eq([await play(G.trade.arrive(true)), calls], [false, []], 'nobody new: nothing happens'); G.cloud = undefined; S = fresh([came('PIDGEY', 5)]); await play(G.trade.arrive(true)); eq([S.party[0].arrived, G.loadSave('red').party[0].arrived], [undefined, undefined], 'without an account, too');
  // closed in the middle of the evolution: the next time starts over
  fakeCloud(); S = fresh([came('HAUNTER', 30)]); G.saveGame(); await play(G.trade.arrive(true), { most: 200 }); S = fresh(G.loadSave('red').party); eq([S.party[0].species, !!S.party[0].arrived], ['HAUNTER', true], 'still marked'); await play(G.trade.arrive(true)); eq(S.party[0].species, 'GENGAR', 'evolves the next time');
  for (const junk of [{}, { op: 5, from: { a: 1 }, gave: 'NOPE' }, true]) { S = fresh([came('PIDGEY', 5, { arrived: junk })]); await play(G.trade.arrive(true)); eq(S.party[0].arrived, undefined, 'junk does no harm'); }

  // ---- your other edition
  const blue = (more, mons) => { const s = Object.assign(G.newState(), { edition: 'blue', name: 'BLAU', map: 'SocialZone', x: 9, y: 11 }, more); s.party = (mons || [new G.Mon('HAUNTER', 30), new G.Mon('RATTATA', 5)]).map(m => JSON.parse(JSON.stringify(m.toJSON()))); saves.blue = { save: { save: s }, updatedAt: 'b1' }; server = { twin: { edition: 'blue', at: 'b1', opened: null, party: s.party, name: s.name, look: {}, x: s.x, y: s.y }, why: null }; };
  const enter = async (mons, map) => { const S = fresh(mons, map); await wait(); await wait(); await wait(); return S; };
  fakeCloud(); blue(); S = await enter([new G.Mon('KADABRA', 30), new G.Mon('PIDGEY', 9)]); const a = G.trade.actor; eq([a.x, a.y, G.trade.twin.name], [9, 11, 'BLAU'], 'stands where it was saved'); ok(G.ow.actorAt(9, 11) === null || G.ow.actorAt(9, 11) === undefined, 'and never blocks the way');
  G.ow.spawnActors(); ok(G.ow.actors.includes(a), 'stays when the room is set up again'); for (const [x, y, why] of [[11, 11, 'the player'], [10, 2, 'a clerk'], [11, 13, 'the exit'], [-5, 99, 'nowhere']]) { fakeCloud(); blue({ x, y }); await enter([new G.Mon('KADABRA', 30)]); const t = G.trade.actor; ok(t && G.ow.map.passable(t.x, t.y) && G.ow.map.warpAt(t.x, t.y) < 0 && !(t.x === x && t.y === y) && Math.abs(t.x - x) + Math.abs(t.y - y) < 95, 'finds a place next to ' + why); }
  fakeCloud(); blue(); await enter([new G.Mon('KADABRA', 30)], 'PalletTown'); eq(G.trade.actor, null, 'only in the SOCIAL ZONE'); fakeCloud(); server = { twin: null, why: 'elsewhere' }; await enter([new G.Mon('KADABRA', 30)]); eq([G.trade.actor, G.trade.why], [null, 'elsewhere'], 'saved elsewhere'); let hint = ''; { const say = G.say; G.say = function* (t) { hint = t; }; await play(G.trade.explain()); G.say = say; } ok(/BLAUEN? EDITION/.test(hint), 'the desk explains: ' + hint);
  G.cloud.loggedIn = () => false; await G.trade.refresh(); eq(G.trade.why, 'login', 'not logged in');
  // the whole trade
  const go = async (mine, theirs, o = {}) => { fakeCloud(); blue({}, theirs); if (o.plan) plan = o.plan; if (o.opened) server.twin.opened = o.opened; const S = await enter(mine); G.cloud.offline = !!o.offline; G.answers = o.answers; await play(G.talkTo(G.trade.actor)); return S; };
  const k = new G.Mon('KADABRA', 30); k.exp += 321; k.hp = 3; k.moves[0].pp = 1; const was = JSON.stringify(k.toJSON()); S = await go([k, new G.Mon('PIDGEY', 9)]);
  eq([S.party.map(m => m.species), S.swaps, calls.map(c => c[0])], [['GENGAR', 'PIDGEY'], 1, ['save', 'trade/self', 'adopt', 'adopt', 'save']], 'RED has GENGAR'); const there = JSON.parse(G.slots.get('blue', 'save')).party[0]; delete there.arrived; eq(JSON.stringify(there), was, 'BLUE has KADABRA, unchanged: EXP, HP, PP');
  // lost replies: the same op again, until there's an answer
  S = await go([new G.Mon('KADABRA', 30)], null, { plan: [{ ok: false, status: 0 }, { ok: false, status: 502 }, { ok: false, status: 429 }] }); const ops = calls.filter(c => c[0] === 'trade/self').map(c => c[1]); eq([ops.length, new Set(ops).size, S.party[0].species], [4, 1, 'GENGAR'], 'asks again with the same op');
  for (const [no, what] of [[{ ok: true, state: 'stale' }, 'stale'], [{ ok: true, state: 'live' }, 'live'], [{ ok: false, status: 400 }, 'refused']]) { S = await go([new G.Mon('KADABRA', 30)], null, { plan: [no] }); eq([S.party[0].species, S.swaps, calls.some(c => c[0] === 'adopt')], ['KADABRA', 0, false], what + ': nothing changes'); }
  S = await go([new G.Mon('KADABRA', 30)], null, { offline: true }); eq([S.party[0].species, calls.some(c => c[0].startsWith('trade'))], ['KADABRA', false], 'not saved: not asked');
  // eggs, on both sides
  const egg = () => { const m = new G.Mon('EEVEE', 5); m.egg = 100; return m; }; S = await go([egg(), new G.Mon('KADABRA', 30)], [new G.Mon('HAUNTER', 30)]); eq(S.party.map(m => m.species), ['EEVEE', 'GENGAR'], 'my egg stays'); S = await go([new G.Mon('KADABRA', 30)], [egg()]); eq([S.party[0].species, calls.length], ['KADABRA', 0], 'nothing but eggs over there');
  { fakeCloud(); blue({}, [egg(), new G.Mon('HAUNTER', 30)]); S = await enter([new G.Mon('KADABRA', 30), new G.Mon('PIDGEY', 5)]); await play(G.talkTo(G.trade.actor), { most: 900 }); ok(!calls.length && E.top().party && E.top().party[0].isEgg, 'their egg cannot be picked'); }
  // the other party's screen changes nothing
  { S = fresh([new G.Mon('PIDGEY', 5), new G.Mon('RATTATA', 5)]); const other = [new G.Mon('ABRA', 5), new G.Mon('MEW', 5)]; let r; G.spawnScript((function* () { r = yield* G.partyScreen({ party: other, pick: function* () { return true; } }); })()); H.runFrames(G, 4); eq(E.top().party.map(m => m.species), ['ABRA', 'MEW'], 'shows their party'); for (const key of ['down', 'a']) { I.injected[key] = true; H.runFrames(G, 3); I.injected[key] = false; H.runFrames(G, 5); } eq([r, S.party.map(m => m.species), other.map(m => m.species)], [1, ['PIDGEY', 'RATTATA'], ['ABRA', 'MEW']], 'picks one, moves none'); }
  // a warning when that edition may still be running
  { const ask = G.ask; let asked = ''; G.ask = function* (t) { asked += t + '|'; return !/geöffnet/.test(t); }; S = await go([new G.Mon('KADABRA', 30)], null, { opened: '2026-12-27T10:00:00Z' }); G.ask = ask; ok(/\d\d:\d\d geöffnet/.test(asked) && !calls.length && S.party[0].species === 'KADABRA', 'warned, and no means no: ' + asked); }
  // ---- the server counts the trades: a save carries the number, a new game starts at 0
  eq(G.newState().swaps, 0, 'a new game'); S = fresh([new G.Mon('PIDGEY', 5)]); S.swaps = 3; G.saveGame(); eq(G.loadSave('red').swaps, 3, 'survives save and load'); ok(G.saveTransfer.validSave(JSON.parse(G.slots.get('red', 'save'))), 'and is a valid save');
  console.log(`${count} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
