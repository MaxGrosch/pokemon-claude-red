// Trades between saves, in real browsers with a real server: with your own other edition, live with somebody else, and
// everything that can go wrong on the way:  node tools/tradesync.js [folder for screenshots]
// Needs Playwright with Chromium. The database part is checked in tools/tradetest.py.
'use strict';
const { chromium, devices } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tradesync-')), SHOTS = process.argv[2];
let bad = 0, checks = 0, srv; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

(async () => {
  const PORT = await freePort(), U = `http://127.0.0.1:${PORT}`;
  srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 't.db') }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) try { await fetch(U); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); }
  const post = async (p, m, body, t) => (await fetch(U + '/api/' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body && JSON.stringify(body) })).json();
  const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] }), errors = [];
  const account = async name => { const r = await post('account/signup', 'POST', { email: name, password: 'geheim123' }); r.party = async ed => { const s = (await post('save?edition=' + ed, 'GET', null, r.token)).save.save; return { mons: s.party.map(m => m.species), exp: s.party[0].exp, hp: s.party[0].hp, swaps: s.swaps, arrived: s.party.some(m => m.arrived) }; }; return r; };
  const device = async (acc, opts = { viewport: { width: 960, height: 540 } }) => { const ctx = await browser.newContext(opts); await ctx.addInitScript(a => { if (!localStorage.getItem('claudered_account')) localStorage.setItem('claudered_account', JSON.stringify(a)); }, { token: acc.token, id: acc.id, email: acc.email, cloudAt: null }); return ctx; };
  // a page at the title screen, for one edition
  async function page(ctx, ed) {
    const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', e => errors.push(String(e))); await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); await p.evaluate(ed => G.edition.select(ed), ed);
    await p.waitForTimeout(300); await p.evaluate(() => { window.said = []; const say = G.say, ask = G.ask; G.say = function* (t, o) { said.push(t); return yield* say(t, o); }; G.ask = function* (t, o) { said.push(t); return yield* ask(t, o); }; }); return p;
  }
  // a new game that was saved and sent, with a party of [species, level]
  const make = async (p, ed, name, mons, map = 'SocialZone', x = 8, y = 10) => { await p.evaluate(({ ed, name, mons, map, x, y }) => { const s = G.state = G.newState(); Object.assign(s, { edition: ed, name, trainerId: name.length * 7, map, x, y }); s.party = mons.map(([sp, lv]) => new G.Mon(sp, lv)); s.party[0].exp += 500; s.party[0].hp = 5; window.sent = false; G.spawnScript((function* () { yield* G.cloud.commitSave(); sent = true; })()); }, { ed, name, mons, map, x, y }); await p.waitForFunction(() => sent); await p.evaluate(() => { G.state = null; }); };
  // presses A until something is true
  const mash = async (p, until, arg, what) => { const calmly = f => f.catch(e => { if (!/context was destroyed|G is not defined/.test(e)) throw e; }); /* the page may start over */ for (let i = 0; i < 700; i++) { if (await calmly(p.evaluate(until, arg))) return; await calmly(p.evaluate(on => { G.input.injected.a = on; }, i % 2 === 0)); await p.waitForTimeout(35); } ok(false, 'stuck: ' + what + ' · ' + JSON.stringify(await p.evaluate(() => said.slice(-4)))); };
  const calm = p => p.evaluate(() => { G.input.injected.a = false; });
  const play = async p => { await mash(p, () => !!(G.ow && G.engine.scenes.includes(G.ow) && G.ow.map), null, 'CONTINUE'); await calm(p); };
  const zone = async p => { await play(p); await p.waitForFunction(() => G.lounge.net.state === 'online' && !G.scriptRunning && G.engine.top() === G.ow); await p.waitForTimeout(400); };
  const meet = p => p.evaluate(() => { const a = G.trade.actor, me = G.ow.player; for (const [d, x, y] of [['up', 0, 1], ['down', 0, -1], ['left', 1, 0], ['right', -1, 0]]) if (G.ow.map.passable(a.x + x, a.y + y) && !G.ow.actorAt(a.x + x, a.y + y, me)) { Object.assign(me, { x: a.x + x, y: a.y + y, dir: d }); return true; } });
  const twin = p => p.waitForFunction(() => G.trade.twin || (G.trade.why && G.trade.why !== 'x')).then(() => p.evaluate(() => G.trade.twin ? G.trade.twin.name : G.trade.why));
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const locally = (p, ed) => p.evaluate(ed => G.loadSave(ed).party.map(m => m.species), ed);

  const scenarios = {
    async 'your other edition'() {
      const max = await account('Max'), pc = await device(max), p = await page(pc, 'red');
      await make(p, 'red', 'ROT', [['KADABRA', 30], ['PIDGEY', 9]]); await make(p, 'blue', 'BLAU', [['HAUNTER', 30], ['RATTATA', 5]], 'PalletTown', 5, 6);
      await zone(p); same(await twin(p), 'elsewhere', 'BLUE was saved in PALLET TOWN'); same(await p.evaluate(() => G.trade.actor), null, 'nobody stands there'); await p.close();
      const b = await page(pc, 'blue'); await make(b, 'blue', 'BLAU', [['HAUNTER', 30], ['RATTATA', 5]], 'SocialZone', 12, 11);
      // a phone still runs that BLUE game
      const phone = await device(max, devices['iPhone 13']), old = await page(phone, 'blue'); await old.waitForFunction(() => G.hasSave('blue')); await play(old); await old.waitForTimeout(300); await old.evaluate(() => { G.state.options.autosave = false; G.ow.load('PalletTown', 5, 6, 'down'); }); /* or it would save itself there; tools/autosavesync.js has that */ await old.waitForFunction(() => G.lounge.net.state === 'offline'); await b.close();
      const r = await page(pc, 'red'); await zone(r); same(await twin(r), 'BLAU', 'BLUE is here'); same(await r.evaluate(() => [G.trade.actor.x, G.trade.actor.y]), [12, 11], 'where it was saved'); await meet(r); await r.waitForTimeout(300); await shot(r, 'twin');
      await mash(r, () => G.state.swaps === 1 && !G.scriptRunning, null, 'the trade'); await calm(r);
      const said = await r.evaluate(() => said.join('|')); ok(/läuft gerade auf einem anderen Gerät/.test(said), 'warned about the phone'); ok(/KADABRA Lv30 gegen ALPOLLO Lv30/.test(said), said); ok(/entwickelt sich, sobald du die BLAUE EDITION/.test(said), said);
      same(await r.evaluate(() => [G.state.party.map(m => [m.species, m.exp, !!m.arrived]), G.state.dex.caught.GENGAR, G.state.social.trades]), [[['GENGAR', 22260, false], ['PIDGEY', 419, false]], true, 1], 'RED: evolved at once, EXP kept');
      same(await max.party('red'), { mons: ['GENGAR', 'PIDGEY'], exp: 22260, hp: (await max.party('red')).hp, swaps: 1, arrived: false }, 'RED on the server'); same(await max.party('blue'), { mons: ['KADABRA', 'RATTATA'], exp: 22260, hp: 5, swaps: 1, arrived: true }, 'BLUE on the server');
      same(await locally(r, 'blue'), ['KADABRA', 'RATTATA'], 'and on this device'); await r.close();
      // the phone saves its copy from before the trade
      await old.evaluate(() => { said.length = 0; G.saveGame(); G.spawnScript(G.cloudAfterSave()); }); await old.waitForFunction(() => said.length); ok(/inzwischen auf einem anderen Gerät getauscht/.test((await old.evaluate(() => said)).join()), 'the phone is told'); same((await max.party('blue')).mons, ['KADABRA', 'RATTATA'], 'nothing comes back'); await shot(old, 'phone');
      await old.close(); const o2 = await page(phone, 'blue'); await o2.evaluate(() => { G.ask = function* () { return true; }; G.say = function* () {}; G.choose = function* () { return 0; }; G.spawnScript(G.cloudMenu()); });
      await o2.waitForFunction(() => { const s = G.loadSave('blue'); return s && s.swaps === 1; }); ok(true, 'LOAD CLOUD SAVE brings the traded game'); await o2.close();
      // BLUE again: KADABRA is there and evolves
      const b2 = await page(pc, 'blue'); await mash(b2, () => G.state && G.state.party[0] && G.state.party[0].species === 'ALAKAZAM' && !G.scriptRunning, null, 'BLUE evolves'); await calm(b2); ok(/KADABRA ist von ROT angekommen/.test((await b2.evaluate(() => said)).join()), 'and says so');
      await b2.waitForTimeout(400); same([(await max.party('blue')).mons, (await max.party('blue')).arrived], [['ALAKAZAM', 'RATTATA'], false], 'saved'); same(await twin(b2), 'ROT', 'and RED is here now');
      // nobody needs to be asked anything on the next SAVE
      await b2.evaluate(() => { said.length = 0; G.saveGame(); window.fin = false; G.spawnScript((function* () { yield* G.cloudAfterSave(); fin = true; })()); }); await b2.waitForFunction(() => fin); same(await b2.evaluate(() => said), [], 'saving goes on quietly');
    },
    async 'a lost reply, a closed tab'() {
      const acc = await account('Pech'), ctx = await device(acc), p = await page(ctx, 'blue'); await make(p, 'blue', 'BLAU', [['HAUNTER', 30]], 'SocialZone', 12, 11); await make(p, 'red', 'ROT', [['KADABRA', 30]]); await p.close();
      let calls = 0; const r = await page(ctx, 'red'); await r.route('**/api/trade/self', async route => { calls++; if (calls === 1) { await route.fetch(); await route.abort(); } else await route.continue(); });
      await zone(r); await twin(r); await meet(r); await mash(r, () => G.state.swaps && !G.scriptRunning, null, 'after a lost reply'); same([calls, await acc.party('red').then(x => [x.mons, x.swaps])], [2, [['GENGAR'], 1]], 'asked twice, traded once'); await r.close();
      // now the page closes before the reply comes
      const b = await page(ctx, 'blue'); let hit; const done = new Promise(res => { hit = res; }); await b.route('**/api/trade/self', async route => { await route.fetch(); hit(); });
      await mash(b, () => G.state && G.state.party[0] && G.state.party[0].species === 'ALAKAZAM' && !G.scriptRunning, null, 'BLUE evolves'); await calm(b); await b.waitForFunction(() => G.trade.twin); await meet(b); const m = mash(b, () => false, null, 'closed').catch(() => {}); await done; await b.close(); await m;
      const b2 = await page(ctx, 'blue'); await mash(b2, () => G.state && G.state.swaps === 2 && !G.scriptRunning, null, 'after the closed tab'); same(await b2.evaluate(() => G.state.party.map(m => m.species)), ['GENGAR'], 'the trade was made'); same((await acc.party('red')).mons, ['ALAKAZAM'], 'on both sides');
    },
    async 'an old copy after a new game'() {
      const acc = await account('Neu'), ctx = await device(acc), p = await page(ctx, 'blue'), get = ed => post('save?edition=' + ed, 'GET', null, acc.token); await make(p, 'blue', 'BLAU', [['HAUNTER', 30]]); await make(p, 'red', 'ROT', [['KADABRA', 30]]);
      const r = await get('red'), b = await get('blue'); same((await post('trade/self', 'POST', { op: 'op-new-game', edition: 'red', at: r.updatedAt, slot: 0, twin: { at: b.updatedAt, slot: 0 } }, acc.token)).state, 'done', 'traded elsewhere');
      const now = (await get('red')).save; Object.assign(now.save, { name: 'NEU', trainerId: 99, swaps: 0 }); await post('save?edition=red', 'PUT', { save: now.save, force: true }, acc.token);
      await p.evaluate(() => { G.edition.select('red'); said.length = 0; window.fin = false; G.spawnScript((function* () { G.state = G.loadSave('red'); yield* G.cloudAfterSave(); fin = true; })()); }); await p.waitForFunction(() => said.length); const told = await p.evaluate(() => said.join('|')); ok(/danach hat es ein anderes Spiel ersetzt/.test(told), 'the player is told what happened: ' + told);
      await mash(p, () => typeof fin === 'undefined' && !!G.ow && !!G.state, null, 'started over'); await calm(p).catch(() => {}); same(await p.evaluate(() => G.state.name), 'NEU', 'and goes on with what the account has'); same((await get('red')).save.save.name, 'NEU', 'and nothing was replaced');
    },
    async 'live with somebody else'() {
      const a = await account('Anna'), b = await account('Tom'), pa = await page(await device(a), 'red'), pb = await page(await device(b, devices['iPhone 13']), 'blue');
      await make(pa, 'red', 'ANNA', [['MACHOKE', 30], ['PIDGEY', 9]]); await make(pb, 'blue', 'TOM', [['GRAVELER', 30]], 'SocialZone', 12, 11); await zone(pa); await zone(pb); same(await twin(pa), 'none', 'Anna has no BLUE game');
      await pa.waitForFunction(() => [...G.lounge.ghosts.values()].some(g => g.name === 'TOM')); await pa.evaluate(() => { const c = G.choose; G.choose = function* (i, o) { const k = i.indexOf('TRADE'); if (k >= 0) return k; return yield* c(i, o); }; G.spawnScript(G.talkTo({ ghost: [...G.lounge.ghosts.values()].find(g => g.name === 'TOM') })); });
      const over = () => G.state.swaps === 1 && !G.scriptRunning; await Promise.all([mash(pa, over, null, 'Anna'), mash(pb, over, null, 'Tom')]); await pa.waitForTimeout(500);
      same([await a.party('red').then(x => [x.mons, x.exp, x.arrived]), await b.party('blue').then(x => [x.mons, x.exp, x.arrived])], [[['GOLEM', 'PIDGEY'], (await b.party('blue')).exp, false], [['MACHAMP'], (await a.party('red')).exp, false]], 'both saved'); same([await locally(pa, 'red'), await locally(pb, 'blue')], [['GOLEM', 'PIDGEY'], ['MACHAMP']], 'and on both devices');
    },
    async 'live between two tabs of your own'() {
      const acc = await account('Zwei'), ctx = await device(acc), r = await page(ctx, 'red'); await make(r, 'red', 'ROT', [['KADABRA', 30], ['ABRA', 9]]); const b = await page(ctx, 'blue'); await make(b, 'blue', 'BLAU', [['HAUNTER', 30]], 'SocialZone', 12, 11);
      await r.evaluate(() => G.edition.select('red')); await zone(r); await b.evaluate(() => G.edition.select('blue')); await zone(b); await r.waitForFunction(() => [...G.lounge.ghosts.values()].some(g => g.mine === 'blue') && !G.trade.actor); same(await r.evaluate(() => G.trade.why), 'live', 'BLUE is there once, not twice'); await r.bringToFront(); await shot(r, 'live');
      await r.evaluate(() => { const c = G.choose; G.choose = function* (i, o) { const k = i.indexOf('TRADE'); if (k >= 0) return k; return yield* c(i, o); }; G.spawnScript(G.talkTo({ ghost: [...G.lounge.ghosts.values()].find(g => g.mine) })); });
      const over = () => G.state.swaps === 1 && !G.scriptRunning; await Promise.all([mash(r, over, null, 'RED tab'), mash(b, over, null, 'BLUE tab')]); await calm(r); await calm(b); await r.waitForTimeout(500);
      for (const p of [r, b]) { await p.evaluate(() => { said.length = 0; G.state.money++; G.saveGame(); window.fin = false; G.spawnScript((function* () { yield* G.cloudAfterSave(); fin = true; })()); }); await p.waitForFunction(() => fin); same(await p.evaluate(() => said), [], 'saves without questions'); }
      same([(await acc.party('red')).mons, (await acc.party('blue')).mons], [['GENGAR', 'ABRA'], ['ALAKAZAM']], 'both editions');
    },
  };
  await Promise.all(Object.entries(scenarios).map(async ([name, run]) => { try { await run(); } catch (e) { ok(false, name + ': ' + String(e.stack || e).split('\n').slice(0, 6).join(' / ')); } }));
  same(errors, [], 'no errors on the pages');
  console.log(`${checks} checks, ${bad} failed`); await browser.close(); srv.kill(); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('CRASH', e); if (srv) srv.kill(); process.exit(1); });
