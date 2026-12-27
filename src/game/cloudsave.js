// Accounts + cloud saves. Browsers inside Instagram, TikTok, X and friends can wipe localStorage, so SAVE offers a
// free account (email + password) and keeps a copy of the save on the server. CLOUD SAVE on the title screen logs in
// on any device and loads it. A save made elsewhere is never overwritten without asking: uploads carry the version
// this browser last synced, and the server refuses a stale one (409). Each edition is a save of its own, on both sides.
// Server side: tools/serve.py.
(function (G) {
  'use strict';
  if (typeof document === 'undefined' || !document.getElementById || window.HEADLESS) return;
  const ACCT_KEY = 'claudered_account', SKIP_KEY = 'claudered_acct_skip';
  const box = document.getElementById('acct'); if (!box) return;
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  const base = ((document.querySelector('meta[name="subscribe-endpoint"]') || {}).content || 'api/subscribe').replace(/subscribe$/, '');
  let acct = null; try { acct = JSON.parse(ls.get(ACCT_KEY) || 'null'); } catch (e) {}
  const cloudSlots = at => Object.fromEntries(G.edition.IDS.map(ed => [ed, { synced: null, cloudAt: at[ed] || null }]));
  if (acct && !acct.slots) acct.slots = Object.assign(cloudSlots({ red: acct.cloudAt }), { red: { synced: acct.synced || null, cloudAt: acct.cloudAt || null } }); // logged in before there were editions
  // family mode (tools/family.py): accounts go by name, and several people may take turns in one browser
  const FAMILY = !!document.querySelector('meta[name="family"]');
  // ed: the edition whose sync state changed. Another tab may be playing the other one, so its newer state stays
  const keep = ed => {
    if (acct && ed) { let now = null; try { now = JSON.parse(ls.get(ACCT_KEY) || 'null'); } catch (e) {} if (now && now.id === acct.id && now.slots) for (const o of G.edition.IDS) if (o !== ed && now.slots[o]) acct.slots[o] = now.slots[o]; }
    return acct ? ls.set(ACCT_KEY, JSON.stringify(acct)) : ls.del(ACCT_KEY);
  };

  async function api(path, method, body) {
    try {
      const signal = method === 'GET' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined; // a laptop that's asleep must not hold up the title screen
      const r = await fetch(base + path, { method, signal, headers: Object.assign({ 'Content-Type': 'application/json' }, acct ? { Authorization: 'Bearer ' + acct.token } : {}), body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({ ok: false, error: 'server' }));
      if (r.status === 401 && acct && !/^account\//.test(path)) { acct = null; keep(); } // the session ran out
      return Object.assign({ status: r.status }, j);
    } catch (e) { return { ok: false, status: 0, error: 'network' }; }
  }

  // ---------------- one save for each edition ----------------
  // The game knows one save per edition and browser. In family mode `own` says whose it is and what the server last had of
  // it. Switching players swaps the saves; one the server doesn't have yet is parked under its owner's name instead of being
  // thrown away. Logging in and out always takes care of both editions, not just the one on the screen.
  const GUEST = '';
  function saveSlot(ed) {
    const get = (f, id) => G.slots.get(ed, f, id), put = (f, v, id) => G.slots.set(ed, f, v, id), del = (f, id) => G.slots.del(ed, f, id);
    const raw = () => get('save');
    const savedAt = () => { try { return JSON.parse(raw()).savedAt || 0; } catch (e) { return 0; } };
    let own = null; if (FAMILY) try { own = JSON.parse(get('owner') || 'null'); } catch (e) {}
    const setOwn = o => { own = o; if (o) put('owner', JSON.stringify(o)); else del('owner'); };
    const cloud = () => acct.slots[ed]; // { synced, cloudAt }: the account's save this browser last had; what the account held at the login
    const mine = () => !!(own && acct && own.id === acct.id);
    const dirty = () => !!raw() && (!own || own.at !== savedAt() || own.wtp !== get('wtp'));
    function synced(at) { // this browser's save and the account's are now the same
      cloud().synced = at; keep(ed);
      if (FAMILY) setOwn({ id: acct.id, synced: at, at: savedAt(), wtp: get('wtp') });
    }
    function install(d, at) { put('save', JSON.stringify(d.save)); if (d.wtp) put('wtp', JSON.stringify(d.wtp)); else del('wtp'); synced(at); }
    function clear() { del('save'); del('wtp'); setOwn(null); }
    function park(id) { // false when the browser has no room: then the save must stay where it is
      if (!put('parked', JSON.stringify({ save: raw(), wtp: get('wtp'), own }), id)) return false;
      clear(); return true;
    }
    function unpark(id) {
      let p = null; try { p = JSON.parse(get('parked', id) || 'null'); } catch (e) {}
      if (!p || !p.save || !put('save', p.save)) return false;
      if (p.wtp) put('wtp', p.wtp);
      setOwn(p.own); del('parked', id); return true;
    }
    const fetchSave = () => api('save?edition=' + ed, 'GET');
    function upload(force) {
      if (!raw() || !acct) return Promise.resolve({ ok: false, error: 'nothing' });
      const w = get('wtp'), sent = raw(), who = acct.id;
      return api('save?edition=' + ed, 'PUT', { save: JSON.parse(sent), wtp: w ? JSON.parse(w) : null, base: cloud().synced || null, force: !!force })
        .then(r => { if (r.ok && acct && acct.id === who) { if (raw() === sent) synced(r.updatedAt); else { cloud().synced = r.updatedAt; keep(ed); } } return r; });
    }
    // what the account has, unless this browser holds something the account hasn't. True when it brought a save
    const wanted = () => acct && (!raw() || (FAMILY && mine() && !dirty()));
    async function pull() {
      if (!wanted()) return false;
      const who = acct.id, r = await fetchSave();
      if (!r.ok || !readable(ed, r.save) || !wanted() || acct.id !== who || (own && own.synced === r.updatedAt) || (G.ow && G.edition.current() === ed)) return false;
      install(r.save, r.updatedAt); return true;
    }
    return { ed, raw, own: () => own, setOwn, cloud, mine, dirty, synced, install, clear, park, unpark, fetchSave, upload, pull, wtp: () => get('wtp') };
  }
  const readable = (ed, d) => !!(d && d.save && G.saveTransfer && G.saveTransfer.validSave(d.save) && G.edition.of(d.save) === ed);
  const slots = Object.fromEntries(G.edition.IDS.map(ed => [ed, saveSlot(ed)])), every = Object.values(slots);
  const here = () => slots[G.edition.current()];
  const title = s => G.T(G.edition.info(s.ed).title);

  // the game's own font has no accents but these
  const shown = n => String(n).normalize('NFC').replace(/[^äöüÄÖÜ]/g, c => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).toUpperCase();
  // puts somebody else's save out of the way: 'free', 'sent' / 'unsent' (it was this player's after all), 'parked' or 'full'
  function* makeRoom(s) {
    if (!s.raw() || s.mine()) return 'free';
    const own = s.own();
    if (!own && s.cloud().cloudAt === null && (yield* G.ask(G.T('Is the game on this device yours? {0}', describe(JSON.parse(s.raw())))))) {
      s.setOwn({ id: acct.id, synced: null, at: null, wtp: null });
      const u = yield* waitFor(() => s.upload(false)); return u && u.ok ? 'sent' : 'unsent';
    }
    if (own && !s.dirty()) { s.clear(); return 'free'; }
    return s.park(own ? own.id : GUEST) ? 'parked' : 'full';
  }
  // puts this player's save in the slot: 'loaded', 'newer' (played on without reaching the server: never replaced by an
  // older copy), 'back' (the same, and it had been parked), 'none', 'broken' or 'offline'
  function* bringIn(s) {
    const back = !s.raw() && s.unpark(acct.id);
    if (s.mine() && s.dirty()) { s.cloud().synced = s.own().synced; keep(s.ed); return back ? 'back' : 'newer'; }
    const r = yield* waitFor(s.fetchSave);
    if (!r || !r.ok || !acct) return 'offline';
    if (!r.save) return 'none';
    if (!readable(s.ed, r.save)) return 'broken';
    s.install(r.save, r.updatedAt); return 'loaded';
  }
  const newer = () => G.T('It is newer than your account. CONTINUE, then SAVE to send it!');
  const TOLD = { newer, back: () => G.T('Your last game on this device is back. ') + newer(), sent: () => G.T('Your game is saved to your account now!'),
    unsent: () => G.T("Your account couldn't be reached. SAVE in-game to try again."), broken: () => G.T("The save in your account couldn't be read.") };
  // after logging in on the title screen: put this player's games in the browser
  function* switchIn() {
    const was = [], got = {};
    for (const s of every) {
      const owner = s.own() ? s.own().id : GUEST, r = yield* makeRoom(s);
      if (r === 'parked') was.push([s, owner]);
      if (r === 'full') { // all or nothing: the other edition goes back to where it was
        for (const [t, id] of was) t.unpark(id);
        yield* G.say(G.T('This browser has no room to switch players. Log in on another device.')); yield* leave(); return;
      }
      if (r === 'sent' || r === 'unsent') got[s.ed] = r;
    }
    for (const s of every) if (!got[s.ed]) { if (!acct) break; got[s.ed] = yield* bringIn(s); }
    if (!acct) { yield* G.say(G.T('Please log in again.')); return; }
    const all = Object.values(got), told = every.filter(s => TOLD[got[s.ed]]).map(s => title(s) + ': ' + TOLD[got[s.ed]]());
    if (all.includes('offline')) told.push(G.T("Couldn't reach your account. Try again in a moment."));
    const now = here(), other = every.find(s => s !== now && s.raw());
    if (now.raw()) told.unshift(G.T('Welcome back, {0}! Choose CONTINUE.', shown(acct.email)));
    else if (other) told.unshift(G.T('Welcome back, {0}! Your game is in the {1}: choose SWITCH EDITION.', shown(acct.email), title(other)));
    else if (!told.length) told.push(G.T('Welcome, {0}! Start a NEW GAME, and SAVE to keep it in your account.', shown(acct.email)));
    yield* G.say(told.join('\f'));
  }
  function* leave() { yield* waitFor(() => G.controls ? G.controls.flush() : Promise.resolve()); yield* waitFor(() => api('account/logout', 'POST')); acct = null; keep(); playerChanged(); }
  function* switchOut() {
    const who = acct.email, id = acct.id, unsent = [], parked = [];
    for (const s of every) {
      if (!s.dirty()) continue;
      if (s.own() && !s.mine()) { unsent.push([s, s.own().id]); continue; } // somebody else's: never sent to this account
      const r = yield* waitFor(() => s.upload(false)); if (!(r && r.ok)) unsent.push([s, id]);
      if (!acct) { yield* G.say(G.T('Please log in again.')); return; } // the session had run out; the saves stay, marked as their owner's
    }
    // nothing is cleared before every save is either in the account or set aside
    for (const [s, owner] of unsent) {
      if (s.park(owner)) { parked.push([s, owner]); continue; }
      for (const [t, o] of parked) t.unpark(o);
      yield* G.say(G.T("Your game couldn't be sent or set aside, so you're still logged in. Try again in a moment.")); return;
    }
    for (const s of every) s.clear();
    yield* leave(); for (const s of every) s.unpark(GUEST);
    yield* G.say(G.T('{0} logged out. {1}', shown(who), unsent.some(([, o]) => o === id) ? G.T('The game had not reached the account: it waits here for the next login.') : G.T('The game is safe in the account.')));
  }
  // title screen, after SWITCH EDITION: the other slot may still hold another player's game, or an older one than the account
  G.cloudEditionChanged = function* () {
    if (!acct) return;
    const s = here();
    if (!FAMILY) { yield* waitFor(s.pull); return; }
    let r = yield* makeRoom(s);
    if (r === 'full') { yield* G.say(G.T('This browser has no room to switch players. Log in on another device.')); return 'full'; }
    if (r === 'free' || r === 'parked') r = yield* bringIn(s);
    if (r === 'offline' && s.raw()) return; // the copy on this device will do
    if (r === 'offline') yield* G.say(G.T("Couldn't reach your account. Try again in a moment."));
    else if (TOLD[r] && r !== 'newer') yield* G.say(TOLD[r]());
  };

  // a game script waits on a promise frame by frame (the account box can take a while to fill in)
  function* waitFor(fn) { let done = false, val = null; fn().then(v => { val = v; done = true; }, () => { done = true; }); while (!done) yield; return val; }
  function toast(text) {
    const t = document.getElementById('cloud-toast'); if (!t) return;
    t.textContent = text; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2600);
  }
  G.cloud = { email: () => acct && acct.email };
  if (FAMILY) G.scoreboard = () => location.assign('scoreboard'); // everyone's badges and Pokédex (tools/scoreboard.py)
  const playerChanged = fresh => { if (G.controls) G.controls.player(acct && acct.id, api, fresh); }; // keys and touch pad follow the player
  playerChanged();

  // ---------------- the account box (HTML, so phones get their real keyboard and password managers work) ----------------
  const form = document.getElementById('acct-form'), err = document.getElementById('acct-err'), go = document.getElementById('acct-go');
  const q = id => document.getElementById(id);
  let mode = 'signup', settle = null;
  function setMode(m) {
    mode = m;
    q('acct-title').textContent = G.T(m === 'signup' ? 'Keep your save safe' : 'Log in');
    go.textContent = G.T(m === 'signup' ? 'Create free account' : 'Log in');
    q('acct-switch-q').textContent = G.T(m === 'signup' ? 'Have an account?' : 'New here?');
    q('acct-switch').textContent = G.T(m === 'signup' ? 'Log in' : 'Create one');
    q('acct-opt').style.display = FAMILY || m !== 'signup' ? 'none' : ''; // not .hidden: the label's own display rule beats it
    form.password.autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    form.password.placeholder = m === 'signup' ? G.T('At least 8 characters') : '';
    err.hidden = true;
  }
  q('acct-skip').textContent = G.T('Not now'); q('acct-show').textContent = G.T('Show'); form.password.previousSibling.textContent = G.T('Password');
  if (FAMILY) {
    form.email.previousSibling.textContent = G.T('Name');
    Object.assign(form.email, { type: 'text', autocomplete: 'username', minLength: 2, maxLength: 20, spellcheck: false });
    form.email.setAttribute('autocapitalize', 'none');
  }
  const BAD_LOGIN = FAMILY ? 'Use 2 to 20 letters or numbers for the name.' : 'That email looks off.';
  function close(result) { box.hidden = true; form.password.value = ''; if (document.activeElement) document.activeElement.blur(); const s = settle; settle = null; if (s) s(result); if (G.relayout) G.relayout(); }
  G.accountBox = function (m, lede) {
    if (settle) close('skip');
    setMode(m);
    q('acct-lede').textContent = G.T(lede || (m === 'signup' ? '' + (FAMILY ? 'Pick a name and a password. Your game is kept on the family computer and follows you to any device here.' : 'Browsers inside social apps can wipe game saves. Make a free account and your save follows you to any device.') : 'Log in to load your save on this device.'));
    box.hidden = false; go.disabled = false;
    // it opens under a thumb that may still be mashing A through the "saved!" text: ignore taps for a moment
    box.classList.add('arming'); clearTimeout(G.accountBox.arm); G.accountBox.arm = setTimeout(() => box.classList.remove('arming'), 900);
    if (!G.touchUI) setTimeout(() => form.email.focus(), 30);
    return new Promise(res => { settle = res; });
  };
  q('acct-switch').addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'));
  q('acct-skip').addEventListener('click', () => close('skip'));
  q('acct-show').addEventListener('click', () => { const p = form.password; p.type = p.type === 'password' ? 'text' : 'password'; q('acct-show').textContent = G.T(p.type === 'password' ? 'Show' : 'Hide'); });
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close('skip'); }); // typing here never reaches the game
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const email = form.email.value.trim(), password = form.password.value;
    const fail = t => { err.textContent = G.T(t); err.hidden = false; go.disabled = false; };
    if (!form.email.checkValidity() || !email) return fail(BAD_LOGIN);
    if (mode === 'signup' && password.length < 8) return fail('Use at least 8 characters for the password.');
    go.disabled = true; err.hidden = true;
    const r = await api('account/' + mode, 'POST', { email, password, updates: mode === 'signup' && form.updates.checked, source: G.visitSource || '', referrer: document.referrer || '', website: form.website.value });
    if (!r.ok) {
      if (r.error === 'exists') { setMode('login'); return fail(FAMILY ? 'There’s already an account with that name. Log in instead.' : 'There’s already an account with that email. Log in instead.'); }
      return fail(r.error === 'wrong' ? (FAMILY ? 'Wrong name or password.' : 'Wrong email or password.') : r.error === 'weak password' ? 'Use at least 8 characters for the password.' : r.status === 429 ? 'Too many tries. Give it a few minutes.' : r.error === 'invalid email' ? BAD_LOGIN : 'Couldn’t reach the server. Try again in a moment.');
    }
    acct = { token: r.token, id: r.id, email: r.email, slots: cloudSlots(r.saves || { red: r.saveAt }) }; keep(); playerChanged(mode === 'signup');
    G.track && G.track('account', { mode });
    close('in');
  });

  // ---------------- after SAVE in the start menu ----------------
  function describe(s) { // "RED, RED EDITION, 8 BADGES, CINNABAR ISLAND"
    const b = (s.badges || []).length, where = G.mapDisplayName && G.maps ? G.mapDisplayName(G.maps.getMap(s.map)) : s.map;
    return s.name + ', ' + G.T(G.edition.info(G.edition.of(s)).title) + ', ' + G.T(b === 1 ? '{0} BADGE' : '{0} BADGES', b) + ', ' + where;
  }
  G.cloudAfterSave = function* () {
    const s = here(); let fresh = false;
    if (!acct) {
      if (ss.get(SKIP_KEY)) return;
      const res = yield* waitFor(() => G.accountBox('signup'));
      if (res !== 'in') { ss.set(SKIP_KEY, '1'); yield* G.say(G.T('No problem! Your game is saved on this device. You can make an account next time you SAVE.')); return; }
      fresh = true;
      if (FAMILY && s.own() && !s.mine()) { // the last login ran out, and this is somebody else's name
        const who = s.own().id; yield* leave();
        yield* G.say(G.T('This game belongs to {0}. Log in with that name to save it, or switch players on the title screen.', shown(who))); return;
      }
      if (s.mine()) { s.cloud().synced = s.own().synced; keep(s.ed); }
    }
    if (FAMILY && !s.own()) s.setOwn({ id: acct.id, synced: s.cloud().synced, at: null, wtp: null }); // it's this player's, even if the server can't be reached now
    const r = yield* send(s);
    if (r && (r.kept || r.error === 'traded')) return; // told already
    if (r && r.ok) {
      if (fresh) yield* G.say(G.T('Your save is in the cloud! To play on another device, choose {0} on the title screen{1}', FAMILY ? G.T('LOG IN') : G.T('CLOUD SAVE'), FAMILY ? '.' : G.T(' and log in.')));
      else toast(G.T('☁ Saved to {0}', acct.email));
    } else if (acct) yield* G.say(G.T("Saved on this device, but your account couldn't be reached. It'll sync the next time you SAVE."));
  };

  // sends the save; asks before it replaces another device's, and says so when a trade has made it out of date (tools/trade.py)
  function* send(s) {
    let r = yield* waitFor(() => s.upload(false));
    if (r && r.status === 409 && r.error !== 'traded' && r.save && r.save.save) { // the account holds a different save (another device)
      if (yield* G.ask(G.T('Your account already has another save: {0}. Replace it with this game?', describe(r.save.save)))) r = yield* waitFor(() => s.upload(true));
      else { yield* G.say(G.T('Your account keeps that save. This game is saved on this device.')); return { ok: false, kept: true }; }
    }
    if (r && r.error === 'traded' && r.replaced) yield* G.say(G.T('This game traded POKéMON on another device and was then replaced in your account by a different game. This older copy can\'t be saved there any more.'));
    else if (r && r.error === 'traded') yield* G.say(G.T('This game traded POKéMON on another device in the meantime, so this older copy can\'t replace it.\fChoose {0} and then LOAD CLOUD SAVE on the title screen to go on from there.', G.cloudLabel()));
    return r;
  }

  // ---------------- trades (src/game/trade.js): the server changes the saves, so they must be there first ----------------
  Object.assign(G.cloud, {
    api,
    loggedIn: () => !!acct,
    // saves and sends the running game → its version on the server, or null (the player has been told why). quiet: this device's copy will do
    *commitSave(quiet) {
      const s = here(), no = function* (t) { if (!quiet) yield* G.say(t); return null; };
      if (!G.saveGame()) return yield* no(G.T('This browser has no room to save the game.'));
      if (!acct || (FAMILY && s.own() && !s.mine())) return yield* no(G.T('Log in on the title screen to trade: both games are kept in your account.'));
      if (FAMILY && !s.own()) s.setOwn({ id: acct.id, synced: s.cloud().synced, at: null, wtp: null });
      const r = quiet ? yield* waitFor(() => s.upload(false)) : yield* send(s);
      if (r && r.ok) return r.updatedAt;
      return r && (r.kept || r.error === 'traded') ? null : yield* no(G.T("Your account couldn't be reached. Nothing was traded."));
    },
    // a save the server has just changed. Never over something this device hasn't sent yet: that waits for its own SAVE
    adopt(ed, got) { const s = slots[ed]; if (!s.raw() || (FAMILY ? s.mine() && !s.dirty() : ed === G.edition.current() || s.cloud().synced)) s.install(got.save, got.updatedAt); },
    async sendOther() { for (const s of every) if (s !== here() && FAMILY && s.mine() && s.dirty()) await s.upload(false); },
    opened: () => acct && api('opened?edition=' + G.edition.current(), 'POST', {}),
    ticket: async () => acct ? (await api('lounge/ticket?edition=' + G.edition.current(), 'POST', {})).ticket : null,
    // before CONTINUE: a trade or another device may have moved the game on. Not worth more than three seconds
    *fresh() { if (!acct || !FAMILY) return; let done = false; here().pull().then(() => { done = true; }, () => { done = true; }); const until = Date.now() + 3000; while (!done && Date.now() < until) yield; },
  });

  // ---------------- title screen: CLOUD SAVE ----------------
  function* loadCloud() {
    const s = here(), r = yield* waitFor(s.fetchSave);
    if (!r || !r.ok) { yield* G.say(r && r.status === 401 ? G.T('Please log in again.') : G.T("Couldn't reach your account. Try again in a moment.")); return; }
    if (!r.save || !r.save.save) { yield* G.say(G.T('Your account has no save yet. Play and choose SAVE to put one there.')); return; }
    if (!readable(s.ed, r.save)) { yield* G.say(G.T("The save in your account couldn't be read.")); return; }
    const p = { v: 1, save: r.save.save, wtp: r.save.wtp };
    if (s.raw() && s.raw() === JSON.stringify(p.save)) { s.synced(r.updatedAt); yield* G.say(G.T('Your cloud save is already on this device. Choose CONTINUE!')); return; }
    if (yield* G.saveTransfer.confirmImport(p, { title: G.T('CLOUD SAVE'), ask: G.T('Load your cloud save?'), replace: G.T('Replace the save on this device with your cloud save?'), done: G.T('Cloud save loaded! Choose CONTINUE to pick up where you left off.') })) s.synced(r.updatedAt);
  }
  G.cloudLabel = () => !FAMILY ? 'CLOUD SAVE' : acct ? G.T('PLAYER: {0}', shown(acct.email).slice(0, 12)) : 'LOG IN';
  G.cloudMenu = function* () {
    if (!acct) {
      const r = yield* G.choose(['LOG IN', 'CREATE ACCOUNT', 'CANCEL'], { x: 6, y: 6, w: 150 });
      if (r !== 0 && r !== 1) return;
      if ((yield* waitFor(() => G.accountBox(r === 0 ? 'login' : 'signup'))) !== 'in') return;
      if (FAMILY) { yield* switchIn(); return; }
      yield* waitFor(() => Promise.all(every.filter(s => s !== here()).map(s => s.pull())));
      if (here().cloud().cloudAt) { yield* loadCloud(); return; }
      yield* G.say(G.T('You’re in as {0}! Your account has no save yet. SAVE in-game to put one there.', acct.email));
      return;
    }
    const r = yield* G.choose(['LOAD CLOUD SAVE', 'LOG OUT', 'CANCEL'], { x: 6, y: 6, w: 170 });
    if (r === 0) yield* loadCloud();
    else if (r === 1 && FAMILY) yield* switchOut();
    else if (r === 1) {
      const who = acct.email; yield* leave();
      yield* G.say(G.T('Logged out of {0}. The save on this device is still here.', who));
    }
  };

  // a browser that lost its saves but still has the session (or a fresh login elsewhere) gets them back on its own
  // (family mode also fetches progress made on another device, unless this browser has something the server hasn't)
  if (acct) Promise.all(every.map(s => s.pull())).then(got => { if (got.includes(true)) toast(G.T('☁ Loaded your cloud save')); });
})(window.G);
