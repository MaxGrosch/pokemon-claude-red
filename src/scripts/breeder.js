// The breeder's house in CERULEAN CITY: leave a POKéMON, walk, come back for it and an egg. The rules are in
// src/game/breeding.js. The original has no such house, so it's added here and the generated map data stays untouched.
//
// G.state.breeder is null, or { mon, egg, steps }: what's still there (as saved POKéMON) and the steps since it was left,
// counted up to EGG_READY. The egg is laid on arrival and kept back until then, so reloading can't reroll it.
(function (G) {
  'use strict';
  const S = G.S, B = G.breeding, HOUSE = 'CeruleanBreederHouse', MAPS = G.MAPDATA.maps;

  // ---------------- the house ----------------
  const DOOR = { x: 31, y: 25 }; // the green building beside the MART had windows only
  (function build() {
    const city = MAPS.CeruleanCity, like = MAPS.CeruleanTradeHouse, at = (x, y) => y * city.w + x;
    const tradeDoor = city.warps.find(w => w.to === 'CeruleanTradeHouse');
    city.cells[at(DOOR.x, DOOR.y)] = city.cells[at(tradeDoor.x, tradeDoor.y)];
    const warp = city.warps.push({ x: DOOR.x, y: DOOR.y, to: HOUSE, warp: 0 }) - 1; // at the end: warps find each other by number
    const obj = (id, x, y, sprite, move, dir, more) => Object.assign({ id, x, y, sprite, move, dir, text: '', textLabel: '' }, more);
    MAPS[HOUSE] = Object.assign({}, like, {
      cnst: 'CERULEAN_BREEDER_HOUSE', cells: like.cells.slice(), signs: [], hidden: [],
      warps: like.warps.map(w => ({ x: w.x, y: w.y, to: 'LAST_MAP', warp })),
      objs: [obj('BREEDER', 2, 3, 'middle_aged_woman', 'STAY', 'RIGHT'), obj('BREEDER_DITTO1', 5, 2, 'monster', 'STAY', 'DOWN', { species: 'DITTO' }), obj('BREEDER_DITTO2', 6, 5, 'monster', 'WALK', 'ANY_DIR', { species: 'DITTO' })],
    });
    if (G.BUILDING_STYLE) G.BUILDING_STYLE[HOUSE] = { roof: 'green' };
    if (G.MUSIC && G.MUSIC.mapSongs) G.MUSIC.mapSongs.CERULEAN_BREEDER_HOUSE = G.MUSIC.mapSongs[like.cnst];
  })();

  // ---------------- the breeder ----------------
  const say = (t, ...v) => G.say(G.T(t, ...v));
  const nameOf = b => G.Mon.from(b.mon).name;
  const jingle = n => { if (G.sfx) G.sfx(n); };

  function* offer() {
    const st = G.state;
    if (!S.flag('EVENT_MET_BREEDER')) {
      yield* say("I'm a POKéMON breeder! My DITTO get along with almost everyone.\fLeave a POKéMON with us, go for a good walk, and we may just find an EGG!");
      S.set('EVENT_MET_BREEDER');
    }
    if (!(yield* G.ask(G.T("Looking after your POKéMON is free. An EGG is ¥{0}.\fWould you like to leave a POKéMON?", B.PRICE)))) { yield* say('Come back any time!'); return; }
    if (G.hatched().length <= 1) { yield* say("But that's your only POKéMON! You'll need it on the road."); return; }
    const i = yield* G.partyScreen({ msg: G.T('Leave which POKéMON?'), pick: function* (m, k, ps) {
      if (B.canBreed(m)) return true;
      yield* ps.say(B.refusal(m) === 'again' ? G.T("{0} won't find another EGG.", m.name) : G.T("{0} won't find an EGG here.", m.name)); return false;
    } });
    if (i < 0) { yield* say('Come back any time!'); return; }
    const m = st.party[i];
    st.party.splice(i, 1);
    st.breeder = { mon: m.toJSON(), egg: B.makeEgg(m).toJSON(), steps: 0 };
    if (G.follower) G.follower.place(); // the one that walked behind you may have stayed
    yield* say("{0} is in good hands! Take about {1} steps, then look in again.", m.name, B.EGG_READY);
  }

  function* takeBack(b, i) { // i: the slot it goes to
    const m = G.Mon.from(b.mon);
    G.state.party.splice(i, 0, m); b.mon = null;
    jingle('get_mon'); yield* say('{0} got {1} back!', G.state.name, m.name);
  }
  function* takeEgg(b) {
    const st = G.state;
    B.taken(b.egg); st.money -= B.PRICE; st.party.push(G.Mon.from(b.egg)); b.egg = null; // all at once, before anything is shown
    jingle('get_mon'); yield* say('{0} received an EGG!', st.name);
    if (!S.flag('EVENT_GOT_FIRST_EGG')) { S.set('EVENT_GOT_FIRST_EGG'); yield* say('Carry it in your party and keep walking: every step helps it hatch. In a PC BOX it just sleeps.'); }
  }

  function* waiting(b) {
    const st = G.state, name = nameOf(b), left = B.EGG_READY - b.steps;
    yield* say(left > 350 ? '{0} is still getting to know my DITTO. Give them some time!' : left > 100 ? '{0} and my DITTO get along splendidly! No EGG yet, though.' : "They're up to something! It can't be much longer.", name);
    if (!(yield* G.ask(G.T("Would you like {0} back now? There won't be an EGG then.", name)))) { yield* say('Then see you later!'); return; }
    if (st.party.length >= 6) { yield* say("Your party is full! Make some room first."); return; }
    yield* takeBack(b, st.party.length);
    st.breeder = null;
  }

  function* pickup(b) {
    const st = G.state;
    const odd = b.egg && B.onlyOne(b.egg); // she wonders, but doesn't know either
    yield* say(odd && b.mon ? "There you are! We found an EGG, but I've never seen one like it!\fIt feels warm, and my DITTO won't leave its side.\fThe EGG is ¥{1}. {0} goes home for free."
      : odd ? "Your EGG is still here! My DITTO won't leave its side.\fIt costs ¥{1}." : b.mon && b.egg ? "There you are! We found an EGG! We don't know how it got there, but {0} had it.\fThe EGG is ¥{1}. {0} goes home for free." : b.egg ? 'Your EGG is still here! It costs ¥{1}.' : '{0} is waiting for you!', b.mon ? nameOf(b) : '', B.PRICE);
    while (b.mon || b.egg) {
      const rows = (b.mon && b.egg ? ['TAKE BOTH'] : []).concat(b.mon ? ['TAKE POKéMON'] : [], b.egg ? ['TAKE EGG'] : [], ['CANCEL']);
      const r = rows[yield* G.choose(rows, { x: 180, y: 20, w: 134 })];
      const mon = r === 'TAKE BOTH' || r === 'TAKE POKéMON', egg = r === 'TAKE BOTH' || r === 'TAKE EGG';
      if (!mon && !egg) { yield* say("I'll keep everything safe for you!"); return; }
      if (st.party.length + mon + egg > 6) { yield* say(mon && egg ? 'You need two free places in your party for that!' : 'Your party is full! Make some room first.'); continue; }
      if (egg && st.money < B.PRICE) { yield* say("You don't have enough money for the EGG. It will wait for you!"); continue; }
      if (mon) yield* takeBack(b, st.party.length);
      if (egg) yield* takeEgg(b);
    }
    st.breeder = null;
    yield* say('Take good care of them! Come back any time!');
  }

  const ditto = function* () { G.cry && G.cry('DITTO'); yield* say('DITTO: Ditto?'); };
  G.defMapScript(HOUSE, {
    talk: {
      BREEDER: function* () {
        const b = G.state.breeder;
        if (b) yield* (b.steps < B.EGG_READY ? waiting(b) : pickup(b));
        else if (!S.hasBadge('CASCADEBADGE')) yield* say("I'm a POKéMON breeder! But raising an EGG takes an experienced trainer.\fCome back when you've earned the CASCADEBADGE from MISTY!");
        else yield* offer();
      },
      BREEDER_DITTO1: ditto, BREEDER_DITTO2: ditto,
    },
  });
  G.breederHouse = { HOUSE, DOOR };
})(window.G);
