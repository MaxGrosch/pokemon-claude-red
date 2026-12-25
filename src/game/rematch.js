// Rematches: beaten trainers and gym leaders fight again when talked to, with a party grown to match yours.
// The win flags stay as they are: they drive the story and keep trainers from challenging you on sight.
(function (G) {
  'use strict';
  const COOLDOWN = 300; // steps before the same trainer is up for another one (steps, so double speed and the clock don't matter)
  const GAP = 2;        // their strongest POKéMON ends up this many levels below yours, never below its original level

  const strongest = party => Math.max(0, ...party.map(m => m.level));
  const ready = key => G.state.steps >= (G.state.rematch[key] || 0);
  function shiftFor(cls, n, party) { return Math.max(0, strongest(party) - GAP - strongest(G.makeTrainerParty(cls, n))); }

  // "Want a rematch?" → the battle's result, or null when there was none. key tells trainers of one class apart
  function* offer(cls, n, key, opts) {
    key = key || cls;
    if (!ready(key) || !(yield* G.ask(G.T('Want a rematch?')))) return null;
    const enemyParty = G.makeTrainerParty(cls, n, shiftFor(cls, n, G.state.party));
    // not trainerBattleFlow: scripts hang doors and story events on that one
    const r = yield* G.startTrainerBattle(cls, n, Object.assign({ enemyParty }, opts));
    if (r === 'win') G.state.rematch[key] = G.state.steps + COOLDOWN;
    return r;
  }

  const talk = G.trainerTalk;
  G.trainerTalk = function* (a) {
    const th = a.obj.th, tr = a.obj.trainer, beaten = G.flag(th.flag);
    yield* talk(a);
    if (beaten) yield* offer(tr.cls, tr.n, th.flag, { winText: G.fmt(G.textFor(th.end)) });
  };

  G.rematch = { COOLDOWN, GAP, ready, shiftFor, offer };
})(window.G);
