// The family's scoreboard, made for a TV: the ranking, who is playing where, and the latest news (tools/scoreboard.html).
//   live    tools/live.py tells it when something changes; the ranking is fetched again after every save
//   poll    without that connection the ranking is fetched every 10 seconds
//   gone    the server doesn't answer. Said clearly: an old picture must not look like a new one
// Names come from players: everything goes in as text, never as HTML. TVs keep their browser for years: nothing newer than 2020.
'use strict';
const VERSION = 1, POLL = 10000, LIVE = 60000, PAGE = 12000, SHINE = 5000, BIG = 5, ROWS = 10;

// ================================================================ no page needed: tools/livetest.js checks these
const BADGE = ['Felsorden', 'Quellorden', 'Donnerorden', 'Farborden', 'Seelenorden', 'Sumpforden', 'Vulkanorden', 'Erdorden'];
function sentence(n, names) {
  const mon = names.species[n.sp], who = n.name;
  switch (n.kind) {
    case 'leader': case 'giovanni': return who + ' hat ' + names.trainers[n.cls] + ' besiegt!';
    case 'elite': return who + ' hat ' + names.trainers[n.cls] + ' von den TOP VIER besiegt!';
    case 'hof': return who + ' ist CHAMP der Pokémon-Liga!';
    case 'dex': return n.n >= 151 ? who + ' hat den Pokédex vervollständigt!' : who + ' hat schon ' + n.n + ' Pokémon!';
    case 'starter': return who + ' startet mit ' + mon + '!';
    case 'evolved': return 'Entwicklung bei ' + who + ': ' + mon + '!';
    case 'got': return who + ' hat ' + mon + ' erhalten!';
    default: return who + ' hat ' + mon + ' gefangen!';
  }
}
function ago(minutes) {
  const m = Math.max(0, Math.floor(minutes));
  return m < 1 ? 'gerade eben' : m < 60 ? 'vor ' + m + ' min' : m < 1440 ? 'vor ' + Math.floor(m / 60) + ' h' : m < 2880 ? 'gestern' : 'vor ' + Math.floor(m / 1440) + ' Tagen';
}
// where somebody is on the picture, in its own pixels; null: nowhere on it (SOCIAL ZONE, just started)
function point(p, kanto) {
  const m = p.out && p.map !== 'SocialZone' && kanto.maps[p.out]; if (!m || !m.o) return null;
  return p.x === null || p.y === null ? { x: m.x, y: m.y } : { x: Math.floor((m.o[0] + p.x) / kanto.scale) + 4, y: Math.floor((m.o[1] + p.y) / kanto.scale) + 4 };
}
// name plates next to their points, none on top of another: [{ x, y, w, h }] → [{ left, top }]. The nearest free place wins
function arrange(list, W, H) {
  const placed = [], gap = 3;
  return list.map(p => {
    let best = null, cost = Infinity;
    for (let row = -list.length; row <= list.length + 1; row++) for (const dx of [0, -p.w / 2 - 10, p.w / 2 + 10]) {
      const left = Math.max(0, Math.min(W - p.w, p.x - p.w / 2 + dx)), top = Math.max(0, Math.min(H - p.h, p.y - p.h - 8 + row * (p.h + gap)));
      if (placed.some(o => left < o.left + o.w + gap && o.left < left + p.w + gap && top < o.top + o.h + gap && o.top < top + p.h + gap)) continue;
      if (left < p.x + 5 && left + p.w > p.x - 5 && top < p.y + 5 && top + p.h > p.y - 5) continue; // not over its own point
      const c = Math.hypot(left + p.w / 2 - p.x, top + p.h / 2 - p.y); if (c < cost) { cost = c; best = { left, top, w: p.w, h: p.h }; }
    }
    best = best || { left: Math.max(0, Math.min(W - p.w, p.x)), top: Math.max(0, Math.min(H - p.h, p.y)), w: p.w, h: p.h }; placed.push(best); return best;
  });
}
// how many pages, and which rows are on one of them
const pages = n => Math.max(1, Math.ceil(n / ROWS));
const onPage = (rows, page) => rows.length <= ROWS ? rows : rows.slice(page % pages(rows.length) * ROWS, (page % pages(rows.length) + 1) * ROWS);
const idOf = p => p.name + '|' + p.edition;

