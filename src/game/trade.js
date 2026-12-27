// Trades that can't copy or lose a POKéMON, and YOUR OTHER EDITION: save one edition in the SOCIAL ZONE, go there with the
// other, and your other self stands there to trade with.
//
// The game never changes the party for a trade. It saves, tells the server which save, version and place it means, and takes
// over the save the server hands back (tools/trade.py changes both saves in one step). A POKéMON that came is marked
// `arrived`; arrive() welcomes it and lets it evolve, right after the trade or the next time that edition is loaded.
// Plan: docs/plans/editionstausch.md
(function (G) {
  'use strict';
  const SI = G.socialInternals, ZONE = SI.ZONE, { hex } = G.gfx, F = G.font;
  const say = t => G.say(t), inZone = () => !!(G.ow && G.ow.map && G.ow.map.name === ZONE);
  const other = () => G.edition.IDS.find(ed => ed !== G.edition.current());
  const title = ed => G.T(G.edition.info(ed).title);

  // ---------------- after a trade ----------------
  // the party is saved with the marks still on, so a game closed in the middle picks up here the next time
  function* arrive(news) {
    const came = G.state.party.filter(m => m.arrived); if (!came.length) return false;
    for (const m of came) {
      const { op, from, gave } = m.arrived, name = String(from || '').slice(0, 12);
      if (news) yield* say(G.T('{0} has arrived from {1}!', m.name, name));
      G.dexOwn(m); SI.S().trades++;
      G.achieve('trade_' + op, 'trade', { sp: m.species, from: G.DATA.species[gave] ? gave : m.species, name });
      const to = m.evoByTrade(); if (to) yield* G.evolve(m, to, true);
      delete m.arrived;
    }
    if (G.cloud) yield* G.cloud.commitSave(true); else G.saveGame();
    return true;
  }

  // ---------------- asking the server ----------------
  function waitBox(text) {
    return { t: 0, text, hint: '', update() { this.t++; }, draw(s) {
      G.ui.frame(s, 6, 136, 308, 40); G.ui.text(s, this.text + '...'.slice(0, 1 + ((this.t >> 4) % 3)), 18, 146);
      if (this.hint) G.ui.text(s, this.hint, 302 - F.measure(this.hint), 160, hex('#8a83a8'));
    } };
  }
  // Asks until there's a definite answer. The same op may be sent any number of times, so a lost reply does no harm.
  // Whoever gives up starts over from the title screen: the account knows how the trade ended
  function* request(kind, body) {
    const box = waitBox(G.T('Trading')); G.engine.push(box);
    let path = kind, since = Date.now(), lost = 0;
    try {
      for (;;) {
        let r; G.cloud.api('trade/' + path, 'POST', body).then(x => { r = x; }, () => { r = { status: 0 }; });
        while (!r) yield;
        if (r.ok && r.state !== 'waiting') return r;
        if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 429) return { state: 'refused' };
        if (r.ok) { lost = 0; box.hint = path === 'live' ? G.T('B: CANCEL') : ''; } else if (!lost) lost = Date.now();
        const quit = lost && Date.now() - lost > 10000; if (quit) box.hint = G.T('B: TITLE SCREEN');
        for (let i = 0; i < 30; i++) {
          if (G.input.pressed.b && quit) { location.reload(); while (true) yield; }
          if (G.input.pressed.b && !lost && path === 'live') path = 'cancel';
          yield;
        }
        if (path === 'live' && Date.now() - since > 45000) path = 'cancel';
      }
    } finally { G.engine.pop(box); }
  }
  const WHY = { stale: 'The other game has been saved again in the meantime. Try once more!', live: 'The other game has been saved again in the meantime. Try once more!' };
  function* finish(r, slot, mine, name) {
    if (r.state !== 'done') { yield* say(WHY[r.state] ? G.T(WHY[r.state]) : G.T('The trade was cancelled.')); return false; }
    const ed = G.edition.current(), save = r.saves[ed].save.save, theirs = G.Mon.from(save.party[slot]);
    G.state.party[slot] = theirs; G.state.swaps = save.swaps;
    for (const e of Object.keys(r.saves)) G.cloud.adopt(e, r.saves[e]);
    yield* say(G.T('{0} sent {1} to {2}!', G.state.name, mine.name, name));
    yield* G.tradeAnimation(mine, theirs);
    G.track && G.track('lounge', { a: 'trade', got: theirs.species, gave: mine.species });
    yield* arrive(false);
    yield* say(G.T('Trade complete! Take good care of {0}!', theirs.name));
    return true;
  }
  // with somebody in the lounge, after both agreed (src/game/lounge.js)
  function* live(mid, mine, name) {
    const slot = G.state.party.indexOf(mine), at = slot >= 0 && (yield* G.cloud.commitSave());
    const r = yield* request(at ? 'live' : 'cancel', { op: mid, edition: G.edition.current(), at, slot });
    return yield* finish(r, slot, mine, name);
  }

  // ---------------- your other edition ----------------
  let twin = null, actor = null, why = null, asked = 0; // why: 'none', 'elsewhere', 'live' or 'login' when nobody is there
  function drop() { if (actor && G.ow) { const i = G.ow.actors.indexOf(actor); if (i >= 0) G.ow.actors.splice(i, 1); } actor = null; twin = null; }
  const free = (x, y) => { const m = G.ow.map, p = G.ow.player; return m.inside(x, y) && m.passable(x, y) && m.warpAt(x, y) < 0 && !G.ow.actorAt(x, y) && !(p.x === x && p.y === y); };
  function spot(x, y) { // where it was saved, or as close as there's room
    let best = null, d0 = 1e9;
    for (let j = 0; j < G.ow.map.h; j++) for (let i = 0; i < G.ow.map.w; i++) { const d = Math.abs(i - x) + Math.abs(j - y); if (d < d0 && free(i, j)) { best = [i, j]; d0 = d; } }
    return best;
  }
  function place(t) {
    drop();
    const at = spot(t.x | 0, t.y | 0); if (!at) return;
    twin = Object.assign({}, t, { name: String(t.name || '').slice(0, 12), party: t.party.map(G.Mon.from) });
    G.CAST.social_twin = Object.assign({}, G.lookDef(SI.lookIn(t.look)));
    actor = new G.Actor({ x: at[0], y: at[1], dir: 'down', sprite: 'social_twin', ghost: true, twin: true }); // like the others in the lounge it never blocks the way
    G.ow.actors.push(actor);
  }
  async function refresh() {
    const n = ++asked; if (!inZone() || !G.cloud || !G.cloud.api) return;
    if (!G.cloud.loggedIn()) { drop(); why = 'login'; return; }
    await G.cloud.sendOther(); // played here without reaching the server
    const r = await G.cloud.api('twin?edition=' + G.edition.current(), 'GET');
    if (n !== asked || !inZone()) return;
    why = r.ok ? r.why : null; if (r.ok && r.twin) place(r.twin); else drop();
  }
  function* talkToTwin() {
    const t = twin; if (!t) return;
    const ed = title(t.edition); actor.dir = { up: 'down', down: 'up', left: 'right', right: 'left' }[G.ow.player.dir];
    if (!(yield* G.ask(G.T('This is you: {0} from the {1}! Trade a POKéMON?', t.name, ed)))) return;
    if (!t.party.some(m => !m.isEgg)) { yield* say(G.T('There are only EGGs in that party.')); return; }
    if (t.running && !(yield* G.ask(G.T('The {0} is running on another device right now. What was played there since the last SAVE will be lost. Trade anyway?', ed)))) return;
    if (!t.running && t.opened && !(yield* G.ask(G.T('The {0} was opened at {1} and not saved since. If it is still running somewhere, what was played there will be lost. Trade anyway?', ed, clock(t.opened))))) return;
    const pick = yield* SI.pickTeam(1, G.T('Trade which POKéMON?')); if (!pick) return;
    const j = yield* G.partyScreen({ party: t.party, msg: G.T('Trade for which one?'), pick: function* () { return true; } }); if (j < 0) return;
    const mine = pick[0], theirs = t.party[j], line = m => m.name + ' ' + G.T('Lv{0}', m.level);
    if (!(yield* G.ask(G.T('Trade {0} for {1}? Your game will be saved.', line(mine), line(theirs))))) return;
    const slot = G.state.party.indexOf(mine), at = yield* G.cloud.commitSave(); if (!at) return;
    const op = 'self-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    const done = yield* finish(yield* request('self', { op, edition: G.edition.current(), at, slot, twin: { at: t.at, slot: j } }), slot, mine, t.name);
    if (done && G.DATA.species[mine.species] && mine.evoByTrade()) yield* say(G.T('{0} will evolve when you play the {1} again.', mine.name, ed));
    refresh();
  }
  const clock = iso => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  // the TRADE CORNER desk says how to meet your other self
  function* explain() {
    if (why === 'login') yield* say(G.T('Log in on the title screen to trade: both games are kept in your account.'));
    else if (why === 'elsewhere') yield* say(G.T('You can trade with your own {0}, too! SAVE it here in the SOCIAL ZONE, then come back with this game.', title(other())));
  }

  const FX = { draw(s, cx, cy, t) {
    if (!inZone()) return false;
    if (actor && twin && G.lounge) G.lounge.tag(s, twin.name, actor.px - cx + 8, actor.py - cy - (actor.frame().h - 16) - 1, twin.edition, t);
    return true;
  } };
  const onEnter = G.scripts.onEnter;
  G.scripts.onEnter = function (map) {
    const r = onEnter.apply(this, arguments);
    drop(); why = null;
    if (map.name === ZONE) { if (!G.ow.fx.includes(FX)) G.ow.fx.push(FX); refresh(); }
    return r;
  };
  const OW = G.Overworld.prototype, spawnActors = OW.spawnActors;
  OW.spawnActors = function () { spawnActors.apply(this, arguments); if (actor && this.map && this.map.name === ZONE) this.actors.push(actor); };
  const talkTo = G.talkTo;
  G.talkTo = function (a) { return a && a.twin ? talkToTwin() : talkTo.apply(this, arguments); };

  G.trade = { arrive, live, refresh, explain, request, get twin() { return twin; }, get actor() { return actor; }, get why() { return why; } };
})(window.G);
