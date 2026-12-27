#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks tools/family.py + tools/serve.py against a throwaway database:  uv run tools/familytest.py"""
import json, os, re, signal, socket, sqlite3, subprocess, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
open_url = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class Server(unittest.TestCase):
    more = {}  # environment

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.db = Path(cls.tmp.name) / 'data' / 'test.db'
        cls.env = {**{k: v for k, v in os.environ.items() if k != 'CLAUDERED_PROXY'}, 'CLAUDERED_DB': str(cls.db), **cls.more}
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); cls.port = s.getsockname()[1]
        cls.up()

    @classmethod
    def tearDownClass(cls): cls.down(); cls.tmp.cleanup()

    @classmethod
    def up(cls):
        cls.log = open(Path(cls.tmp.name) / 'log', 'a+')
        cls.proc = subprocess.Popen([sys.executable, TOOLS / 'family.py', 'start', '--port', str(cls.port)], env=cls.env, stdout=cls.log, stderr=cls.log)
        for _ in range(100):
            try: return open_url(f'http://127.0.0.1:{cls.port}/', timeout=2).close()
            except OSError: time.sleep(0.1)
        raise RuntimeError('server did not start: ' + Path(cls.log.name).read_text())

    @classmethod
    def down(cls, sig=signal.SIGTERM): cls.proc.send_signal(sig); code = cls.proc.wait(10); cls.log.close(); return code

    def cli(self, *args, stdin=''): return subprocess.run([sys.executable, TOOLS / 'family.py', *args], env=self.env, input=stdin, capture_output=True, text=True)

    def api(self, path, body=None, token=None, method=None, headers=None):
        req = urllib.request.Request(f'http://127.0.0.1:{self.port}/api/{path}', method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {}), **(headers or {})})
        try:
            with open_url(req, timeout=10) as r: return r.status, json.load(r)
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')

    def signup(self, name, pw='geheim123'): return self.api('account/signup', {'email': name, 'password': pw, 'updates': True})


