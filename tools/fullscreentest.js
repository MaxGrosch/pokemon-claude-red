// The full screen button (src/game/fullscreen.js) and its place in the touch layout, in a real browser with the family server.
//   node tools/fullscreentest.js [folder for screenshots]
// Needs Playwright with Chromium.
'use strict';
const { chromium, devices } = require('playwright'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fullscreentest-')), SHOTS = process.argv[2];
let bad = 0, checks = 0, srv, stat; const ok = (c, what) => { checks++; if (!c) { bad++; console.log('FAIL', what); } };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const until = async (url, tries = 100) => { for (let i = 0; i < tries; i++) try { return await fetch(url); } catch (e) { await new Promise(r => setTimeout(r, 100)); } throw Error(url + ' does not answer'); };

(async () => {
  const PORT = await freePort(), PORT2 = await freePort(), U = `http://127.0.0.1:${PORT}/`, errors = [];
  srv = cp.spawn('python3', [path.join(__dirname, 'family.py'), 'start', '--port', PORT], { env: { ...process.env, CLAUDERED_DB: path.join(TMP, 't.db') }, stdio: 'ignore' });
  // the page as published, with its bar: any web server will do
  stat = cp.spawn('python3', ['-m', 'http.server', PORT2, '--bind', '127.0.0.1', '--directory', path.join(__dirname, '..')], { stdio: 'ignore' });
  await Promise.all([until(U), until(`http://127.0.0.1:${PORT2}/`)]);
  const browser = await chromium.launch({ args: ['--proxy-bypass-list=*'] });
  const phone = devices['Pixel 7'], { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const open = async (opts, init, url = U) => {
    const ctx = await browser.newContext(opts); if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e))); await p.goto(url); await p.waitForFunction(() => window.G && G.engine.top() && G.relayout);
    // every button and pointer press the game sees from here on
    await p.evaluate(() => { window.seen = []; const u = G.input.update; G.input.update = () => { u(); for (const b of G.input.BTN) if (G.input.pressed[b]) seen.push(b); if (G.pointer.pressed) seen.push('pointer'); }; });
    return p;
  };
  const state = p => p.evaluate(() => { const b = document.getElementById('fs-btn'), h = document.getElementById('fs-hint'); return { full: !!document.fullscreenElement, hidden: b.hidden, on: b.classList.contains('on'), label: b.getAttribute('aria-label'), hint: h.hidden ? null : h.querySelector('b').textContent }; });
  const settle = p => p.waitForTimeout(400), quiet = async (p, what) => same(await p.evaluate(() => [seen, G.input.BTN.filter(b => G.input.down[b])]), [[], []], what + ': the game notices nothing');

  const tests = {
    async toggle() {
      const p = await open(phone); const off = { full: false, hidden: false, on: false, label: 'Vollbild', hint: null }, on = { full: true, hidden: false, on: true, label: 'Vollbild beenden', hint: null };
      await p.evaluate(() => { const r = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = function (o) { window.asked = [this === document.documentElement, o, navigator.userActivation.isActive]; return r.call(this, o); }; });
      same(await state(p), off, 'at first'); await p.tap('#fs-btn'); await settle(p); same(await state(p), on, 'a tap');
      same(await p.evaluate(() => asked), [true, { navigationUI: 'hide' }, true], 'asked for the whole page, straight from the tap');
      await p.tap('#fs-btn'); await settle(p); same(await state(p), off, 'a second tap'); await quiet(p, 'tapping it');
      await p.tap('#fs-btn'); await settle(p); await p.evaluate(() => { window.laid = 0; const r = G.relayout; G.pageLayout = (l => c => { laid++; return l(c); })(G.pageLayout); });
      await p.evaluate(() => document.exitFullscreen()); await settle(p); same(await state(p), off, 'ended by the browser (back gesture)'); ok(await p.evaluate(() => laid > 0), 'laid out again');
      // a direction held while full screen starts and ends
      const c = await p.context().newCDPSession(p), d = await p.locator('#dpad').boundingBox(), touch = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', d.x + d.width - 12, d.y + d.height / 2); await p.waitForTimeout(100); ok(await p.evaluate(() => G.input.down.right), 'RIGHT is held');
      await p.evaluate(() => document.documentElement.requestFullscreen()); await settle(p); same(await p.evaluate(() => [!!document.fullscreenElement, G.input.BTN.filter(b => G.input.down[b])]), [true, []], 'full screen lets go of it');
      await touch('touchEnd'); await p.waitForTimeout(100); same(await p.evaluate(() => G.input.BTN.filter(b => G.input.down[b])), [], 'nothing sticks');
      await p.context().close();
    },
    async refused() {
      for (const [name, init] of [['a promise', () => { Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no')); }], ['an exception', () => { Element.prototype.requestFullscreen = () => { throw new TypeError('no'); }; }]]) {
        const p = await open(phone, init); await p.tap('#fs-btn'); await settle(p); const s = await state(p); same([s.full, s.on, s.hint], [false, false, 'Vollbild geht hier leider nicht.'], 'refused with ' + name); await p.tap('#fs-btn'); same((await state(p)).hint, null, 'gone again'); await p.context().close();
      }
    },
    async iphone() {
      const p = await open(iphone, () => { delete Element.prototype.requestFullscreen; });
      await p.tap('#fs-btn'); same((await state(p)).hint, 'Teilen → Zum Home-Bildschirm', 'no API: how to install it'); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'iphone-hint.png') });
      const h = await p.locator('#fs-hint').boundingBox(); await p.touchscreen.tap(h.x + 30, h.y + h.height / 2); await p.waitForTimeout(100);
      await p.tap('#fs-hint button'); same((await state(p)).hint, null, 'the × closes it'); await p.waitForTimeout(100); await quiet(p, 'the hint'); await p.context().close();
    },
    async installed() {
      const mode = m => `{ const real = window.matchMedia; window.matchMedia = q => q === '(display-mode: ${m})' ? { matches: true, addEventListener() {} } : real.call(window, q); }`;
      for (const [name, init] of [['fullscreen', { content: mode('fullscreen') }], ['standalone', { content: mode('standalone') }], ['navigator.standalone', () => { Object.defineProperty(navigator, 'standalone', { value: true }); }]]) {
        const p = await open(phone, init); same((await state(p)).hidden, true, 'as an app: ' + name); same(await p.evaluate(() => Math.round(document.getElementById('screen').getBoundingClientRect().top)), 6, 'and no room wasted'); await p.context().close();
      }
    },
    async desktop() {
      const p = await open({ viewport: { width: 1280, height: 720 } }); ok(!(await p.locator('#fs-btn').isVisible()), 'none on a desktop'); ok(!(await p.locator('#pad').isVisible()), 'nor a pad'); await p.context().close();
    },
    // every size, both hands, with and without notches: clear of everything, with a distance to what is pressed while playing
    async places() {
      const VIEWS = { se: [320, 454], small: [360, 560], phone: [390, 664], tall: [412, 915], tablet: [768, 954], 'se-wide': [568, 232], 'small-wide': [640, 300], 'phone-wide': [750, 342], 'tall-wide': [915, 412], 'tablet-wide': [1024, 698] };
      const NOTCH = { none: null, top: 'padding:47px 0 34px 0', side: 'padding:0 47px 21px 47px' };
      await Promise.all([['family', U], ['published', `http://127.0.0.1:${PORT2}/`]].map(async ([kind, base]) => {
        const url = base + '?map=PalletTown&x=5&y=6';
        const p = await open({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, null, url);
        if (kind === 'published') await p.evaluate(() => { const h = document.getElementById('ls-hits'); h.width = 90; h.height = 15; h.hidden = false; }); // no counter without its server
        for (const [view, [width, height]] of Object.entries(VIEWS)) {
          await p.setViewportSize({ width, height });
          for (const [notch, css] of Object.entries(NOTCH)) for (const size of ['S', 'M', 'L']) for (const left of [false, true]) {
            if (notch === 'top' && width > height || notch === 'side' && width < height) continue;
            const at = [kind, view, 'notch ' + notch, size, left ? 'left-handed' : 'right-handed'].join(' ');
            const r = await p.evaluate(([css, size, left]) => {
              // the probe that measures env(safe-area-inset-*): pretend there are some
              const probe = [...document.body.children].find(e => e.style.visibility === 'hidden'); probe.dataset.css = probe.dataset.css || probe.style.cssText; probe.style.cssText = probe.dataset.css + (css ? ';' + css : '');
              G.controls.change({ touch: { size, left, buzz: false } });
              const box = e => { const b = e.getBoundingClientRect(); return b.width ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; }, q = s => box(document.querySelector(s)), out = {};
              for (const [n, s] of Object.entries({ screen: '#screen', dpad: '#dpad', a: '[data-btn=a]', b: '[data-btn=b]', start: '[data-btn=start]', select: '[data-btn=select]', bar: '#lsbar', hits: '#ls-hits' })) if (document.querySelector(s)) out[n] = q(s);
              return { btn: q('#fs-btn'), out, w: innerWidth, h: innerHeight };
            }, [css, size, left]);
            const [t, rt, b, l] = css ? css.slice(8).split(' ').map(parseFloat) : [0, 0, 0, 0], f = r.btn;
            ok(f && f.l >= l && f.t >= t && f.r <= r.w - rt && f.b <= r.h - b, at + ': inside the safe area');
            for (const [n, o] of Object.entries(r.out)) if (o) {
              const dx = Math.max(o.l - f.r, f.l - o.r, 0), dy = Math.max(o.t - f.b, f.t - o.b, 0), gap = Math.hypot(dx, dy), min = ['screen', 'bar', 'hits'].includes(n) ? 2 : 14;
              ok(gap >= min, `${at}: ${n} is ${gap.toFixed(1)} px away`);
            }
            if (SHOTS && kind === 'family' && notch === 'none' && ['phone', 'phone-wide', 'se-wide'].includes(view) && (size === 'L' || size === 'M' && !left)) { await p.waitForTimeout(80); await p.screenshot({ path: path.join(SHOTS, `${view}-${size}${left ? '-left' : ''}.png`) }); }
          }
        }
        await p.context().close();
      }));
    },
  };
  await Promise.all(Object.entries(tests).map(([name, f]) => f().catch(e => ok(false, `${name}: ${e.stack}`))));
  same(errors, [], 'no errors on the page'); await browser.close();
  console.log(checks + ' checks, ' + bad + ' failed');
})().catch(e => { bad++; console.error(e); }).finally(() => { if (srv) srv.kill('SIGTERM'); if (stat) stat.kill(); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(bad ? 1 : 0); });
