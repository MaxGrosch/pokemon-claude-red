// Checks the German language layer (src/core/i18n.js, src/data/lang/): node tools/langtest.js
// Every name is translated, every G.T() sentence in the source is in the catalog, nothing English is left over in it,
// the fonts can draw it, and the menu rows and names fit where they're shown.
'use strict';
const fs = require('fs'), path = require('path');
const { loadGame } = require('./headless.js');
const EN = loadGame({ lang: 'en' }).G, G = loadGame({}).G, F = G.font, I = G.i18n;
let checks = 0, failed = 0;
const ok = (cond, what) => { checks++; if (!cond) { failed++; console.log('FAIL', what); } };
const none = (list, what) => ok(!list.length, `${what}: ${list.length}\n     ${list.slice(0, 40).join('\n     ')}`);

// ---- names
const N = G.NAMES, real = o => Object.keys(o).filter(k => /[A-Za-z]/.test(o[k].name || ''));
for (const [en, de] of [['species', 'species'], ['moves', 'moves'], ['items', 'items'], ['trainerClasses', 'trainers']]) {
  none(real(EN.DATA[en]).filter(id => !N[de][id] && !/GLITCH|MISSING|UNUSED/.test(id)), en + ' without a German name');
  none(Object.keys(N[de]).filter(id => !EN.DATA[en][id]), 'German names for unknown ' + en);
}
ok(G.speciesName('CHARIZARD') === 'GLURAK' && G.moveName('FLAMETHROWER') === 'FLAMMENWURF' && G.itemName('POTION') === 'TRANK', 'names reach the game');
none(G.edition.IDS.flatMap(ed => [G.edition.info(ed).title, 'SWITCH EDITION: ' + G.edition.info(ed).label]).filter(t => G.T(t) === t), 'editions without a German name');
ok(JSON.stringify(Object.keys(EN.DATA.species)) === JSON.stringify(Object.keys(G.DATA.species)), 'ids are the same in both languages');

// ---- the sentences in the source
const found = new Map(), SRC = path.join(__dirname, '..', 'src');
for (const dir of ['game', 'scripts']) for (const f of fs.readdirSync(path.join(SRC, dir))) {
  const src = fs.readFileSync(path.join(SRC, dir, f), 'utf8');
  for (const m of src.matchAll(/G\.T\(('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) found.set(eval(m[1]), dir + '/' + f);
}
// What people in the SOCIAL ZONE say stays English, like every other dialogue: only its terms are German.
const TALK = /^game\/(social|lounge|share|wtp|glitches)\.js$|^scripts\//;
const missing = [...found].filter(([k, f]) => !(k in I.messages) && !TALK.test(f) && /[a-z]{2}|[A-Z]{3}/.test(k));
none(missing.map(([k, f]) => f + '  ' + JSON.stringify(k)), 'sentences without a translation');
const slots = s => [...new Set(s.match(/\{\d\}/g) || [])].sort().join('');
none(Object.keys(I.messages).filter(k => slots(k) !== slots(I.messages[k])), 'translations that lose or invent a value');
none([...found].filter(([k, f]) => f === 'game/battle.js' && /\b(von|auf|für|mit|an|schadet|gegen) \{0\}/.test(I.messages[k] || '')).map(([k]) => I.messages[k]), 'battle sentences that need another case than "Wildes GLURAK"');
const vars = s => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join('');
none(Object.keys(EN.TEXT).filter(k => typeof EN.TEXT[k] === 'string' && vars(EN.TEXT[k]) !== vars(G.TEXT[k])), 'texts that lose or invent a variable');
none(Object.keys(I.messages).concat(Object.keys(I.labels)).filter(k => !k), 'empty entries');

// ---- values are never translated
ok(G.T('{0} fainted!', 'CUT') === 'CUT wurde besiegt!', 'a POKéMON nicknamed CUT keeps its name');
ok(G.T('Welcome to PALLET TOWN, {0}!', 'OAK') === 'Welcome to ALABASTIA, OAK!', 'a player called OAK keeps their name');
ok(G.label('SOUND: ON') === 'TON: AN' && G.label('LARS') === 'LARS', 'menu rows');
ok(I.glossary('CUTE {PLAYER} STARMIE') === 'CUTE {PLAYER} STARMIE', 'only whole words are translated');

// ---- nothing English left
const kept = new Set(Object.values(I.terms).join(' ').split(/[^A-Za-zÀ-ÿ.'-]+/));
const names = new Set([...real(EN.DATA.species).map(k => EN.DATA.species[k]), ...real(EN.DATA.moves).map(k => EN.DATA.moves[k]), ...real(EN.DATA.items).map(k => EN.DATA.items[k])].map(x => x.name).filter(n => /^[A-Z][A-Z .'-]{2,}$/.test(n) && !kept.has(n)));
const left = [];
for (const o of ['TEXT', 'DEX_TEXT']) for (const k in G[o]) if (typeof G[o][k] === 'string') for (const m of G[o][k].matchAll(/(?<![A-Za-zÀ-ÿ])[A-Z][A-Z'-]{2,}(?: [A-Z][A-Z'-]{2,})*/g)) if (names.has(m[0]) && !Object.values(I.terms).some(t => t.includes(m[0]))) left.push(k + ': ' + m[0]);
none(left, 'English names left in the texts');
none([...found.keys(), ...Object.keys(I.labels)].filter(k => k in I.labels && k in I.messages && I.labels[k] !== I.messages[k] && !['CANCEL'].includes(k)).map(k => `${k}: ${I.labels[k]} / ${I.messages[k]}`), 'rows and sentences that disagree');

// ---- drawn right
// (☁ and → are only in the page's own messages)
const draws = s => [...String(s).replace(/\{\w+\}|[☁→]/g, '')].filter(c => c !== ' ' && c !== '\f' && c !== '\n' && !F.has(c)).join('');
const all = [...Object.values(I.messages), ...Object.values(I.labels), ...Object.values(I.terms), ...Object.values(G.TEXT), ...Object.values(N.species).map(s => s.name + s.cat)].filter(s => typeof s === 'string');
none([...new Set(all.map(draws).join(''))], 'characters missing in the font');
const wide = (list, px, small) => list.filter(s => (small ? F.measureSmall : F.measure)(s) > px).map(s => s + ' ' + (small ? F.measureSmall : F.measure)(s));
none(wide(Object.values(N.types), 42), 'types wider than their tag');
none(wide(Object.values(N.species).map(s => s.name), 72), 'POKéMON names too wide');
none(wide(Object.values(N.moves), 84), 'move names too wide');
none(wide(Object.values(I.labels), 150), 'menu rows too wide');

console.log(`${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