// ================================================================ the page
function start() {
  const $ = id => document.getElementById(id), body = $('board').tBodies[0], tv = matchMedia('(min-aspect-ratio: 3/2) and (min-width: 1100px)');
  // the shapes and colors of the game's trainer card (drawBadge in src/game/menus.js)
  const SHAPE = ['..#...###.##########.###.', '..#...###.#####.###...#..', '#.#.#.###.##.##.###.#.#.#', '.#.#.##########.###...#..', '.###.#...##.#.##...#.###.', '######...##.#.##...######', '..#...#.#.#.#.#.#.#...#..', '.###.#######.#######.###.'];
  const COLOR = ['#80808c', '#2f86d8', '#d89400', '#3fa040', '#cc3f8c', '#b89400', '#dc4a20', '#2f9870'], NS = 'http://www.w3.org/2000/svg';
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const fill = (e, kids) => { while (e.firstChild) e.removeChild(e.firstChild); kids.forEach(k => e.appendChild(k)); };
  const say = (e, text) => { if (e.textContent !== text) e.textContent = text; };
  const edition = ed => make('span', 'ed ' + (ed === 'blue' ? 'blue' : 'red'), ed === 'blue' ? 'BLAU' : 'ROT');
  let kanto = null, players = null, who = [], news = [], online = false, failed = false, fetched = 0, page = 0;

  // ---------------- the ranking
  function badge(i, has) {
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 5 5'); s.setAttribute('shape-rendering', 'crispEdges'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', [...SHAPE[i]].map((c, k) => c === '#' ? `M${k % 5} ${Math.floor(k / 5)}h1v1h-1z` : '').join(''));
    p.setAttribute('fill', has ? COLOR[i] : '#d6cbb2'); const t = document.createElementNS(NS, 'title'); t.textContent = BADGE[i] + (has ? '' : ' (fehlt noch)'); s.append(t, p); return s;
  }
  function line(p) {
    const tr = make('tr'), cell = (cls, head) => { const td = make('td', cls); if (head) td.dataset.h = head; tr.append(td); return td; };
    const now = who.find(o => idOf(o) === idOf(p)), saved = ago((Date.now() - Date.parse(p.savedAt)) / 60000);
    cell('n rank r' + p.rank).textContent = p.rank;
    const w = cell('who'), l = make('span', 'line'); l.append(make('span', 'name', p.name), edition(p.edition)); w.append(l, make('small', 'as', (p.champion ? '👑 Champ · ' : '') + 'spielt als ' + p.trainer));
    const at = make('small', now ? 'now' : 'now idle'); if (p.champion) at.append(make('span', 'crown', '👑 ')); if (now) at.append(make('i', 'dot'), make('span', 'word', 'spielt gerade · '), placeOf(now)); else at.append('gesichert ' + saved); w.append(at);
    const n = p.badges.filter(Boolean).length, b = cell('b', 'Orden'), g = make('span', 'badges'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', n + ' von 8 Orden: ' + (BADGE.filter((_, i) => p.badges[i]).join(', ') || 'keiner'));
    p.badges.forEach((has, i) => g.append(badge(i, has))); b.append(g, make('small', '', n + ' / 8'));
    const d = cell('d n', 'Pokédex'), bar = make('span', 'bar'), full = make('i'); full.style.width = p.caught / 151 * 100 + '%'; bar.append(full); d.append(p.caught + ' / 151', bar, make('small', '', p.seen + ' gesehen'));
    const t = cell('t n', 'Stärkstes'); if (p.top) t.append('Lv ' + p.top.level, make('small', '', p.top.species)); else t.textContent = '–';
    cell('p n', 'Spielzeit').textContent = Math.floor(p.minutes / 60) + ':' + String(p.minutes % 60).padStart(2, '0') + ' h';
    cell('s n', 'Gespeichert').textContent = saved;
    return tr;
  }
  const placeOf = p => p.away ? 'kurz weg' : p.map && kanto && kanto.maps[p.map] ? kanto.maps[p.map].name : 'unterwegs';
  function drawBoard() {
    if (!players) return;
    const rows = tv.matches ? onPage(players, page) : players; fill(body, rows.map(line));
    $('board').className = players.length <= BIG ? 'big' : ''; $('board').hidden = !players.length; $('empty').hidden = !!players.length;
    say($('page'), tv.matches && pages(players.length) > 1 ? 'Seite ' + (page % pages(players.length) + 1) + ' von ' + pages(players.length) : '');
  }
  let timer = 0;
  async function load() {
    clearTimeout(timer);
    try {
      const r = await fetch('/api/scoreboard', { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); if (!r.ok) throw new Error(r.status);
      players = (await r.json()).players; failed = false; fetched = Date.now(); drawBoard();
    } catch (e) { failed = true; }
    status(); clearTimeout(timer); if (!document.hidden) timer = setTimeout(load, online && !failed ? LIVE : POLL);
  }
  let asked = 0; // several saves at once: one fetch, at most every 5 seconds
  function changed() { if (asked) return; asked = setTimeout(() => { asked = 0; load(); }, Math.max(0, 5000 - (Date.now() - fetched))); }
  function status() {
    const gone = failed && !online, s = $('state'); s.className = gone ? 'gone' : online ? 'live' : 'poll'; say(s, gone ? 'Server weg' : online ? 'Live' : 'Alle 10 s');
    document.body.classList.toggle('stale', gone);
    say($('said'), gone ? 'Der Server antwortet nicht.' + (fetched ? ' Stand von ' + new Date(fetched).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr.' : '')
      : 'Rangfolge nach gesichertem Stand.'); $('note').className = gone ? 'bad' : '';
  }

  // ---------------- the map
  const shining = new Set();
  function drawMap() {
    $('where').hidden = !kanto; const box = $('map'), W = box.clientWidth, H = box.clientHeight; if (!kanto) return; // shown first: hidden things have no size
    const zoom = W / kanto.w, here = who.map(p => ({ p, at: point(p, kanto) })).filter(o => o.at), lines = $('lines'), plates = $('plates');
    fill(plates, here.map(({ p }) => { const e = make('span', 'plate ' + (p.edition === 'blue' ? 'blue' : 'red') + (p.away ? ' away' : '') + (shining.has(idOf(p)) ? ' shine' : '')); e.append(make('b', '', p.edition === 'blue' ? 'B' : 'R'), make('span', '', p.name)); return e; }));
    const spots = here.map(({ at }, i) => ({ x: (at.x + 0.5) * zoom, y: (at.y + 0.5) * zoom, w: plates.children[i].offsetWidth, h: plates.children[i].offsetHeight }));
    const where = arrange(spots, W, H), marks = []; lines.setAttribute('viewBox', `0 0 ${W} ${H}`);
    where.forEach((r, i) => {
      const e = plates.children[i], s = spots[i], tx = Math.max(r.left + 4, Math.min(r.left + r.w - 4, s.x)), ty = Math.max(r.top, Math.min(r.top + r.h, s.y)); e.style.left = r.left + 'px'; e.style.top = r.top + 'px';
      const l = document.createElementNS(NS, 'path'); l.setAttribute('d', `M${s.x} ${s.y}L${tx} ${ty}`); marks.unshift(l); const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', s.x); c.setAttribute('cy', s.y); c.setAttribute('r', 4); marks.push(c);
    });
    fill(lines, marks); const nowhere = who.filter(p => !point(p, kanto)); say($('nobody'), !online ? '' : !who.length ? 'Gerade spielt niemand.' : nowhere.length ? nowhere.map(p => p.name + ': ' + placeOf(p)).join(' · ') : '');
  }

  // ---------------- the news
  function drawNews() {
    const list = $('list'), box = $('news'); if (!kanto) return; box.hidden = !news.length && !online;
    fill(list, news.slice(0, 12).map(n => { const li = make('li', (n.edition === 'blue' ? 'blue' : 'red') + (n.until > Date.now() ? ' shine' : '')); li.append(make('span', 'text', sentence(n, kanto)), make('small', '', ago((Date.now() - n.at) / 60000).replace(tv.matches ? 'vor ' : '', ''))); return li; }));
    if (!news.length) list.append(make('li', 'none', 'Noch keine Neuigkeiten.'));
    while (tv.matches && list.children.length > 1 && list.scrollHeight > list.clientHeight + 1) list.removeChild(list.lastChild); // whole lines only
  }

  // ---------------- the connection
  let ws = null, tries = 0, heard = 0, since = 0, first = true, forget = 0;
  function connect() {
    if (!window.WebSocket) return;
    const mine = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live/ws'); heard = Date.now();
    mine.onopen = () => mine.send(JSON.stringify({ t: 'watch', v: VERSION, since }));
    mine.onmessage = e => { if (mine !== ws) return; heard = Date.now(); let l = []; try { l = JSON.parse(e.data); } catch (x) {} if (Array.isArray(l)) l.forEach(receive); };
    mine.onclose = () => { if (mine === ws) lost(); };
  }
  function lost() {
    const old = ws; ws = null; if (old) old.close();
    if (online) { online = false; clearTimeout(forget); forget = setTimeout(() => { who = []; drawMap(); drawBoard(); }, 15000); load(); } // a hiccup isn't worth an empty map
    setTimeout(connect, Math.min(15000, 1000 * Math.pow(2, tries++)) * (0.7 + 0.6 * Math.random()));
  }
  function receive(m) {
    if (m.t === 'welcome') { online = true; tries = 0; clearTimeout(forget); if (m.last < since) { since = 0; news = []; } load(); drawMap(); drawNews(); }
    else if (m.t === 'who') { who = m.l; drawMap(); drawBoard(); }
    else if (m.t === 'board') changed();
    else if (m.t === 'error' && m.why === 'version') setTimeout(() => location.reload(), LIVE); // the server was updated
    else if (m.t === 'news') {
      for (const n of m.l) {
        if (n.id <= since) continue; since = n.id; n.at = Date.now() - n.age * 1000; n.until = !first && n.age < 60 ? Date.now() + SHINE : 0; news.unshift(n);
        if (n.until) { const id = idOf(n); shining.add(id); setTimeout(() => { shining.delete(id); drawMap(); drawNews(); }, SHINE + 50); }
      }
      first = false; news.length = Math.min(news.length, 30); drawNews(); drawMap();
    }
    if (m.t === 'who') first = false; // sent after the old news
  }

  setInterval(() => { if (ws && Date.now() - heard > 50000) lost(); }, 5000);
  setInterval(() => { if (players && players.length > ROWS && tv.matches) { page++; drawBoard(); } }, PAGE);
  let minute = 0; setInterval(() => { // the ages go on, and nothing stays at the same place all evening: old screens burn in
    drawBoard(); drawNews(); minute++; if (tv.matches) document.querySelector('main').style.transform = `translate(${[0, 3, 5, 3, 0, -3, -5, -3][minute % 8]}px, ${[0, 3, 0, -3][minute % 4]}px)`;
  }, 60000);
  let sized = 0; window.addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => { if (!tv.matches) document.querySelector('main').style.transform = ''; drawBoard(); drawMap(); drawNews(); }, 100); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else load(); });
  fetch($('map').dataset.places).then(r => r.json()).then(k => { kanto = k; drawBoard(); drawMap(); drawNews(); }, () => {});
  load(); connect();
}
if (typeof document !== 'undefined') start(); else module.exports = { sentence, ago, point, arrange, pages, onPage, ROWS };
