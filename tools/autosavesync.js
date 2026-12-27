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
  };
  await Promise.all(Object.keys(scenarios).filter(n => !ONLY || ONLY.split(',').includes(n)).map(async n => { const t = Date.now(); try { await scenarios[n](); } catch (e) { ok(false, n + ': ' + String(e.stack).slice(0, 500)); } console.log(n, ((Date.now() - t) / 1000).toFixed(1) + ' s'); }));
  same(errors, [], 'no errors in the pages');
  await browser.close(); await down(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(checks + ' checks, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log(e); if (srv) srv.kill(); process.exit(1); });
