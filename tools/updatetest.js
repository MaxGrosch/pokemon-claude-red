// The notice of a new version (src/game/update.js) in a real browser with the family server.
//   node tools/updatetest.js [folder for screenshots]
// Needs Playwright with Chromium.
'use strict';
const { chromium, devices } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'updatetest-')), SHOTS = process.argv[2];
let bad = 0, checks = 0, srv; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);

(async () => {
  const PORT = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }), U = `http://127.0.0.1:${PORT}/`, errors = [];
  srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 't.db') }, stdio: 'ignore' });
  for (let i = 0; ; i++) try { await fetch(U); break; } catch (e) { if (i > 100) throw e; await new Promise(r => setTimeout(r, 100)); }
  const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] });
  const account = async name => (await fetch(U + 'api/account/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: name, password: 'geheim123' }) })).json();
  const saved = async a => (await (await fetch(U + 'api/save', { headers: { Authorization: 'Bearer ' + a.token } })).json()).save;

  // a page whose server says there's something new as soon as `news.on` is set
  async function open(acc) {
    const news = { on: false, fail: false }, ctx = await browser.newContext(devices['Pixel 7']);
    if (acc) await ctx.addInitScript(a => { if (!localStorage.getItem('claudered_account')) localStorage.setItem('claudered_account', JSON.stringify(a)); }, { token: acc.token, id: acc.id, email: acc.email, slots: { red: { synced: null, cloudAt: null }, blue: { synced: null, cloudAt: null } } });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
    await p.route('**/version.json', r => news.fail ? r.fulfill({ status: 502, body: 'x' }) : news.on ? r.fulfill({ json: { version: 'new' } }) : r.continue());
    await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); await p.evaluate(() => { window.old = true; G.noEncounters = true; }); return Object.assign(p, { news });
  }
  // straight into a game; ready: one that saves itself
  const play = (p, ready) => p.evaluate(ready => {
    G.engine.scenes.length = 0; G.engine.tasks.length = 0; G.scriptRunning = 0; G.fadeLevel = 0;
    const S = G.newState(); Object.assign(S, { name: 'ROT', trainerId: 7, map: 'PalletTown', x: 5, y: 7, money: 100, edition: 'red' }); S.party = [new G.Mon('CHARMANDER', 12)]; G.startGame(S);
    if (ready) return G.autosave.env.vacant().then(v => { if (!v) throw Error('not vacant'); G.autosave.arm(); });
  }, ready);
  const notice = p => p.evaluate(() => { const b = document.getElementById('update'); return b.hidden ? null : b.querySelector('b').textContent; });
  const check = async p => { await p.evaluate(() => G.update.check()); await p.waitForTimeout(50); }, reloaded = p => p.waitForFunction(() => window.G && !window.old && G.engine.top(), null, { timeout: 9000 }).then(() => true, () => false);
  const money = p => p.evaluate(() => { const s = G.loadSave(); return s && s.money; });

  const tests = {
    async title() {
      const p = await open(); await p.evaluate(() => { G.engine.scenes.length = 0; G.engine.tasks.length = 0; G.titleScreen(); }); await p.waitForTimeout(300);
      await check(p); same(await notice(p), null, 'nothing new'); p.news.fail = true; await check(p); same(await notice(p), null, 'the server is away'); p.news.fail = false; p.news.on = true; await check(p);
      same(await notice(p), 'Tippen zum Laden', 'on the title'); p.news.on = false; await check(p); same(await notice(p), null, 'the old version is back'); p.news.on = true;
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(300); ok(await notice(p), 'coming back asks the server');
      await p.tap('#update .go'); ok(await reloaded(p), 'nothing to save: loads at once'); await p.context().close();
    },
    async autosave() {
      const acc = await account('Anna'), p = await open(acc); await play(p, true); p.news.on = true; await check(p); same(await notice(p), 'Tippen zum Laden', 'while walking around');
      await p.evaluate(() => { window.seen = []; const u = G.input.update; G.input.update = () => { u(); for (const b of G.input.BTN) if (G.input.pressed[b]) seen.push(b); if (G.pointer.pressed) seen.push('pointer'); }; });
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'update.png') });
      await p.tap('#update .x'); same(await notice(p), null, 'put off'); await check(p); same(await notice(p), null, 'and stays away'); same(await p.evaluate(() => seen), [], 'the game notices nothing');
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(100); ok(await notice(p), 'until the player comes back');
      await p.evaluate(() => { G.scriptRunning++; }); await p.waitForTimeout(700); same(await notice(p), null, 'not over a text'); await p.evaluate(() => { G.scriptRunning--; G.engine.push({ update() {}, draw() {} }); }); await p.waitForTimeout(700); same(await notice(p), null, 'nor over another screen');
      await p.evaluate(() => { G.engine.pop(); G.state.money = 4711; }); await p.waitForTimeout(700); p.news.on = false;
      await p.tap('#update .go'); ok(await reloaded(p), 'saves and loads'); same(await money(p), 4711, 'saved here'); same((await saved(acc)).save.money, 4711, 'and in the account'); await check(p); same(await notice(p), null, 'the new page is content'); await p.context().close();
    },
    async slow() { // the account doesn't answer: this browser has it, the new page sends it
      const acc = await account('Tom'), p = await open(acc); await play(p, true); p.news.on = true; await check(p); let held = true;
      await p.route('**/api/save*', r => held && r.request().method() === 'PUT' ? undefined : r.continue()); await p.evaluate(() => { G.state.money = 815; });
      await p.tap('#update .go'); await p.waitForTimeout(200); same(await notice(p), 'Wird gesichert...', 'says so'); held = false; ok(await reloaded(p), "doesn't wait forever"); same(await money(p), 815, 'saved here');
      let s; for (let i = 0; i < 30 && !(s = await saved(acc)); i++) await p.waitForTimeout(100); same(s && s.save.money, 815, 'sent by the new page'); await p.context().close();
    },
    async guest() { // no account: nothing saves itself
      const p = await open(); await play(p); p.news.on = true; await check(p); await p.tap('#update .go'); await p.waitForTimeout(1500); same([await notice(p), await p.evaluate(() => window.old)], ['Trotzdem laden', true], 'asks first'); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'update-unsaved.png') });
      await p.waitForTimeout(8500); same(await notice(p), 'Tippen zum Laden', 'a while later it asks again');
      await p.evaluate(() => { G.state.money = 99; G.writeSave(G.packSave()); }); await p.tap('#update .go'); ok(await reloaded(p), 'after SAVE it just loads'); same(await money(p), 99, 'the save is there');
      await p.evaluate(() => { window.old = true; }); await play(p); await check(p); await p.tap('#update .go'); await p.waitForTimeout(1500); await p.tap('#update .go'); ok(await reloaded(p), 'a second tap loads anyway'); await p.context().close();
    },
  };
  await Promise.all(Object.entries(tests).map(([name, f]) => f().catch(e => ok(false, `${name}: ${e.stack}`))));
  same(errors, [], 'no errors on the page'); await browser.close();
  console.log(checks + ' checks, ' + bad + ' failed');
})().catch(e => { bad++; console.error(e); }).finally(() => { if (srv) srv.kill('SIGTERM'); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(bad ? 1 : 0); });
