"""The family scoreboard: turns the saves on the server into one row per player and edition.

A save is whatever a browser sent, so nothing in it is trusted: every value is checked, clipped and counted again here.
POKéMON made with EXTRAS > GET POKéMON carry extra: true; the game keeps them out of the Pokédex, and top() skips them. It skips eggs, too.
"""
import json
from pathlib import Path

BADGES = ['BOULDERBADGE', 'CASCADEBADGE', 'THUNDERBADGE', 'RAINBOWBADGE', 'SOULBADGE', 'MARSHBADGE', 'VOLCANOBADGE', 'EARTHBADGE']  # in gym order
# the 151 real species, id -> name as the game shows it. Glitch POKéMON aren't in this file, so they never count
SPECIES = {k: v['name'] for k, v in json.loads((Path(__file__).resolve().parent.parent / 'src/data/lang/de_names.js').read_text('utf-8').split('G.NAMES =\n', 1)[1].rsplit(';', 1)[0])['species'].items()}
STEPS_PER_MINUTE = 3600  # the game counts 60 steps a second

as_dict = lambda v: v if isinstance(v, dict) else {}
as_list = lambda v: v if isinstance(v, list) else []


def whole(v, low, high):
    """v as a whole number between low and high; low for anything that isn't a number"""
    return max(low, min(high, int(v))) if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float('inf') else low


def top(save):
    """the player's strongest POKéMON, in the party or on the PC, that they caught or raised themselves"""
    best = None
    for group in [save.get('party'), *as_list(save.get('boxes'))]:
        for m in as_list(group):
            if not isinstance(m, dict) or m.get('extra') or m.get('egg') is not None or not isinstance(m.get('species'), str) or m['species'] not in SPECIES: continue
            level = whole(m.get('level'), 0, 100)
            if level and (best is None or level > best['level']): best = {'species': SPECIES[m['species']], 'level': level}
    return best


def row(name, edition, data, saved_at):
    """one save's line, or None when its save can't be read"""
    try: save = json.loads(data).get('save')
    except (ValueError, AttributeError, RecursionError): return None
    if not isinstance(save, dict): return None
    dex, have = as_dict(save.get('dex')), as_list(save.get('badges'))
    caught, seen = (sum(1 for sp, v in as_dict(dex.get(k)).items() if v and sp in SPECIES) for k in ('caught', 'seen'))
    return {'name': name, 'edition': edition, 'trainer': str(save.get('name') or '')[:12], 'badges': [b in have for b in BADGES],
            'champion': bool(as_list(save.get('hallOfFame'))), 'caught': caught, 'seen': max(seen, caught),
            'top': top(save), 'minutes': whole(save.get('playTime'), 0, 10 ** 9) // STEPS_PER_MINUTE, 'savedAt': saved_at[:20]}


def merit(r): return (sum(r['badges']), r['champion'], r['caught'], r['top']['level'] if r['top'] else 0)


class Scoreboard:
    """rows() reads a save again only when it changed: a tablet on the wall may ask every few seconds"""
    def __init__(self): self.known = {}

    def rows(self, db):
        """call with the database lock held"""
        versions = db.execute('SELECT a.id, s.edition, COALESCE(a.name, a.email), s.updated_at FROM accounts a JOIN saves s ON s.account = a.id').fetchall()
        fresh = {}
        for acc, edition, name, at in versions:
            old = self.known.get((acc, edition))
            fresh[acc, edition] = old if old and old[0] == (name, at) else ((name, at), row(name, edition, db.execute('SELECT data FROM saves WHERE account = ? AND edition = ?', (acc, edition)).fetchone()[0], at))
        self.known = fresh
        out = sorted((dict(r) for _, r in fresh.values() if r), key=lambda r: (r['name'].casefold(), r['edition'] != 'red'))
        out.sort(key=merit, reverse=True)
        for i, r in enumerate(out): r['rank'] = out[i - 1]['rank'] if i and merit(out[i - 1]) == merit(r) else i + 1  # a tie shares the place
        return out
