"""Trades between two saves on the server: both change in one database transaction, or neither does.

A browser never sends a POKéMON, only which save, which version of it and which place in the party. The server moves the
stored POKéMON from one save to the other, so nothing about it can change or get lost on the way, and none is ever there twice.
Used by tools/serve.py for trades with your own other edition and for live trades. Plan: docs/plans/editionstausch.md
"""
import json, secrets, time

ZONE = 'SocialZone'
TABLES = '''
  CREATE TABLE IF NOT EXISTS trades (  -- one row a trade: answers a repeated request, and tells later what went where
    op TEXT PRIMARY KEY, at TEXT NOT NULL,
    a_account INTEGER NOT NULL, a_edition TEXT NOT NULL, a_mon TEXT NOT NULL,   -- what A gave away
    b_account INTEGER NOT NULL, b_edition TEXT NOT NULL, b_mon TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS opened (account INTEGER NOT NULL, edition TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (account, edition));  -- games loaded and not saved since
'''
PLAYED = '''CREATE TABLE played (  -- how many trades each game has been through. Its save can be replaced by a NEW GAME, this stays
  account INTEGER NOT NULL, edition TEXT NOT NULL, game TEXT NOT NULL, swaps INTEGER NOT NULL, PRIMARY KEY (account, edition, game))'''
checkpoint = lambda where: None  # the tests stop the server here


def stamp():
    """a save's version. Unique, so two saves in one second never look alike"""
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()) + '.' + secrets.token_hex(3)


def swaps(save):
    """how many trades this save has been through; only swap() counts it up"""
    n = save.get('swaps')
    return n if type(n) is int and n > 0 else 0


def game(save):
    """which adventure a save belongs to: a NEW GAME in the same edition is another one"""
    return json.dumps([save.get('trainerId'), save.get('name')])


def note(db, account, edition, save):
    """remembers how many trades this game has been through; the number never goes down"""
    db.execute('INSERT INTO played VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET swaps = MAX(swaps, excluded.swaps)', (account, edition, game(save), swaps(save)))


def outdated(db, account, edition, save):
    """True for a copy of a game from before one of its trades: storing it would bring back a POKéMON that now lives elsewhere.
    Asks `played`, not the save it would replace: that may be a NEW GAME by now, which knows nothing about the trade"""
    row = db.execute('SELECT swaps FROM played WHERE account = ? AND edition = ? AND game = ?', (account, edition, game(save))).fetchone()
    return bool(row) and swaps(save) < row[0]


def prepare(db):
    """creates the tables. Databases from before `played` learn it from their saves, in one step: a table that's there is a filled one"""
    db.executescript(TABLES)
    if db.execute("SELECT 1 FROM sqlite_master WHERE name = 'played'").fetchone(): return
    db.execute('BEGIN IMMEDIATE')
    try:
        db.execute(PLAYED)
        for account, edition, data in db.execute('SELECT account, edition, data FROM saves').fetchall():
            try: save = json.loads(data).get('save')
            except (ValueError, AttributeError): continue  # unreadable: it can't trade either
            if isinstance(save, dict) and swaps(save): note(db, account, edition, save)
        db.commit()
    except BaseException: db.rollback(); raise


class Refused(Exception): pass


def party(save):
    p = save.get('party') if isinstance(save, dict) else None
    return p if isinstance(p, list) else []


def shown(mon, offer):
    """is this the POKéMON the other player was shown? offer: monOut() in src/game/social.js"""
    dv = mon.get('dv') if isinstance(mon.get('dv'), dict) else {}
    return isinstance(offer, dict) and (offer.get('s'), offer.get('l'), offer.get('d')) == (mon.get('species'), mon.get('level'), [dv.get(k) for k in ('atk', 'def', 'spd', 'spc')])


def load(db, side):
    row = db.execute('SELECT data, updated_at FROM saves WHERE account = ? AND edition = ?', (side['account'], side['edition'])).fetchone()
    if not row or row[1] != side['at']: raise Refused('stale')
    data = json.loads(row[0]); save, slot = data.get('save'), side['slot']
    if not isinstance(save, dict) or save.get('map') != ZONE: raise Refused('not_here')
    if type(slot) is not int or not 0 <= slot < len(party(save)) or not isinstance(party(save)[slot], dict): raise Refused('bad_slot')
    if party(save)[slot].get('egg') is not None: raise Refused('egg')
    if side.get('offer') is not None and not shown(party(save)[slot], side['offer']): raise Refused('changed')
    return data


def known(db, op, account=None):
    """was this trade made (with this account in it)?"""
    row = db.execute('SELECT a_account, b_account FROM trades WHERE op = ?', (op,)).fetchone()
    return bool(row) and (account is None or account in row)


def swap(db, op, a, b):
    """a, b: {account, edition, at, slot, offer?}. Call with the database lock held. → 'done', or why it was refused
    ('stale', 'not_here', 'bad_slot', 'egg', 'changed', 'same'). Asked again with the same op, it answers 'done' and changes nothing."""
    try:
        db.execute('BEGIN IMMEDIATE'); checkpoint('begun')
        if known(db, op):
            db.rollback()
            return 'done' if known(db, op, a['account']) and known(db, op, b['account']) else 'stale'
        if (a['account'], a['edition']) == (b['account'], b['edition']): raise Refused('same')
        da, dbb = load(db, a), load(db, b); sa, sb = da['save'], dbb['save']
        ma, mb = sa['party'][a['slot']], sb['party'][b['slot']]
        came = lambda mon, frm, gave, ed: {**mon, 'arrived': {'op': op, 'from': str(frm.get('name') or '')[:12], 'edition': ed, 'gave': gave.get('species')}}
        sa['party'][a['slot']], sb['party'][b['slot']] = came(mb, sb, ma, b['edition']), came(ma, sa, mb, a['edition'])
        for side, data in ((a, da), (b, dbb)):
            data['save']['swaps'] = swaps(data['save']) + 1; note(db, side['account'], side['edition'], data['save'])
            db.execute('UPDATE saves SET data = ?, updated_at = ? WHERE account = ? AND edition = ?', (json.dumps(data), stamp(), side['account'], side['edition'])); checkpoint('saved')
            db.execute('DELETE FROM opened WHERE account = ? AND edition = ?', (side['account'], side['edition']))
        db.execute('INSERT INTO trades VALUES (?, ?, ?, ?, ?, ?, ?, ?)', (op, stamp()[:20], a['account'], a['edition'], json.dumps(ma), b['account'], b['edition'], json.dumps(mb))); checkpoint('noted')
        db.commit(); checkpoint('done')
        return 'done'
    except Refused as why: db.rollback(); return str(why)
    except BaseException: db.rollback(); raise


def twin(db, account, edition):
    """the account's save of this edition as someone to meet: → (what the page needs, None) or (None, why there is nobody)"""
    row = db.execute('SELECT data, updated_at FROM saves WHERE account = ? AND edition = ?', (account, edition)).fetchone()
    save = json.loads(row[0]).get('save') if row else None
    if not isinstance(save, dict) or not party(save): return None, 'none'
    if save.get('map') != ZONE: return None, 'elsewhere'
    opened = db.execute('SELECT at FROM opened WHERE account = ? AND edition = ?', (account, edition)).fetchone()
    return {'edition': edition, 'at': row[1], 'opened': opened and opened[0], 'party': party(save), **{k: save.get(k) for k in ('name', 'look', 'x', 'y')}}, None
