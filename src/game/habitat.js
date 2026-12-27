// Where each POKéMON lives and how else to get it, worked out from the game's own data: wild tables, fishing groups, map
// objects, evolutions and prizes. Only what no table says is written down here (SPECIAL). No screens and no dialogue:
// the POKéDEX (src/game/pokedex.js) shows it, tools/dextest.js checks it. Plan: docs/plans/alltag-und-pokedex.md
(function (G) {
  'use strict';
  // ways to get a species that are only in the story scripts; `at` is the town or route to mark on the map
  const SPECIAL = {
    MEW: [{ kind: 'egg', at: 'CeruleanCity', from: 'MEWTWO' }], // src/game/breeding.js
    BULBASAUR: [{ kind: 'starter', at: 'PalletTown' }], CHARMANDER: [{ kind: 'starter', at: 'PalletTown' }], SQUIRTLE: [{ kind: 'starter', at: 'PalletTown' }],
    EEVEE: [{ kind: 'gift', at: 'CeladonCity' }], LAPRAS: [{ kind: 'gift', at: 'SaffronCity' }],
    HITMONLEE: [{ kind: 'gift', at: 'SaffronCity' }], HITMONCHAN: [{ kind: 'gift', at: 'SaffronCity' }],
    OMANYTE: [{ kind: 'fossil', at: 'CinnabarIsland', item: 'HELIX_FOSSIL' }], KABUTO: [{ kind: 'fossil', at: 'CinnabarIsland', item: 'DOME_FOSSIL' }],
    AERODACTYL: [{ kind: 'fossil', at: 'CinnabarIsland', item: 'OLD_AMBER' }],
  };
  const SLEEPERS = [['Route12', 'SNORLAX', 30], ['Route16', 'SNORLAX', 30]]; // placed by a script, not by the map's object list
  // where each in-game trade partner is, by the number in G.DATA.trades; number 2 was never used
  const TRADES_AT = { 0: 'Route11', 1: 'Route2', 3: 'CinnabarIsland', 4: 'VermilionCity', 5: 'Route18', 6: 'CeruleanCity', 7: 'CinnabarIsland', 8: 'CinnabarIsland', 9: 'Route5' };
  // how a wild POKéMON is met, in the order they are listed
  const HOWS = ['grass', 'cave', 'inside', 'water', 'static', 'super'];

  const maps = () => Object.keys(G.MAPDATA.maps);
  const landHow = m => m.outdoor || m.tsName === 'Forest' ? 'grass' : m.tsName === 'Cavern' ? 'cave' : 'inside';
  function hasWater(m) { for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.isWater(x, y)) return true; return false; }

  // → Map species → { min, max, pct } for one table: [[level, species], ...] with the weight of each row
  function shares(mons, weights) {
    const all = weights.reduce((a, b) => a + b, 0), out = new Map();
    mons.forEach(([lv, sp], i) => {
      const e = out.get(sp) || { min: lv, max: lv, pct: 0 };
      e.min = Math.min(e.min, lv); e.max = Math.max(e.max, lv); e.pct += 100 * weights[i] / all; out.set(sp, e);
    });
    return out;
  }
  // everything wild on one map: [{ sp, how, min, max, pct }]. pct is the share of the encounters of that kind there
  function onMap(name, ed) {
    const m = G.maps.getMap(name), w = G.edition.wild(m.d.cnst, ed), rod = G.DATA.superRod[m.d.cnst], out = [];
    const add = (how, table) => table.forEach((e, sp) => out.push(Object.assign({ sp, how }, e)));
    if (w && w.grass && w.grass.rate) add(landHow(m), shares(w.grass.mons, G.DATA.slotChances));
    if (w && w.water && w.water.rate) add('water', shares(w.water.mons, G.DATA.slotChances));
    if (rod && hasWater(m)) add('super', shares(rod, rod.map(() => 1))); // one group has no water to fish in
    return out;
  }
  const statics = name => G.maps.getMap(name).objs.filter(o => o.mon).map(o => [o.mon.species, o.mon.level]).concat(SLEEPERS.filter(x => x[0] === name).map(x => [x[1], x[2]]));

  // ---------------- places on the outdoor map ----------------
  // Caves and buildings have no place of their own: they are where the nearest doors into them are. Found from all outdoor
  // doors at once, going in one warp at a time, so a cave with an entrance at each end gets both.
  let doorCache = null;
  function allDoors() {
    if (doorCache) return doorCache;
    const doors = {}, depth = {}, inside = n => G.MAPDATA.maps[n] && !G.maps.getMap(n).outdoor;
    let layer = [];
    const reach = (to, d, list, next) => {
      if (depth[to] === undefined) { depth[to] = d; doors[to] = []; next.push(to); }
      if (depth[to] === d) for (const x of list) if (!doors[to].includes(x)) doors[to].push(x);
    };
    for (const n of maps()) { const m = G.maps.getMap(n); if (m.outdoor && m.world) for (const w of m.warps) if (inside(w.to)) reach(w.to, 0, [{ map: n, x: w.x, y: w.y }], layer); }
    for (let d = 1; layer.length; d++) {
      const next = [];
      for (const n of layer) for (const w of G.maps.getMap(n).warps) if (inside(w.to)) reach(w.to, d, doors[n], next);
      layer = next;
    }
    return doorCache = doors;
  }
  // → [{ map, x, y }]; without x and y the middle of that map is meant
  const doors = name => { const m = G.maps.getMap(name); return m.outdoor && m.world ? [{ map: name }] : allDoors()[name] || []; };

  // ---------------- the index, once per edition ----------------
  const cache = {};
  function index(ed) {
    if (cache[ed]) return cache[ed];
    const areas = new Map(), spots = {};
    for (const name of maps()) {
      const wild = onMap(name, ed), fixed = statics(name); if (!wild.length && !fixed.length) continue;
      const m = G.maps.getMap(name), title = G.mapDisplayName(m); // the floors of a cave share one name and become one area
      if (!areas.has(title)) areas.set(title, { name: title, route: +(name.match(/^Route(\d+)/) || [])[1] || 0, maps: [], doors: [], list: [] });
      const a = areas.get(title); a.maps.push(name);
      for (const d of doors(name)) if (!a.doors.some(o => o.map === d.map && o.x === d.x && o.y === d.y)) a.doors.push(d);
      for (const e of wild.concat(fixed.map(([sp, lv]) => ({ sp, how: 'static', min: lv, max: lv, pct: 0 })))) {
        const old = a.list.find(o => o.sp === e.sp && o.how === e.how);
        if (!old) { a.list.push({ sp: e.sp, how: e.how, min: e.min, max: e.max, lo: e.pct, hi: e.pct }); continue; }
        old.min = Math.min(old.min, e.min); old.max = Math.max(old.max, e.max); old.lo = Math.min(old.lo, e.pct); old.hi = Math.max(old.hi, e.pct);
      }
    }
    const all = [...areas.values()].sort((a, b) => (a.route || 99) - (b.route || 99) || a.name.localeCompare(b.name));
    for (const a of all) {
      a.list.sort((p, q) => HOWS.indexOf(p.how) - HOWS.indexOf(q.how) || q.hi - p.hi);
      // one of a kind can't be met again, so it doesn't count towards finishing an area
      a.species = [...new Set(a.list.filter(e => e.how !== 'static').map(e => e.sp))];
      for (const e of a.list) (spots[e.sp] = spots[e.sp] || []).push(Object.assign({ area: a }, e));
    }
    for (const sp in spots) spots[sp].sort((p, q) => HOWS.indexOf(p.how) - HOWS.indexOf(q.how) || q.hi - p.hi);
    return cache[ed] = { areas: all.filter(a => a.species.length), spots };
  }

  // ---------------- every other way ----------------
  function otherWays(sp, ed) {
    const out = [], T = G.DATA.trades;
    if (sp === 'MAGIKARP') out.push({ kind: 'rod', item: 'OLD_ROD', min: 5, max: 5, pct: 100 });
    const good = shares(G.DATA.goodRod, G.DATA.goodRod.map(() => 1)).get(sp);
    if (good) out.push(Object.assign({ kind: 'rod', item: 'GOOD_ROD' }, good));
    out.push(...(SPECIAL[sp] || []));
    for (const i in TRADES_AT) if (T[i].get === sp) out.push({ kind: 'trade', at: TRADES_AT[i], give: T[i].give });
    for (const which of [0, 1]) for (const [id, cost, lv] of G.edition.prizes(which, ed)) if (id === sp) out.push({ kind: 'prize', at: 'CeladonCity', cost, lv });
    for (const from of G.DATA.dexOrder) if (from) for (const e of G.DATA.species[from].evos || []) if (e.to === sp) out.push({ kind: 'evolve', from, by: e.type, level: e.level, item: e.item });
    return out;
  }
  const wildIn = (sp, ed) => !!index(ed).spots[sp] || otherWays(sp, ed).some(w => w.kind === 'prize');
  // → { spots: [{ area, how, min, max, lo, hi }], ways: [{ kind, ... }] }; never both empty
  function of(sp, ed) {
    ed = ed || G.edition.current();
    const spots = index(ed).spots[sp] || [], ways = otherWays(sp, ed);
    if (!wildIn(sp, ed)) for (const other of G.edition.IDS) if (other !== ed && wildIn(sp, other)) ways.push({ kind: 'edition', ed: other });
    return { spots, ways };
  }
  const areas = ed => index(ed || G.edition.current()).areas;
  // the area the player is in or was in last, as an index into areas(); -1 when nothing lives there
  function here() {
    const S = G.state, names = [G.ow && G.ow.map && G.ow.map.name, S.lastOutdoor].filter(n => n && G.MAPDATA.maps[n]).map(n => G.mapDisplayName(G.maps.getMap(n)));
    for (const n of names) { const i = areas().findIndex(a => a.name === n); if (i >= 0) return i; }
    return -1;
  }
  G.habitat = { HOWS, SPECIAL, SLEEPERS, TRADES_AT, onMap, doors, of, areas, here };
})(window.G);
