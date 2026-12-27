// One game on several devices, in real browsers with a real server: which state counts, going back to an earlier one, and
// the game saving itself.   node tools/autosavesync.js [folder for screenshots] [scenario]
// Needs Playwright with Chromium. The parts by themselves: tools/autosavetest.js (the game), tools/historytest.py (the database).
'use strict';
const { chromium, devices } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'autosavesync-')), SHOTS = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '', ONLY = process.argv[3];
let bad = 0, checks = 0, srv; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const wait = ms => new Promise(r => setTimeout(r, ms)), PC = { viewport: { width: 960, height: 540 } }, PHONE = devices['iPhone 13'];

(async () => {
  const PORT = await freePort(), U = `http://127.0.0.1:${PORT}`, errors = [];
  const up = async () => { srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 't.db') }, stdio: 'ignore' }); for (let i = 0; i < 100; i++) try { await fetch(U); break; } catch (e) { await wait(100); } };
  const down = () => new Promise(r => { srv.once('exit', r); srv.kill('SIGTERM'); });
  await up(); const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] });
  const post = async (p, m, body, t) => (await fetch(U + '/api/' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body && JSON.stringify(body) })).json();
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const sql = code => cp.execFileSync('python3', ['-c', `import sys, sqlite3, json; sys.path.insert(0, ${JSON.stringify(__dirname)}); import trade, history; db = sqlite3.connect(${JSON.stringify(path.join(TMP, 't.db'))}, timeout=20)\n${code}`]).toString();
  // an account, and what the server has of it. A state is told apart by its money
  async function account(name) {
    const r = await post('account/signup', 'POST', { email: name, password: 'geheim123' }); if (!r.ok) throw Error('no account ' + name);
    r.get = (ed = 'red') => post('save?edition=' + ed, 'GET', null, r.token); r.money = async ed => { const s = (await r.get(ed)).save; return s && s.save.money; };
    r.put = (save, base, more) => post('save?edition=' + (save.edition || 'red'), 'PUT', { save, base, ...more }, r.token); r.states = async (ed = 'red') => (await post('history?edition=' + ed, 'GET', null, r.token)).states;
    r.kept = async (ed = 'red') => JSON.parse(sql(`print(json.dumps([json.loads(d)['save'].get('money') for d, in db.execute("SELECT data FROM history JOIN accounts ON accounts.id = account WHERE accounts.email = ? AND edition = ?", (${JSON.stringify(r.id)}, ${JSON.stringify(ed)}))]))`)); // everything there is to go back to
    return r;
  }
  async function device(acc, opts = PC) {
    const ctx = await browser.newContext(opts);
    await ctx.addInitScript(a => { if (!localStorage.getItem('claudered_account')) localStorage.setItem('claudered_account', JSON.stringify(a)); }, { token: acc.token, id: acc.id, email: acc.email, slots: { red: { synced: null, cloudAt: null }, blue: { synced: null, cloudAt: null } } });
    return ctx;
  }
  // a page at the title screen. What's said and asked is noted down; pick answers the question which state counts
  async function open(ctx, pick = 0) {
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && /task error/.test(m.text())) errors.push(m.text()); });
    await p.addInitScript(pick => { window.said = []; window.asked = []; addEventListener('load', () => { const { say, choose } = G; G.say = function* (t, o) { said.push(t); return yield* say(t, o); }; G.choose = function* (l, o) { if (Array.isArray(l[0])) { asked.push(l); if (pick !== null) return pick; } return yield* choose(l, o); }; }); }, pick);
    await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); await wait(350); return p;
  }
  const mash = async (p, until, arg, what) => { for (let i = 0; i < 500; i++) { if (await p.evaluate(until, arg)) { await p.evaluate(() => { G.input.injected.a = false; }); return; } await p.evaluate(on => { G.input.injected.a = on; }, i % 2 === 0); await wait(35); } ok(false, 'stuck: ' + what + ' · ' + await p.evaluate(() => said.join('|') + G.engine.scenes.map(s => s.constructor.name))); };
  const playing = () => !!(G.ow && G.ow.map && G.engine.top() === G.ow && !G.scriptRunning), play = async (p, what = 'CONTINUE') => { await mash(p, playing, null, what); };
  // CONTINUE, with a clock of our own; later: something has changed, and half a minute goes by
  const start = async (ctx, pick = 0) => { const p = await open(ctx, pick); await p.waitForFunction(() => G.hasSave('red')); await play(p); await p.evaluate(() => { window.skew = 0; G.autosave.env.now = () => Date.now() + skew; G.noEncounters = true; }); return p; };
  const later = (p, money, ms = 31000) => p.evaluate(([m, ms]) => { G.state.money = m; if (window.skew === undefined) { window.skew = 0; G.autosave.env.now = () => Date.now() + skew; } skew += ms; }, [money, ms]);
  const until = async (f, want) => { let v; for (let i = 0; i < 60; i++) { v = await f(); if (v === want) break; await wait(100); } return v; };
  const START = await (async () => { const p = await (await browser.newContext(PC)).newPage(); await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); const s = await p.evaluate(() => { const S = G.newState(); Object.assign(S, { name: 'ROT', trainerId: 7, map: 'PalletTown', x: 5, y: 7, money: 100, edition: 'red' }); S.party = [new G.Mon('CHARMANDER', 12)]; return JSON.parse(JSON.stringify(Object.assign({}, S, { party: S.party.map(m => m.toJSON()), savedAt: Date.now() - 600000 }))); }); await p.close(); return s; })();
  const game = more => ({ ...START, savedAt: Date.now() - 60000, ...more });

  const scenarios = {
    // every combination of what the device and the account hold. here/there: what they hold; plays: what goes on after CONTINUE;
    // the state that doesn't go on must be under EARLIER STATE, unless a trade forbids it
    async table() {
      const A = { money: 100 }, B = { money: 200, map: 'Route3', x: 10, y: 8 }, C = { money: 300, map: 'CeruleanCity', x: 10, y: 20 }, OTHER = { ...C, trainerId: 8, name: 'NEU' };
      const cases = {
        'both the same': { plays: 100, asks: false },
        'only the account went on': { there: C, plays: 300, asks: false },
        'only the device went on': { here: B, plays: 200, asks: false, account: 200 },
        'both went on, this device': { here: B, there: C, pick: 0, plays: 200, asks: true, account: 200, kept: 300 },
        'both went on, the account': { here: B, there: C, pick: 1, plays: 300, asks: true, account: 300, kept: 200 },
        'another game there, this device': { here: B, there: OTHER, pick: 0, plays: 200, asks: true, account: 200, kept: 300 },
        'another game there, the account': { here: B, there: OTHER, pick: 1, plays: 300, asks: true, account: 300, kept: 200 },
        'another game there, nothing unsent': { there: OTHER, plays: 300, asks: false, kept: 100 },
        'traded there': { here: B, there: { ...C, swaps: 1 }, plays: 300, asks: false, account: 300, says: /inzwischen auf einem anderen Gerät getauscht/ },
        'traded there, nothing unsent': { there: { ...C, swaps: 1 }, plays: 300, asks: false },
        'traded there, then another game': { here: B, there: { ...C, swaps: 1 }, then: { ...OTHER, money: 400 }, pick: 0, plays: 400, asks: true, account: 400, says: /ein anderes Spiel ersetzt/ },
        'the same on both, saved twice': { here: B, there: B, plays: 200, asks: false },
        'the reply never came': { here: B, there: B, lost: true, plays: 200, asks: false, account: 200 },
        'the reply never came, played on': { here: { ...B, money: 250 }, there: B, lost: true, plays: 250, asks: false, account: 250 },
        'the account is empty': { here: B, wiped: true, plays: 200, asks: false, account: 200 },
      };
      const names = Object.keys(cases), run = async name => {
        const c = cases[name], acc = await account('Tafel' + names.indexOf(name)), first = game(A); let at = (await acc.put(first, null)).updatedAt;
        const ctx = await device(acc), p0 = await open(ctx); await p0.waitForFunction(() => G.hasSave('red')); same(await p0.evaluate(() => G.loadSave('red').money), 100, name + ': fetched');
        const here = c.here && game({ ...c.here, savedAt: Date.now() - 300000 }), there = c.there && game({ ...c.there, savedAt: Date.now() - (c.lost ? 400000 : 60000) });
        if (here) await p0.evaluate(([s, tried]) => { G.slots.set('red', 'save', JSON.stringify(s)); if (tried) G.slots.set('red', 'owner', JSON.stringify({ ...JSON.parse(G.slots.get('red', 'owner')), tried: [tried] })); }, [here, c.lost ? there.savedAt : 0]);
        await p0.close();
        for (const s of [there, c.then && game(c.then)]) if (s) { // a trade counts up on the server
          at = (await acc.put(s, at)).updatedAt; if (s.swaps) sql(`r = db.execute("SELECT account, data FROM saves WHERE updated_at = ?", (${JSON.stringify(at)},)).fetchone(); d = json.loads(r[1]); trade.note(db, r[0], 'red', d['save']); history.traded(db, r[0], 'red', d); db.commit()`);
        }
        if (c.wiped) sql(`db.execute("DELETE FROM saves WHERE updated_at = ?", (${JSON.stringify(at)},)); db.commit()`);
        const p = await open(ctx, c.pick === undefined ? null : c.pick); await play(p, name);
        same(await p.evaluate(() => [G.state.money, G.loadSave('red').money]), [c.plays, c.plays], name + ': goes on with'); same((await p.evaluate(() => asked.length)) > 0, c.asks, name + ': asks'); await p.waitForTimeout(200);
        same(await acc.money(), c.account || c.plays, name + ': the account has'); const said = (await p.evaluate(() => said)).join('|'); ok(c.says ? c.says.test(said) : true, name + ': says ' + said);
        await p.close(); if (c.kept) ok((await acc.kept()).includes(c.kept), name + ': the other one can be brought back');
        // and from here on nobody is asked anything
        const q = await open(ctx, null); await play(q, name + ', again'); same(await q.evaluate(() => [G.state.money, asked.length]), [c.plays, 0], name + ': settled'); await ctx.close();
      };
      const todo = names.slice(); await Promise.all(Array.from({ length: 5 }, async () => { while (todo.length) await run(todo.shift()); }));
    },
    // SAVE in the running game, when the account has gone on
    async running() {
      await Promise.all([0, 1].map(async pick => {
        const acc = await account('Laufend' + pick); let at = (await acc.put(game({ money: 100 }), null)).updatedAt; const ctx = await device(acc), p = await open(ctx, pick); await p.waitForFunction(() => G.hasSave('red')); await play(p);
        await p.evaluate(() => { G.state.money = 200; }); await acc.put(game({ money: 300, map: 'CeruleanCity', x: 10, y: 20 }), at); await p.evaluate(() => { window.old = true; G.saveGame(); G.spawnScript(G.cloudAfterSave()); });
        if (pick) { for (let i = 0; i < 200 && await p.evaluate(on => { if (window.old) G.input.injected.a = on; return !!window.old; }, i % 2 === 0).catch(() => true); i++) await wait(35); await p.waitForFunction(() => !window.old && window.G && G.ow, null, { timeout: 9000 }); await p.waitForFunction(playing); } else await play(p, 'played on');
        same([await p.evaluate(() => [G.state.money, G.ow.map.name]), await acc.money()], pick ? [[300, 'CeruleanCity'], 300] : [[200, 'PalletTown'], 200], 'SAVE, ' + (pick ? 'the other one: straight on from there' : 'this one')); ok((await acc.kept()).includes(pick ? 200 : 300), 'and the other can be brought back'); await ctx.close();
      }));
      const acc = await account('Bild'), at = (await acc.put(game({ money: 100 }), null)).updatedAt, ctx = await device(acc), p = await open(ctx, null); await p.waitForFunction(() => G.hasSave('red')); await play(p); await acc.put(game({ money: 300, map: 'CeruleanCity', x: 10, y: 20 }), at);
      await p.evaluate(() => { G.state.money = 1; G.saveGame(); G.spawnScript(G.cloudAfterSave()); }); await mash(p, () => asked.length > 0, null, 'the question'); await wait(300); await shot(p, 'which-one'); await ctx.close();
    },
    // EARLIER STATE in the title menu
    async earlier() {
      const acc = await account('Zurueck'); let at = null; const maps = [['PalletTown', 5, 7], ['Route3', 10, 8], ['CeruleanCity', 10, 20]];
      for (let i = 0; i < 6; i++) at = (await acc.put(game({ money: i + 1, map: maps[i % 3][0], x: maps[i % 3][1], y: maps[i % 3][2], badges: ['BOULDERBADGE', 'CASCADEBADGE'].slice(0, i >> 1) }), at, { auto: i > 2 })).updatedAt;
      for (const [name, opts] of [['pc', PC], ['phone', PHONE]]) {
        const ctx = await device(acc, opts), p = await open(ctx, null); await p.waitForFunction(() => G.hasSave('red')); const before = await acc.money();
        await p.evaluate(() => { window.fin = false; let n = 0; const choose = G.choose; G.choose = function* (l, o) { return l.includes('EARLIER STATE') ? l.indexOf('EARLIER STATE') : yield* choose(l, o); }; G.spawnScript((function* () { yield* G.cloudMenu(); fin = true; })()); });
        await p.waitForFunction(() => asked.length); await wait(300); await shot(p, 'earlier-' + name); const rows = await p.evaluate(() => asked[0]); ok(rows.length >= 3 && rows.every(r => /^(GESTERN )?\d\d:\d\d$/.test(r[0]) && r[1] && r[2]), JSON.stringify(rows));
        await p.evaluate(() => { G.input.injected.down = true; }); await wait(60); await p.evaluate(() => { G.input.injected.down = false; }); await wait(200); await shot(p, 'earlier2-' + name); await mash(p, () => fin, null, 'going back');
        const now = await acc.money(); ok(now !== before, `${name}: from ${before} to ${now}`); same(await p.evaluate(() => G.loadSave('red').money), now, name + ': here, too'); ok((await acc.kept()).includes(before), 'and back again'); await ctx.close();
      }
      // something unsent here goes to the account first
      const ctx = await device(acc), p = await open(ctx, null); await p.waitForFunction(() => G.hasSave('red')); await p.evaluate(() => { const s = JSON.parse(G.slots.get('red', 'save')); s.money = 77; s.savedAt = Date.now(); G.slots.set('red', 'save', JSON.stringify(s)); });
      await p.evaluate(() => { window.fin = false; const choose = G.choose; G.choose = function* (l, o) { return l.includes('EARLIER STATE') ? l.indexOf('EARLIER STATE') : yield* choose(l, o); }; G.spawnScript((function* () { yield* G.cloudMenu(); fin = true; })()); }); await p.waitForFunction(() => asked.length);
      await p.evaluate(() => { G.input.injected.down = true; }); await wait(60); await p.evaluate(() => { G.input.injected.down = false; }); await wait(100); await mash(p, () => fin, null, 'going back'); ok((await acc.money()) !== 77 && (await acc.kept()).includes(77), 'what was only here is in the list'); await ctx.close();
    },
    // from the PC to the phone without SAVE, and both at once
    async devices() {
      const acc = await account('Wechsel'), at = (await acc.put(game({ money: 100 }), null)).updatedAt, pc = await device(acc), ph = await device(acc, PHONE), p = await start(pc); await later(p, 200); same(await until(() => acc.money(), 200), 200, 'the PC saved itself');
      const q = await start(ph, 1); same(await q.evaluate(() => [G.state.money, asked.length]), [200, 0], 'the phone goes on from there, nobody chose SAVE'); await later(q, 300); same(await until(() => acc.money(), 300), 300, 'and saves itself, too');
      // the PC is still running: the older one asks, and nothing was replaced
      await later(p, 250); await p.waitForFunction(() => said.length); same(await acc.money(), 300, 'the PC replaces nothing'); await mash(p, () => asked.length > 0 && G.autosave.state === 'armed', null, 'PLAY ON HERE'); same(await until(() => acc.money(), 250), 250, 'the player chose this one'); ok((await acc.kept()).includes(300), "and the phone's can be brought back");
      // now the phone finds out, and its player takes the other one
      await later(q, 350); await q.waitForFunction(() => said.length); await q.evaluate(() => { window.old = true; }); for (let i = 0; i < 200 && await q.evaluate(on => { if (window.old) G.input.injected.a = on; return !!window.old; }, i % 2 === 0).catch(() => true); i++) await wait(35);
      await q.waitForFunction(playing); same(await q.evaluate(() => [G.state.money, G.autosave.state]), [250, 'armed'], 'LOAD THE OTHER: straight on from it'); ok((await acc.kept()).includes(350), 'with its own kept'); await later(q, 400); same(await until(() => acc.money(), 400), 400, 'and goes on saving itself'); await pc.close(); await ph.close();
    },
    async 'new game'() {
      const acc = await account('Neuling'), ctx = await device(acc), p = await open(ctx, null); await p.evaluate(() => { G.newGameIntro = null; }); const begin = pp => pp.evaluate(s => { G.engine.scenes.length = 0; G.engine.tasks.length = 0; G.scriptRunning = 0; G.state = G.newState(); G.autosave.begin(true); Object.assign(G.state, s, { party: [new G.Mon('PIDGEY', 5)] }); G.startGame(G.state); }, { name: 'NEU', trainerId: 99, map: 'PalletTown', x: 5, y: 7, money: 11, edition: 'red' });
      await begin(p); await p.waitForFunction(() => G.autosave.state === 'armed'); await later(p, 12); same(await until(() => acc.money(), 12), 12, 'the first game ever saves itself'); await p.close();
      const q = await open(ctx, null); await begin(q); await wait(400); await later(q, 13); await wait(400); same([await acc.money(), await q.evaluate(() => G.loadSave('red').money), await q.evaluate(() => G.autosave.state)], [12, 12, 'off'], 'another NEW GAME leaves it alone');
      await q.evaluate(() => { G.saveGame(); G.spawnScript(G.cloudAfterSave()); }); same(await until(() => acc.money(), 13), 13, 'until SAVE'); ok((await acc.kept()).includes(12), 'and even then it can be brought back'); await later(q, 14); same(await until(() => acc.money(), 14), 14, 'and from then on it saves itself'); await ctx.close();
    },
    // a trade while something is still on its way, and a phone that is put away
    async slow() {
      const acc = await account('Langsam'); let at = (await acc.put(game({ money: 100, map: 'SocialZone', x: 8, y: 10 }), null)).updatedAt; const b = (await acc.put(game({ name: 'BLAU', edition: 'blue', map: 'SocialZone', x: 12, y: 11 }), null)).updatedAt;
      const ctx = await device(acc), p = await start(ctx); let open_ = 0, most = 0; await p.route('**/api/save?edition=red', async r => { if (r.request().method() === 'PUT') await wait(1200); await r.continue(); });
      const put = r => r.method() === 'PUT' && /save/.test(r.url()); p.on('request', r => { if (put(r)) most = Math.max(most, ++open_); }); p.on('requestfinished', r => { if (put(r)) open_--; });
      await later(p, 200); await p.waitForFunction(() => G.autosave.state === 'sending'); await p.evaluate(() => { window.r = undefined; G.spawnScript((function* () { window.r = yield* G.cloud.commitSave(); })()); }); await p.waitForFunction(() => window.r !== undefined); same(await p.evaluate(() => said), [], 'a trade waits its turn: no quarrel with itself'); same(most, 1, 'never two at once');
      const c5 = await device(acc, PHONE), blue = await open(c5, null); await blue.waitForFunction(() => G.hasSave('blue')); await blue.evaluate(() => G.edition.select('blue')); await play(blue); await blue.evaluate(() => { const t = Date.now(); window.skew = 0; G.autosave.env.now = () => t + skew; G.ow.load('PalletTown', 5, 6, 'down'); }); await blue.waitForFunction(() => G.lounge.net.state === 'offline'); // runs on the phone
      const t = await p.evaluate(async ([at, b]) => G.cloud.api('trade/self', 'POST', { op: 'op-slow-1', edition: 'red', at, slot: 0, twin: { at: b, slot: 0 } }), [await p.evaluate(() => window.r), b]); same(t.state, 'done', 'and its version is the right one'); await ctx.close();
      await blue.waitForFunction(() => G.autosave.state === 'armed'); await later(blue, 999, 40000); await blue.waitForFunction(() => said.some(t => /inzwischen auf einem anderen Gerät getauscht/.test(t))); await blue.evaluate(() => { window.old = true; }); for (let i = 0; i < 200 && await blue.evaluate(on => { if (window.old) G.input.injected.a = on; return !!window.old; }, i % 2 === 0).catch(() => true); i++) await wait(35);
      await blue.waitForFunction(() => window.G && G.ow); await play(blue, 'the POKéMON that came says hello'); same(await blue.evaluate(() => [G.edition.current(), G.state.swaps, G.state.money === 999]), ['blue', 1, false], 'the game that was traded with elsewhere goes on from after the trade'); await wait(300); same((await acc.get('blue')).save.save.swaps, 1, 'and stays that way'); await c5.close();
      // the reply gets lost: the next one still isn't a quarrel
      const c2 = await device(acc), q = await start(c2); let n = 0; await q.route('**/api/save?edition=red', async r => { if (r.request().method() === 'PUT' && !n++) { await r.fetch(); return r.abort(); } return r.continue(); }); await later(q, 210); await wait(300); same(await acc.money(), 210, 'it arrived'); await later(q, 220); same(await until(() => acc.money(), 220), 220, 'and so does the next'); same(await q.evaluate(() => asked.length), 0, 'without a question'); await c2.close();
      const c3 = await device(acc, PHONE), h = await start(c3); await h.evaluate(() => G.autosave.env.tell(G.T("The family computer can't be reached. Your game is saved on this device and sent later."))); await wait(400); await shot(h, 'toast-phone'); same(await h.evaluate(() => { const b = document.getElementById('cloud-toast').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; }), true, 'a long hint fits a phone'); await h.evaluate(() => { G.state.money = 230; Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await h.close(); same(await until(() => acc.money(), 230), 230, 'a phone that is put away sends its last moment, though the page is gone'); await c3.close();
      // SAVE in another tab
      const c4 = await device(acc), one = await start(c4), two = await start(c4); await later(one, 240); await until(() => acc.money(), 240); await later(two, 250); await two.waitForFunction(() => G.autosave.state === 'conflict'); await wait(200); await shot(two, 'other-tab'); same([await acc.money(), await two.evaluate(() => document.getElementById('cloud-toast').textContent.slice(0, 42))], [240, 'Dieses Spiel ist auch in einem anderen Tab'], 'two tabs: the second one stops and says so'); await c4.close();
    },
  };
  // an iPhone with a slow processor and everything caught: no picture comes late because of a save. Measured with nothing else running
  // a page from before MEWTWO's egg: it can't read a save that has one, so it says so and leaves the account alone
  scenarios['old page'] = async () => {
    const acc = await account('Altgeraet'), at = (await acc.put(game({ money: 100 }), null)).updatedAt, ctx = await device(acc), p = await open(ctx); await p.waitForFunction(() => G.hasSave('red'));
    const s = await p.evaluate(() => { const S = JSON.parse(G.slots.get('red', 'save')); S.party.push(JSON.parse(JSON.stringify(G.breeding.makeEgg(new G.Mon('MEWTWO', 70))))); S.money = 300; const { validSave } = G.saveTransfer; window.reads = validSave(S);
      G.saveTransfer.validSave = s => validSave(s) && ![...s.party, ...s.boxes.flat()].some(m => m.egg > 2560); return S; }); same([await p.evaluate(() => reads), s.party[1].species, s.party[1].egg], [true, 'MEW', 10240], 'this version reads it');
    const there = await acc.put({ ...s, savedAt: Date.now() }, at); same(there.ok, true, 'another device sends it'); await play(p); same(await p.evaluate(() => G.state.money), 100, 'the old page goes on with what it has');
    await later(p, 150, 40000); await wait(800); await later(p, 160, 40000); await p.waitForFunction(() => said.some(t => /nicht lesbar/.test(t))); same(await p.evaluate(() => [said.length, G.autosave.warns()]), [1, true], 'it says so once and shows the mark'); const now = await acc.get(); same([now.updatedAt, now.save.save.money, now.save.save.party[1].egg], [there.updatedAt, 300, 10240], 'the account keeps the egg');
    await mash(p, playing, null, 'the hint'); await p.evaluate(() => { said.length = 0; G.spawnScript((function* () { G.saveGame(); yield* G.cloudAfterSave(); })(), 'save'); }); await mash(p, () => said.length && G.engine.top() === G.ow && !G.scriptRunning, null, 'SAVE'); ok(await p.evaluate(() => said.some(t => /nicht lesbar/.test(t))), 'SAVE says it, too'); same((await acc.get()).updatedAt, there.updatedAt, 'also after saving by hand');
    same(await p.evaluate(() => G.loadSave('red').party.length), 1, 'and this device its own'); await p.close(); const q = await open(ctx, 1); await play(q); same([await q.evaluate(() => [asked.length, G.state.money, G.state.party.length > 1 && G.state.party[1].egg]), await acc.money()], [[1, 300, 10240], 300], 'loaded anew, it asks and goes on with the egg'); await ctx.close();
  };
  const speed = async () => {
      const acc = await account('Tempo'), ctx = await device(acc, PHONE), p = await open(ctx, null), cdp = await ctx.newCDPSession(p); await acc.put(game({}), null); await p.reload(); await p.waitForFunction(() => window.G && G.hasSave('red')); await play(p);
      await p.evaluate(() => { G.state.boxes = Array.from({ length: 12 }, () => []); Object.keys(G.DATA.species).filter(s => !G.DATA.species[s].glitch).slice(0, 151).forEach((s, i) => G.state.boxes[Math.floor(i / 20)].push(new G.Mon(s, 50))); G.noEncounters = true; });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); const t = await p.evaluate(async () => { const t = [], tick = G.autosave.tick; let skew = 0; G.autosave.env.now = () => Date.now() + skew; G.autosave.env.send = async () => ({ ok: true }); for (let i = 0; i < 40; i++) { skew += 31000; G.state.money = 5000 + i; const a = performance.now(); tick(); t.push(performance.now() - a); await new Promise(r => setTimeout(r, 25)); } return { t: t.sort((a, b) => a - b), money: G.loadSave('red').money, size: G.slots.get('red', 'save').length }; });
      console.log(`speed: ${(t.size / 1024).toFixed(0)} KB, 4x slower: ${t.t[20].toFixed(1)} ms, at most ${t.t[39].toFixed(1)} ms`); same(t.money, 5039, 'saved every time'); ok(t.t[35] < 16, 'within a picture: ' + t.t.slice(-6)); await ctx.close();
  };
  // the server goes away in the middle of a game, and comes back; by itself, as everyone else needs it
  const away = async () => {
    const acc = await account('Strom'), at = (await acc.put(game({ money: 100 }), null)).updatedAt, ctx = await device(acc), p = await start(ctx); await down(); await later(p, 200); await wait(300); await later(p, 210); await wait(300); same(await p.evaluate(() => [G.loadSave('red').money, G.autosave.warns()]), [210, false], 'saved here, and nothing to worry about yet');
    await later(p, 220, 130000); await wait(300); await later(p, 230); await p.waitForFunction(() => G.autosave.warns()); await wait(400); await shot(p, 'away'); ok(/Familien-Laptop ist nicht erreichbar/.test(await p.evaluate(() => document.getElementById('cloud-toast').textContent)), 'said after two minutes'); same(await p.evaluate(() => [said, asked]), [[], []], 'without stopping the game');
    await up(); await later(p, 240); same(await until(() => acc.money(), 240), 240, 'back again: sent'); await p.waitForFunction(() => !G.autosave.warns()); await down(); await later(p, 260); await wait(300); await p.close(); await up(); const q = await open(ctx, null); same(await until(() => acc.money(), 260), 260, 'closed before it could be sent: the next start does it'); await ctx.close();
  };
  await Promise.all(Object.keys(scenarios).filter(n => !ONLY || ONLY.split(',').includes(n)).map(async n => { const t = Date.now(); try { await scenarios[n](); } catch (e) { ok(false, n + ': ' + String(e.stack).slice(0, 500)); } console.log(n, ((Date.now() - t) / 1000).toFixed(1) + ' s'); }));
  if (!ONLY || ONLY === 'speed') { try { await speed(); } catch (e) { ok(false, 'speed: ' + String(e.stack).slice(0, 500)); } }
  if (!ONLY || ONLY === 'away') { const t = Date.now(); try { await away(); } catch (e) { ok(false, 'away: ' + String(e.stack).slice(0, 500)); } console.log('away', ((Date.now() - t) / 1000).toFixed(1) + ' s'); }
  same(errors, [], 'no errors in the pages');
  await browser.close(); await down(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(checks + ' checks, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log(e); if (srv) srv.kill(); process.exit(1); });
