// Language layer. The code and the generated data keep their English texts and ids; what the player reads goes through here:
//   G.T('{0} fainted!', name)   a sentence: the catalog's translation, else the English one with its proper nouns translated
//   G.label('SAVE')             a menu row, translated when it's drawn: scripts go on comparing the English one
//   names (POKéMON, moves, items, places ...) are swapped in the game data once, before the game's modules load
// Ids never change, so saves, trades and link battles don't care about the language. The words are in src/data/lang/.
// Values are put in after translating: a player called OAK or a POKéMON nicknamed CUT keeps that name.
(function (G) {
  'use strict';
  let messages = {}, labels = {}, terms = {}, termRe = null;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const memo = new Map();

  // Proper nouns are written in capitals throughout the game's texts (PEWTER CITY, POTION), so a whole word in capitals is
  // enough to find them; the longest one wins. A lower-case plural s may follow (TELEPORTs).
  const letters = 'A-Za-zÀ-ÖØ-öø-ÿ0-9';
  const glossary = str => termRe ? str.replace(termRe, m => terms[m]) : str;
  function translate(str) {
    if (has(messages, str)) return messages[str];
    let r = memo.get(str);
    if (r === undefined) { r = glossary(str); if (memo.size < 5000) memo.set(str, r); }
    return r;
  }
  const T = (str, ...values) => { const t = translate(String(str)); return values.length ? t.replace(/\{(\d)\}/g, (m, i) => i < values.length ? values[i] : m) : t; };
  // 'SAVE' or 'SOUND: ON'; anything unknown (names, prices) stays as it is
  function label(v) {
    const str = String(v); if (has(labels, str)) return labels[str];
    const m = str.match(/^([^:]+): (.+)$/);
    return m && has(labels, m[1]) ? labels[m[1]] + ': ' + (has(labels, m[2]) ? labels[m[2]] : m[2]) : str;
  }

  // names: src/data/lang/de_names.js; words: { places, terms, messages, labels, texts } from src/data/lang/de.js
  function install(names, words) {
    const D = G.DATA; messages = words.messages; labels = words.labels; terms = {}; memo.clear();
    const swap = (list, to) => { for (const id in list) { const n = names[to][id]; if (n === undefined) continue; const name = n.name || n; if (/[A-Z]{3}/.test(list[id].name)) terms[list[id].name] = name; list[id].name = name; } };
    swap(D.trainerClasses, 'trainers'); swap(D.items, 'items'); swap(D.moves, 'moves'); swap(D.species, 'species');
    for (const id in names.species) Object.assign(D.species[id], { cat: names.species[id].cat, metric: [names.species[id].h, names.species[id].w] });
    G.TYPE_NAMES = names.types;
    Object.assign(terms, words.places, words.terms);
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), all = Object.keys(terms).sort((a, b) => b.length - a.length);
    termRe = new RegExp(`(?<![${letters}{<])(?:${all.map(esc).join('|')})(?=s?(?![${letters}}>]))`, 'g');
    for (const o of [G.TEXT, G.DEX_TEXT]) for (const k in o) if (typeof o[k] === 'string') o[k] = o === G.TEXT && has(words.texts, k) ? words.texts[k] : glossary(o[k]);
  }
  G.T = T; G.label = label;
  G.i18n = { install, glossary, get messages() { return messages; }, get labels() { return labels; }, get terms() { return terms; } };
})(window.G);
