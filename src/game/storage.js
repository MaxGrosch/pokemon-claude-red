// Where POKéMON are kept: the party, then the PC's boxes. Everything that hands the player a new POKéMON (a catch, a gift,
// a trade) goes through store(), so none can get lost or overfill a box. The PC's own menus move them by the player's choice.
// Plan and reasoning: docs/plans/alltag-und-pokedex.md
(function (G) {
  'use strict';
  const PARTY_SIZE = 6, BOXES = 12, BOX_SIZE = 20;
  // where the next POKéMON goes: 'party', a box index, or -1 when all is full. Changes nothing
  function room() {
    const S = G.state;
    if (S.party.length < PARTY_SIZE) return 'party';
    for (let k = 0; k < BOXES; k++) { const i = (S.box + k) % BOXES; if ((S.boxes[i] || []).length < BOX_SIZE) return i; }
    return -1;
  }
  // → { where: 'party' | 'box' | 'full', box, switched }. A full box makes the next one with room the active one
  function store(m) {
    const S = G.state, to = room();
    if (to === -1) return { where: 'full' };
    if (to === 'party') { S.party.push(m); return { where: 'party' }; }
    const switched = to !== S.box;
    S.box = to; G.currentBox().push(m);
    return { where: 'box', box: to, switched };
  }
  G.storage = { PARTY_SIZE, BOXES, BOX_SIZE, room, store };
})(window.G);
