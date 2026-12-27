"""Changes to a stored save, each in one database transaction together with its copy in `history`: storing one that a browser
sends, and going back to an earlier one. The third way is a trade (tools/trade.py). Call with the database lock held.
"""
import json
import history, trade

checkpoint = lambda where: None  # the tests stop the server here


def current(db, account, edition):
    row = db.execute('SELECT data, updated_at FROM saves WHERE account = ? AND edition = ?', (account, edition)).fetchone()
    return (json.loads(row[0]), row[1]) if row else (None, None)


def put(db, account, edition, data):
    at = trade.stamp()
    db.execute('INSERT OR REPLACE INTO saves (account, edition, data, updated_at) VALUES (?, ?, ?, ?)', (account, edition, json.dumps(data), at)); checkpoint('saved')
    db.execute('DELETE FROM opened WHERE account = ? AND edition = ?', (account, edition))
    return at


def step(change):
    """all of it or nothing"""
    def run(db, *a, **k):
        db.execute('BEGIN IMMEDIATE')
        try: checkpoint('begun'); out = change(db, *a, **k); db.commit()
        except BaseException: db.rollback(); raise
        checkpoint('done'); return out
    run.__doc__ = change.__doc__; return run


@step
def store(db, account, edition, data, base=None, force=False, auto=False, copies=True, now=None):
    """data: {save, wtp}, base: the version the browser last had. → ('ok', its version), or ('traded' | 'newer save', what the account holds, its version)"""
    save, (old, at) = data['save'], current(db, account, edition)
    # a copy from before a trade is refused even with force: it would bring back a POKéMON that has a new home
    if trade.outdated(db, account, edition, save): return 'traded', old, at
    # never silently overwrite progress made on another device since this browser last synced
    if old and base != at and not force: return 'newer save', old, at
    if copies and old and (base != at or not isinstance(old.get('save'), dict) or trade.game(old['save']) != trade.game(save)): history.copy(db, account, edition, 'replaced', old, now); checkpoint('copied')
    at = put(db, account, edition, data)
    if copies: history.copy(db, account, edition, 'auto' if auto else 'manual', data, now); checkpoint('noted')
    return 'ok', at


@step
def aside(db, account, edition, data, now=None):
    """keeps what a device had before it goes on with the account's state. The save itself stays as it is. → ('ok',) or ('traded',)"""
    if trade.outdated(db, account, edition, data['save']): return 'traded',
    history.copy(db, account, edition, 'replaced', data, now); checkpoint('copied')
    return 'ok',


@step
def restore(db, account, edition, id_, base, now=None):
    """an earlier state becomes the save, and the one it replaces can be brought back the same way. → ('ok', version, data), or ('gone' | 'newer save' | 'traded',)"""
    row = db.execute('SELECT data FROM history WHERE id = ? AND account = ? AND edition = ?', (id_, account, edition)).fetchone()
    old, at = current(db, account, edition)
    if not row: return 'gone',
    if base != at: return 'newer save',
    data = json.loads(row[0])
    if trade.outdated(db, account, edition, data['save']): return 'traded',  # a trade removes such copies; this is the second lock on that door
    if old: data['wtp'] = old.get('wtp'); history.copy(db, account, edition, 'replaced', old, now); checkpoint('copied')  # WHO'S THAT POKéMON? isn't part of the adventure
    return 'ok', put(db, account, edition, data), data
