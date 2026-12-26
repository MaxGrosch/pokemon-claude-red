// House rules layered over the Generation I data: type fixes, GHOST moves, critical hits and the EXP. share.
// Numbers live here and nowhere else. Link battles run the same battle in two browsers from one shared random sequence,
// so every rule a link battle uses is fixed for everyone: after changing one, bump VERSION in lounge.js and tools/lounge.py.
// Plan and reasoning: docs/plans/komfort-und-kampf.md
(function (G) {
  'use strict';
  // ---------------- types ----------------
  // [attack, defence, factor]: what Gold/Silver changed between the types that exist here
  const TYPE_FIXES = [['GHOST', 'PSYCHIC_TYPE', 2], ['BUG', 'POISON', 0.5], ['POISON', 'BUG', 1], ['ICE', 'FIRE', 0.5]];
  const chart = G.DATA.typeChart;
  for (const [a, d, x] of TYPE_FIXES) {
    const row = chart.find(r => r[0] === a && r[1] === d);
    if (row) row[2] = x; else chart.push([a, d, x]);
  }
  // LICK, CONFUSE RAY and NIGHT SHADE are GHOST moves already; DREAM EATER joins them
  const GHOST_MOVES = ['LICK', 'CONFUSE_RAY', 'NIGHT_SHADE', 'DREAM_EATER'];
  for (const id of GHOST_MOVES) G.DATA.moves[id].type = 'GHOST';

  // Generation I reads physical or special off the type. DREAM EATER keeps the SPECIAL stat it always used: as a physical
  // move it would be weaker on GENGAR's line, the only POKéMON that learn it by level
  const PHYSICAL = new Set(['NORMAL', 'FIGHTING', 'FLYING', 'POISON', 'GROUND', 'ROCK', 'BUG', 'GHOST', 'BIRD']);
  const STAYS_SPECIAL = new Set(['DREAM_EATER']);
  const isPhysical = md => PHYSICAL.has(md.type) && !STAYS_SPECIAL.has(md.id);

  // ---------------- critical hits ----------------
  // out of 256 per stage, whatever the user's speed: 10%, 17%, 25%, 33%, 50%
  const CRIT = [26, 43, 64, 85, 128];
  const critChance = (highCrit, focus) => CRIT[(highCrit ? 2 : 0) + (focus ? 1 : 0)];

  // ---------------- experience ----------------
  const BENCH = 0.25; // what a POKéMON that stayed on the bench gets, next to the full amount for each fighter
  // Who gets how much for a foe worth `base`. → [{ mon, amt, bench }]; changes nothing.
  // mode: 'modern' (the EXP SHARE switch), 'expall' (the original item) or 'classic' (fighters split it)
  function expShares(party, participants, base, mode) {
    const alive = party.filter(m => m.hp > 0), fought = participants.filter(m => m.hp > 0);
    if (!fought.length) return [];
    const part = x => Math.max(1, Math.floor(x));
    if (mode === 'modern') {
      return fought.map(mon => ({ mon, amt: part(base), bench: false }))
        .concat(alive.filter(m => !fought.includes(m)).map(mon => ({ mon, amt: part(base * BENCH), bench: true })));
    }
    if (mode === 'expall') {
      const all = part(Math.floor(base / 2 / alive.length)), share = part(base / (fought.length * 2));
      return alive.map(mon => ({ mon, amt: all + (fought.includes(mon) ? share : 0), bench: false }));
    }
    return fought.map(mon => ({ mon, amt: part(base / fought.length), bench: false }));
  }
  const expMode = () => G.state.options.expShare !== false ? 'modern' : G.bag.has('EXP_ALL') ? 'expall' : 'classic';

  // ---------------- poison while walking ----------------
  // after Diamond/Pearl: it costs 1 HP every four steps, but ends at 1 HP instead of knocking anyone out.
  // Not a battle rule, so link battles don't care. → the POKéMON that just got over it
  function poisonStep(party) {
    const over = party.filter(m => m.status === 'PSN' && m.hp > 0 && (m.hp = Math.max(1, m.hp - 1)) === 1);
    for (const m of over) m.status = null;
    return over;
  }

  G.rules = { TYPE_FIXES, GHOST_MOVES, isPhysical, CRIT, critChance, BENCH, expShares, expMode, poisonStep };
})(window.G);
