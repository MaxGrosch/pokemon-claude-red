// The two editions, RED and BLUE. One game: BLUE is a thin layer of differences (src/data/editions.js, generated) over the
// shared data, which is never rewritten. While a game is running its own state says which edition it is; the choice on the
// title screen only counts for the next one. So another tab, or a switch, can't turn a running game into the other edition.
(function (G) {
  'use strict';
  const IDS = ['red', 'blue'], STORE = 'claudered_edition';
  const RED_NAMES = ['RED', 'ASH', 'JACK'], BLUE_NAMES = ['BLUE', 'GARY', 'JOHN'];
  const INFO = {
    red: { label: 'RED', title: 'RED EDITION', staff: 'RED VERSION STAFF', logo: ['CLAUDE RED', '#ff8a78', '#c82828', '#ffd0c8', '#3c0c14', '#0c0408'], ink: '#c04040', cover: 'CHARIZARD', names: RED_NAMES, rivals: BLUE_NAMES,
      mons: ['CHARMANDER', 'SQUIRTLE', 'BULBASAUR', 'WEEDLE', 'NIDORAN_M', 'SCYTHER', 'PIKACHU', 'CLEFAIRY', 'RHYDON', 'ABRA', 'GASTLY', 'DITTO', 'PIDGEOTTO', 'ONIX', 'PONYTA', 'MAGIKARP'] },
    blue: { label: 'BLUE', title: 'BLUE EDITION', staff: 'BLUE VERSION STAFF', logo: ['CLAUDE BLUE', '#8cc4ff', '#2858d0', '#d8ecff', '#0c1c4c', '#04080c'], ink: '#3060c0', cover: 'BLASTOISE', names: BLUE_NAMES, rivals: RED_NAMES,
      mons: ['SQUIRTLE', 'CHARMANDER', 'BULBASAUR', 'MANKEY', 'HITMONLEE', 'VULPIX', 'CHANSEY', 'AERODACTYL', 'JOLTEON', 'SNORLAX', 'GLOOM', 'POLIWAG', 'DODUO', 'PORYGON', 'GENGAR', 'RAICHU'] },
  };
  const known = id => IDS.includes(id);
  const of = save => save && known(save.edition) ? save.edition : 'red'; // saves from before there was a choice are RED
  let chosen = 'red';
  try { const v = localStorage.getItem(STORE); if (known(v)) chosen = v; } catch (e) {}
  const current = () => G.state ? of(G.state) : chosen;
  function select(id) { // title screen only: what's left of the last game must not be mistaken for the new one
    if (!known(id)) return;
    if (id !== chosen) G.state = null;
    chosen = id; try { localStorage.setItem(STORE, id); } catch (e) {}
  }
  G.edition = {
    IDS, known, of, current, select, selected: () => chosen, info: id => INFO[id || current()],
    // of the running edition, unless a known one is named
    wild: (map, ed) => G.EDITIONS[known(ed) ? ed : current()].wild[map] || G.DATA.wild[map],
    prizes: (which, ed) => G.EDITIONS[known(ed) ? ed : current()].prizes[which],
  };
})(window.G);
