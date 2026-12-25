// Accounts + cloud saves. Browsers inside Instagram, TikTok, X and friends can wipe localStorage, so SAVE offers a
// free account (email + password) and keeps a copy of the save on the server. CLOUD SAVE on the title screen logs in
// on any device and loads it. A save made elsewhere is never overwritten without asking: uploads carry the version
// this browser last synced, and the server refuses a stale one (409). Server side: tools/serve.py.
(function (G) {
  'use strict';
  if (typeof document === 'undefined' || !document.getElementById || window.HEADLESS) return;
  const SAVE_KEY = 'pkmn_pixel_red_save', WTP_KEY = 'claudered_wtp', ACCT_KEY = 'claudered_account', SKIP_KEY = 'claudered_acct_skip';
  const box = document.getElementById('acct'); if (!box) return;
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  const base = ((document.querySelector('meta[name="subscribe-endpoint"]') || {}).content || 'api/subscribe').replace(/subscribe$/, '');
  let acct = null; try { acct = JSON.parse(ls.get(ACCT_KEY) || 'null'); } catch (e) {}
  // family mode (tools/family.py): accounts go by name, and several people may take turns in one browser
  const FAMILY = !!document.querySelector('meta[name="family"]');
  const keep = () => acct ? ls.set(ACCT_KEY, JSON.stringify(acct)) : ls.del(ACCT_KEY);

  async function api(path, method, body) {
    try {
      const r = await fetch(base + path, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, acct ? { Authorization: 'Bearer ' + acct.token } : {}), body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({ ok: false, error: 'server' }));
      if (r.status === 401 && acct && !/^account\//.test(path)) { acct = null; keep(); } // the session ran out
      return Object.assign({ status: r.status }, j);
    } catch (e) { return { ok: false, status: 0, error: 'network' }; }
  }
  function upload(force) {
    const raw = ls.get(SAVE_KEY); if (!raw || !acct) return Promise.resolve({ ok: false, error: 'nothing' });
    const w = ls.get(WTP_KEY);
    return api('save', 'PUT', { save: JSON.parse(raw), wtp: w ? JSON.parse(w) : null, base: acct.synced || null, force: !!force })
      .then(r => { if (r.ok) synced(r.updatedAt); return r; });
  }
  // ---------------- whose save is in this browser? (family mode) ----------------
  // The game knows one save per browser. `own` says whose it is and what the server last had of it. Switching players
  // swaps the save; one the server doesn't have yet is parked under its owner's name instead of being thrown away.
  const OWNER_KEY = 'claudered_owner', GUEST = '', PARK = id => 'claudered_parked_' + id;
  let own = null; if (FAMILY) try { own = JSON.parse(ls.get(OWNER_KEY) || 'null'); } catch (e) {}
  const savedAt = () => { try { return JSON.parse(ls.get(SAVE_KEY)).savedAt || 0; } catch (e) { return 0; } };
  const mine = () => !!(own && acct && own.id === acct.id);
  const dirty = () => !!ls.get(SAVE_KEY) && (!own || own.at !== savedAt() || own.wtp !== ls.get(WTP_KEY));
  function synced(at) { // this browser's save and the account's are now the same
    acct.synced = at; keep();
    if (FAMILY) { own = { id: acct.id, synced: at, at: savedAt(), wtp: ls.get(WTP_KEY) }; ls.set(OWNER_KEY, JSON.stringify(own)); }
  }
  function install(d, at) { ls.set(SAVE_KEY, JSON.stringify(d.save)); if (d.wtp) ls.set(WTP_KEY, JSON.stringify(d.wtp)); else ls.del(WTP_KEY); synced(at); }
  function clear() { for (const k of [SAVE_KEY, WTP_KEY, OWNER_KEY]) ls.del(k); own = null; }
  function park(id) { // false when the browser has no room: then the save must stay where it is
    const v = JSON.stringify({ save: ls.get(SAVE_KEY), wtp: ls.get(WTP_KEY), own });
    ls.set(PARK(id), v); if (ls.get(PARK(id)) !== v) return false;
    clear(); return true;
  }
  function unpark(id) {
    let p = null; try { p = JSON.parse(ls.get(PARK(id)) || 'null'); } catch (e) {}
    if (!p || !p.save) return false;
    ls.set(SAVE_KEY, p.save); if (ls.get(SAVE_KEY) !== p.save) return false;
    if (p.wtp) ls.set(WTP_KEY, p.wtp);
    own = p.own; if (own) ls.set(OWNER_KEY, JSON.stringify(own));
    ls.del(PARK(id)); return true;
  }
  // the game's own font has no umlauts
  const shown = n => String(n).replace(/ß/g, 'ss').replace(/[äöü]/gi, c => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[c.toLowerCase()]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const readable = d => d && d.save && G.saveTransfer && G.saveTransfer.validSave(d.save);
  // after logging in on the title screen: put this player's game in the browser
  function* switchIn() {
    if (ls.get(SAVE_KEY) && !mine()) {
      if (!own && acct.cloudAt === null && (yield* G.ask('Is the game on this device yours? ' + describe(JSON.parse(ls.get(SAVE_KEY)))))) {
        const u = yield* waitFor(() => upload(false));
        yield* G.say(u && u.ok ? 'Your game is saved to your account now!' : "Your account couldn't be reached. SAVE in-game to try again."); return;
      }
      if (own && !dirty()) clear();
      else if (!park(own ? own.id : GUEST)) { yield* G.say('This browser has no room to switch players. Log in on another device.'); yield* leave(); return; }
    }
    const back = !ls.get(SAVE_KEY) && unpark(acct.id);
    if (mine() && dirty()) { // played on without reaching the server: never replace that with an older copy
      acct.synced = own.synced; keep();
      yield* G.say((back ? 'Your last game on this device is back. ' : '') + 'It is newer than your account. CONTINUE, then SAVE to send it!'); return;
    }
    const r = yield* waitFor(() => api('save', 'GET'));
    if (!r || !r.ok) { yield* G.say("Couldn't reach your account. Try again in a moment."); return; }
    if (!r.save) { yield* G.say('Welcome, ' + shown(acct.email) + '! Start a NEW GAME, and SAVE to keep it in your account.'); return; }
    if (!readable(r.save)) { yield* G.say("The save in your account couldn't be read."); return; }
    install(r.save, r.updatedAt);
    yield* G.say('Welcome back, ' + shown(acct.email) + '! Choose CONTINUE.');
  }
  function* leave() { yield* waitFor(() => G.controls ? G.controls.flush() : Promise.resolve()); yield* waitFor(() => api('account/logout', 'POST')); acct = null; keep(); playerChanged(); }
  function* switchOut() {
    const who = acct.email, id = acct.id;
    let sent = true;
    if (dirty() && (mine() || !own)) { const r = yield* waitFor(() => upload(false)); sent = !!(r && r.ok); }
    if (!acct) { yield* G.say('Please log in again.'); return; } // the session had run out; the save stays, marked as its owner's
    if (sent) clear();
    else if (!park(id)) { yield* G.say("Your game couldn't be sent or set aside, so you're still logged in. Try again in a moment."); return; }
    yield* leave(); unpark(GUEST);
    yield* G.say(shown(who) + ' logged out. ' + (sent ? 'The game is safe in the account.' : 'The game had not reached the account: it waits here for the next login.'));
  }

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
    q('acct-title').textContent = m === 'signup' ? 'Keep your save safe' : 'Log in';
    go.textContent = m === 'signup' ? 'Create free account' : 'Log in';
    q('acct-switch-q').textContent = m === 'signup' ? 'Have an account?' : 'New here?';
    q('acct-switch').textContent = m === 'signup' ? 'Log in' : 'Create one';
    q('acct-opt').style.display = FAMILY || m !== 'signup' ? 'none' : ''; // not .hidden: the label's own display rule beats it
    form.password.autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    form.password.placeholder = m === 'signup' ? 'At least 8 characters' : '';
    err.hidden = true;
  }
  if (FAMILY) {
    form.email.previousSibling.textContent = 'Name';
    Object.assign(form.email, { type: 'text', autocomplete: 'username', minLength: 2, maxLength: 20, spellcheck: false });
    form.email.setAttribute('autocapitalize', 'none');
  }
  const NOUN = FAMILY ? 'name' : 'email', BAD_LOGIN = FAMILY ? 'Use 2 to 20 letters or numbers for the name.' : 'That email looks off.';
  function close(result) { box.hidden = true; form.password.value = ''; if (document.activeElement) document.activeElement.blur(); const s = settle; settle = null; if (s) s(result); if (G.relayout) G.relayout(); }
  G.accountBox = function (m, lede) {
    if (settle) close('skip');
    setMode(m);
    q('acct-lede').textContent = lede || (m === 'signup' ? '' + (FAMILY ? 'Pick a name and a password. Your game is kept on the family computer and follows you to any device here.' : 'Browsers inside social apps can wipe game saves. Make a free account and your save follows you to any device.') : 'Log in to load your save on this device.');
    box.hidden = false; go.disabled = false;
    // it opens under a thumb that may still be mashing A through the "saved!" text: ignore taps for a moment
    box.classList.add('arming'); clearTimeout(G.accountBox.arm); G.accountBox.arm = setTimeout(() => box.classList.remove('arming'), 900);
    if (!G.touchUI) setTimeout(() => form.email.focus(), 30);
    return new Promise(res => { settle = res; });
  };
  q('acct-switch').addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'));
  q('acct-skip').addEventListener('click', () => close('skip'));
  q('acct-show').addEventListener('click', () => { const p = form.password; p.type = p.type === 'password' ? 'text' : 'password'; q('acct-show').textContent = p.type === 'password' ? 'Show' : 'Hide'; });
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close('skip'); }); // typing here never reaches the game
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const email = form.email.value.trim(), password = form.password.value;
    const fail = t => { err.textContent = t; err.hidden = false; go.disabled = false; };
    if (!form.email.checkValidity() || !email) return fail(BAD_LOGIN);
    if (mode === 'signup' && password.length < 8) return fail('Use at least 8 characters for the password.');
    go.disabled = true; err.hidden = true;
    const r = await api('account/' + mode, 'POST', { email, password, updates: mode === 'signup' && form.updates.checked, source: G.visitSource || '', referrer: document.referrer || '', website: form.website.value });
    if (!r.ok) {
      if (r.error === 'exists') { setMode('login'); return fail('There’s already an account with that ' + NOUN + '. Log in instead.'); }
      return fail(r.error === 'wrong' ? 'Wrong ' + NOUN + ' or password.' : r.error === 'weak password' ? 'Use at least 8 characters for the password.' : r.status === 429 ? 'Too many tries. Give it a few minutes.' : r.error === 'invalid email' ? BAD_LOGIN : 'Couldn’t reach the server. Try again in a moment.');
    }
    acct = { token: r.token, id: r.id, email: r.email, synced: null, cloudAt: r.saveAt || null }; keep(); playerChanged(mode === 'signup');
    G.track && G.track('account', { mode });
    close('in');
  });

  // ---------------- after SAVE in the start menu ----------------
  function describe(s) { // "RED, 8 BADGES, CINNABAR ISLAND"
    const b = (s.badges || []).length, where = G.mapDisplayName && G.maps ? G.mapDisplayName(G.maps.getMap(s.map)) : s.map;
    return s.name + ', ' + b + ' BADGE' + (b === 1 ? '' : 'S') + ', ' + where;
  }
  G.cloudAfterSave = function* () {
    let fresh = false;
    if (!acct) {
      if (ss.get(SKIP_KEY)) return;
      const res = yield* waitFor(() => G.accountBox('signup'));
      if (res !== 'in') { ss.set(SKIP_KEY, '1'); yield* G.say('No problem! Your game is saved on this device. You can make an account next time you SAVE.'); return; }
      fresh = true;
      if (FAMILY && own && !mine()) { // the last login ran out, and this is somebody else's name
        const who = own.id; yield* leave();
        yield* G.say('This game belongs to ' + shown(who) + '. Log in with that name to save it, or switch players on the title screen.'); return;
      }
      if (mine()) { acct.synced = own.synced; keep(); }
    }
    let r = yield* waitFor(() => upload(false));
    if (r && r.status === 409 && r.save && r.save.save) { // the account holds a different save (another device)
      if (yield* G.ask('Your account already has another save: ' + describe(r.save.save) + '. Replace it with this game?')) r = yield* waitFor(() => upload(true));
      else { yield* G.say('Your account keeps that save. This game is saved on this device.'); return; }
    }
    if (r && r.ok) {
      if (fresh) yield* G.say('Your save is in the cloud! To play on another device, choose ' + (FAMILY ? 'LOG IN' : 'CLOUD SAVE') + ' on the title screen' + (FAMILY ? '.' : ' and log in.'));
      else toast('☁ Saved to ' + acct.email);
    } else if (acct) yield* G.say("Saved on this device, but your account couldn't be reached. It'll sync the next time you SAVE.");
  };

  // ---------------- title screen: CLOUD SAVE ----------------
  function* loadCloud() {
    const r = yield* waitFor(() => api('save', 'GET'));
    if (!r || !r.ok) { yield* G.say(r && r.status === 401 ? 'Please log in again.' : "Couldn't reach your account. Try again in a moment."); return; }
    if (!r.save || !r.save.save) { yield* G.say('Your account has no save yet. Play and choose SAVE to put one there.'); return; }
    const p = { v: 1, save: r.save.save, wtp: r.save.wtp };
    const T = G.saveTransfer;
    if (!T || !T.validSave(p.save)) { yield* G.say("The save in your account couldn't be read."); return; }
    const local = ls.get(SAVE_KEY);
    if (local && local === JSON.stringify(p.save)) { synced(r.updatedAt); yield* G.say('Your cloud save is already on this device. Choose CONTINUE!'); return; }
    if (yield* T.confirmImport(p, { title: 'CLOUD SAVE', ask: 'Load your cloud save?', replace: 'Replace the save on this device with your cloud save?', done: 'Cloud save loaded! Choose CONTINUE to pick up where you left off.' })) synced(r.updatedAt);
  }
  G.cloudLabel = () => !FAMILY ? 'CLOUD SAVE' : acct ? 'PLAYER: ' + shown(acct.email).slice(0, 12) : 'LOG IN';
  G.cloudMenu = function* () {
    if (!acct) {
      const r = yield* G.choose(['LOG IN', 'CREATE ACCOUNT', 'CANCEL'], { x: 6, y: 6, w: 150 });
      if (r !== 0 && r !== 1) return;
      if ((yield* waitFor(() => G.accountBox(r === 0 ? 'login' : 'signup'))) !== 'in') return;
      if (FAMILY) { yield* switchIn(); return; }
      if (acct.cloudAt) { yield* loadCloud(); return; }
      yield* G.say('You’re in as ' + acct.email + '! Your account has no save yet. SAVE in-game to put one there.');
      return;
    }
    const r = yield* G.choose(['LOAD CLOUD SAVE', 'LOG OUT', 'CANCEL'], { x: 6, y: 6, w: 170 });
    if (r === 0) yield* loadCloud();
    else if (r === 1 && FAMILY) yield* switchOut();
    else if (r === 1) {
      const who = acct.email; yield* leave();
      yield* G.say('Logged out of ' + who + '. The save on this device is still here.');
    }
  };

  // a browser that lost its save but still has the session (or a fresh login elsewhere) gets it back on its own
  // (family mode also fetches progress made on another device, unless this browser has something the server hasn't)
  if (acct && (!ls.get(SAVE_KEY) || (FAMILY && mine() && !dirty()))) api('save', 'GET').then(r => {
    if (!r.ok || !r.save || !r.save.save || !(G.saveTransfer && G.saveTransfer.validSave(r.save.save))) return;
    if (FAMILY ? G.ow || !acct || (ls.get(SAVE_KEY) && (!mine() || dirty() || own.synced === r.updatedAt)) : ls.get(SAVE_KEY)) return;
    install(r.save, r.updatedAt); toast('☁ Loaded your cloud save');
  });
})(window.G);
