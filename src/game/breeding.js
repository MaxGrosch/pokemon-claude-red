// Breeding and eggs, after Gold/Silver and simplified: the breeder in CERULEAN CITY (src/scripts/breeder.js) keeps DITTO,
// so one POKéMON is enough and there are no genders. All the numbers are here.
//
// An egg is an ordinary Mon with `egg`, the steps left until it hatches, and 0 HP, as in the original: whatever asks for
// a POKéMON that can still fight (battles, EXP., poison, the follower) passes it over without knowing about eggs.
// What it will be is settled when it's laid, DVs and all, so loading a save doesn't reroll it.
(function (G) {
  'use strict';
  const D = () => G.DATA;
  const EGG_READY = 500;   // steps until the breeder has found an egg
  const PRICE = 500;       // for the egg; the POKéMON goes back for free
  const HATCH_LEVEL = 5;
  const CYCLE = 128;       // steps; 256 in the original, halved so an egg hatches within an evening
  const CYCLES = 20;       // most species, the starters among them
  const OTHER_CYCLES = {   // egg cycles of the base forms that differ (pokecrystal, data/pokemon/base_stats)
    MAGIKARP: 5, PIKACHU: 10, CLEFAIRY: 10, JIGGLYPUFF: 10,
    CATERPIE: 15, WEEDLE: 15, PIDGEY: 15, RATTATA: 15, SPEAROW: 15, ZUBAT: 15, GEODUDE: 15,
    ONIX: 25, HITMONLEE: 25, HITMONCHAN: 25, MR_MIME: 25, SCYTHER: 25, JYNX: 25, ELECTABUZZ: 25, MAGMAR: 25, PINSIR: 25,
    OMANYTE: 30, KABUTO: 30, EEVEE: 35, AERODACTYL: 35, CHANSEY: 40, LAPRAS: 40, SNORLAX: 40, DRATINI: 40,
    MEW: 80, // 120 in the original
  };
  const NO_EGGS = new Set(['ARTICUNO', 'ZAPDOS', 'MOLTRES', 'MEW', 'DITTO']);
  // One egg per save, and not of its own kind. MEW doesn't evolve into MEWTWO, so the evolutions know nothing of this.
  // The flag is set when the egg is taken, not when it's laid: who fetches the POKéMON early gets no egg and may try again.
  const ONCE = { MEWTWO: { child: 'MEW', flag: 'EVENT_GOT_MEW_EGG' } };

  // ---------------- rules ----------------
  let pre = null; // species → what it evolves from, read off the evolutions
  function baseForm(sp) {
    if (!pre) { pre = {}; for (const id in D().species) for (const e of D().species[id].evos || []) pre[e.to] = id; }
    while (pre[sp]) sp = pre[sp];
    return sp;
  }
  const childOf = sp => ONCE[sp] ? ONCE[sp].child : baseForm(sp);
  // why there will be no egg: 'never', 'again' (it had its one), or null when there will. One from the EXTRAS menu can't have
  // the only egg: what hatches would never count
  function refusal(m) {
    if (m.isEgg || m.sp.glitch || NO_EGGS.has(m.species)) return 'never';
    const o = ONCE[m.species];
    return !o ? null : m.extra ? 'never' : G.flag(o.flag) ? 'again' : null;
  }
  const canBreed = m => !refusal(m);
  const onlyOne = e => Object.values(ONCE).find(o => o.child === e.species); // e: an egg, also as saved
  function taken(e) { const o = onlyOne(e); if (o) G.setFlag(o.flag); }
  const hatchSteps = sp => (OTHER_CYCLES[baseForm(sp)] || CYCLES) * CYCLE;
  // DEFENSE and SPECIAL come from the parent, the other DVs are rolled. A POKéMON from the EXTRAS menu passes its mark on.
  function makeEgg(parent) {
    const roll = () => Math.floor(Math.random() * 16), sp = childOf(parent.species);
    const m = new G.Mon(sp, HATCH_LEVEL, { dvs: { atk: roll(), def: parent.dv.def, spd: roll(), spc: parent.dv.spc }, extra: parent.extra });
    m.egg = hatchSteps(sp); m.hp = 0;
    return m;
  }
  function hint(m) {
    return m.egg > 2560 ? G.T("It'll take a long time to hatch.") : m.egg > 640 ? G.T('It moves now and then. It needs a while yet.')
      : m.egg > 128 ? G.T('Sounds come from inside. It will hatch soon!') : G.T("It's about to hatch!");
  }
  // what a save may hold (src/game/savetransfer.js)
  const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  const validEgg = m => m.egg === undefined || (whole(m.egg, hatchSteps(m.species)) && m.hp === 0);
  function validBreeder(b, monOk) {
    if (b === undefined || b === null) return true;
    return typeof b === 'object' && whole(b.steps, EGG_READY) && !!(b.mon || b.egg) && (!b.mon || (monOk(b.mon) && b.mon.egg === undefined)) && (!b.egg || (monOk(b.egg) && b.egg.egg !== undefined));
  }

  // ---------------- the party ----------------
  G.hatched = () => G.state.party.filter(m => !m.isEgg);
  G.canPartWith = m => G.hatched().some(x => x !== m); // never leave the player with nothing but eggs

  // ---------------- steps and hatching ----------------
  G.stepHooks = G.stepHooks || [];
  G.stepHooks.push(st => {
    if (st.breeder && st.breeder.steps < EGG_READY) st.breeder.steps++;
    for (const m of st.party) if (m.isEgg && m.egg > 0) m.egg--;
  });
  // asked at the very end of a step: doors, scripts, trainers and wild POKéMON go first, and the egg waits for a quiet one.
  // It also waits while online with others and while an escaped trainer's script is pending (src/game/glitches.js).
  const ready = () => G.state.party.some(m => m.isEgg && m.egg <= 0) && G.ow.map.name !== 'SocialZone' && !(G.glitch && G.glitch.blocked());

  const { hex, mix } = G.gfx;
  class HatchScene {
    constructor(sp) { this.sp = sp; this.opaque = true; this.t = 0; this.crack = 0; this.shake = 0; this.flash = 0; this.open = false; }
    update() { this.t++; if (this.shake > 0) this.shake--; if (this.flash > 0) this.flash = Math.max(0, this.flash - 0.04); }
    draw(s) {
      const a = hex('#f8e8b8'), b = hex('#f0d898'), W = G.PAL.white;
      for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) s.data[y * 320 + x] = Math.floor(Math.hypot(x - 160, y - 72) / 14 - this.t / 16) & 1 ? a : b;
      const dx = Math.round(Math.sin(this.shake * 1.1) * 3);
      s.blit(G.pokeSprite(this.open ? this.sp : '_EGG', 'front'), 128 + dx, 40);
      if (!this.open) { // the crack runs round the egg from left to right
        const pts = [[143, 78], [148, 73], [152, 80], [157, 74], [162, 81], [167, 74], [172, 80], [177, 75]], n = Math.round(this.crack * (pts.length - 1));
        for (let i = 0; i < n; i++) for (let k = 0; k <= 8; k++) {
          const x = Math.round(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / 8) + dx, y = Math.round(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / 8);
          s.pset(x, y, G.PAL.outline); s.pset(x, y + 1, G.PAL.outline);
        }
      }
      if (this.flash > 0) { const d = s.data; for (let i = 0; i < d.length; i++) d[i] = mix(d[i], W, this.flash); }
    }
  }
  function* hatch(m) {
    yield* G.say(G.T('Huh?'));
    const sc = new HatchScene(m.species);
    G.engine.push(sc);
    try {
      for (let k = 1; k <= 4; k++) { // A skips ahead
        sc.shake = 20; sc.crack = k / 4; G.sfx && G.sfx('blip');
        for (let i = 0; i < 40; i++) { if (G.input.pressed.a) k = 4; yield; }
      }
      delete m.egg; m.healFull();
      sc.open = true; sc.flash = 1;
      G.cry && G.cry(m.species);
      yield* G.engine.wait(40);
      G.sfx && G.sfx('get_mon');
      yield* G.say(G.T('{0} hatched from the EGG!', m.sp.name));
      G.dexOwn(m);
      yield* G.offerNickname(m);
    } finally { G.engine.pop(sc); }
  }
  G.hatchEggs = function* () { for (const m of G.state.party.slice()) if (m.isEgg && m.egg <= 0) yield* hatch(m); };

  G.breeding = { EGG_READY, PRICE, HATCH_LEVEL, baseForm, refusal, canBreed, onlyOne, taken, hatchSteps, makeEgg, hint, validEgg, validBreeder, ready };
})(window.G);
