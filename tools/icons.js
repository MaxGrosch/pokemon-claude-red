// The game's icons, a pixel POKé BALL: favicon.ico, favicon.svg, apple-touch-icon.png, icon-192.png and icon-512.png.
// tools/build_site.js draws them into dist/. The family server runs Python only, so tools/icons/ is made here and committed;
// tools/family.py copies it.
//   node tools/icons.js            after changing the drawing; tools/livetest.js fails when they're out of date
'use strict';
const fs = require('fs'), path = require('path'), H = require('./headless.js');

const DIR = path.join(__dirname, 'icons'), FILES = ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];

// -> { file name: contents }; besides FILES also the single PNGs inside favicon.ico
function make(G) {
  const { Surface, hex } = G.gfx, out = {};
  // drawn like the game's (src/game/battlescene.js G.drawBall), sharp at every size
  function ball(N) {
    const s = new Surface(N, N), R = N / 2 - 0.5, ow = Math.max(1, Math.round(N / 16)), band = Math.max(0.6, N / 22), cr = N * 0.17;
    const red = hex('#e04848'), redL = hex('#f47a6e'), redD = hex('#a82c34'), white = hex('#f8f8f8'), grey = hex('#c8c8d8'), ink = hex('#1b1a2e');
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - N / 2, dy = y + 0.5 - N / 2, d = Math.hypot(dx, dy);
      if (d > R + 0.5) continue;
      let c = dy < 0 ? (dx < -R * 0.25 && dy < -R * 0.35 ? redL : dx > R * 0.35 ? redD : red) : (dx > R * 0.35 ? grey : white);
      if (Math.abs(dy) < band || d > R + 0.5 - ow) c = ink;
      if (d < cr + ow) c = d < cr ? (d < cr * 0.55 ? white : white) : ink;
      if (d < cr && d > cr - ow * 0.9) c = ink;
      if (d < cr - ow * 0.9) c = white;
      s.pset(x, y, c);
    }
    return s;
  }
  const sizes = [16, 32, 48], pngs = sizes.map(n => (out[`favicon-${n}.png`] = H.encodePNG(ball(n))));
  { // favicon.ico: the three PNGs in one ICO container
    const head = Buffer.alloc(6 + 16 * pngs.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
    let off = head.length; sizes.forEach((n, i) => { const e = 6 + i * 16; head[e] = n; head[e + 1] = n; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(off, e + 12); off += pngs[i].length; });
    out['favicon.ico'] = Buffer.concat([head, ...pngs]);
  }
  { // favicon.svg from the 32px ball, one rect per run of pixels
    const b = ball(32); let rects = '';
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32;) { const c = b.data[y * 32 + x]; if (!(c >>> 24)) { x++; continue; } let w = 1; while (x + w < 32 && b.data[y * 32 + x + w] === c) w++;
      rects += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="#${[c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map(v => v.toString(16).padStart(2, '0')).join('')}"/>`; x += w; }
    out['favicon.svg'] = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">${rects}</svg>`);
  }
  // app icons: opaque to the edge, the ball inside the middle 80% that every phone's mask leaves visible ("maskable")
  const padded = (N, art, pad) => { const s = new Surface(N, N); s.rect(0, 0, N, N, hex('#0d0c16')); const b = ball(art), k = Math.floor((N - pad * 2) / art), o = Math.floor((N - art * k) / 2);
    for (let y = 0; y < art; y++) for (let x = 0; x < art; x++) { const c = b.data[y * art + x]; if (c >>> 24) s.rect(o + x * k, o + y * k, k, k, c); } return s; };
  out['apple-touch-icon.png'] = H.encodePNG(padded(180, 32, 18)); out['icon-192.png'] = H.encodePNG(padded(192, 32, 20)); out['icon-512.png'] = H.encodePNG(padded(512, 32, 56));
  return out;
}
module.exports = { make, DIR, FILES };
if (require.main === module) {
  const icons = make(H.loadGame({}).G); fs.mkdirSync(DIR, { recursive: true });
  for (const f of FILES) fs.writeFileSync(path.join(DIR, f), icons[f]);
  console.log(`${DIR}: ${FILES.join(', ')}`);
}
