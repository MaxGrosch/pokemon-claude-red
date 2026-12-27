"""Earlier states of a save, so that nothing is lost for good: a wrong turn that was saved, a NEW GAME over an old one, another device.

Copies are only ever written inside the transaction that changes the save itself (tools/saves.py, tools/trade.py), so there is
never a change without its copy or a copy of something that didn't happen. A trade removes every copy of the same game from
before it: bringing one back would bring back a POKéMON that lives elsewhere now. Plan: docs/plans/familien-live-umsetzung.md
"""
import json, secrets, time

KEEP = {'manual': 3, 'auto': 6, 'replaced': 2, 'trade': 1}  # copies of each kind, for each game
GAMES = 3         # the game being played, and the last two that a NEW GAME replaced
AUTO_EVERY = 600  # seconds between two copies of what saved itself
TABLE = '''
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account INTEGER NOT NULL, edition TEXT NOT NULL,
    game TEXT NOT NULL, swaps INTEGER NOT NULL,  -- as in `played` (tools/trade.py)
    kind TEXT NOT NULL,                          -- manual: SAVE, auto: saved itself, replaced: what another one took the place of, trade: right after one
    data TEXT NOT NULL, at REAL NOT NULL);
  CREATE INDEX IF NOT EXISTS history_of ON history (account, edition, game, kind);
'''
OF = 'account = ? AND edition = ?'


def stamp():
    """a save's version. Unique, so two saves in one second never look alike"""
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()) + '.' + secrets.token_hex(3)


def swaps(save):
    """how many trades this save has been through; only trade.swap() counts it up"""
    n = save.get('swaps')
    return n if type(n) is int and n > 0 else 0


def game(save):
    """which adventure a save belongs to: a NEW GAME in the same edition is another one"""
    return json.dumps([save.get('trainerId'), save.get('name')])


def progress(save):
    """what makes two states different; time passes on its own"""
    return {k: v for k, v in save.items() if k not in ('playTime', 'savedAt')}


def copy(db, account, edition, kind, data, now=None):
    """keeps a copy of data ({save, wtp}) and drops the ones that are one too many"""
    save = data.get('save') if isinstance(data, dict) else None
    if not isinstance(save, dict): return
    now, g = time.time() if now is None else now, game(save)
    last = db.execute(f'SELECT id, at, data FROM history WHERE {OF} AND game = ? AND kind = ? ORDER BY id DESC LIMIT 1', (account, edition, g, kind)).fetchone()
    if last and kind == 'auto' and 0 <= now - last[1] < AUTO_EVERY: return
    if last and kind == 'manual' and progress(json.loads(last[2])['save']) == progress(save): db.execute('DELETE FROM history WHERE id = ?', last[:1])  # SAVE three times on one spot must not push out what's older
    db.execute('INSERT INTO history (account, edition, game, swaps, kind, data, at) VALUES (?, ?, ?, ?, ?, ?, ?)', (account, edition, g, swaps(save), kind, json.dumps(data), now))
    db.execute(f'DELETE FROM history WHERE {OF} AND game = ? AND kind = ? AND id NOT IN (SELECT id FROM history WHERE {OF} AND game = ? AND kind = ? ORDER BY id DESC LIMIT ?)', (account, edition, g, kind) * 2 + (KEEP[kind],))
    db.execute(f'DELETE FROM history WHERE {OF} AND game NOT IN (SELECT game FROM history WHERE {OF} GROUP BY game ORDER BY MAX(id) DESC LIMIT ?)', (account, edition) * 2 + (GAMES,))


def traded(db, account, edition, data, now=None):
    """after a trade: only copies that know about it may stay"""
    save = data['save']
    db.execute(f'DELETE FROM history WHERE {OF} AND game = ? AND swaps < ?', (account, edition, game(save), swaps(save)))
    copy(db, account, edition, 'trade', data, now)


def rows(db, account, edition, now=None):
    """what there is to go back to, newest first, without the saves themselves. The same state isn't listed twice, nor is the one the account holds (now)"""
    out, seen = [], [progress(now['save'])] if isinstance(now, dict) and isinstance(now.get('save'), dict) else []
    for id_, kind, data, at in db.execute(f'SELECT id, kind, data, at FROM history WHERE {OF} ORDER BY at DESC, id DESC', (account, edition)):
        save = json.loads(data)['save']; p = progress(save)
        if p in seen: continue
        seen.append(p); many = lambda k: v if isinstance(v := save.get(k), list) else []
        out.append({'id': id_, 'kind': kind, 'at': at, 'game': game(save), 'edition': edition, **{k: save.get(k) for k in ('name', 'map', 'playTime')}, 'badges': len(many('badges')),
                    'party': [{k: m[k] for k in ('species', 'level', 'nick', 'egg') if k in m} for m in many('party') if isinstance(m, dict)]})
    return out
