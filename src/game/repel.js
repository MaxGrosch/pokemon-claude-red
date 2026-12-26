// REPEL: how long it lasts, no wasting a second one, and the offer to use the next. state.repel counts the steps left on
// maps with wild POKéMON, state.repelItem remembers which one is working. Plan: docs/plans/alltag-und-pokedex.md
(function (G) {
  'use strict';
  const STEPS = { REPEL: 100, SUPER_REPEL: 200, MAX_REPEL: 250 };
  // false while one is still working: nothing is used up
  function use(id) {
    const S = G.state;
    if (S.repel > 0 || !G.bag.has(id)) return false;
    G.bag.remove(id, 1); S.repel = STEPS[id]; S.repelItem = id;
    return true;
  }
  // one step; true exactly when the effect ends
  function tick() {
    const S = G.state;
    return S.repel > 0 && --S.repel === 0;
  }
  function* wornOff() {
    const S = G.state, id = S.repelItem; S.repelItem = null; // saves from before this existed don't say which one it was
    yield* G.say(G.T("REPEL's effect wore off."));
    if (id && G.bag.has(id) && (yield* G.ask(G.T('Use another {0}? You have {1}.', G.itemName(id), G.bag.count(id)))) && use(id) && G.sfx) G.sfx('heal');
  }
  // from the bag
  function* fromBag(id, scr) {
    if (use(id)) yield* scr.say(G.T("REPEL's effect lingers around you."));
    else yield* scr.say(G.T('The last REPEL is still working. Steps left: {0}', G.state.repel));
  }
  const valid = S => (S.repel === undefined || (Number.isInteger(S.repel) && S.repel >= 0 && S.repel <= STEPS.MAX_REPEL)) &&
    (S.repelItem === undefined || S.repelItem === null || Object.prototype.hasOwnProperty.call(STEPS, S.repelItem));
  G.repel = { STEPS, use, tick, wornOff, fromBag, valid };
})(window.G);
