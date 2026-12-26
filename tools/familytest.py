#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks tools/family.py + tools/serve.py against a throwaway database:  uv run tools/familytest.py"""
import json, os, signal, socket, sqlite3, subprocess, sys, tempfile, time, unittest, urllib.error, urllib.request
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
open_url = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class Family(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.db = Path(cls.tmp.name) / 'data' / 'test.db'
        cls.env = {**os.environ, 'CLAUDERED_DB': str(cls.db)}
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
        # something goes wrong half way: a view that needs the old table makes the rename fail
        path = old('broken', 3); before = read(path); db = sqlite3.connect(path); db.execute('CREATE VIEW v AS SELECT nowhere FROM saves'); db.commit(); db.close()
        r = run(path); self.assertNotEqual(r.returncode, 0); self.assertIn('Nothing was changed', r.stderr); self.assertEqual(read(path), before, 'nothing is lost'); self.assertEqual(read(path, "SELECT name FROM sqlite_master WHERE name = 'saves_new'"), [])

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


if __name__ == '__main__':
    unittest.main()
