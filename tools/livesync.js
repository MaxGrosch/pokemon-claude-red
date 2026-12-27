// The family's live evening in real browsers with a real server: a PC, a phone and the scoreboard on a TV.
//   node tools/livesync.js [folder for screenshots] [board|evening]
// Needs Playwright with Chromium. The parts by themselves: tools/livetest.js (the game), tools/livetest.py (the server).
'use strict';
const { chromium, devices } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'livesync-')), SHOTS = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : '', ONLY = process.argv[3];
let bad = 0, checks = 0, srv; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const PORT = await freePort(), U = `http://127.0.0.1:${PORT}`, errors = [];
  const up = async () => { srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 't.db') }, stdio: 'ignore' }); for (let i = 0; i < 100; i++) try { await fetch(U); break; } catch (e) { await wait(100); } };
  const down = () => new Promise(r => { srv.once('exit', r); srv.kill('SIGTERM'); });
  await up(); const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] });
  const post = async (p, m, body, t) => (await fetch(U + '/api/' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body && JSON.stringify(body) })).json();
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };

  const scenarios = {
    // the scoreboard at every size and with every number of rows: nothing cut off, nothing on top of something else
    async board() {
      const NAMES = ['Anna', 'Tom', 'Oma Gerda', 'Maximilian-Alexander', 'Jörg Peter', 'Eva', 'Papa'], MAPS = ['PalletTown', 'CeruleanGym', 'SaffronCity', 'Route3', 'SaffronCity', 'CeladonMansionRoof', 'SocialZone', 'CinnabarIsland', 'IndigoPlateau', 'SaffronCity', 'Route3', 'Route22', 'SaffronCity', 'LavenderTown'];
      const OUT = { CeruleanGym: 'CeruleanCity', CeladonMansionRoof: 'CeladonCity' }, KINDS = [{ kind: 'caught', sp: 'BUTTERFREE' }, { kind: 'leader', cls: 'LT_SURGE' }, { kind: 'elite', cls: 'LORELEI' }, { kind: 'evolved', sp: 'IVYSAUR' }, { kind: 'dex', n: 50 }, { kind: 'hof', n: 1 }, { kind: 'starter', sp: 'SQUIRTLE' }];
      const data = n => { const who = i => ({ name: NAMES[i >> 1], edition: i % 2 ? 'blue' : 'red' });
        return { players: Array.from({ length: n }, (_, i) => ({ rank: i + 1, ...who(i), trainer: 'ROT', badges: Array.from({ length: 8 }, (_, k) => k < 8 - (i >> 1)), champion: i === 0, caught: 151 - i * 9, seen: 151, top: { level: 80, species: 'GLURAK' }, minutes: 7463 - i * 500, savedAt: new Date(Date.now() - i * 1500000).toISOString() })),
          who: Array.from({ length: n }, (_, i) => ({ who: i, ...who(i), look: {}, map: MAPS[i], out: OUT[MAPS[i]] || MAPS[i], x: null, y: null, away: i === 3 })).filter((_, i) => i !== 1), news: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, ...who((i * 3) % n), age: (14 - i) * 700, ...KINDS[i % 7] })) }; };
      const SIZES = { fullhd: { viewport: { width: 1920, height: 1080 } }, browser: { viewport: { width: 1920, height: 950 } }, hd: { viewport: { width: 1280, height: 720 } }, laptop: { viewport: { width: 1440, height: 789 } }, uhd: { viewport: { width: 3840, height: 2160 } }, tablet: { viewport: { width: 820, height: 1180 } }, phone: devices['iPhone 13'] };
      await Promise.all(Object.entries(SIZES).map(async ([size, opts]) => {
        const ctx = await browser.newContext(opts), tv = !['tablet', 'phone'].includes(size);
        for (const n of [0, 1, 5, 10, 14]) {
          const p = await ctx.newPage(), at = `${size} ${n}`; p.on('pageerror', e => errors.push(at + String(e)));
          await p.addInitScript(d => { window.sockets = []; window.WebSocket = class { constructor() { sockets.push(this); setTimeout(() => { this.onopen(); this.say([{ t: 'welcome', last: 14, me: null }, { t: 'news', l: d.news }, { t: 'who', l: d.who }]); }, 30); } send() {} close() {} say(l) { this.onmessage({ data: JSON.stringify(l) }); } };
            const real = window.fetch; window.fetch = (u, o) => String(u).startsWith('/api/scoreboard') ? Promise.resolve(new Response(JSON.stringify({ ok: true, players: d.players }))) : real(u, o); }, data(n || 1) && (n ? data(n) : { players: [], who: [], news: [] }));
          await p.goto(U + '/scoreboard'); await p.waitForFunction(() => document.querySelector('#state').className === 'live' && document.querySelector('#where').offsetWidth && document.querySelector('#map img').complete); await wait(150);
          const r = await p.evaluate(() => {
            const box = e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, text: e.textContent.trim().slice(0, 30) }; }, all = q => [...document.querySelectorAll(q)].filter(e => e.offsetParent !== null), cut = [];
            for (const e of all('td, .name, .now, #note, #list .text, #list small, h1, #state, th, #nobody')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') cut.push(e.className + ' ' + e.tagName + ':' + e.textContent.slice(0, 40));
            const texts = all('td, small, span, li, th, p, h1, h2, b').filter(e => [...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()) && e.offsetWidth && !e.closest('svg'));
            return { scroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight], panels: all('.panel').map(box), inside: all('.panel').map(e => [e.id, e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), plates: all('.plate').map(box), map: box(document.querySelector('#map')), rows: all('tbody tr').length, news: all('#list li').length, nobody: document.querySelector('#nobody').textContent,
              font: Math.min(...texts.map(e => parseFloat(getComputedStyle(e).fontSize))), smallest: texts.filter(e => parseFloat(getComputedStyle(e).fontSize) < 23.5).map(e => e.className + e.tagName).slice(0, 5), cut, page: document.querySelector('#page').textContent, w: innerWidth, h: innerHeight, rows3: all('tbody tr').map(box), note: box(document.querySelector('#note')) };
          });
          const hit = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1, clash = l => l.some((a, i) => l.some((b, k) => k > i && hit(a, b)));
          same(r.plates.length, data(n || 1).who.filter(w => n && w.map !== 'SocialZone').length, at + ': everyone on the map'); ok(!clash(r.panels) && !clash(r.plates) && !clash([...r.rows3, ...(n ? [r.note] : [])]), at + ': nothing overlaps'); ok(r.scroll[0] <= 0, at + ': no sideways scrolling ' + r.scroll); ok(r.plates.every(b => b.l >= r.map.l - 1 && b.r <= r.map.r + 1 && b.t >= r.map.t - 1 && b.b <= r.map.b + 1), at + ': plates on the map'); ok((r.map.r - r.map.l) % 158 < 0.5 || size === 'phone', at + ': whole pixels');
          if (tv) { ok(r.scroll[1] <= 0 && r.panels.every(b => b.l >= r.w * .049 && b.r <= r.w * .951 && b.t >= r.h * .049 && b.b <= r.h * .951), at + ': on one screen, away from the edge'); ok(r.inside.every(x => x[1] <= 1 && x[2] <= 1), at + ': fits ' + JSON.stringify(r.inside)); same(r.rows, Math.min(n, 10), at + ': rows'); ok(r.news >= (!n ? 1 : r.nobody ? 2 : 3), at + ': news ' + r.news); if (r.h === 1080) ok(r.font >= 23.5, at + ': to be read from the sofa: ' + r.font + r.smallest); }
          else same(r.rows, n, at + ': rows'); ok(!r.cut.filter(c => !/Maximilian/.test(c)).length, at + ': whole texts ' + r.cut.slice(0, 4)); same(r.page, tv && n > 10 ? 'Seite 1 von 2' : '', at + ': pages'); await shot(p, `board-${size}-${n}`);
          if (size === 'fullhd' && n === 5) { await p.evaluate(() => sockets[0].say([{ t: 'news', l: [{ id: 15, name: 'Tom', edition: 'red', age: 0, kind: 'caught', sp: 'MEW' }] }])); same(await p.evaluate(() => [document.querySelectorAll('.plate.shine').length, document.querySelector('#list li.shine .text').textContent]), [1, 'Tom hat MEW gefangen!'], 'new ones shine'); await shot(p, 'board-shine'); await wait(5300); same(await p.locator('.shine').count(), 0, 'for five seconds'); }
          if (size === 'fullhd' && n === 14) { await wait(12200); same(await p.evaluate(() => [document.querySelectorAll('tbody tr').length, document.querySelector('#page').textContent]), [4, 'Seite 2 von 2'], 'turns the page'); }
          await p.close();
        }
        await ctx.close();
      }));
    },
    async evening() {
      const account = async name => post('account/signup', 'POST', { email: name, password: 'geheim123' });
      const device = async (acc, opts = { viewport: { width: 960, height: 540 } }) => { const ctx = await browser.newContext(opts); await ctx.addInitScript(a => { if (!localStorage.getItem('claudered_account')) localStorage.setItem('claudered_account', JSON.stringify(a)); }, { id: acc.id, email: acc.email, token: acc.token, synced: null }); return ctx; };
      const game = async (ctx, ed, name, map, x, y) => { const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(String(e))); await p.goto(U); await p.waitForFunction(() => window.G && G.engine.top()); await begin(p, ed, name, map, x, y); return p; };
      const begin = (p, ed, name, map, x, y) => p.evaluate(([ed, name, map, x, y]) => { G.edition.select(ed); G.engine.scenes.length = 0; G.engine.tasks.length = 0; G.scriptRunning = 0; const s = G.state = G.newState(); Object.assign(s, { edition: ed, name, trainerId: 77, lastOutdoor: 'CeruleanCity' }); s.flags.EVENT_GOT_STARTER = true; s.party = [new G.Mon('SQUIRTLE', 12)]; s.visited = {}; G.startGame(s); G.ow.load(map, x, y, 'down'); G.noEncounters = true; }, [ed, name, map, x, y]);
      const anna = await account('Anna Lena'), tom = await account('Tom'), pcCtx = await device(anna), phoneCtx = await device(tom, devices['iPhone 13']);
      const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); tv.on('pageerror', e => errors.push('tv ' + e)); await tv.goto(U + '/scoreboard'); await tv.waitForFunction(() => document.querySelector('#state').className === 'live');
      const [pc, phone] = await Promise.all([game(pcCtx, 'red', 'ROT', 'PalletTown', 5, 6), game(phoneCtx, 'blue', 'BLAU', 'CeruleanCity', 20, 20)]);
      for (const p of [pc, phone]) { await p.waitForFunction(() => G.live.net.who.length === 2); same(await p.evaluate(() => G.live.net.who.map(w => [w.name, w.edition, w.map])), [['Anna Lena', 'red', 'PalletTown'], ['Tom', 'blue', 'CeruleanCity']], 'they see each other'); }
      const plates = () => tv.evaluate(() => [...document.querySelectorAll('.plate')].map(e => e.textContent)); await tv.waitForFunction(() => document.querySelectorAll('.plate').length === 2); same(await plates(), ['RAnna Lena', 'BTom'], 'and the TV sees both');
      // a success on the PC, read on the phone and the TV
      await pc.evaluate(() => { G.achieve('leader_MISTY', 'leader', { cls: 'MISTY', badge: 'CASCADEBADGE', gym: 1 }); }); await phone.waitForFunction(() => G.live.strip.showing); same(await phone.evaluate(() => G.live.strip.showing.text), 'Anna Lena hat MISTY besiegt!', 'on the phone'); await wait(400); await shot(phone, 'phone-news');
      await tv.waitForFunction(() => /MISTY/.test(document.querySelector('#list').textContent)); ok(true, 'on the TV'); await shot(tv, 'tv'); ok(!(await pc.evaluate(() => G.live.strip.showing || G.live.strip.waiting.length)), 'not on your own');
      // SAVE: the ranking follows by itself, long before the next look in 60 seconds
      same(await tv.locator('tbody tr').count(), 0, 'nobody has saved yet'); const save = p => p.evaluate(() => { G.saveGame(); G.say = function* () {}; G.ask = function* () { return true; }; G.spawnScript(G.cloudAfterSave()); }); await save(pc); await tv.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, null, { timeout: 8000 }); ok(/ALABASTIA/.test(await tv.locator('tbody').textContent()), 'in the ranking, and where');
      // fast text and double speed go on working: only the SOCIAL ZONE holds them back
      same(await pc.evaluate(() => { G.state.options.turbo = true; const n = G.tempo.steps(); G.state.options.turbo = false; return n > 1; }), true, 'double speed while connected');
      // the screen on the phone, by touch
      await phone.evaluate(() => { G.spawnScript(G.live.screen()); }); await phone.waitForFunction(() => G.engine.top().constructor.name === 'FamilyScreen'); await wait(200); await shot(phone, 'phone-family');
      const tap = (x, y) => phone.evaluate(([x, y]) => { const c = document.querySelector('canvas').getBoundingClientRect(); return [c.left + x / 320 * c.width, c.top + y / 180 * c.height]; }, [x, y]).then(([a, b]) => phone.touchscreen.tap(a, b)).then(() => wait(250)), scr = f => phone.evaluate(f);
      await tap(230, 52); same(await scr(() => [G.engine.top().at(), G.engine.top().news]), [1, false], 'a row by touch'); await tap(200, 166); ok(await scr(() => G.engine.top().news), 'A by touch'); await tap(300, 166); await wait(200); ok(await scr(() => G.engine.top() === G.ow), 'B by touch');
      // indoors, away, back at the title screen
      await phone.evaluate(() => { G.ow.load('CeruleanGym', 4, 10, 'up'); G.state.lastOutdoor = 'CeruleanCity'; }); await pc.waitForFunction(() => G.live.net.who.some(w => w.map === 'CeruleanGym' && w.out === 'CeruleanCity')); ok(true, 'indoors');
      // the other edition on a second device: the trade knows it's running. Leaving the game ends that
      const second = await game(await device(anna), 'blue', 'BLAU', 'SocialZone', 9, 11); await save(second); await second.waitForFunction(() => G.live.net.state === 'online' && !G.scriptRunning); await wait(500); await second.evaluate(() => G.ow.load('PalletTown', 5, 6, 'down')); await wait(1500); const running = async () => (await post('twin?edition=red', 'GET', null, anna.token)).twin.running; same(await running(), true, 'BLUE is running'); same(await pc.evaluate(() => G.live.net.who.filter(w => w.name === 'Anna Lena').length), 2, 'two entries');
      await second.evaluate(() => { G.engine.scenes.length = 0; G.engine.push(new (class { update() {} draw() {} })()); }); await pc.waitForFunction(() => G.live.net.who.length === 2); same(await running(), false, 'left for the title screen'); await second.close();
      // the server goes away and comes back: the games go on, nothing is lost
      await down(); await pc.waitForFunction(() => G.live.net.state !== 'online'); await tv.waitForFunction(() => document.querySelector('#state').className === 'gone', null, { timeout: 15000 }); await shot(tv, 'tv-gone'); ok(await tv.evaluate(() => /Stand von \d\d:\d\d/.test(document.querySelector('#note').textContent)), 'the TV says how old its picture is');
      await pc.evaluate(() => { G.achieve('elite_LANCE', 'elite', { cls: 'LANCE' }); }); const f = await pc.evaluate(() => G.frame); await wait(300); ok(await pc.evaluate(() => G.frame) > f, 'the game goes on'); await up();
      await phone.waitForFunction(() => G.live.net.news.some(n => n.cls === 'LANCE'), null, { timeout: 40000 }); await tv.waitForFunction(() => document.querySelector('#state').className === 'live' && /SIEGFRIED/.test(document.querySelector('#list').textContent), null, { timeout: 40000 }); ok(true, 'reported afterwards');
      same(await phone.evaluate(() => G.live.net.news.map(n => n.cls)), ['LANCE', 'MISTY'], 'each one once'); await wait(300); same(await tv.locator('#list li').count(), 2, 'also on the TV');
      await phone.close(); await tv.waitForFunction(() => document.querySelectorAll('.plate').length === 1, null, { timeout: 20000 }); ok(true, 'closing the tab removes you'); await pcCtx.close();
    },
  };
  await Promise.all(Object.entries(scenarios).filter(([n]) => !ONLY || n === ONLY).map(async ([n, f]) => { try { await f(); } catch (e) { ok(false, n + ': ' + String(e.stack).slice(0, 600)); } }));
  same(errors, [], 'no errors in any page'); await browser.close(); await down(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${checks} checks, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ERROR', e); if (srv) srv.kill(); process.exit(1); });
