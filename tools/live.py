"""The family's live channel: who is playing where, what somebody has just achieved, and "a save changed" for the scoreboard.

It only ever says things ("ANNA is on ROUTE 3"). No player's world is changed by another's, so different boulders, trees and
trainers never need to be brought together. Games connect with a one-time ticket, scoreboards just watch.

Two kinds of messages, treated differently:
  who, board   a state. Always sent whole, and only the newest matters: a flag per connection, never a queue
  news         events. Numbered by the database, so a game that was away asks for everything after the last one it saw

Rules for the locks: `lock` here is never held while the database is asked (store, after, name), nor while anything is sent.
Plan: docs/plans/familien-live-umsetzung.md, the game's side: src/game/live.js, tests: tools/livetest.py
"""
import json, threading, time
from urllib.parse import urlsplit
import lounge

VERSION = 1             # bump when old pages could no longer make sense of the messages; they then go quiet until reloaded
MOST, PER_IP = 40, 8    # connections
PING = 20               # a silent connection is taken for dead after 50 s, on either side
LINGER = 15             # seconds somebody stays on the list after a dropped connection: a hiccup of the WLAN isn't leaving
NEWS_AT_ONCE = 30
PER_HOUR = 300          # new achievements one account can report
DAY = 86400

LEADERS = ('BROCK', 'MISTY', 'LT_SURGE', 'ERIKA', 'KOGA', 'SABRINA', 'BLAINE', 'GIOVANNI')
ELITE = ('LORELEI', 'BRUNO', 'AGATHA', 'LANCE')
DEX = (10, 25, 50, 75, 100, 125, 150, 151)


def whole(v, low, high, other=None):
    return int(v) if type(v) in (int, float) and low <= v <= high else other


class Rules:
    """what may be reported. Everything is looked up in the game's own lists: no text of a player ever gets on another screen"""
    def __init__(self, maps, species): self.maps, self.species = frozenset(maps), frozenset(species)

    def item(self, d):
        """one achievement as the game reports it → (key, what to keep), or None. The key makes reporting it twice harmless"""
        if not isinstance(d, dict): return None
        kind, sp, cls, n, where = (d.get(k) for k in ('kind', 'sp', 'cls', 'n', 'map'))
        if kind in ('starter', 'caught', 'got', 'evolved'):  # one key: catching it first and evolving into it later is no news
            return (f'mon:{sp}', {'kind': kind, 'sp': sp}) if isinstance(sp, str) and sp in self.species else None
        if kind == 'leader': return (f'leader:{cls}', {'kind': kind, 'cls': cls}) if cls in LEADERS else None
        if kind == 'elite': return (f'elite:{cls}', {'kind': kind, 'cls': cls}) if cls in ELITE else None
        if kind == 'giovanni': return (f'giovanni:{where}', {'kind': kind, 'cls': 'GIOVANNI'}) if isinstance(where, str) and where in self.maps else None
        if kind == 'dex': return (f'dex:{n}', {'kind': kind, 'n': int(n)}) if type(n) is int and n in DEX else None
        if kind == 'hof': return (f'hof:{int(n)}', {'kind': kind, 'n': int(n)}) if whole(n, 1, 999) else None
        return None

    def place(self, d):
        """→ {map, out, x, y, away}: where somebody is, and which outdoor square of the TOWN MAP shows it"""
        d = d if isinstance(d, dict) else {}
        known = lambda v: v if isinstance(v, str) and v in self.maps else None
        return {'map': known(d.get('map')), 'out': known(d.get('out')), 'x': whole(d.get('x'), 0, 999), 'y': whole(d.get('y'), 0, 999), 'away': d.get('away') is True}


class Client:
    def __init__(self, lock, ip):
        self.ip, self.wake, self.closed = ip, threading.Condition(lock), False
        self.account = self.edition = self.name = None; self.trainer, self.look, self.at = 0, {}, {}
        self.watch = False                      # a scoreboard: sees everything, says nothing
        self.who = self.news = self.board = False  # what this connection still has to be told
        self.replies, self.seen = [], 0
    @property
    def player(self): return (self.account, self.edition)


