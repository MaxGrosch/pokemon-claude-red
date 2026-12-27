// The family's live channel (tools/live.py, family mode only): who is playing where, and what somebody has just achieved.
//   net     one connection, compared once a second with what it should be: the title screen, another edition, a logout and
//           a WLAN hiccup are all the same case
//   strip   news shown at the top while walking, START > OPTION > NEWS switches it off
//   screen  START > EXTRAS > FAMILY: the TOWN MAP with everyone on it, and the latest news
// It only watches and shows. Nothing here changes G.state, draws random numbers for the game or takes input while playing, so
// a game runs the same with it and without. Other players never appear in your world: theirs has other boulders and trees.
// Tests: tools/livetest.js. Plan: docs/plans/familien-live-umsetzung.md
(function (G) {
  'use strict';
  const { Surface, hex } = G.gfx, F = G.font, P = G.PAL;
  const VERSION = 1, MINUTE = 60000, DAY = 86400000;
  const PLACE_EVERY = 3000, SILENT = 50000, WAITS = [1000, 2000, 4000, 8000, 15000];
  const REPORTED = new Set(['starter', 'caught', 'got', 'evolved', 'leader', 'elite', 'giovanni', 'dex', 'hof']); // the CHAMPION is told once, by the HALL OF FAME
  const LEGENDARY = new Set(['ARTICUNO', 'ZAPDOS', 'MOLTRES', 'MEWTWO', 'MEW']);
  const COLOR = { red: hex('#e05040'), blue: hex('#4a88e8') };
  const env = { now: () => Date.now(), random: () => Math.random(), family: false, open: null }; // tests bring their own

  // ================================================================ the connection
  const net = { state: 'off', me: null, who: [], news: [], last: 0 }; // state: off, waiting, connecting, online, old (this page is)
  let sock = null, key = '', tries = 0, retryAt = 0, since = 0, heard = 0, turn = 0;
  let acked = new Set(), sent = new Map(), placeSent = '', placeAt = 0;

  const me = () => G.cloud && G.cloud.loggedIn && G.cloud.loggedIn() ? G.cloud.email() : null;
  // whose game is running, or '' when none is
  function wanted() {
    const S = G.state;
    return env.family && S && S.name && me() !== null && G.engine.scenes.includes(G.ow) ? [me(), G.edition.current(), S.trainerId || 0].join('|') : '';
  }
  function place() {
    const S = G.state, m = G.ow.map, p = G.ow.player, out = !!m && m.outdoor;
    return { map: m ? m.name : null, out: out ? m.name : S.lastOutdoor || null, x: out ? p.x : null, y: out ? p.y : null, away: typeof document !== 'undefined' && !!document.hidden };
  }
  const send = m => { if (sock) sock.send(JSON.stringify(m)); };
  function hangUp(bye) {
    const s = sock; turn++; sock = null; net.who = [];
    if (s) { try { if (bye) s.send('{"t":"bye"}'); s.close(); } catch (e) {} }
  }
  function lost() {
    hangUp(); net.state = 'waiting';
    retryAt = env.now() + WAITS[Math.min(tries++, WAITS.length - 1)] * (0.7 + 0.6 * env.random()); // not all at the same moment after a restart of the server
  }
  async function connect() {
    const mine = ++turn; net.state = 'connecting'; heard = env.now();
    const current = () => mine === turn;
    try {
      const ticket = await G.cloud.ticket(); if (!current()) return;
      if (!ticket) return lost();
      const s = env.open({
        opened() { if (current()) { const at = place(); placeSent = JSON.stringify(at); placeAt = env.now(); s.send(JSON.stringify({ t: 'hello', v: VERSION, ticket, since, trainer: G.state.trainerId || 0, look: G.state.look, at })); } },
        message(text) { if (!current()) return; heard = env.now(); let l = null; try { l = JSON.parse(text); } catch (e) {} if (Array.isArray(l)) for (const m of l) if (current()) receive(m); },
        closed() { if (current()) lost(); },
      });
      sock = s;
    } catch (e) { if (current()) lost(); }
  }
  function receive(m) {
    if (m.t === 'welcome') { net.state = 'online'; net.me = m.me; tries = 0; sent.clear(); strip.known(m.last); if (m.last < since) { since = 0; net.news = []; } } // lower numbers: the database came from a backup
    else if (m.t === 'who') net.who = m.l;
    else if (m.t === 'ack') for (const i of m.l) acked.add(i);
    else if (m.t === 'error') { hangUp(); if (m.why === 'version') net.state = 'old'; else lost(); }
    else if (m.t === 'news') for (const n of m.l) {
      if (n.id <= since) continue;
      since = n.id; n.t = env.now() - n.age * 1000; net.news.unshift(n); net.news.length = Math.min(net.news.length, 20); strip.add(n);
    }
  }
  // achievements of the last day the server hasn't confirmed. The list in the save is the outbox, so nothing gets lost on the way
  function report() {
    const now = env.now(), list = [];
    for (const a of G.state.achievements || []) {
      if (!REPORTED.has(a.kind) || acked.has(a.id) || now - a.date > DAY || now - (sent.get(a.id) || -DAY) < MINUTE || list.length === 30) continue;
      const d = a.data || {}; sent.set(a.id, now);
      list.push({ i: a.id, kind: a.kind, sp: d.sp, cls: d.cls, n: a.kind === 'hof' ? +a.id.slice(4) : d.n, map: a.kind === 'giovanni' ? a.id.slice(9) : undefined, age: Math.max(0, Math.round((now - a.date) / 1000)) });
    }
    if (list.length) send({ t: 'did', list });
  }
  function tick() {
    const want = wanted(), now = env.now();
    if (want !== key) {
      hangUp(true); if (want.split('|')[0] !== key.split('|')[0]) { net.news = []; since = 0; }
      key = want; net.state = net.state === 'old' ? 'old' : 'off'; tries = 0; retryAt = 0; acked = new Set(); sent = new Map(); strip.clear();
    }
    if (!want || net.state === 'old') return;
    if (net.state === 'off' || (net.state === 'waiting' && now >= retryAt)) return void connect();
    if (net.state !== 'waiting' && now - heard > (net.state === 'online' ? SILENT : 15000)) return lost(); // the WLAN is gone: browsers notice only after minutes
    if (net.state !== 'online') return;
    if (now - placeAt >= PLACE_EVERY) { const at = place(), s = JSON.stringify(at); if (s !== placeSent) { placeSent = s; placeAt = now; send(Object.assign({ t: 'at' }, at)); } }
    report();
  }

  // ================================================================ words
  // names come from other players and may hold letters the game's font doesn't have
  const clean = v => [...String(v)].map(c => F.has(c) ? c : F.has(c.toUpperCase()) ? c.toUpperCase() : '?').join('');
  const cleanSmall = v => [...String(v).toUpperCase()].map(c => F.hasSmall(c) ? c : { É: 'E' }[c] || ' ').join('');
  function fit(text, w) { if (F.measure(text) <= w) return text; const l = [...text]; while (l.length && F.measure(l.join('') + '...') > w) l.pop(); return l.join('').trimEnd() + '...'; }
  const isBig = n => !['caught', 'got', 'evolved'].includes(n.kind) || LEGENDARY.has(n.sp);
  const species = sp => G.speciesName(sp), trainer = cls => G.T(cls === 'LT_SURGE' ? 'LT.SURGE' : cls);
  function sentence(n) {
    const who = clean(n.name);
    switch (n.kind) {
      case 'leader': case 'giovanni': return G.T('{0} defeated {1}!', who, trainer(n.cls));
      case 'elite': return G.T('{0} defeated {1} of the ELITE FOUR!', who, trainer(n.cls));
      case 'hof': return G.T('{0} is the CHAMPION!', who);
      case 'dex': return n.n >= 151 ? G.T('{0} has completed the POKéDEX!', who) : G.T('{0} has caught {1} POKéMON!', who, n.n);
      case 'starter': return G.T('{0} chose {1}!', who, species(n.sp));
      case 'evolved': return G.T("{0}'s POKéMON evolved: {1}!", who, species(n.sp));
      case 'got': return G.T('{0} received {1}!', who, species(n.sp));
      default: return G.T('{0} caught {1}!', who, species(n.sp));
    }
  }
  const WIDE = 276; // room for text in the strip
  // several small ones of one player in one line, as many names as fit
  function bundle(list) {
    if (list.length === 1) return sentence(list[0]);
    const names = list.map(n => species(n.sp)), who = clean(list[0].name);
    for (let k = names.length; k > 0; k--) {
      const text = G.T('{0} has {1} new POKéMON: {2}', who, list.length, names.slice(0, k).join(', ') + (k < names.length ? G.T(' and {0} more', names.length - k) : ''));
      if (F.measure(text) <= WIDE) return text;
    }
    return G.T('{0} has {1} new POKéMON!', who, list.length);
  }
  function ago(n) {
    const m = Math.max(0, Math.floor((env.now() - n.t) / MINUTE));
    return m < 1 ? G.T('JUST NOW') : m < 60 ? G.T('{0} MIN AGO', m) : m < 1440 ? G.T('{0} H AGO', Math.floor(m / 60)) : m < 2880 ? G.T('YESTERDAY') : G.T('{0} DAYS AGO', Math.floor(m / 1440));
  }

  // ================================================================ the strip
  const strip = (() => {
    const SHOW = 4000, GAP = 15000, FRESH = 10 * MINUTE, SLIDE = 180;
    let waiting = [], showing = null, last = 0, nextAt = 0, told = 0; // told: up to here this browser has shown news, also before a reload
    try { told = +localStorage.getItem('claudered_news') || 0; } catch (e) {}
    const on = () => !!G.state && G.state.options.news !== false;
    const free = () => G.engine.top() === G.ow && !G.scriptRunning && !(G.fadeLevel > 0) && !G.ow.banner && !G.shareToast();
    function add(n) {
      if (n.id <= told || n.who === net.me || n.age * 1000 > FRESH || !on()) return;
      waiting.push(n);
    }
    // the next line, or null: big news first, then each player's small ones together. A pile becomes a single hint
    function pick() {
      const now = env.now(); waiting = waiting.filter(n => now - n.t <= FRESH);
      if (!waiting.length) return null;
      const groups = new Map();
      for (const n of waiting) { const k = isBig(n) ? n.id : n.who + '|' + n.edition; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
      const all = [...groups.values()], take = all.find(g => isBig(g[0])) || all[0], many = all.length > 3;
      const used = many ? waiting : take; waiting = many ? [] : waiting.filter(n => !take.includes(n));
      return { text: many ? G.T('{0} news · EXTRAS: FAMILY', used.length) : fit(isBig(take[0]) ? sentence(take[0]) : bundle(take), WIDE), edition: many ? null : take[0].edition, upTo: Math.max(...used.map(n => n.id)), t: 0 };
    }
    // by the clock and not by frames: at double speed it can be read just as long. Covered by a battle it waits and goes on after
    function draw(s) {
      const now = env.now(), dt = Math.min(100, Math.max(0, now - last)); last = now;
      if (!showing && !waiting.length) return;
      if (!on()) { waiting = []; showing = null; return; }
      if (!free()) return;
      if (!showing) {
        if (now < nextAt || !(showing = pick())) return;
        told = Math.max(told, showing.upTo); try { localStorage.setItem('claudered_news', String(told)); } catch (e) {}
        if (G.sfx) G.sfx('blip');
      }
      showing.t += dt;
      if (showing.t >= SHOW) { showing = null; nextAt = now + GAP; return; }
      const k = Math.min(1, showing.t / SLIDE, (SHOW - showing.t) / SLIDE), top = G.ow.map.name === G.socialInternals.ZONE ? 18 : 4; // below ONLINE
      const w = F.measure(showing.text) + 22, h = 17, x = 160 - (w >> 1), y = Math.round(-h + (h + top) * k);
      s.rect(x + 1, y, w - 2, h, P.outline); s.rect(x, y + 1, w, h - 2, P.outline); s.rect(x + 1, y + 1, w - 2, h - 2, hex('#2a2440'));
      s.rect(x + 1, y + 1, 5, h - 2, COLOR[showing.edition] || hex('#f8d048'));
      F.draw(s, showing.text, x + 12, y + 3, P.white);
    }
    return { add, draw, known(id) { if (id < told) told = 0; }, clear() { waiting = []; showing = null; }, get waiting() { return waiting; }, get showing() { return showing; }, reset(n) { told = n || 0; nextAt = 0; waiting = []; showing = null; } };
  })();
  const prevPost = G.postDraw;
  G.postDraw = function (s) { strip.draw(s); if (prevPost) prevPost(s); };

  // ================================================================ the screen
  const heads = new Map(); // look → the head of its walking sprite
  function head(look) {
    const k = JSON.stringify(look);
    if (!heads.has(k)) {
      if (heads.size > 60) heads.clear();
      const from = G.chars.makeCharacter(G.lookDef(G.socialInternals.lookIn(look))).down[0], s = new Surface(16, 14); s.data.set(from.data.subarray(0, 16 * 14)); heads.set(k, s);
    }
    return heads.get(k);
  }
  const idOf = p => p.who + '|' + p.edition, isMe = p => p.who === net.me && p.edition === G.edition.current();
  const placeName = p => p.map && G.MAPDATA.maps[p.map] ? G.mapDisplayName(G.maps.getMap(p.map)) : G.T('ON THE WAY');
  // where on the TOWN MAP, or null (SOCIAL ZONE, just started)
  const point = p => !p.out || !G.MAPDATA.maps[p.out] || p.map === G.socialInternals.ZONE ? null : p.x === null ? G.townMap.at(p.out) : G.townMap.at(p.out, p.x, p.y);
  // people standing close together share a row of heads → [{ x, y, list }]
  function clusters(who) {
    const out = [];
    for (const p of who) { const at = point(p); if (!at) continue; const c = out.find(o => Math.abs(o.x - at.x) < 14 && Math.abs(o.y - at.y) < 14); if (c) c.list.push(p); else out.push({ x: at.x, y: at.y, list: [p] }); }
    return out;
  }
  const HEAD_W = 17, ROWS = 5, ROW_H = 27, LIST = { x: 182, y: 8, w: 132, h: 146 };
  class FamilyScreen {
    constructor() { this.opaque = true; this.done = false; this.t = 0; this.sel = null; this.top = 0; this.news = false; this.ntop = 0; }
    exit() { heads.clear(); }
    get who() { return net.who; }
    at() { return Math.max(0, this.who.findIndex(p => idOf(p) === this.sel)); } // the choice sticks to the player, not to the row
    update(focused) {
      this.t++; if (!focused) return;
      const I = G.input, Pt = G.pointer, who = this.who, n = who.length;
      if (I.pressed.b) { this.done = true; return; }
      if (Pt.pressed && Pt.inside && Pt.in(this.news ? 4 : LIST.x, 156, 316, 24)) { if (Pt.x > 250) { Pt.consume(); this.done = true; return; } } // else: an A
      else if (Pt.pressed && Pt.inside) {
        Pt.consume();
        if (!this.news) {
          for (let k = 0; k < ROWS && this.top + k < n; k++) if (Pt.in(LIST.x, LIST.y + 5 + k * ROW_H, LIST.w, ROW_H)) this.choose(idOf(who[this.top + k]));
          for (const h of this.hits || []) if (Pt.in(h.x, h.y, HEAD_W, 16)) this.choose(h.id);
        }
      }
      if (I.pressed.a) { this.news = !this.news; this.ntop = 0; if (G.sfx) G.sfx('select'); return; }
      const step = (I.repeat('down') ? 1 : 0) - (I.repeat('up') ? 1 : 0); if (!step) return;
      if (this.news) this.ntop = Math.max(0, Math.min(net.news.length - 6, this.ntop + step));
      else if (n) this.choose(idOf(who[(this.at() + step + n) % n]));
    }
    choose(id) { if (id !== this.sel && G.sfx) G.sfx('cursor'); this.sel = id; }
    draw(s) {
      G.menuBg(s, '#3a5a8a', '#34527e', this.t);
      if (this.news) this.drawNews(s); else this.drawMap(s);
    }
    keys(s, x, w, a) {
      G.ui.frame(s, x, 156, w, 20, 'gray'); F.drawSmall(s, 'A: ' + G.label(a), x + 9, 164, hex('#6a6080')); const b = 'B: ' + G.label('BACK'); F.drawSmall(s, b, x + w - 9 - F.measureSmall(b), 164, hex('#6a6080'));
    }
    drawMap(s) {
      const tm = G.townMap.get(), mx = 8, my = Math.round((180 - tm.H) / 2), who = this.who, sel = who[this.at()], chosen = sel && idOf(sel);
      G.townMap.draw(s, mx, my); this.hits = [];
      const groups = clusters(who); groups.sort((a, b) => a.list.includes(sel) - b.list.includes(sel) || a.y - b.y); // the chosen one on top
      for (const g of groups) {
        const l = g.list.includes(sel) && g.list.indexOf(sel) > 3 ? [sel, ...g.list.filter(p => p !== sel)] : g.list, more = l.length > 4 ? l.length - 4 : 0, shown = l.slice(0, 4);
        const w = shown.length * HEAD_W + (more ? 12 : 0), x0 = Math.max(mx, Math.min(mx + tm.W - w, mx + g.x - (w >> 1))), y0 = Math.max(my, my + g.y - 20);
        shown.forEach((p, i) => {
          const x = x0 + i * HEAD_W, on = idOf(p) === chosen; this.hits.push({ x, y: y0, id: idOf(p) });
          s.rect(x, y0, HEAD_W, 16, on ? P.white : P.outline); s.rect(x + 1, y0 + 1, HEAD_W - 2, 14, COLOR[p.edition]);
          if (!isMe(p) || (this.t >> 4) % 3) crop(s, head(p.look), x + 1, y0 + 1, p.away);
        });
        if (more) F.drawOutlined(s, '+' + more, x0 + shown.length * HEAD_W + 1, y0 + 2, P.white, P.outline);
        if (y0 + 16 < my + g.y) s.rect(mx + g.x, y0 + 16, 1, my + g.y - y0 - 16, P.white);
      }
      G.ui.frame(s, LIST.x, LIST.y, LIST.w, LIST.h);
      const text = net.state === 'old' ? G.T('There is a newer version of the game. SAVE and reload the page.') : me() === null ? G.T('Log in on the title screen to see your family here.')
        : net.state !== 'online' ? G.T('No connection to the family server. Trying again...') : '';
      if (text) { F.wrap(text, LIST.w - 24).forEach((l, i) => G.ui.text(s, l, LIST.x + 12, LIST.y + 12 + i * 14)); return this.keys(s, LIST.x, LIST.w, 'NEWS'); }
      const at = this.at(); this.top = Math.max(0, Math.min(this.top, at, who.length - ROWS), at - ROWS + 1);
      for (let k = 0; k < ROWS && this.top + k < who.length; k++) {
        const p = who[this.top + k], y = LIST.y + 5 + k * ROW_H, x = LIST.x + 5;
        if (p === sel) s.rect(x, y, LIST.w - 10, ROW_H - 1, hex('#f8e8c0'));
        s.rect(x + 3, y + 5, HEAD_W, 16, P.outline); s.rect(x + 4, y + 6, HEAD_W - 2, 14, COLOR[p.edition]); crop(s, head(p.look), x + 4, y + 6, p.away);
        F.draw(s, fit(clean(p.name), 96), x + 24, y + 3, p.away ? hex('#8a8098') : G.ui.INK);
        small(s, p.away ? G.T('AWAY') + ' - ' + placeName(p) : placeName(p), x + 24, y + 17, 96, hex(p === sel ? '#c04040' : '#6a6080'));
      }
      if (this.top > 0) F.draw(s, '▲', LIST.x + LIST.w - 16, LIST.y - 2, hex('#c04040'));
      if (this.top + ROWS < who.length) F.draw(s, '▼', LIST.x + LIST.w - 16, LIST.y + LIST.h - 12, hex('#c04040'));
      if (who.length === 1) F.wrap(G.T('Nobody else is playing right now.'), LIST.w - 24).forEach((l, i) => G.ui.text(s, l, LIST.x + 12, LIST.y + 44 + i * 14, hex('#8a8098')));
      this.keys(s, LIST.x, LIST.w, 'NEWS');
    }
    drawNews(s) {
      G.ui.frame(s, 4, 4, 312, 150); this.ntop = Math.max(0, Math.min(this.ntop, net.news.length - 6));
      if (!net.news.length) G.ui.text(s, G.T('No news yet.'), 18, 16);
      net.news.slice(this.ntop, this.ntop + 6).forEach((n, i) => {
        const y = 10 + i * 23; s.rect(12, y + 1, 4, 19, COLOR[n.edition]); G.ui.text(s, fit(sentence(n), 280), 22, y); small(s, ago(n), 22, y + 14, 270, hex('#8a8098'));
      });
      if (this.ntop > 0) F.draw(s, '▲', 302, 8, hex('#c04040'));
      if (this.ntop + 6 < net.news.length) F.draw(s, '▼', 302, 138, hex('#c04040'));
      this.keys(s, 4, 312, 'MAP');
    }
  }
  function small(s, text, x, y, w, c) { let t = cleanSmall(text); while (F.measureSmall(t) > w) t = t.slice(0, -1); F.drawSmall(s, t, x, y, c); }
  function crop(s, h, x, y, dim) { for (let j = 0; j < 14; j++) for (let i = 0; i < 15; i++) { const c = h.data[j * 16 + i]; if (c >>> 24) s.pset(x + i, y + j, dim ? G.gfx.mix(c, hex('#808090'), 0.6) : c); } }

  // ================================================================ in the browser
  if (typeof document !== 'undefined' && !window.HEADLESS) {
    env.family = !!document.querySelector('meta[name="family"]') && typeof WebSocket !== 'undefined';
    if (env.family) {
      env.open = on => {
        const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live/ws');
        ws.onopen = on.opened; ws.onmessage = e => on.message(e.data); ws.onclose = on.closed; ws.onerror = () => {};
        return { send: t => { if (ws.readyState === 1) ws.send(t); }, close: () => ws.close() };
      };
      setInterval(tick, 1000);
      document.addEventListener('visibilitychange', () => { placeAt = 0; tick(); }); // a phone just woken up
      window.addEventListener('pagehide', () => { hangUp(true); net.state = 'off'; });
    }
  }
  G.live = { net, env, tick, strip, sentence, bundle, ago, fit, clusters, point, FamilyScreen, WIDE, REPORTED, get family() { return env.family; }, *screen() { yield* G.engine.run(new FamilyScreen()); } };
})(window.G);
