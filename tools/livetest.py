#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks the family's live channel (tools/live.py), alone and in the real server:  uv run tools/livetest.py"""
import base64, json, os, random, signal, socket, sqlite3, struct, subprocess, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from pathlib import Path
TOOLS = Path(__file__).resolve().parent; sys.path.insert(0, str(TOOLS))
import live, lounge

MAPS, SPECIES = ['PalletTown', 'Route3', 'MtMoon1F', 'SocialZone'], ['PIDGEY', 'MEW', 'IVYSAUR']


class Alone(unittest.TestCase):
    """live.py without a server: a clock of its own, and a database in memory"""
    def setUp(self):
        self.now = 1000.0; clock = lambda: self.now; self.held = []
        self.db = sqlite3.connect(':memory:', check_same_thread=False); self.db.executescript('CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT, name TEXT);' + live.TABLE)
        for i, n in enumerate(['Anna', 'Tom', None], 1): self.db.execute('INSERT INTO accounts VALUES (?, ?, ?)', (i, f'mail{i}', n))
        self.db.commit(); self.news = live.News(self.db, threading.Lock(), clock)
        def free(f): return lambda *a: (self.held.append(self.live.lock._is_owned()), f(*a))[1]
        self.live = live.Live(live.Rules(MAPS, SPECIES), free(self.news.store), free(self.news.after), free(self.news.name), clock)
    def tearDown(self): self.assertNotIn(True, self.held, 'the database was asked while the live lock was held'); self.db.close()
    def join(self, account=1, edition='red', trainer=5, ip='a', **more):
        c = live.Client(self.live.lock, ip); self.assertIsNone(self.live.join(c, {'t': 'hello', 'v': 1, 'ticket': lounge.ticket(account, edition), 'trainer': trainer, 'at': {'map': 'PalletTown', 'out': 'PalletTown', 'x': 3, 'y': 4}, **more})); return c
    def board(self, **more): c = live.Client(self.live.lock, 'tv'); self.assertIsNone(self.live.join(c, {'t': 'watch', 'v': 1, **more})); return c
    def got(self, c, what=None): out = self.live.next(c, 0); return out if what is None else next((m for m in out if m['t'] == what), None)
    def did(self, c, *items): self.live.handle(c, {'t': 'did', 'list': [{'i': f'i{n}', **d} for n, d in enumerate(items)]})
    def people(self): return [(e['name'], e['edition'], e['map']) for e in self.live.who()]

    def test_who(self):
        a, b, tv = self.join(), self.join(2, 'blue'), self.board()
        self.assertEqual(self.people(), [('Anna', 'red', 'PalletTown'), ('Tom', 'blue', 'PalletTown')]); self.assertEqual(self.got(a, 'welcome')['me'], 1); self.assertIsNone(self.got(tv, 'welcome')['me'])
        self.assertEqual(self.got(b, 'who')['l'][0], {'who': 1, 'name': 'Anna', 'edition': 'red', 'look': {}, 'map': 'PalletTown', 'out': 'PalletTown', 'x': 3, 'y': 4, 'away': False})
        for n in range(50): self.live.handle(a, {'t': 'at', 'map': 'MtMoon1F', 'out': 'Route3', 'x': n, 'y': 1})
        out = self.got(tv); self.assertEqual([m['t'] for m in out], ['who'], 'fifty steps, one message'); self.assertEqual(out[0]['l'][0]['x'], 49); self.assertEqual(self.got(tv), [])
        self.live.handle(a, {'t': 'at', 'map': 'MtMoon1F', 'out': 'Route3', 'x': 49, 'y': 1}); self.assertEqual(self.got(tv), [], 'nothing changed')
        self.live.handle(a, {'t': 'at', 'map': '<b>', 'out': ['x'], 'x': -1, 'y': 'x', 'away': 'yes'}); self.assertEqual({k: self.live.who()[0][k] for k in ('map', 'out', 'x', 'y', 'away')}, {'map': None, 'out': None, 'x': None, 'y': None, 'away': False})
        self.assertEqual(self.join(3, 'red').name, 'mail3', 'accounts from before names were kept')

    def test_devices(self):
        a, phone = self.join(), self.join(ip='b', at={'map': 'Route3', 'out': 'Route3'}); self.assertEqual(self.people(), [('Anna', 'red', 'Route3')], 'one game, two devices: the newer one')
        blue = self.join(1, 'blue'); self.assertEqual(len(self.people()), 2); self.assertTrue(self.live.playing(1, 'blue')); self.live.leave(blue, bye=True); self.assertEqual(len(self.people()), 1, 'said goodbye: gone at once'); self.assertFalse(self.live.playing(1, 'blue'))
        self.live.leave(phone); self.assertEqual(self.people(), [('Anna', 'red', 'PalletTown')]); self.live.leave(a); self.live.leave(a)
        self.now += 14; self.assertTrue(self.live.playing(1, 'red'), 'the game may well be running'); self.assertEqual(len(self.people()), 1, 'a dropped connection lingers'); tv = self.board(); self.got(tv); self.now += 1; self.assertEqual(self.people(), []); self.assertFalse(self.live.playing(1, 'red')); time.sleep(1.2); self.assertEqual(self.got(tv, 'who')['l'], [], 'and everyone is told')
        self.join(); self.live.leave(self.live.clients[-1]); self.join(); self.assertEqual(len(self.people()), 1); self.assertEqual(self.live.left, {})

    def test_news(self):
        a, b, tv = self.join(), self.join(2), self.board(); [self.got(c) for c in (a, b, tv)]
        self.did(a, {'kind': 'leader', 'cls': 'BROCK', 'age': 7}, {'kind': 'caught', 'sp': 'PIDGEY'}); self.assertEqual(self.got(a, 'ack')['l'], ['i0', 'i1'])
        want = [{'id': 1, 'who': 1, 'name': 'Anna', 'edition': 'red', 'age': 7, 'kind': 'leader', 'cls': 'BROCK'}, {'id': 2, 'who': 1, 'name': 'Anna', 'edition': 'red', 'age': 0, 'kind': 'caught', 'sp': 'PIDGEY'}]
        self.assertEqual(self.got(b, 'news')['l'], want); self.assertEqual(self.got(tv, 'news')['l'], want)
        self.did(a, {'kind': 'leader', 'cls': 'BROCK'}, {'kind': 'evolved', 'sp': 'PIDGEY'}); self.assertEqual(self.got(a, 'ack')['l'], ['i0', 'i1'], 'known ones are acknowledged'); self.assertIsNone(self.got(b, 'news'), 'and told once, caught or evolved')
        self.did(self.join(trainer=6), {'kind': 'leader', 'cls': 'BROCK'}); self.assertEqual(self.got(b, 'news')['l'][0]['id'], 5 if self.db.execute('SELECT MAX(id) FROM news').fetchone()[0] == 5 else 3, 'a NEW GAME may do it again')
        self.live.leave(b); self.did(a, {'kind': 'dex', 'n': 10}); back = self.join(2, since=b.seen); self.assertEqual([n['kind'] for n in self.got(back, 'news')['l']], ['dex'], 'what was missed, nothing else')
        self.assertIsNone(self.got(self.join(2, 'blue', since=back.seen), 'news')); restored = self.join(3, since=9999); w = self.live.next(restored, 0); self.assertLess(w[0]['last'], 9999); self.assertEqual([len(m['l']) for m in w if m['t'] == 'news'], [4], 'the database came from a backup: start over')
        self.now += 100; self.assertEqual(self.got(self.board(), 'news')['l'][0]['age'], 107)

    def test_nonsense(self):
        a = self.join(); self.got(a); good = {'kind': 'caught', 'sp': 'MEW'}
        bad = [None, 5, [], {}, {'i': 5, **good}, {'i': 'x' * 61, **good}]; self.live.handle(a, {'t': 'did', 'list': bad}); self.assertEqual(self.got(a, 'ack')['l'], [])
        self.did(a, {'kind': 'caught', 'sp': '<img>'}, {'kind': 'caught', 'sp': ['MEW']}, {'kind': 'leader', 'cls': 'LANCE'}, {'kind': 'elite', 'cls': 'BROCK'}, {'kind': 'dex', 'n': 11}, {'kind': 'dex', 'n': True}, {'kind': 'hof', 'n': 0}, {'kind': 'hof', 'n': 1e400}, {'kind': 'hof', 'n': 'x'}, {'kind': 'giovanni', 'map': 'X'}, {'kind': 'pvp', 'name': 'x'})
        self.assertEqual(len(self.got(a, 'ack')['l']), 11, 'nonsense is never asked for again'); self.assertEqual(self.news.after(0), ([], 0))
        for m in ({}, {'t': 5}, {'t': 'did'}, {'t': 'did', 'list': 7}, {'t': 'did', 'list': {}}): self.assertTrue(self.live.handle(a, m))
        for age in (-5, 1e9, 'x', None, True, float('nan')): self.did(a, {**good, 'age': age})
        self.assertEqual([(n['age'], n['sp']) for n in self.news.after(0)[0]], [(0, 'MEW')])
        tv = self.board(); self.did(tv, {'kind': 'caught', 'sp': 'PIDGEY'}); self.live.handle(tv, {'t': 'at', 'map': 'Route3'}); self.assertEqual((len(self.news.after(0)[0]), len(self.people())), (1, 1), 'a scoreboard only watches')
        no = lambda **h: self.live.join(live.Client(self.live.lock, 'z'), {'v': 1, 't': 'hello', **h}); k = lounge.ticket(1, 'red')
        self.assertEqual([no(v=2, ticket=k), no(), no(ticket='x'), no(ticket=5), no(t='x', ticket=k), no(ticket=lounge.ticket(99, 'red')), no(ticket=k), no(ticket=k)], ['version', 'login', 'login', 'login', 'login', 'login', None, 'login'], 'a ticket works once')

    def test_limits(self):
        a = self.join(); self.got(a); self.live.reported[1] = [self.now] * (live.PER_HOUR - 1)
        self.did(a, {'kind': 'dex', 'n': 10}, {'kind': 'dex', 'n': 25}); self.assertEqual((self.got(a, 'ack'), self.news.after(0)[1]), (None, 0), 'too many: not stored and not acknowledged')
        self.did(a, {'kind': 'dex', 'n': 10}); self.assertEqual(len(self.got(a, 'ack')['l']), 1)
        for _ in range(9): self.did(a, {'kind': 'dex', 'n': 10})
        self.assertEqual(len([m for m in self.got(a) if m['t'] == 'ack']), 9, 'known ones cost nothing'); self.now += 3601; self.did(a, {'kind': 'dex', 'n': 25}); self.assertEqual(self.news.after(0)[1] > 0 and len(self.news.after(0)[0]), 2)
        for i in range(live.PER_IP): self.board() if i else None
        full = [self.live.join(live.Client(self.live.lock, 'one'), {'t': 'watch', 'v': 1}) for _ in range(live.PER_IP + 1)]; self.assertEqual(full, [None] * live.PER_IP + ['full'])
        deaf = self.join(2, ip='deaf')
        for _ in range(60): self.did(deaf, {'kind': 'dex', 'n': 10})
        self.assertTrue(deaf.closed); self.assertLess(len(deaf.replies), 60); self.assertIsNone(self.live.next(deaf, 0))
        self.assertEqual([live.same_site(h) for h in ({}, {'Origin': 'http://a:1', 'Host': 'A:1'}, {'Origin': 'http://evil', 'Host': 'a:1'}, {'Origin': 'null', 'Host': 'a'}, {'Origin': 'http://a:2', 'Host': 'a:1'})], [True, True, False, False, False])


    def test_heartbeat(self):
        """pings go out on time however much there is to tell"""
        class Door: pass
        for busy in (False, True):
            here, there = socket.socketpair(); door = Door(); door.connection, door.rfile, door.wfile = here, here.makefile('rb'), here.makefile('wb', 0); was, live.PING = live.PING, .3
            try:
                hello = json.dumps({'t': 'watch', 'v': 1}).encode(); there.sendall(bytes([0x81, 0x80 | len(hello), 0, 0, 0, 0]) + hello); threading.Thread(target=self.live.serve, args=(door, 'x'), daemon=True).start()
                end = time.time() + 1.4
                while time.time() < end: busy and self.live.changed(); time.sleep(.05)
                got = there.recv(1 << 16); self.assertIn(got.count(b'\x89\x00'), (2, 3, 4), busy); self.assertIn(b'\x81\x02[]', got) if not busy else None
            finally: live.PING = was; there.close(); time.sleep(.4)
            self.assertEqual(self.live.clients, [])


