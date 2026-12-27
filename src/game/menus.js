// Start menu, trainer card, options, save/load and the naming keyboard.
(function (G) {
  'use strict';
  const { hex, shade, mix } = G.gfx;
  const P = G.PAL, F = G.font;
  const INK = hex('#3a3a4c');

  // ---------------- save / load ----------------
  // every edition has its own save (src/core/slots.js); a running game always goes to the slot of its own edition
  // the PC's boxes as a list with no gaps: CHANGE BOX used to jump straight to, say, BOX 5, leaving empty slots that
  // crashed every new POKéMON registration and saved as nulls the game couldn't load back (repaired here on load too)
  G.fixBoxes = function (S) {
    S.box = Math.max(0, Math.min(G.storage.BOXES - 1, S.box | 0));
    const old = Array.isArray(S.boxes) ? S.boxes : [];
    S.boxes = Array.from({ length: Math.max(old.length, S.box + 1) }, (_, i) => Array.isArray(old[i]) ? old[i].filter(Boolean) : []);
    S.party = (S.party || []).filter(Boolean);
    return S;
  };
  G.currentBox = () => G.fixBoxes(G.state).boxes[G.state.box];
  // the running game as it is stored. writeSave() puts it in the browser; saveGame() is the player's own SAVE, which also gives
  // the game its place: from then on it saves itself (src/game/autosave.js)
  G.packSave = function () {
    const S = G.fixBoxes(G.state);
    return Object.assign({}, S, { edition: G.edition.of(S), party: S.party.map(m => m.toJSON()), boxes: S.boxes.map(b => b.map(m => m.toJSON())), savedAt: Date.now() });
  };
  G.writeSave = function (data, text = JSON.stringify(data)) {
    const ok = G.slots.set(data.edition, 'save', text);
    if (G.autosave) G.autosave.wrote(text, ok);
    return ok;
  };
  G.saveGame = function () { const ok = G.writeSave(G.packSave()); if (ok && G.autosave) G.autosave.arm(); return ok; };
  G.loadSave = function (ed) {
    try {
      ed = ed || G.edition.selected();
      const raw = G.slots.get(ed, 'save'); if (!raw) return null;
      const d = JSON.parse(raw);
      d.party = (d.party || []).filter(Boolean).map(G.Mon.from); d.boxes = (d.boxes || [[]]).map(b => (b || []).filter(Boolean).map(G.Mon.from));
      return G.fixBoxes(Object.assign(G.newState(), d, { edition: ed }));
    } catch (e) { return null; }
  };
  G.hasSave = ed => !!G.slots.get(ed || G.edition.selected(), 'save');

  // ---------------- start menu ----------------
  G.openStartMenu = function () { G.spawnScript(G.startMenu(), 'startmenu'); };
  G.startMenu = function* () {
    {
      if (G.glitch) G.glitch.noteText(null); // the START menu is text box 0
      G.sfx && G.sfx('menu');
      let sel = 0;
      for (;;) {
        const items = [];
        if (G.flag('EVENT_GOT_POKEDEX')) items.push('POKéDEX');
        if (G.state.party.length) items.push('POKéMON');
        items.push('ITEM', G.state.name, 'SHARE', 'SAVE', 'EXTRAS', 'OPTION', 'EXIT');
        const r = yield* G.choose(items, { x: 222, y: 6, w: 92, sel: Math.min(sel, items.length - 1) });
        if (r < 0 || items[r] === 'EXIT') return;
        sel = r;
        const it = items[r];
        if (it === 'POKéDEX') yield* G.pokedex();
        else if (it === 'POKéMON') { const res = yield* G.partyScreen({}); if (res === -2) return; }
        else if (it === 'ITEM') { yield* G.bagScreen(); if (G.closeMenus) { G.closeMenus = false; return; } }
        else if (it === G.state.name) yield* G.trainerCard();
        else if (it === 'SHARE') yield* G.shareMenu();
        else if (it === 'SAVE') {
          if (yield* G.ask(G.T('Would you like to SAVE the game?'))) {
            G.saveGame(); G.sfx && G.sfx('save');
            yield* G.say(G.T('{0} saved the game!', G.state.name));
            if (G.cloudAfterSave) yield* G.cloudAfterSave(); // cloud copy: offers a free account, or syncs to it (src/game/cloudsave.js)
          }
        }
        else if (it === 'EXTRAS') yield* G.extras.menu(); // any POKéMON, any item, double speed (src/game/extras.js)
        else if (it === 'OPTION') yield* G.optionsMenu();
      }
    }
  };

  // ---------------- trainer card ----------------
  const BADGES = ['BOULDERBADGE', 'CASCADEBADGE', 'THUNDERBADGE', 'RAINBOWBADGE', 'SOULBADGE', 'MARSHBADGE', 'VOLCANOBADGE', 'EARTHBADGE'];
  const LEADERS = ['BROCK', 'MISTY', 'LT.SURGE', 'ERIKA', 'KOGA', 'SABRINA', 'BLAINE', 'GIOVANNI'];
  G.BADGES = BADGES;
  function drawBadge(s, i, x, y, has) {
    const shapes = [
      ['..#..', '.###.', '#####', '#####', '.###.'], ['..#..', '.###.', '#####', '.###.', '..#..'], ['#.#.#', '.###.', '##.##', '.###.', '#.#.#'],
      ['.#.#.', '#####', '#####', '.###.', '..#..'], ['.###.', '#...#', '#.#.#', '#...#', '.###.'], ['#####', '#...#', '#.#.#', '#...#', '#####'],
      ['..#..', '.#.#.', '#.#.#', '.#.#.', '..#..'], ['.###.', '#####', '##.##', '#####', '.###.'],
    ];
    const cols = ['#a0a0a8', '#58a8f0', '#f8b830', '#78d078', '#e060a8', '#e8c848', '#f06038', '#58c098'];
    const c = has ? hex(cols[i]) : hex('#6a6a7a');
    shapes[i].forEach((r, j) => { for (let k = 0; k < 5; k++) if (r[k] === '#') { s.rect(x + k * 3, y + j * 3, 3, 3, c); if (has && j < 2) s.pset(x + k * 3, y + j * 3, shade(c, 0.4)); } });
  }
  G.drawBadge = drawBadge;
  G.trainerCard = function* () {
    const scene = { opaque: true, t: 0, done: false, update(f) { this.t++; if (f && (G.input.pressed.a || G.input.pressed.b)) this.done = true; }, draw(s) {
      G.menuBg(s, '#d8b060', '#cca050', this.t);
      G.ui.frame(s, 12, 8, 296, 164, 'red', hex('#fff8e8'));
      const S = G.state;
      const ed = G.edition.info();
      G.ui.text(s, G.T('TRAINER CARD'), 26, 18, hex('#c04040'));
      F.drawSmall(s, G.T(ed.title), 180 - F.measureSmall(G.T(ed.title)), 20, hex(ed.ink));
      const rows = [['NAME', S.name], ['ID No.', String(S.trainerId || 0).padStart(5, '0')], ['MONEY', '$' + S.money], ['POKéDEX', Object.keys(S.dex.caught).length + ''], ['TIME', Math.floor(S.playTime / 216000) + ':' + String(Math.floor(S.playTime / 3600) % 60).padStart(2, '0')]];
      rows.forEach(([a, b], i) => { G.ui.text(s, G.T(a), 26, 38 + i * 15, hex('#8a7a60')); G.ui.text(s, b, 180 - F.measure(b), 38 + i * 15); });
      const pic = G.castPortrait ? G.castPortrait('red') : G.trainerPicPx ? G.trainerPicPx(G.CAST.red) : G.scale3x(G.chars.makeCharacter(G.CAST.red).down[0]);
      s.blit(pic, 238 - (pic.w >> 1), 104 - pic.h);
      G.ui.frame(s, 20, 118, 280, 48, 'gray');
      BADGES.forEach((b, i) => { const x = 34 + i * 33; drawBadge(s, i, x, 130, S.badges.includes(b)); F.drawSmall(s, String(i + 1), x + 6, 150, INK); });
    } };
    yield* G.engine.run(scene);
  };

  // ---------------- options ----------------
  // [name, what it says now, change it]
  const onOff = v => v ? 'ON' : 'OFF';
  const OPTIONS = [
    ['TEXT SPEED', O => ['SLOW', 'MID', 'FAST', 'INSTANT'][(O.textSpeed || 2) - 1], O => { O.textSpeed = (O.textSpeed || 2) % G.tempo.INSTANT + 1; }],
    ['BATTLE SPEED', O => O.battleSpeed === 'normal' ? 'NORMAL' : 'FAST', O => { O.battleSpeed = O.battleSpeed === 'normal' ? 'fast' : 'normal'; }],
    ['BATTLE ANIM', O => onOff(O.battleAnim), O => { O.battleAnim = !O.battleAnim; }],
    ['BATTLE STYLE', O => O.battleStyle === 'shift' ? 'SHIFT' : 'SET', O => { O.battleStyle = O.battleStyle === 'shift' ? 'set' : 'shift'; }],
    ['SOUND', O => onOff(!O.mute), O => { O.mute = !O.mute; if (G.audio) G.audio.setMute(O.mute); }],
    ['DAY/NIGHT', O => onOff(O.dayNight !== false), O => { O.dayNight = O.dayNight === false; }],
    ['FOLLOWER', O => onOff(O.follower !== false), O => { O.follower = O.follower === false; }], // the lead POKéMON walking behind you (src/game/follower.js)
  ];
  const NEWS = ['NEWS', O => onOff(O.news !== false), O => { O.news = O.news === false; }]; // what the family achieves (src/game/live.js)
  G.optionsMenu = function* () {
    const O = G.state.options, rows = G.live.family ? [...OPTIONS, NEWS] : OPTIONS; let r = 0;
    for (;;) {
      r = yield* G.choose(rows.map(([name, now]) => name + ': ' + now(O)).concat('CONTROLS', 'CANCEL'), { x: 120, y: G.live.family ? 12 : 30, w: 190, sel: r });
      if (rows[r]) rows[r][2](O);
      else if (r === rows.length) yield* G.controlsMenu(); // keys and touch pad (src/game/controls.js)
      else return;
    }
  };

  // ---------------- naming screen ----------------
  G.namingScreen = function* (prompt, def, max) {
    const rows = ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZÄÖÜ ', 'abcdefghij', 'klmnopqrst', 'uvwxyzäöüß', '0123456789'];
    const COLS = rows[0].length, cellX = i => 42 + i * 26;
    const extra = ['DEL', 'END'];
    let name = '', cx = 0, cy = 0;
    const nb = G.nameBuffer ? G.nameBuffer() : null; // the same bytes the Game Boy's buffer would hold (src/game/glitches.js)
    const del = () => { if (!name) return; name = name.slice(0, -1); if (nb) nb.del(name.length); };
    const scene = { opaque: true, t: 0, done: false, update(f) {
      this.t++; if (!f) return;
      const I = G.input, Pt = G.pointer;
      if (Pt && (Pt.moved || Pt.pressed) && Pt.inside) { // hover/tap a letter, DEL or END; the click arrives as A
        let hit = false;
        rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (Pt.in(cellX(i) - 12, 54 + j * 15 - 2, 26, 15)) { cx = i; cy = j; hit = true; } });
        const y = 54 + rows.length * 15;
        if (Pt.in(46, y - 2, 60, 15)) { cy = rows.length; cx = 0; hit = true; } else if (Pt.in(186, y - 2, 60, 15)) { cy = rows.length; cx = 5; hit = true; }
        if (!hit && Pt.pressed) Pt.consume();
      }
      if (I.repeat('left')) cx = (cx + COLS - 1) % COLS; if (I.repeat('right')) cx = (cx + 1) % COLS;
      if (I.repeat('up')) cy = (cy + rows.length) % (rows.length + 1); if (I.repeat('down')) cy = (cy + 1) % (rows.length + 1);
      // letters typed on a keyboard go straight in (the grid still works with arrows, taps and a pad)
      for (const ch of (I.takeTyped ? I.takeTyped() : [])) {
        if (ch === '\b') del();
        else if (name.length < max) { if (nb) nb.add(name.length, ch); name += ch; if (name.length >= max) { cy = rows.length; cx = 5; } }
      }
      if (I.pressed.b) del();
      if (I.pressed.start) { this.done = true; }
      if (I.pressed.a) {
        if (cy === rows.length) { if (cx < 4) del(); else this.done = true; }
        else { const ch = rows[cy][cx]; if (ch && name.length < max) { if (nb) nb.add(name.length, ch); name += ch; } if (name.length >= max) { cy = rows.length; cx = 5; } }
      }
    }, draw(s) {
      G.menuBg(s, '#6a9ae0', '#5a88d0', this.t);
      G.ui.frame(s, 20, 6, 280, 36);
      G.ui.text(s, prompt, 32, 12);
      G.ui.text(s, name + (Math.floor(this.t / 20) % 2 ? '_' : ''), 32, 26, hex('#c04040'));
      G.ui.frame(s, 20, 44, 280, 132);
      rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const x = cellX(i), y = 54 + j * 15; F.draw(s, r[i], x, y, INK, hex('#d6d4cc')); if (i === cx && j === cy) G.ui.cursor(s, x - 10, y, this.t); } });
      const y = 54 + rows.length * 15;
      G.ui.text(s, G.T('DEL'), 60, y); G.ui.text(s, G.T('END'), 200, y);
      if (cy === rows.length) G.ui.cursor(s, cx < 4 ? 50 : 190, y, this.t);
    } };
    if (G.input.setTextMode) G.input.setTextMode(true);
    try { yield* G.engine.run(scene); } finally { if (G.input.setTextMode) G.input.setTextMode(false); }
    G.lastNameBuf = nb ? nb.bytes() : null;
    return name.trim() || def;
  };
})(window.G);