class Live:
    """store(account, edition, trainer, [(key, data, age)], room) → how many were new; after(id) → (rows, last id); name(account)"""
    def __init__(self, rules, store, after, name, clock=time.time):
        self.rules, self.store, self.after, self.name, self.clock = rules, store, after, name, clock
        self.lock = threading.RLock()
        self.clients, self.left, self.reported, self.open = [], {}, {}, []  # left: player → (entry, when); reported: account → times
        threading.Thread(target=self._sweep, daemon=True).start()

    # ---------------- what the rest of the server asks and says. Never call these with the database lock held
    def playing(self, account, edition):
        """also for a moment after the connection dropped: the game is most likely still running"""
        with self.lock: return self._connected((account, edition)) or self.clock() - self.left.get((account, edition), (None, -LINGER))[1] < LINGER
    def changed(self):
        """a save was written: scoreboards fetch the ranking again"""
        with self.lock:
            for c in self.clients:
                if c.watch: c.board = True; c.wake.notify_all()

    # ---------------- who is there
    def _connected(self, player): return any(c.player == player for c in self.clients)
    def _entry(self, c): return {'who': c.account, 'name': c.name, 'edition': c.edition, 'look': c.look, **c.at}
    def who(self):
        """one entry per player and edition: the newest connection counts"""
        with self.lock:
            now, out = self.clock(), {}
            for player, (entry, when) in self.left.items():
                if now - when < LINGER: out[player] = entry
            for c in self.clients:
                if not c.watch: out[c.player] = self._entry(c)
        return sorted(out.values(), key=lambda e: (e['name'].casefold(), e['edition'] != 'red'))
    def _tell(self, what):
        for c in self.clients: setattr(c, what, True); c.wake.notify_all()
    def _sweep(self):
        while True:
            time.sleep(1)
            with self.lock:
                gone = [p for p, (_, when) in self.left.items() if self.clock() - when >= LINGER]
                for p in gone: del self.left[p]
                if gone: self._tell('who')

    def join(self, c, hello):
        """→ None, or why not. Asks the database before taking the lock"""
        if hello.get('v') != VERSION: return 'version'
        if hello.get('t') == 'watch': c.watch = True
        elif hello.get('t') == 'hello':
            player = lounge.redeem(hello.get('ticket')); name = player and self.name(player[0])
            if not name: return 'login'
            c.account, c.edition = player; c.name = name
            c.trainer = whole(hello.get('trainer'), 0, 1 << 31, 0); c.look = lounge.clean_look(hello.get('look')); c.at = self.rules.place(hello.get('at'))
        else: return 'login'
        since = whole(hello.get('since'), 0, 1 << 53, 0); last = self.after(1 << 62)[1]
        c.seen = 0 if since > last else since  # a number from before the database was restored from a backup: start over
        with self.lock:
            if len(self.clients) >= MOST or sum(o.ip == c.ip for o in self.clients) >= PER_IP: return 'full'
            c.replies.append({'t': 'welcome', 'last': last, 'me': c.account}); c.news = c.who = True
            self.clients.append(c)
            if not c.watch: self.left.pop(c.player, None); self._tell('who')
        return None
    def leave(self, c, bye=False):
        with self.lock:
            c.closed = True; c.wake.notify_all()
            if c not in self.clients: return
            self.clients.remove(c)
            if c.watch: return
            if not bye and not self._connected(c.player): self.left[c.player] = (self._entry(c), self.clock())
            self._tell('who')

    # ---------------- messages from a game
    def handle(self, c, m):
        """→ False when it says goodbye"""
        t = m.get('t')
        if c.watch or c.closed: return True
        if t == 'bye': return False
        if t == 'at':
            at = self.rules.place(m)
            with self.lock:
                if at != c.at: c.at = at; self._tell('who')
        elif t == 'did' and isinstance(m.get('list'), list): self.did(c, m['list'][:60])
        return True
    def did(self, c, reports):
        """stores what's new and tells everyone. The answer names every report that never needs to be sent again: new, known or nonsense"""
        done, items = [], []
        for d in reports:
            i = d.get('i') if isinstance(d, dict) else None
            if not isinstance(i, str) or len(i) > 60: continue
            done.append(i); found = self.rules.item(d)
            if found: items.append((*found, whole(d.get('age'), 0, DAY, 0)))
        now = self.clock()
        with self.lock:
            times = self.reported[c.account] = [t for t in self.reported.get(c.account, []) if now - t < 3600]
            room = PER_HOUR - len(times)
        new, fits = self.store(c.account, c.edition, c.trainer, items, room) if items else (0, True)
        with self.lock:
            self.reported[c.account] += [now] * new
            if fits: c.replies.append({'t': 'ack', 'l': done}); c.wake.notify_all()  # too many: the game asks again later
            if len(c.replies) > 50: c.closed = True; c.wake.notify_all()  # talks but never listens
            if new: self._tell('news')

    # ---------------- one connection: this thread reads, a second one writes
    def next(self, c, waited=PING):
        """what to send to c now: a list of messages, [] after `waited` quiet seconds, None when it's over"""
        with self.lock:
            if not (c.replies or c.who or c.news or c.board or c.closed): c.wake.wait(waited)
            if c.closed: return None
            out, news, who = c.replies, c.news, c.who; c.replies = []
            if c.board: out.append({'t': 'board'})
            c.news = c.who = c.board = False
        if news:
            rows, last = self.after(c.seen)
            if rows: out.append({'t': 'news', 'l': rows})
            c.seen = max(c.seen, last)
        if who: out.append({'t': 'who', 'l': self.who()})
        return out
    def serve(self, handler, ip):
        """runs on the request's own thread, after the handshake"""
        sock, rfile, wfile = handler.connection, handler.rfile, handler.wfile
        sock.settimeout(50)  # browsers answer the pings, so a silent socket is a dead one
        first = lounge.ws_read(rfile)
        try: hello = json.loads(first[1]) if first and first[0] == 1 else None
        except (ValueError, RecursionError): hello = None
        if not isinstance(hello, dict): return
        c = Client(self.lock, ip); why = self.join(c, hello)
        if why: wfile.write(lounge.ws_frame(json.dumps([{'t': 'error', 'why': why}]).encode())); return
        def writer():
            ping = time.monotonic() + PING
            try:
                while True:
                    batch = self.next(c, max(0, ping - time.monotonic()))
                    if batch is None: break
                    # also when there's a lot to tell: a scoreboard says nothing by itself. Scripts never see a ping, so they get an empty list
                    due = time.monotonic() >= ping
                    if due: ping = time.monotonic() + PING; wfile.write(lounge.ws_frame(b'', 9))
                    if batch or due: wfile.write(lounge.ws_frame(json.dumps(batch).encode()))
                    if batch: time.sleep(.25)  # whatever happens meanwhile goes out together
            except (OSError, ValueError): pass  # gone, or too slow: it catches up when it comes back
            finally:
                self.leave(c)
                try: sock.shutdown(2)
                except OSError: pass
        threading.Thread(target=writer, daemon=True).start()
        bye = False
        try:
            while not bye and not c.closed:
                f = lounge.ws_read(rfile)
                if not f or f[0] == 8: break
                if f[0] != 1: continue
                try: m = json.loads(f[1])
                except (ValueError, RecursionError): continue
                if isinstance(m, dict): bye = not self.handle(c, m)
        except OSError: pass
        finally: self.leave(c, bye)


