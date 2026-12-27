// Two editions, accounts and a browser: logging in and out, changing players and devices, a server that's away. Starts the
// family server with a throwaway database and drives the real page:  node tools/editionsync.js [folder for screenshots]
// Needs Playwright with Chromium.
'use strict';
const { chromium } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'editionsync-')), SHOTS = process.argv[2];
let bad = 0, checks = 0; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const wait = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

let srv;
(async () => {
  const PORT = await freePort(), U = `http://127.0.0.1:${PORT}`;
  const up = async () => { srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 'data', 't.db') }, stdio: 'ignore' }); for (let i = 0; i < 100; i++) try { await fetch(U); return; } catch (e) { await wait(100); } throw new Error('no server'); };
  const down = () => new Promise(r => { srv.once('exit', r); srv.kill(); });
  const post = async (p, m, body, t) => (await fetch(U + '/api/' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body && JSON.stringify(body) })).json();
  await up();
  const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] }), errors = [];
  // a device: its own storage; the title menu is open
  async function device() {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } }), p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => errors.push(String(e)));
    const d = { p, ctx };
    d.open = async () => { await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); await p.waitForTimeout(400);
      await p.evaluate(() => { window.said = []; const say = G.say, ask = G.ask; G.say = function* (t) { said.push(t); }; G.ask = function* (t) { said.push(t); return window.answer !== false; }; const choose = G.choose; G.choose = function* (l, o) { return Array.isArray(l[0]) ? (said.push(l.join(' / ')), window.answer === false ? 1 : 0) : yield* choose(l, o); }; window.realSay = say;
        window.run = gen => new Promise((res, rej) => G.spawnScript((function* () { try { res(yield* gen); } catch (e) { rej(e); } })(), 'test')); }); };
    d.run = (f, a) => { let h; const at = new Error('hangs: ' + String(f).slice(0, 90)); return Promise.race([p.evaluate(f, a), new Promise((_, no) => { h = setTimeout(() => no(at), 12000); })]).finally(() => clearTimeout(h)); };
    // choose rows of the menus a script opens, by text
    d.menu = async (script, ...rows) => { await d.run(({ script, rows }) => { said.length = 0; const choose = G.choose; G.choose = function* (items) { const want = rows.shift(); const i = items.findIndex(x => String(x).startsWith(want)); if (want === undefined || i < 0) throw new Error('no row ' + want + ' in ' + items); return i; }; return run((0, eval)('(' + script + ')')()).finally(() => { G.choose = choose; }); }, { script: String(script), rows }); return d.run(() => said.join(' | ')); };
    // the form moves the focus to the name a moment after it opens: typing before that can put the password in the wrong field
    d.login = async (name, mode = 'login') => { const done = d.menu(() => G.cloudMenu(), mode === 'login' ? 'LOG IN' : 'CREATE ACCOUNT'); await p.waitForSelector('#acct:not([hidden])'); await p.waitForFunction(() => document.activeElement && document.activeElement.name === 'email'); await p.fill('input[name=email]', name); await p.fill('input[name=password]', 'geheim123'); await p.click('#acct-go'); return done; };
    d.logout = () => d.menu(() => G.cloudMenu(), 'LOG OUT');
    d.edition = ed => d.menu(() => G.editionMenu(), ed === 'red' ? 'ROTE' : 'BLAUE');
    // play a game in the chosen edition and SAVE it, the way the START menu does
    d.save = async (name, badges = 0) => { await d.run(({ name, badges }) => { said.length = 0; G.state = G.loadSave() || G.newState(); G.state.name = name; G.state.badges = G.BADGES.slice(0, badges); G.saveGame(); return run(G.cloudAfterSave()); }, { name, badges }); return d.run(() => { G.state = null; return said.join(' | '); }); };
    d.offline = (name) => d.run(name => { G.state = G.loadSave() || G.newState(); G.state.name = name; G.saveGame(); G.state = null; }, name); // saved here, never sent
    d.has = () => d.run(() => ['red', 'blue'].map(ed => { const s = G.loadSave(ed); return s ? s.name : null; }));
    await d.open(); return d;
  }
  const tokens = {}; // one login each: the server only allows 30 in 15 minutes
  const server = async name => { const t = tokens[name] = tokens[name] || (await post('account/login', 'POST', { email: name, password: 'geheim123' })).token; return Promise.all(['red', 'blue'].map(async ed => { const r = await post('save?edition=' + ed, 'GET', null, t); return r.save && r.save.save.name; })); };

  // ---- one player, two editions, two devices
  const pc = await device();
  same(await pc.run(() => G.edition.selected()), 'red', 'RED is the default');
  await pc.login('Max', 'signup'); await pc.save('MAXR', 2); await pc.edition('blue'); same(await pc.has(), ['MAXR', null], 'BLUE starts empty');
  await pc.save('MAXB', 5); same(await server('Max'), ['MAXR', 'MAXB'], 'both are on the server'); same(await pc.has(), ['MAXR', 'MAXB'], 'and on the PC');
  await pc.open(); same(await pc.run(() => G.edition.selected()), 'blue', 'the device remembers the edition');
  if (SHOTS) { await pc.p.keyboard.press('Enter', { delay: 80 }); await pc.p.waitForTimeout(500); await pc.p.screenshot({ path: path.join(SHOTS, 'title-blue.png') }); await pc.open(); }
  const phone = await device();
  let told = await phone.login('Max'); same(await phone.has(), ['MAXR', 'MAXB'], 'the login brings both'); ok(/^Willkommen zurück/.test(told) && !/nicht erreichbar/.test(told), told);
  await phone.save('MAXR2'); await pc.open(); await pc.p.waitForTimeout(500); same(await pc.has(), ['MAXR2', 'MAXB'], 'progress on the phone reaches the PC, also for the edition not on the screen');
  // both devices play on: asked before anything is replaced, and only that edition
  await phone.edition('blue'); await phone.save('PHONE'); await pc.run(() => { answer = false; window.old = true; }); pc.save('PC').catch(() => {}); await pc.p.waitForFunction(() => !window.old && window.G && G.ow && G.state); same(await pc.p.evaluate(() => [G.edition.current(), G.state.name]), ['blue', 'PHONE'], "the other one: this device goes on with it"); same(await server('Max'), ['MAXR2', 'PHONE'], 'and the account keeps it');
  await phone.save('PHONE2'); await pc.open(); await pc.p.waitForTimeout(400); await phone.save('PHONE3'); told = await pc.save('PC'); ok(/Welcher Stand gilt.*PC, .*PHONE3, /.test(told), told); same(await server('Max'), ['MAXR2', 'PC'], 'this one: replaced');

  // ---- two players take turns in one browser
  told = await pc.logout(); same(await pc.has(), [null, null], 'logging out takes both along'); ok(/sicher im Account/.test(told), told);
  await pc.login('Anna', 'signup'); same(await pc.has(), [null, null], 'Anna starts with nothing'); await pc.save('ANNAB'); await pc.edition('red'); await pc.save('ANNAR');
  await pc.logout(); await pc.login('Max'); same(await pc.has(), ['MAXR2', 'PC'], 'Max is back'); same(await server('Anna'), ['ANNAR', 'ANNAB'], "Anna's are safe");
  await pc.logout(); told = await pc.login('Neu', 'signup'); ok(/^Willkommen, NEU/.test(told), told); await pc.edition('blue'); await pc.save('NEUB'); await pc.edition('red'); await pc.logout(); told = await pc.login('Neu');
  ok(/BLAUE EDITION/.test(told) && /EDITIONSWECHSEL/.test(told), 'told where the game is: ' + told); await pc.logout();

  // ---- the server is away: nothing gets lost, whichever edition is on the screen
  await pc.login('Max'); await down();
  told = await pc.save('MAXR3'); ok(/nicht erreichbar/.test(told), told); await pc.edition('blue'); same(await pc.has(), ['MAXR3', 'PC'], 'switching works offline'); await pc.save('PC3');
  told = await pc.logout(); ok(/wartet hier/.test(told), told); same(await pc.has(), [null, null], 'both are set aside'); await up();
  await pc.login('Anna'); same(await pc.has(), ['ANNAR', 'ANNAB'], 'Anna can play meanwhile'); await pc.logout();
  told = await pc.login('Max'); same(await pc.has(), ['MAXR3', 'PC3'], 'both come back'); ok(/ROTE EDITION/.test(told) && /BLAUE EDITION/.test(told), told); same(await server('Max'), ['MAXR3', 'PC3'], 'and go to the account by themselves');
  await pc.save('PC4'); same(await server('Max'), ['MAXR3', 'PC4'], 'BLUE is sent'); await pc.edition('red'); await pc.offline('MAXR3'); await pc.edition('blue'); await pc.logout(); same(await server('Max'), ['MAXR3', 'PC4'], 'RED goes along with the logout, though BLUE was on the screen');

  // ---- games from before the login, and other people's
  const tab = await device(); await tab.offline('GAST'); await tab.edition('blue'); await tab.offline('GASTB');
  await tab.login('Tom', 'signup'); same(await server('Tom'), ['GAST', 'GASTB'], 'games played without an account can come along'); same(await tab.has(), ['GAST', 'GASTB'], 'and stay');
  await tab.logout(); await tab.offline('WER'); await tab.login('Max'); same(await tab.has(), ['MAXR3', 'PC4'], "a guest's game makes room"); await tab.logout(); same(await tab.has(), [null, 'WER'], 'and comes back');
  // the login ran out while a BLUE game of Tom's lies in the other slot; Max logs in from inside RED
  const mix = await device(); await mix.login('Tom'); await mix.run(() => { localStorage.removeItem('claudered_account'); for (const k of ['pkmn_pixel_red_save', 'claudered_owner']) localStorage.removeItem(k); }); await mix.open(); await mix.offline('MAXNEU');
  await mix.login('Max'); same(await mix.has(), ['MAXR3', 'PC4'], "Max never sees Tom's game"); same(await server('Tom'), ['GAST', 'GASTB'], "and Tom's account is untouched");
  // a browser that was logged in before there were editions
  const old = await device(), s = await post('account/login', 'POST', { email: 'Max', password: 'geheim123' });
  await old.run(r => { localStorage.setItem('claudered_account', JSON.stringify({ token: r.token, id: r.id, email: r.email, synced: null, cloudAt: r.saveAt })); }, s); await old.open(); await old.p.waitForTimeout(500); same(await old.has(), ['MAXR3', 'PC4'], 'an older login gets both');

  // ---- no room in the browser: all or nothing
  const full = await device(); await full.offline('GR'); await full.edition('blue'); await full.offline('GB');
  await full.run(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/blue_parked/.test(k)) throw new Error('full'); return set.call(this, k, v); }; });
  told = await full.login('Max'); ok(/keinen Platz/.test(told), told); same(await full.has(), ['GR', 'GB'], 'both guest games are where they were'); ok(await full.run(() => !G.cloud.email()), 'and nobody is logged in');

  if (SHOTS) {
    await pc.login('Max'); await pc.open(); const p = pc.p; await p.keyboard.press('Enter', { delay: 80 }); await p.waitForTimeout(500); await p.evaluate(() => { G.spawnScript(G.editionMenu(), 'e'); }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, 'edition-menu.png') });
    await p.goto(U + '/scoreboard'); await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, 'board.png') }); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the scoreboard fits a phone'); await p.screenshot({ path: path.join(SHOTS, 'board-phone.png') });
  }
  same(errors, [], 'no errors on the page');
  console.log(`${checks} checks, ${bad} failed`); await browser.close(); await down(); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('CRASH', e); if (srv) srv.kill(); process.exit(1); });
