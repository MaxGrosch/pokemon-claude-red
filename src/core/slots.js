// Where a browser keeps saves: one slot for each edition. Nothing else knows these keys. RED has the ones from before
// there were editions, so older saves are simply there. The edition comes before "parked": a player could be called "blue_x".
(function (G) {
  'use strict';
  const KEYS = {
    red: { save: 'pkmn_pixel_red_save', wtp: 'claudered_wtp', owner: 'claudered_owner', parked: 'claudered_parked_' },
    blue: { save: 'pkmn_pixel_blue_save', wtp: 'claudered_blue_wtp', owner: 'claudered_blue_owner', parked: 'claudered_blue_parked_' },
  };
  const key = (ed, field, id) => KEYS[ed][field] + (field === 'parked' ? id : '');
  G.slots = {
    get(ed, field, id) { try { return localStorage.getItem(key(ed, field, id)); } catch (e) { return null; } },
    set(ed, field, v, id) { const k = key(ed, field, id); try { localStorage.setItem(k, v); return localStorage.getItem(k) === v; } catch (e) { return false; } }, // false: no room
    del(ed, field, id) { try { localStorage.removeItem(key(ed, field, id)); } catch (e) {} },
  };
})(window.G);
