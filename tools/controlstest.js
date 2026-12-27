// Checks the CONTROLS settings (src/game/controls.js): rules for keys, the input layer, the screens, and syncing with an account.
// usage: node tools/controlstest.js [folder for screenshots]
'use strict';
const path = require('path');
const H = require('./headless.js');
const W = H.loadGame({ search: '?map=PalletTown&x=5&y=6' }), G = W.G; G.boot();
const C = G.controls, I = G.input, E = G.engine, SHOTS = process.argv[2];
let bad = 0, count = 0;
const ok = (c, what) => { count++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const origErr = console.error; console.error = (...a) => { bad++; origErr(...a); };
const shot = n => { if (SHOTS) H.shot(G, path.join(SHOTS, n + '.png'), 3); };
const run = n => H.runFrames(G, n || 1), top = () => E.top();
const ev = (code, more) => Object.assign({ code, key: code.replace('Key', '').toLowerCase(), preventDefault() {} }, more);
const dn = (c, m) => I.onKey(ev(c, m), true), up = c => I.onKey(ev(c), false);
const type = c => { dn(c); run(3); up(c); run(3); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const std = () => JSON.parse(JSON.stringify(C.PRESETS.STANDARD));

(async () => {
  run(5);
  // ---- presets and rules
  for (const n in C.PRESETS) {
    const k = C.PRESETS[n], all = Object.values(k).flat();
    eq(new Set(all).size, all.length, n + ': no key twice'); ok(all.every(C.allowed), n + ': only allowed keys');
    eq(C.normalise({ keys: k }).keys, k, n + ' survives normalise');
  }
  eq(C.assign(std(), 'a', 0, 'ArrowUp').error, 'fixed', 'arrow keys stay');
  for (const c of ['KeyT', 'F5', 'F12', 'ControlLeft', 'MetaLeft', 'AltRight', '', null, '__proto__']) eq(C.assign(std(), 'a', 0, c).error, 'reserved', 'reserved ' + c);
  let r = C.assign(std(), 'a', 0, 'KeyX'); eq([r.keys.a[0], r.keys.b[0], r.from], ['KeyX', 'KeyZ', 'b'], 'a used key swaps places');
  r = C.assign(std(), 'start', 0, 'KeyX'); eq([r.keys.start, r.keys.b, r.from], [['KeyX'], ['KeyK', 'Backspace'], 'b'], 'into an empty slot it moves');
  r = C.assign(std(), 'a', 0, 'KeyJ'); eq(r.keys.a, ['KeyJ', 'KeyZ', 'Space'], 'swap within a button');
  r = C.assign(std(), 'a', 0, 'KeyZ'); eq(r.keys, std(), 'same key, no change');
  const one = Object.assign(std(), { select: ['KeyC'] });
  eq(C.assign(one, 'start', 0, 'KeyC').error, 'needed', "can't take SELECT's last key"); eq(C.remove(one, 'select', 0).error, 'needed', "can't remove it either");
  eq(C.remove(std(), 'a', 1).keys.a, ['KeyZ', 'Space'], 'remove');
  { // whatever is done in whatever order, the settings stay playable
    let k = std(), s = 7; const rnd = n => (s = (s * 1103515245 + 12345) % 2147483648) % n, codes = 'KeyA KeyB KeyC KeyD KeyW KeyS KeyX KeyZ Space KeyJ KeyK Enter KeyT Digit1 ShiftLeft'.split(' ');
    let fine = true;
    for (let i = 0; i < 5000; i++) {
      const b = I.BTN[rnd(8)], x = rnd(4) ? C.assign(k, b, rnd(3), codes[rnd(codes.length)]) : C.remove(k, b, rnd(3)); if (x.keys) k = x.keys;
      if (JSON.stringify(C.normalise({ keys: k }).keys) !== JSON.stringify(k)) { fine = false; break; }
    }
    ok(fine, 'random edits keep the keys valid: ' + JSON.stringify(k));
  }
  for (const junk of [null, 5, 'x', [], {}, { keys: 5 }, { keys: { a: 'KeyA' } }, { keys: { a: ['KeyT', 'ArrowUp', {}] } }, { touch: { size: 'XXL', left: 1 } }]) eq(C.normalise(junk), C.normalise(null), 'junk becomes the defaults ' + JSON.stringify(junk));
  eq(C.normalise({ keys: { a: ['KeyG', 'KeyG'], b: ['KeyG'], select: ['KeyH'] } }).keys.b, [], 'a key twice counts once');

  // ---- input layer
  const held = b => { run(1); return I.down[b]; };
  dn('KeyW'); dn('ArrowUp'); up('KeyW'); ok(held('up'), 'letting go of one of two keys keeps the button down'); up('ArrowUp'); ok(!held('up'), 'and the second releases it');
  dn('KeyS', { ctrlKey: true }); ok(!held('down'), "Ctrl+S isn't a step"); up('KeyS');
  dn('KeyD'); ok(held('right'), 'D walks right'); C.change({ keys: C.PRESETS['LEFT-HANDED'] }); ok(!held('right'), 'changing keys lets go of everything'); up('KeyD');
  dn('KeyL'); ok(held('right'), 'the new key works'); up('KeyL'); dn('KeyW'); ok(!held('up'), 'the old one is off'); up('KeyW');
  for (const c in I.FIXED) { dn(c); ok(held(I.FIXED[c]), c + ' always works'); up(c); run(1); }
  C.change({ keys: C.PRESETS.STANDARD });

  // ---- names
  C.learn('KeyZ', 'y'); eq([C.keyName('KeyZ'), C.hint('a')], ['Y', 'Y'], 'QWERTZ: the key reads what is printed on it');
  C.learn('Semicolon', 'ö'); eq(C.keyName('Semicolon'), 'Ö', 'umlauts'); C.learn('KeyQ', '€'); eq(C.keyName('KeyQ'), 'Q', 'no signs the font lacks');

  // ---- the keyboard screen
  G.spawnScript(G.optionsMenu(), 'o'); run(5); const items = top().items; const at = items.indexOf('CONTROLS'); ok(at > 0 && items[at + 1] === 'CANCEL', 'OPTION has CONTROLS'); shot('option');
  while (top().sel !== at) type('ArrowDown'); type('KeyZ'); run(5); eq(top().items[0], 'KEYBOARD', 'the CONTROLS menu'); shot('controls'); type('KeyZ'); run(5);
  const K = top(); ok(K instanceof C.KeysScreen, 'the keyboard screen'); shot('keys');
  eq([K.row, K.col], [4, 0], 'starts at A'); type('KeyZ'); run(5); eq(top().items[0], 'CHANGE', 'a used slot asks'); shot('keys-ask'); type('KeyZ'); run(3); ok(K.wait, 'waits for a key'); shot('keys-wait');
  type('KeyX'); eq([C.get().keys.a[0], C.get().keys.b[0]], ['KeyX', 'KeyZ'], 'swapped on screen'); ok(!K.done && !K.wait, 'the new key did nothing else'); shot('keys-swapped');
  type('KeyX'); run(3); type('KeyX'); run(3); ok(K.wait, 'A is X now'); type('Escape'); ok(!K.wait && !K.done, 'ESC only cancels'); eq(C.get().keys.a[0], 'KeyX', 'and changes nothing');
  type('KeyX'); run(3); type('KeyX'); run(3); I.injected.b = true; run(3); I.injected.b = false; run(3); ok(!K.wait && !K.done, 'the touch pad cancels, too'); dn('KeyG'); up('KeyG'); eq(C.get().keys.a[0], 'KeyX', 'and nobody listens anymore');
  type('ArrowDown'); type('ArrowDown'); type('KeyX'); run(3); ok(K.wait, 'an empty slot listens at once'); type('Enter'); ok(/fest belegt/.test(K.note), 'ENTER stays START'); shot('keys-fixed');
  { const P = G.pointer, click = (x, y) => { Object.assign(P, { x, y, inside: true, moved: true, pressed: true }); K.update(true); P.pressed = P.moved = false; };
    click(210, 29); eq([K.row, K.col], [0, 1], 'the mouse picks a slot'); }
  type('Escape'); run(5); ok(!E.scenes.includes(K), 'ESC leaves'); eq(top().items[0], 'KEYBOARD', 'back in CONTROLS');
  while (top().sel !== 3) type('ArrowDown'); type('KeyX'); run(80); for (let i = 0; i < 20 && !(top() instanceof G.ui.Menu && top().items[0] !== 'KEYBOARD'); i++) type('KeyX'); type('KeyX'); run(5); eq(C.get().keys, std(), 'RESET ALL');
  for (let i = 0; i < 6; i++) type('Escape');

  // ---- accounts: a small server with a switch
  const db = {}; let online = true, puts = 0, delay = 5;
  const server = who => async (p, method, body) => { await wait(delay); if (!online) return { ok: false, status: 0 }; if (method === 'PUT') { puts++; db[who] = JSON.parse(JSON.stringify(body.settings)); return { ok: true }; } return { ok: true, settings: db[who] || null }; };
  const left = { size: 'L', left: true, buzz: false };
  C.change({ touch: left }); await C.player('anna', server('anna'), true); await wait(60); eq(db.anna && db.anna.touch, left, 'set up before signing up: goes along');
  await C.player('', null); eq(C.get().touch, left, 'the device keeps its own');
  await C.player('ben', server('ben')); eq(C.get().touch.left, false, "ben doesn't get anna's"); ok(!db.ben, 'nothing sent without a change');
  C.change({ keys: C.PRESETS.WASD }); C.change({ touch: left }); await C.flush(); eq([db.ben.keys, db.ben.touch, C.state().dirty], [C.PRESETS.WASD, left, false], 'sent before logging out');
  puts = 0; for (const size of ['S', 'M', 'L', 'S']) C.change({ touch: { size } }); await wait(900); eq([puts, db.ben.touch.size], [1, 'S'], 'quick changes are sent once');
  online = false; C.change({ touch: { size: 'L' } }); await wait(900); ok(C.state().dirty, 'offline: marked'); await C.player('anna', server('anna')); eq(C.get().touch, left, 'offline: the copy on this device');
  online = true; await C.player('ben', server('ben')); eq(C.get().touch.size, 'L', 'the change is still there'); await wait(60); eq([db.ben.touch.size, C.state().dirty], ['L', false], 'and sent later');
  db.ben.touch.size = 'M'; await C.player('ben', server('ben')); eq(C.get().touch.size, 'M', "another device's change arrives");
  delay = 60; const slow = C.player('ben', server('ben')); C.change({ touch: { size: 'S' } }); await slow; eq(C.get().touch.size, 'S', 'a late answer never undoes a change');
  const late = C.player('ben', server('ben')); C.player('', null); await late; eq([C.state().id, C.get().touch], ['', left], 'a late answer after logging out is ignored');
  db.cleo = { keys: 'broken', touch: null }; delay = 1; await C.player('cleo', server('cleo')); eq(C.get().keys, std(), 'broken settings: the defaults');
  console.log(count + ' checks, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})();
