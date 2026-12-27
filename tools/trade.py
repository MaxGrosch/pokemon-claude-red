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
checkpoint = lambda where: None  # the tests stop the server here


def stamp():
    """a save's version. Unique, so two saves in one second never look alike"""
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()) + '.' + secrets.token_hex(3)


def swaps(save):
    """how many trades this save has been through; only swap() counts it up"""
    n = save.get('swaps')
    return n if type(n) is int and n > 0 else 0


def outdated(new, old):
    """True for a copy of the same game from before a trade: storing it would bring back a POKéMON that now lives elsewhere"""
    return isinstance(old, dict) and all(new.get(k) == old.get(k) for k in ('trainerId', 'name')) and swaps(new) < swaps(old)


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
            data['save']['swaps'] = swaps(data['save']) + 1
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
