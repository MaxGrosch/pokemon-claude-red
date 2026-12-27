// How fast the game plays: SPEED ×2, FAST battles, the text speed, and holding B to turn pages and wind scenes forward.
// The one place that decides it. Rules are never touched: more steps of the same size, or fewer frames shown of a motion.
// Plan and measurements: docs/plans/spieltempo.md
(function (G) {
  'use strict';
  const F = G.font, P = G.PAL;
  const WIND = 4, HOLD = 15, PAGE = 6; // steps a frame while winding; real frames until B counts as held, and a page stays up

  // whoever else is in the picture shares the clock: link battles, the lounge and the SOCIAL ZONE keep the normal pace
  function shared() {
    const L = G.lounge;
    return !!((G.ow && G.ow.map && G.socialInternals && G.ow.map.name === G.socialInternals.ZONE) || (L && (L.link || L.net.want)));
  }
  const options = () => (G.state && G.state.options) || {};

  // ---------------- holding B ----------------
  // Only a press made while something is playing counts. Whoever runs into a scene with B down has not asked to skip it
  let armed = false, heldFor = 0;
  const playing = () => G.scriptRunning > 0 || G.engine.top() instanceof G.ui.TextBox || G.engine.scenes.some(s => s instanceof G.BattleScene);
  // once per step, right after the buttons were read (src/core/engine.js)
  function update() {
    const I = G.input;
    if (!I.down.b) { armed = false; heldFor = 0; return; }
    if (I.pressed.b) { armed = playing(); heldFor = 0; }
    if (armed && !G.engine.bonus) heldFor++;
  }
  const skipping = () => armed && heldFor > HOLD;
  // One per page that waits for a button: true once it has been up long enough and B is held. Menus never ask
  function pageTimer() {
    let n = 0;
    return () => {
      if (!skipping()) { n = 0; return false; }
      if (!G.engine.bonus) n++;
      if (n < PAGE) return false;
      if (G.state) options().skipKnown = true;
      return true;
    };
  }

  // ---------------- text ----------------
  const INSTANT = 4, speed = () => options().textSpeed || 2; // letters a frame; INSTANT shows the page at once
  const instant = () => speed() >= INSTANT || skipping();
  const letters = (n, total) => instant() ? total : Math.min(total, n + (G.input.down.a || G.input.down.b ? 4 : speed()));
  // under a page of dialogue until it was used for the first time
  const skipHint = () => options().skipKnown || !G.state ? '' : G.T('HOLD {0}: SKIP', G.touchUI || !G.controls ? 'B' : G.controls.hint('b'));

  // ---------------- steps ----------------
  // Asked by the engine after every step. Only what is named here speeds up, so menus stay steerable and anything new
  // runs at normal speed
  function steps() {
    const top = G.engine.top(); if (!G.state || !top || shared()) return 1;
    const world = top === G.ow || top instanceof G.ui.TextBox;
    if (world && G.scriptRunning > 0 && skipping()) return WIND;
    return options().turbo && (world || (top instanceof G.BattleScene && !top.menu)) ? 2 : 1;
  }

  // ---------------- FAST battles ----------------
  // One frame in so many is shown of these motions, by method of BattleScene. Never list one that shows a message or reads a
  // button: a press lasts a whole frame and would answer several questions at once. Throwing a BALL is left as it is
  const PACE = {
    slideIn: 5, foeAppears: 4, trainerLeaves: 5, playerThrows: 5, ballOpen: 5, recall: 3, trainerReturns: 4,
    anim: 2, statusAnim: 3, statAnim: 3, hitFlash: 3, syncHp: 4, faint: 3, expBar: 5, flee: 3, substitute: 3, transform: 3,
    transition: 4, fade: 3,
  };
  const fast = b => !!b && !b.o.pvp && options().battleSpeed !== 'normal' && !shared();
  // the motion runs to its end either way: same state, same sounds, fewer pictures
  function* fold(gen, n) {
    for (let i = 1; ; i++) { const r = gen.next(); if (r.done) return r.value; if (i % n === 0) yield; }
  }
  // frames a message that goes on by itself stays up
  const pause = (n, b) => skipping() ? Math.min(n, PAGE) : fast(b) ? Math.min(n, n > 20 ? 20 : 14) : n;

  const prevPost = G.postDraw;
  G.postDraw = function (s) {
    const n = steps(); if (n > 1) F.drawOutlined(s, n > 2 ? '▶▶▶' : '▶▶', n > 2 ? 299 : 306, 3, P.white, P.outline);
    if (prevPost) prevPost(s);
  };

  G.tempo = { PACE, INSTANT, update, skipping, pageTimer, instant, letters, skipHint, steps, fast, fold, pause };
})(window.G);
