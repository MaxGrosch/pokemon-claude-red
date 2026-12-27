// Writes tools/kanto.png (the TOWN MAP) and tools/kanto.json (places, POKéMON and trainers by name) for the scoreboard and
// the live server: the laptop at home runs Python only, so both are made here and committed.
//   node tools/kanto.js            after changing maps or names; tools/livetest.js fails when they're out of date
'use strict';
const fs = require('fs'), path = require('path'), H = require('./headless.js');

function make() {
  const { G } = H.loadGame({}); G.maps.layoutWorld();
  const tm = G.townMap.get(), pic = new G.gfx.Surface(tm.W, tm.H); pic.data.set(tm.s.data);
  G.state = Object.assign(G.newState(), { visited: Object.fromEntries(Object.keys(G.MAPDATA.maps).map(n => [n, true])) });
  G.townMap.towns(pic, 0, 0);
  const maps = {};
  for (const name of Object.keys(G.MAPDATA.maps).sort()) {
    const m = G.maps.getMap(name), mid = G.townMap.at(name); maps[name] = { name: G.mapDisplayName(m) };
    // where square (x, y) of an outdoor map is on the picture: floor((o + x) / scale) + 4
    if (mid) Object.assign(maps[name], { x: mid.x, y: mid.y, o: [m.world.x - tm.x0, m.world.y - tm.y0] });
  }
  const names = G.NAMES, trainers = Object.fromEntries(['BROCK', 'MISTY', 'LT_SURGE', 'ERIKA', 'KOGA', 'SABRINA', 'BLAINE', 'GIOVANNI', 'LORELEI', 'BRUNO', 'AGATHA', 'LANCE'].map(t => [t, names.trainers[t]]));
  return { pic, json: JSON.stringify({ w: tm.W, h: tm.H, scale: tm.SC, maps, species: Object.fromEntries(Object.entries(names.species).map(([k, v]) => [k, v.name])), trainers }, null, 0).replace(/("maps":\{|\},(?=")|"species":|"trainers":)/g, '$1\n') + '\n' };
}
const FILES = { png: path.join(__dirname, 'kanto.png'), json: path.join(__dirname, 'kanto.json') };
module.exports = { make, FILES };
if (require.main === module) { const k = make(); H.savePNG(k.pic, FILES.png, 1); fs.writeFileSync(FILES.json, k.json); console.log(`${FILES.png}, ${FILES.json}`); }