class Family(Server):
    def test_names(self):
        code, r = self.signup('  Jörg  Peter ')
        self.assertEqual((code, r['email'], r['id']), (200, 'Jörg Peter', 'jörg peter'))
        self.assertEqual(self.signup('JÖRG PETER')[0], 409)
        self.assertEqual(self.api('account/login', {'email': 'jörg peter', 'password': 'geheim123'})[0], 200)
        self.assertEqual(self.api('account/login', {'email': 'jörg peter', 'password': 'falsch123'})[0], 401)
        for bad in ('', 'x', 'a' * 21, '<b>hi</b>', '../etc', None): self.assertEqual(self.signup(bad)[0], 400, bad)
        self.assertEqual(self.signup('kurz', '1234567')[1]['error'], 'weak password')

    def test_saves_survive_a_restart(self):
        t = self.signup('Restart')[1]['token']
        self.assertEqual(self.api('save', {'save': {'name': 'A'}}, t, 'PUT')[0], 200)
        self.assertEqual(self.api('save', {'save': {'name': 'B'}}, t, 'PUT')[0], 409, 'a stale device must not overwrite')
        self.assertEqual(self.down(signal.SIGINT), 0); self.up()
        self.assertEqual(self.api('save', token=t)[1]['save']['save'], {'name': 'A'})
        self.assertEqual(self.api('save')[0], 401)
        self.assertEqual(len(list((self.db.parent / 'backups').glob('*.db'))), 1)
        self.assertEqual(self.db.stat().st_mode & 0o077, 0, 'the database is private to its owner')

    def test_forgotten_password(self):
        old = self.signup('Vergessen')[1]['token']
        self.assertEqual(self.cli('set-password', 'VERGESSEN', stdin='neues-passwort\n').returncode, 0)
        self.assertEqual(self.api('save', token=old)[0], 401, 'old logins end')
        self.assertEqual(self.api('account/login', {'email': 'vergessen', 'password': 'neues-passwort'})[0], 200)
        self.assertNotEqual(self.cli('set-password', 'niemand', stdin='x\n').returncode, 0)
        self.assertIn('vergessen', self.cli('accounts').stdout)

    def test_nothing_leaves_the_house(self):
        for path in ('subscribe', 'events'): self.assertEqual(self.api(path, {'email': 'a@b.de'})[0], 404)
        with open_url(f'http://127.0.0.1:{self.port}/') as r: page = r.read().decode()
        self.assertNotIn('id="lsbar"', page); self.assertIn('<meta name="family"', page)
        for path in ('data/test.db', '../data/test.db', '..%2fdata%2ftest.db', 'tools/serve.py'):
            with self.assertRaises(urllib.error.HTTPError): open_url(f'http://127.0.0.1:{self.port}/{path}')

    def test_installable_as_an_app(self):
        def get(path):
            with open_url(f'http://127.0.0.1:{self.port}/{path.lstrip("/")}') as r: return r.status, r.headers.get_content_type(), r.headers.get('Cache-Control'), r.read()
        size = lambda png: (png[:8] == b'\x89PNG\r\n\x1a\n' and f'{int.from_bytes(png[16:20], "big")}x{int.from_bytes(png[20:24], "big")}')
        page = get('/')[3].decode(); links = re.findall(r'<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"', page)
        types = {'favicon.ico': 'image/vnd.microsoft.icon', 'favicon.svg': 'image/svg+xml', 'apple-touch-icon.png': 'image/png', 'site.webmanifest': 'application/manifest+json'}
        self.assertEqual({p: get(p)[:2] for p in links}, {p: (200, t) for p, t in types.items()})
        self.assertEqual(size(get('apple-touch-icon.png')[3]), '180x180'); self.assertEqual(get('favicon.ico')[3][:4], b'\0\0\1\0'); self.assertIn(b'<svg', get('favicon.svg')[3])
        self.assertEqual(get('site.webmanifest')[2], 'no-cache')
        m = json.loads(get('site.webmanifest')[3])
        self.assertEqual({k: m[k] for k in ('id', 'start_url', 'scope', 'display', 'orientation', 'lang', 'background_color', 'theme_color')},
                         {'id': '/', 'start_url': '/', 'scope': '/', 'display': 'fullscreen', 'orientation': 'any', 'lang': 'de', 'background_color': '#0d0c16', 'theme_color': '#0d0c16'})
        self.assertEqual(sorted((i['purpose'], i['sizes']) for i in m['icons']), [('any', '192x192'), ('any', '512x512'), ('maskable', '192x192'), ('maskable', '512x512')])
        for i in m['icons']: code, kind, _, png = get(i['src']); self.assertEqual((code, kind, size(png)), (200, i['type'], i['sizes']), i)
        for f in (TOOLS.parent / 'src').rglob('*.js'): self.assertNotIn('serviceWorker', f.read_text('utf-8'), 'no offline copy: updates arrive at once')

    def test_open_pages_can_tell_a_new_version(self):
        def versions():
            with open_url(f'http://127.0.0.1:{self.port}/') as r: page = re.search(r'<meta name="version" content="([0-9a-f]{16})">', r.read().decode())[1]
            with open_url(f'http://127.0.0.1:{self.port}/version.json') as r: return page, json.load(r)['version']
        page, now = versions(); self.assertEqual(page, now)
        self.down(); self.up(); self.assertEqual(versions(), (page, page), 'a restart is no new version')

    def test_each_edition_has_its_own_save(self):
        t = self.signup('Zwei')[1]['token']; red, blue = {'name': 'R'}, {'name': 'B', 'edition': 'blue'}
        put = lambda ed, save, **more: self.api('save' + ed, {'save': save, **more}, t, 'PUT')
        r1 = put('', red)[1]['updatedAt']; b1 = put('?edition=blue', blue)[1]['updatedAt']
        self.assertEqual(self.api('save', token=t)[1]['save']['save'], red, 'no edition: RED, for pages still in a cache')
        self.assertEqual(self.api('save?edition=red', token=t)[1], self.api('save', token=t)[1])
        self.assertEqual(self.api('save?edition=blue', token=t)[1]['save']['save'], blue)
        self.assertEqual(put('?edition=blue', blue, base=r1)[0], 409, "the other edition's stamp doesn't count")
        b2 = put('?edition=blue', {**blue, 'n': 2}, base=b1); self.assertEqual(b2[0], 200)
        self.assertEqual(self.api('save', token=t)[1]['updatedAt'], r1, 'RED is untouched')
        for path, save in (('?edition=blue', red), ('', blue), ('?edition=red', blue), ('?edition=blue', {'edition': 'red'}), ('?edition=blue', {'edition': None}), ('?edition=yellow', {'edition': 'yellow'}), ('?edition=', red)):
            self.assertEqual(put(path, save, force=True)[0], 400, (path, save))
        self.assertEqual(self.api('save?edition=yellow', token=t)[0], 400)
        login = self.api('account/login', {'email': 'zwei', 'password': 'geheim123'})[1]
        self.assertEqual((login['saves'], login['saveAt']), ({'red': r1, 'blue': b2[1]['updatedAt']}, r1))
        rows = [p for p in self.api('scoreboard')[1]['players'] if p['name'] == 'Zwei']; self.assertEqual([(p['edition'], p['trainer']) for p in rows], [('red', 'R'), ('blue', 'B')])
        self.assertRegex(self.cli('accounts').stdout, r'zwei .*red: 20.* UTC   blue: 20.* UTC')

    def test_a_database_from_before_the_editions(self):
        def old(name, rows):
            path = Path(self.tmp.name) / name / 'old.db'; path.parent.mkdir(); db = sqlite3.connect(path)
            db.executescript('CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, created_at TEXT NOT NULL, source TEXT); CREATE TABLE saves (account INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);')
            for i in range(rows): db.execute('INSERT INTO accounts VALUES (?, ?, ?, ?, ?)', (i, f'p{i}', 'x', '2026-01-01T00:00:00', None)); db.execute('INSERT INTO saves VALUES (?, ?, ?)', (i, f'{{"save": {{"n": {i}}}}}', f'2026-01-0{i + 1}T00:00:00'))
            db.commit(); db.close(); return path
        def read(path, sql='SELECT * FROM saves ORDER BY account'):
            db = sqlite3.connect(path)
            try: return db.execute(sql).fetchall()
            finally: db.close()
        run = lambda path: subprocess.run([sys.executable, TOOLS / 'family.py', 'accounts'], env={**self.env, 'CLAUDERED_DB': str(path)}, capture_output=True, text=True)
        path = old('full', 5); before = read(path); self.assertEqual(run(path).returncode, 0)
        self.assertEqual(read(path), [(a, 'red', d, at) for a, d, at in before], 'every save is there, as RED')
        kept = path.parent / 'backups' / 'before-editions-old.db'; self.assertEqual(read(kept), before); self.assertEqual(kept.stat().st_mode & 0o077, 0)
        stamp = kept.stat().st_mtime_ns; self.assertEqual(run(path).returncode, 0); self.assertEqual(kept.stat().st_mtime_ns, stamp, 'the second start changes nothing'); self.assertEqual(len(read(path)), 5)
        path = old('empty', 0); self.assertEqual(run(path).returncode, 0); self.assertEqual(read(path), [])
        # databases from before the newsletter status, the names and the trades, each start again and again
        db = sqlite3.connect(path); db.executescript('DROP TABLE subscribers; CREATE TABLE subscribers (email TEXT PRIMARY KEY, created_at TEXT NOT NULL, source TEXT, referrer TEXT, consent TEXT); DROP TABLE trades; DROP TABLE played; DROP TABLE history'); db.close()
        schema = lambda: read(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name'); self.assertEqual(run(path).returncode, 0); first = schema(); self.assertEqual(run(path).returncode, 0); self.assertEqual(schema(), first)
        self.assertLessEqual({'subscribers', 'trades', 'played', 'history'}, {n for _, n, _ in first}); self.assertIn('synced', [c[1] for c in read(path, 'PRAGMA table_info(subscribers)')])
        # something goes wrong half way: a view that needs the old table makes the rename fail
        path = old('broken', 3); before = read(path); db = sqlite3.connect(path); db.execute('CREATE VIEW v AS SELECT nowhere FROM saves'); db.commit(); db.close()
        r = run(path); self.assertNotEqual(r.returncode, 0); self.assertIn('Nothing was changed', r.stderr); self.assertEqual(read(path), before, 'nothing is lost'); self.assertEqual(read(path, "SELECT name FROM sqlite_master WHERE name = 'saves_new'"), [])
        self.assertNotEqual(self.refuses(path), 0)

    def refuses(self, path):
        """→ the exit code of a server that must not start with this database"""
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
        r = subprocess.run([sys.executable, TOOLS / 'family.py', 'start', '--port', str(port)], env={**self.env, 'CLAUDERED_DB': str(path)}, capture_output=True, text=True, timeout=20); self.assertNotIn('serving', r.stdout); return r.returncode

    def test_a_failed_migration_changes_nothing(self):
        """each step is all or nothing: views in the way make the last statement of a step fail"""
        for i, (before, view, absent) in enumerate((('CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, created_at TEXT NOT NULL, source TEXT)', 'events', 'sessions'), ('', 'history', 'trades'))):
            path = Path(self.tmp.name) / f'half{i}' / 'old.db'; path.parent.mkdir(); db = sqlite3.connect(path); db.executescript(before + f'; CREATE VIEW {view} AS SELECT 1 AS x'); db.close()
            self.assertNotEqual(self.refuses(path), 0); db = sqlite3.connect(path); names = {r[0] for r in db.execute('SELECT name FROM sqlite_master')}; self.assertIn(view, names); self.assertNotIn(absent, names)
            db.execute(f'DROP VIEW {view}'); db.commit(); db.close(); self.assertEqual(subprocess.run([sys.executable, TOOLS / 'family.py', 'accounts'], env={**self.env, 'CLAUDERED_DB': str(path)}, capture_output=True).returncode, 0, 'and the next start does all of it')

    def test_without_a_proxy_the_header_counts_for_nothing(self):
        self.assertEqual(crowd(self, [f'10.0.0.{i}' for i in range(9)], host='127.0.0.77'), ['welcome'] * 8 + ['error'], 'nine names, one device')

    def test_trading_with_your_other_edition(self):
        t = self.signup('Tausch')[1]['token']; mon = lambda sp, **more: {'species': sp, 'level': 30, 'exp': 22260, 'hp': 5, 'dv': {'atk': 1, 'def': 2, 'spd': 3, 'spc': 4}, 'moves': [], **more}
        game = lambda name, sp, **more: {'name': name, 'trainerId': len(name), 'edition': 'red' if name == 'ROT' else 'blue', 'map': 'SocialZone', 'x': 8, 'y': 9, 'money': 777, 'party': [mon(sp)], **more}
        put = lambda ed, save, **more: self.api('save?edition=' + ed, {'save': save, **more}, t, 'PUT')
        twin = lambda: self.api('twin?edition=red', token=t)[1]
        self.assertEqual((twin()['twin'], twin()['why']), (None, 'none')); r = put('red', game('ROT', 'KADABRA'))[1]['updatedAt']
        b = put('blue', game('BLAU', 'HAUNTER', map='PalletTown'))[1]['updatedAt']; self.assertEqual(twin()['why'], 'elsewhere')
        old = game('BLAU', 'HAUNTER'); b = put('blue', old, base=b)[1]['updatedAt']; w = twin()['twin']
        self.assertEqual((w['name'], w['x'], w['at'], w['opened'], w['party'][0]['species']), ('BLAU', 8, b, None, 'HAUNTER')); self.assertNotIn('money', w, 'only what is needed')
        self.assertEqual(self.api('opened?edition=blue', {}, t)[0], 200); self.assertRegex(twin()['twin']['opened'], '^20'); b = put('blue', old, base=b)[1]['updatedAt']; self.assertIsNone(twin()['twin']['opened'], 'saved again')
        ask = {'op': 'op-12345678', 'edition': 'red', 'at': r, 'slot': 0, 'twin': {'at': b, 'slot': 0}}
        self.assertEqual(self.api('trade/self', ask)[0], 401); self.assertEqual(self.api('trade/self', {**ask, 'op': '<x>'}, t)[0], 400); self.assertEqual(self.api('trade/self', {**ask, 'twin': 5}, t)[1]['state'], 'stale')
        stranger = self.signup('Fremd')[1]['token']; self.assertEqual(self.api('trade/self', ask, stranger)[1]['state'], 'stale', "nobody reaches another account's saves")
        code, done = self.api('trade/self', ask, t); self.assertEqual((code, done['state']), (200, 'done')); again = self.api('trade/self', ask, t)[1]; self.assertEqual(again, done, 'asked twice, traded once')
        red, blue = done['saves']['red'], done['saves']['blue']; self.assertEqual((red['save']['save']['party'][0]['species'], blue['save']['save']['party'][0]['species']), ('HAUNTER', 'KADABRA')); self.assertEqual(blue['save']['save']['party'][0]['exp'], 22260)
        self.assertNotIn('saves', self.api('trade/self', ask, stranger)[1])
        # another device still has BLUE from before the trade
        for more in ({'base': b}, {'force': True}, {'base': blue['updatedAt']}): c, no = put('blue', {**old, 'badges': []}, **more); self.assertEqual((c, no['error'], no['updatedAt']), (409, 'traded', blue['updatedAt']))
        self.assertEqual(put('blue', blue['save']['save'], base=blue['updatedAt'])[0], 200); self.assertEqual(put('blue', game('BLAU', 'EEVEE', trainerId=99), force=True)[0], 200, 'a NEW GAME may replace it')

    def test_an_old_copy_stays_out_after_a_new_game(self):
        t = self.signup('Neustart')[1]['token']; mon = lambda sp: {'species': sp, 'level': 30, 'moves': []}
        game = lambda ed, name, tid, sp: {'edition': ed, 'name': name, 'trainerId': tid, 'map': 'SocialZone', 'party': [mon(sp)]}
        put = lambda ed, save: self.api('save?edition=' + ed, {'save': save, 'force': True}, t, 'PUT')
        have = lambda: [self.api('save?edition=' + ed, token=t)[1]['save']['save']['party'][0]['species'] for ed in ('red', 'blue')]
        old = game('red', 'ROT', 1, 'KADABRA'); a, b = put('red', old)[1]['updatedAt'], put('blue', game('blue', 'BLAU', 2, 'HAUNTER'))[1]['updatedAt']
        done = self.api('trade/self', {'op': 'op-neustart', 'edition': 'red', 'at': a, 'slot': 0, 'twin': {'at': b, 'slot': 0}}, t)[1]; self.assertEqual(done['state'], 'done')
        traded = done['saves']['red']['save']['save']; code, no = put('red', old); self.assertEqual((code, no['error'], no['replaced']), (409, 'traded', False))
        self.assertEqual(put('red', game('red', 'NEU', 9, 'PIDGEY'))[0], 200, 'a NEW GAME may take the place')
        code, no = put('red', old); self.assertEqual((code, no.get('error'), no.get('replaced')), (409, 'traded', True), 'and the copy from before the trade still stays out'); self.assertEqual(have(), ['PIDGEY', 'KADABRA'])
        self.assertEqual(put('red', traded)[0], 200, 'the game as it was after the trade may come back'); self.assertEqual(have(), ['HAUNTER', 'KADABRA'])

    def test_trading_live(self):
        mon = lambda sp: {'species': sp, 'level': 9, 'dv': {'atk': 1, 'def': 2, 'spd': 3, 'spc': 4}, 'moves': []}; offer = lambda sp: {'s': sp, 'l': 9, 'd': [1, 2, 3, 4]}
        class Player:
            def __init__(me, name, sp, ed='red', token=None):
                me.sp, me.ed, me.t, me.got, me.q = sp, ed, token or self.signup(name)[1]['token'], [], 0; me.save()
                k = self.api('lounge/ticket?edition=' + ed, {}, me.t)[1]['ticket']; r = self.api('lounge/hello', {'v': 3, 'name': name, 'ticket': k})[1]; me.key, me.id, me.q, me.welcome = r['key'], r['welcome']['id'], r['q'], r['welcome']; me.ticket = k
            def save(me): me.at = self.api('save?edition=' + me.ed, {'save': {'name': me.sp, 'edition': me.ed, 'map': 'SocialZone', 'party': [mon(me.sp)]}, 'force': True}, me.t, 'PUT')[1]['updatedAt']
            def send(me, **m): self.api('lounge/send', {'k': me.key, 'm': [m]})
            def wait(me, what, **like):
                for _ in range(5):
                    for m in me.got:
                        if m['t'] == what and all(m.get(k) == v for k, v in like.items()): me.got.remove(m); return m
                    new = self.api(f'lounge/poll?k={me.key}&since={me.q}')[1]; me.got += new; me.q = max([m['q'] for m in new] + [me.q])
                raise AssertionError(f'{what} {like} never came: {me.got}')
            def trade(me, mid, what='live', **more): return self.api('trade/' + what, {'op': mid, 'edition': me.ed, 'at': me.at, 'slot': 0, **more}, me.t)[1]
            def party(me): return self.api('save?edition=' + me.ed, token=me.t)[1]['save']['save']['party'][0]['species']
        a, b = Player('Live A', 'ABRA'), Player('Live B', 'MEW'); self.assertNotIn('mine', b.welcome['players'][0], "others aren't told whose games belong together")
        def agree(ok=True):
            a.send(t='offer', to=b.id, kind='trade', ref='r', mon=offer(a.sp)); b.send(t='answer', id=b.wait('offer')['id'], ok=True, mon=offer(b.sp)); mid = a.wait('trade', stage='confirm')['mid']
            self.assertEqual(a.trade(mid)['state'], 'cancelled', 'not before both agreed'); a.send(t='confirm', mid=mid, ok=ok); return mid
        mid = agree(); a.wait('trade', stage='commit'); b.wait('trade', stage='commit'); self.assertEqual([a.trade(mid)['state'], a.trade(mid)['state'], b.party()], ['waiting', 'waiting', 'MEW'])
        self.assertEqual(Player('Live C', 'PIDGEY').trade(mid)['state'], 'cancelled', 'a third player has no say'); self.assertEqual(b.trade(mid)['state'], 'done'); self.assertEqual((a.party(), b.party()), ('MEW', 'ABRA'))
        d = a.trade(mid); self.assertEqual((d['state'], list(d['saves'])), ('done', ['red'])); self.assertEqual(a.trade(mid, 'cancel')['state'], 'done', 'too late to call off')
        for p in (a, b): p.sp = p.party(); p.at = self.api('save', token=p.t)[1]['updatedAt']
        mid = agree(ok=False); a.wait('trade', stage='cancel'); self.assertEqual(a.trade(mid)['state'], 'cancelled')
        mid = agree(); a.trade(mid); self.assertEqual(b.trade(mid, 'cancel')['state'], 'cancelled'); self.assertEqual([a.trade(mid)['state'], b.trade(mid)['state'], a.party()], ['cancelled', 'cancelled', 'MEW'])
        mid = agree(); a.trade(mid); self.assertEqual(b.trade(mid, at='old')['state'], 'stale'); self.assertEqual((a.trade(mid)['state'], a.party()), ('cancelled', 'MEW'))
        guest = self.api('lounge/hello', {'v': 3, 'name': 'GAST', 'ticket': a.ticket})[1]['welcome']['id']; a.send(t='offer', to=guest, kind='trade', ref='g', mon=offer('MEW')); a.wait('declined', id='g', why='guest')
        blue = Player('X', 'EEVEE', 'blue', a.t); self.assertEqual([p.get('mine') for p in blue.welcome['players'] if p['id'] in (a.id, b.id)], ['red', None]); self.assertEqual(self.api('twin?edition=red', token=a.t)[1]['why'], 'live')
        blue.send(t='bye'); self.assertEqual(self.api('twin?edition=red', token=a.t)[1]['twin']['name'], 'EEVEE')

    def test_settings_follow_the_account(self):
        t = self.signup('Tasten')[1]['token']
        self.assertEqual(self.api('settings', token=t), (200, {'ok': True, 'settings': None}))
        mine = {'v': 1, 'keys': {**dict.fromkeys(('up', 'down', 'left', 'right', 'start'), []), 'a': ['KeyK', 'Space'], 'b': ['KeyJ'], 'select': ['KeyL']}, 'touch': {'size': 'L', 'left': True, 'buzz': False}}
        self.assertEqual(self.api('settings', {'settings': {**mine, 'extra': '<script>'}}, t, 'PUT')[0], 200)
        t2 = self.api('account/login', {'email': 'tasten', 'password': 'geheim123'})[1]['token']
        self.assertEqual(self.api('settings', token=t2)[1]['settings'], mine, 'another device gets them, and only what belongs there')
        for bad in (None, 5, [], {}, {'keys': []}, {'keys': {}, 'touch': 3}): self.assertEqual(self.api('settings', {'settings': bad}, t, 'PUT')[0], 400, bad)
        self.assertEqual(self.api('settings', {'settings': {'keys': {'a': ['x' * 5000]}, 'touch': {}}}, t, 'PUT')[0], 400, 'too big')
        self.assertEqual(self.api('settings', {'settings': {'keys': {'a': [1, '<b>', 'KeyA', 'KeyB', 'KeyC', 'KeyD'], 'b': 'KeyX'}, 'touch': {'size': 9}}}, t, 'PUT')[0], 200)
        s = self.api('settings', token=t)[1]['settings']; self.assertEqual((s['keys']['a'], s['keys']['b'], s['touch']['size']), (['KeyA', 'KeyB', 'KeyC'], [], 'M'))
        self.assertEqual(self.api('settings')[0], 401); self.assertEqual(self.api('settings', {'settings': mine}, 'wrong', 'PUT')[0], 401)
        self.assertEqual(self.api('settings', token=self.signup('Andere')[1]['token'])[1]['settings'], None, 'nobody else sees them')

    def test_earlier_states(self):
        t, other = self.signup('Frueher')[1]['token'], self.signup('Anders')[1]['token']; game = lambda n, **more: {'name': 'ROT', 'trainerId': 5, 'map': 'PalletTown', 'badges': ['BOULDERBADGE'], 'n': n, 'party': [{'species': 'ABRA', 'level': n, 'moves': [1]}], **more}
        put = lambda save, base, **more: self.api('save?edition=red', {'save': save, 'base': base, **more}, t, 'PUT'); states = lambda who=t, ed='red': self.api('history?edition=' + ed, token=who)
        back = lambda id_, base, who=t, ed='red': self.api('history/restore?edition=' + ed, {'id': id_, 'base': base}, who)
        self.assertEqual(states()[1]['states'], []); a = put(game(1), None)[1]['updatedAt']; self.assertEqual(states()[1]['states'], [], 'the state as it is now is nothing to go back to'); b = put(game(2), a)[1]['updatedAt']; c = put(game(3), b, auto=True)[1]['updatedAt']; d = put(game(4), c, auto=True)[1]['updatedAt']
        got = states()[1]; self.assertEqual([(s['kind'], s['party']) for s in got['states']], [(k, [{'species': 'ABRA', 'level': n}]) for k, n in (('auto', 3), ('manual', 2), ('manual', 1))]); self.assertEqual(got['updatedAt'], d)
        first = got['states'][-1]; self.assertEqual((first['map'], first['badges'], first['name']), ('PalletTown', 1, 'ROT')); self.assertNotIn('n', first, 'not the whole save'); self.assertEqual(states(ed='blue')[1]['states'], []); self.assertEqual(states(other)[1]['states'], [])
        for args, code in (((first['id'], c), 409), ((first['id'], d, other), 409), ((first['id'], d, t, 'blue'), 409), ((first['id'], d, None), 401), (('1', d), 400), ((True, d), 400), ((first['id'], d, t, 'x'), 400)): self.assertEqual(back(*args)[0], code, args)
        self.assertEqual(states(None)[0], 401); self.assertEqual(states(ed='x')[0], 400); self.assertEqual(self.api('save?edition=red', token=t)[1]['updatedAt'], d, 'nothing has changed')
        self.assertEqual(put(game(7), 'old', aside=True)[0], 200); self.assertEqual(self.api('save?edition=red', token=t)[1]['updatedAt'], d, 'put aside: the save stays'); self.assertEqual(states()[1]['states'][0]['party'][0]['level'], 7)
        r = back(first['id'], d)[1]; now = self.api('save?edition=red', token=t)[1]; self.assertEqual((r['save'], r['updatedAt']), (now['save'], now['updatedAt'])); self.assertEqual(now['save']['save'], game(1))
        r = put(game(5), d); self.assertEqual((r[0], r[1]['error']), (409, 'newer save'), 'a game still running somewhere is told'); self.assertEqual([s['party'][0]['level'] for s in states()[1]['states'] if s['kind'] == 'replaced'], [4, 7], 'and what was replaced can come back')

    def test_eight_players_save_all_evening(self):
        """an hour with a save every 30 seconds and then some: nobody is turned away"""
        codes = []
        def play(i):
            t, at = self.signup(f'Dauer{i}')[1]['token'], None
            for n in range(150): c, r = self.api('save', {'save': {'name': 'A', 'n': n}, 'base': at, 'auto': n % 5 != 0}, t, 'PUT'); at = r.get('updatedAt'); codes.append(c)
        ts = [threading.Thread(target=play, args=(i,)) for i in range(8)]; [x.start() for x in ts]; [x.join() for x in ts]; self.assertEqual((set(codes), len(codes)), ({200}, 1200))

    def test_a_copy_before_the_first_history(self):
        path = Path(self.tmp.name) / 'hist' / 'old.db'; path.parent.mkdir(); run = lambda: subprocess.run([sys.executable, TOOLS / 'family.py', 'accounts'], env={**self.env, 'CLAUDERED_DB': str(path)}, capture_output=True, text=True).returncode
        self.assertEqual(run(), 0); kept = path.parent / 'backups' / 'before-history-old.db'; self.assertFalse(kept.exists(), 'nothing to keep yet'); db = sqlite3.connect(path); db.execute("INSERT INTO saves VALUES (1, 'red', '{}', 'v')"); db.execute('DROP TABLE history'); db.commit(); db.close()
        self.assertEqual(run(), 0); db = sqlite3.connect(kept); self.assertEqual(db.execute('SELECT * FROM saves').fetchall(), [(1, 'red', '{}', 'v')]); db.close(); at = kept.stat().st_mtime_ns; self.assertEqual(run(), 0); self.assertEqual(kept.stat().st_mtime_ns, at, 'once')

    def test_scoreboard(self):
        def play(name, save):
            t = self.signup(name)[1]['token']; self.assertEqual(self.api('save', {'save': save}, t, 'PUT')[0], 200); return t
        mon = lambda sp, lv, **more: {'species': sp, 'level': lv, 'moves': [], **more}
        play('Zoé', {'name': 'RED', 'badges': ['CASCADEBADGE', 'BOULDERBADGE', 'BOULDERBADGE', 'FAKE'], 'playTime': 3600 * 90, 'money': 4711, 'hallOfFame': [{}],
                     'dex': {'seen': {'PIKACHU': True, 'ABRA': True}, 'caught': {'PIKACHU': True, 'MISSINGNO': True, 'ABRA': False}},
                     'party': [mon('PIKACHU', 20), mon('MEWTWO', 100, extra=True), mon('SNORLAX', 99, egg=0)], 'boxes': [[], [mon('MR_MIME', 31), mon('MISSINGNO', 255)]]})
        t = play('Tom', {'name': 'TOM', 'badges': ['BOULDERBADGE'], 'party': [mon('ABRA', 50)]})
        play('Neu', {'name': 'NEU', 'party': []})
        for junk in ([], 'x', None): self.assertEqual(self.api('save', {'save': junk}, t, 'PUT')[0], 400)
        for i, junk in enumerate([{'party': 5, 'boxes': 'x', 'badges': {}, 'dex': [], 'playTime': 'viel', 'hallOfFame': 3}, {'party': [None, 7, {'species': [], 'level': 1}, mon('ABRA', 'x'), mon('ABRA', float('nan')), mon('ABRA', 10 ** 400)]}]): play(f'Kaputt{i}', junk)
        code, r = self.api('scoreboard'); self.assertEqual(code, 200, 'no login needed')
        rows = {p['name']: p for p in r['players']}; z = rows['Zoé']
        self.assertEqual([p['name'] for p in r['players']][:2], ['Zoé', 'Tom']); self.assertEqual((z['rank'], rows['Tom']['rank']), (1, 2))
        self.assertEqual((z['badges'], z['caught'], z['seen'], z['top'], z['minutes'], z['champion']), ([True, True] + [False] * 6, 1, 2, {'species': 'PANTIMOS', 'level': 31}, 90, True))
        self.assertIsNone(rows['Neu']['top']); self.assertEqual(rows['Neu']['rank'], rows['Kaputt0']['rank'], 'a tie shares the place')
        self.assertEqual(rows['Kaputt1']['top'], {'species': 'ABRA', 'level': 100}, 'levels are capped')
        self.assertEqual(set(z), {'name', 'edition', 'trainer', 'badges', 'champion', 'caught', 'seen', 'top', 'minutes', 'savedAt', 'rank'}, 'nothing else leaves the server')
        self.assertEqual(self.api('save', {'save': {'name': 'TOM', 'badges': ['BOULDERBADGE'] * 9, 'dex': {'caught': {'ABRA': 1}}}, 'force': True}, t, 'PUT')[0], 200)
        self.assertEqual(next(p for p in self.api('scoreboard')[1]['players'] if p['name'] == 'Tom')['caught'], 1, 'a new save shows at once')
        import scoreboard  # MEW hatches from an egg: unknown until then, the 151st after
        full = {sp: True for sp in scoreboard.SPECIES}; most = {sp: True for sp in full if sp != 'MEW'}
        for caught, mew, want in ((most, mon('MEW', 5, egg=10240), (150, None)), (full, mon('MEW', 5), (151, {'species': 'MEW', 'level': 5}))):
            self.assertEqual(self.api('save', {'save': {'name': 'TOM', 'party': [mew], 'dex': {'caught': caught}}, 'force': True}, t, 'PUT')[0], 200)
            now = next(p for p in self.api('scoreboard')[1]['players'] if p['name'] == 'Tom'); self.assertEqual((now['caught'], now['top']), want)
        with open_url(f'http://127.0.0.1:{self.port}/scoreboard') as page: self.assertIn('BESTENLISTE', page.read().decode()); self.assertIn('text/html', page.headers['Content-Type'])

    def test_the_public_server_has_no_scoreboard(self):
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
        env = {**self.env, 'CLAUDERED_DB': str(Path(self.tmp.name) / 'public.db')}; env.pop('CLAUDERED_FAMILY', None)
        p = subprocess.Popen([sys.executable, TOOLS / 'serve.py', str(port)], env={**env, 'PORT': str(port)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            p.stdout.readline()
            for path in ('api/scoreboard', 'scoreboard'):
                with self.assertRaises(urllib.error.HTTPError) as e: open_url(f'http://127.0.0.1:{port}/{path}', timeout=5)
                self.assertEqual(e.exception.code, 404)
        finally: p.terminate(); p.wait(10); p.stdout.close()

    def test_second_start_explains_itself(self):
        r = self.cli('start', '--port', str(self.port)); self.assertNotEqual(r.returncode, 0); self.assertIn('already running', r.stderr)


def crowd(test, forwarded, host='127.0.0.1'):
    """scoreboards that connect one after another and stay, each with its X-Forwarded-For → the first answer of each"""
    from livetest import WS
    out, all_ = [], []
    try:
        for ip in forwarded:
            w = WS(test.port, {'t': 'watch', 'v': 1}, host=host, headers=f'X-Forwarded-For: {ip}\r\n'); all_.append(w); w.s.settimeout(5); out.append(json.loads(w.frame()[1])[0]['t'])
    finally: [w.close() for w in all_]
    return out


class Container(Server):
    """behind a proxy and up for weeks"""
    more = {'CLAUDERED_PROXY': '1', 'CLAUDERED_BACKUP_CHECK': '0.2'}

    def test_every_device_counts_for_itself(self):
        self.signup('Proxy'); login = lambda ip: self.api('account/login', {'email': 'proxy', 'password': 'falsch123'}, headers={'X-Forwarded-For': ip})[0]
        self.assertEqual([login('192.168.1.10') for _ in range(11)], [401] * 10 + [429]); self.assertEqual(login('192.168.1.11'), 401)
        self.assertEqual(login('192.168.1.12, 192.168.1.10'), 429, 'the last entry is the one the proxy wrote'); self.assertEqual(login('192.168.1.10, fd00::12'), 401)

    def test_a_header_that_makes_no_sense(self):
        board = lambda ip=None: self.api('scoreboard', headers={'X-Forwarded-For': ip} if ip is not None else None)[0]
        self.assertEqual({board(('', 'quatsch', '1.2.3', '10.0.0.1:80', '10.0.0.1,', '999.1.1.1')[i % 6]) for i in range(120)}, {200}); self.assertEqual(board(), 429, 'they all counted for the direct connection'); self.assertEqual(board('10.0.0.1'), 200)

    def test_a_full_house(self):
        self.assertEqual(crowd(self, [f'192.168.2.{i}' for i in range(12)]), ['welcome'] * 12); self.assertEqual(crowd(self, ['192.168.3.1'] * 9), ['welcome'] * 8 + ['error'])

    def test_a_backup_every_day(self):
        folder = self.db.parent / 'backups'; folder.mkdir(exist_ok=True); log = lambda: Path(self.log.name).read_text()
        def until(what, secs=10):
            end = time.time() + secs
            while not what() and time.time() < end: time.sleep(0.05)
            self.assertTrue(what(), log())
        daily = lambda: sorted(p.name for p in folder.glob('test-*.db')); until(daily); today = folder / daily()[-1]
        self.signup('Backup'); others = ['before-history-test.db', 'update-2020-01-01.db']; [(folder / n).write_text('x') for n in others + [f'test-2020-01-{i:02}.db' for i in range(1, 21)]]
        today.unlink(); until(today.exists); until(lambda: len(daily()) == 14); self.assertEqual(daily(), [f'test-2020-01-{i:02}.db' for i in range(8, 21)] + [today.name]); self.assertTrue(all((folder / n).exists() for n in others))
        db = sqlite3.connect(today); self.assertEqual(db.execute("SELECT COUNT(*) FROM accounts WHERE email = 'backup'").fetchone()[0], 1, 'as it was a moment ago'); db.close(); self.assertEqual(today.stat().st_mode & 0o077, 0)
        away = folder.with_name('away'); self.assertNotIn('backup failed', log()); folder.rename(away); folder.write_text('in the way'); until(lambda: 'backup failed' in log())
        self.assertEqual(self.api('hits')[0], 200, 'the server goes on'); folder.unlink(); until(lambda: len(daily()) == 1)


if __name__ == '__main__':
    unittest.main()