class WS:
    """a browser's end of a WebSocket"""
    def __init__(self, port, hello, origin=True, host='127.0.0.1', headers=''):
        self.s = socket.create_connection(('127.0.0.1', port), 5, (host, 0))  # host: this browser's own address
        self.buf = b''; self.msgs = []; o = f'http://127.0.0.1:{port}' if origin is True else origin
        self.s.sendall((f'GET /api/live/ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n' + (f'Origin: {o}\r\n' if o else '') + headers + '\r\n').encode())
        while b'\r\n\r\n' not in self.buf: self.fill()
        head, self.buf = self.buf.split(b'\r\n\r\n', 1); self.code = int(head.split()[1])
        if self.code == 101 and hello: self.send(hello)
    def send(self, m, raw=None):
        d = raw if raw is not None else json.dumps(m).encode(); mask = os.urandom(4); n = len(d)
        self.s.sendall(bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0xfe]) + struct.pack('>H', n) if n < 65536 else bytes([0xff]) + struct.pack('>Q', n)) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(d)))
    def fill(self):
        d = self.s.recv(65536)
        if not d: raise ConnectionError('closed')
        self.buf += d
    def frame(self):
        try:
            while True:  # a timeout in the middle loses nothing
                b, n, at = self.buf, self.buf[1] & 127 if len(self.buf) > 1 else 0, 2
                if n == 126 and len(b) >= 4: n, at = struct.unpack('>H', b[2:4])[0], 4
                elif n == 127 and len(b) >= 10: n, at = struct.unpack('>Q', b[2:10])[0], 10
                elif n > 125: at = 1 << 40
                if len(b) >= max(2, at + n): self.buf = b[at + n:]; return b[0] & 15, b[at:at + n]
                self.fill()
        except ConnectionError: return None
    def wait(self, what, pred=lambda m: True, secs=5):
        self.s.settimeout(secs)
        while True:
            for m in self.msgs:
                if m['t'] == what and pred(m): self.msgs.remove(m); return m
            f = self.frame()
            if f is None: raise ConnectionError('closed')
            if f[0] == 1: self.msgs += json.loads(f[1])
    def close(self): self.s.close()


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(); cls.db = Path(cls.tmp.name) / 't.db'; cls.up()
    @classmethod
    def up(cls, *cmd, port=None):
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); cls.port = port or s.getsockname()[1]
        cls.log = Path(cls.tmp.name) / 'log'; cls.proc = subprocess.Popen([sys.executable, *(cmd or (TOOLS / 'family.py', 'start', '--port')), str(cls.port)], env={**os.environ, 'CLAUDERED_DB': str(cls.db)}, stdout=open(cls.log, 'a'), stderr=subprocess.STDOUT)
        for _ in range(100):
            try: return socket.create_connection(('127.0.0.1', cls.port), 1).close()
            except OSError: time.sleep(.1)
    @classmethod
    def down(cls): cls.proc.send_signal(signal.SIGTERM); cls.proc.wait(10)
    @classmethod
    def tearDownClass(cls): cls.down(); cls.tmp.cleanup()
    def api(self, path, body=None, token=None, method=None):
        r = urllib.request.Request(f'http://127.0.0.1:{self.port}/api/{path}', method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=10) as f: return f.status, json.load(f)
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
    def signup(self, name): return self.api('account/signup', {'email': name, 'password': 'geheim123'})[1]['token']
    def hello(self, t, ed='red', **more): return {'t': 'hello', 'v': 1, 'trainer': 1, 'ticket': self.api('lounge/ticket?edition=' + ed, {}, t)[1]['ticket'], 'at': {'map': 'Route3', 'out': 'Route3', 'x': 1, 'y': 2}, **more}

    def test_an_evening(self):
        ta, tb = self.signup('Anna Lena'), self.signup('Tom'); tv, a, b = WS(self.port, {'t': 'watch', 'v': 1}), WS(self.port, self.hello(ta)), WS(self.port, self.hello(tb, 'blue'))
        mine = lambda m: [(p['name'], p['edition']) for p in m['l'] if p['name'] in ('Anna Lena', 'Tom')]  # guests of the other tests may still be lingering
        self.assertEqual(mine(tv.wait('who', lambda m: len(mine(m)) == 2)), [('Anna Lena', 'red'), ('Tom', 'blue')])
        a.send({'t': 'did', 'list': [{'i': 'leader_BROCK', 'kind': 'leader', 'cls': 'BROCK'}]}); t = time.time(); [self.assertEqual(w.wait('news', lambda m: m['l'][-1]['name'] == 'Anna Lena')['l'][-1]['cls'], 'BROCK') for w in (tv, b)]; self.assertLess(time.time() - t, 1); a.wait('ack')
        tv.msgs.clear(); at = self.api('save', {'save': {'name': 'A', 'badges': ['BOULDERBADGE']}}, ta, 'PUT')[1]['updatedAt']; tv.wait('board'); self.assertEqual(self.api('save', {'save': {}, 'base': 'old'}, ta, 'PUT')[0], 409)
        with self.assertRaises(TimeoutError): tv.wait('board', secs=.6)  # nothing was saved
        # the other edition is still running somewhere: a trade says so
        mon = {'species': 'ABRA', 'level': 5, 'moves': []}; self.api('save?edition=red', {'save': {'name': 'A', 'edition': 'red', 'map': 'SocialZone', 'party': [mon]}, 'base': at}, ta, 'PUT'); twin = lambda: self.api('twin?edition=blue', token=ta)[1]['twin']['running']
        self.assertTrue(twin()); a.send({'t': 'bye'}); tv.wait('who', lambda m: mine(m) == [('Tom', 'blue')]); self.assertFalse(twin())
        b.s.shutdown(2); b.close(); time.sleep(.3); self.assertEqual(mine(WS(self.port, {'t': 'watch', 'v': 1}).wait('who')), [('Tom', 'blue')], 'lingers'); tv.close()
        # what the server knew survives a restart
        port = self.port; self.down(); self.up(port=port); c = WS(self.port, self.hello(tb, since=0)); self.assertIn('Anna Lena', [n['name'] for n in c.wait('news')['l']]); c.close()

    def test_doors(self):
        self.assertEqual([WS(self.port, None, o).code for o in (True, None, 'http://evil.example', 'null')], [101, 101, 403, 403]); self.assertEqual(self.api('live/ws')[0], 400)
        for hello, why in (({'t': 'hello', 'v': 1}, 'login'), ({'t': 'watch', 'v': 0}, 'version')): self.assertEqual(WS(self.port, hello).wait('error')['why'], why)
        for raw in (b'x' * 70000, b'[1]', b'{', b'[' * 9000, b'\xff\xfe'):
            w = WS(self.port, None); w.send(None, raw); self.assertIsNone(w.frame())  # hung up, nothing else
        w = WS(self.port, {'t': 'watch', 'v': 1}); w.wait('welcome'); w.send(None, b'nonsense'); w.send(None, b'[' * 9000); w.send({'t': 'did', 'list': []}); self.api('save', {'save': {'name': 'Z'}}, self.signup('Tuer'), 'PUT'); w.wait('board')

    def test_a_crowd(self):
        """twenty games report, walk and save at once while one never listens: no deadlock, nothing lost, nobody waits"""
        old = self.api('scoreboard'); deaf = WS(self.port, {'t': 'watch', 'v': 1}); deaf.s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 2048); tokens = [self.signup(f'Gast {i}') for i in range(4)]; errors, seen = [], []
        species = [s for s in json.loads((TOOLS / 'kanto.json').read_text())['species']][:40]
        def game(k):
            try:
                t = tokens[k % 4]; w = WS(self.port, self.hello(t, 'red' if k < 4 else 'blue'), host=f'127.0.0.{k + 2}')
                for i, sp in enumerate(species[(k // 4) * 20:(k // 4) * 20 + 20]):
                    w.send({'t': 'did', 'list': [{'i': sp, 'kind': 'caught', 'sp': sp}]}); w.send({'t': 'at', 'map': 'Route3', 'out': 'Route3', 'x': i, 'y': k})
                    if i % 5 == 0: self.api('save?edition=' + ('red' if k < 4 else 'blue'), {'save': {'name': 'G', 'edition': 'red' if k < 4 else 'blue', 'party': []}, 'force': True}, t, 'PUT'); self.api('twin?edition=red', token=t)
                got = set()
                while len(got) < 20: got |= set(w.wait('ack', secs=10)['l'])
                seen.append(w)
            except Exception as e: errors.append(repr(e))
        ts = [threading.Thread(target=game, args=(k,)) for k in range(8)]; start = time.time(); [t.start() for t in ts]; [t.join(30) for t in ts]
        self.assertEqual(errors, []); self.assertLess(time.time() - start, 15); n = sqlite3.connect(self.db).execute("SELECT COUNT(*), COUNT(DISTINCT account || edition || key) FROM news n JOIN accounts a ON a.id = n.account WHERE a.name LIKE 'Gast%'").fetchone(); self.assertEqual(n, (160, 160))
        t = time.time(); seen[0].send({'t': 'did', 'list': [{'i': 'x', 'kind': 'dex', 'n': 10}]}); seen[1].wait('news', lambda m: m['l'][-1]['kind'] == 'dex'); self.assertLess(time.time() - t, 1); [w.close() for w in seen]; deaf.close()
        before = len(os.listdir(f'/proc/{self.proc.pid}/task')); time.sleep(1.5); self.assertLess(len(os.listdir(f'/proc/{self.proc.pid}/task')), 14, f'threads end with their connection ({before})')

    def test_only_at_home(self):
        port = self.port; self.addCleanup(lambda: (self.down(), self.up(port=port))); self.down(); web = Path(self.tmp.name) / 'web'; web.mkdir()
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]
        type(self).proc = subprocess.Popen([sys.executable, TOOLS / 'serve.py', str(p), str(web)], env={**os.environ, 'CLAUDERED_DB': str(web / 'x.db'), 'CLAUDERED_FAMILY': ''}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try: socket.create_connection(('127.0.0.1', p), 1).close(); break
            except OSError: time.sleep(.1)
        self.assertEqual(WS(p, None).code, 404)


if __name__ == '__main__': unittest.main(warnings='ignore')