def same_site(headers):
    """browsers let any page open a WebSocket to anywhere, but always say where that page is from. No Origin: not a browser"""
    origin = headers.get('Origin')
    return origin is None or urlsplit(origin).netloc.lower() == (headers.get('Host') or '').lower()


# ---------------------------------------------------------------- the news in the database (tools/serve.py gives the connection and its lock)
TABLE = '''CREATE TABLE IF NOT EXISTS news (  -- what the family has achieved; a NEW GAME (trainer) may report the same again
  id INTEGER PRIMARY KEY AUTOINCREMENT, account INTEGER NOT NULL, edition TEXT NOT NULL, trainer INTEGER NOT NULL,
  key TEXT NOT NULL, data TEXT NOT NULL, at REAL NOT NULL, UNIQUE (account, edition, trainer, key));'''


class News:
    def __init__(self, db, lock, clock=time.time): self.db, self.lock, self.clock = db, lock, clock
    def store(self, account, edition, trainer, items, room):
        """→ (how many were new, did all fit). All or none: half a list would be reported again anyway"""
        now, new = self.clock(), 0
        with self.lock:
            try:
                for key, data, age in items:
                    new += self.db.execute('INSERT OR IGNORE INTO news (account, edition, trainer, key, data, at) VALUES (?, ?, ?, ?, ?, ?)', (account, edition, trainer, key, json.dumps(data), now - age)).rowcount
                if new > room: self.db.rollback(); return 0, False
                self.db.commit(); return new, True
            except BaseException: self.db.rollback(); raise
    def after(self, since):
        """→ (the newest news with a higher number, oldest first; the highest number there is)"""
        now = self.clock()
        with self.lock:
            last = self.db.execute('SELECT COALESCE(MAX(id), 0) FROM news').fetchone()[0]
            rows = self.db.execute('''SELECT n.id, n.account, COALESCE(a.name, a.email), n.edition, n.data, n.at FROM news n JOIN accounts a ON a.id = n.account
                                      WHERE n.id > ? ORDER BY n.id DESC LIMIT ?''', (since, NEWS_AT_ONCE)).fetchall() if since < last else []
        return [{'id': i, 'who': acc, 'name': name, 'edition': ed, 'age': max(0, int(now - at)), **json.loads(data)} for i, acc, name, ed, data, at in reversed(rows)], last
    def name(self, account):
        with self.lock: row = self.db.execute('SELECT COALESCE(name, email) FROM accounts WHERE id = ?', (account,)).fetchone()
        return row and row[0]
