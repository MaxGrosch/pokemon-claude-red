#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks tools/family.py + tools/serve.py against a throwaway database:  uv run tools/familytest.py"""
import json, os, signal, socket, subprocess, sys, tempfile, time, unittest, urllib.error, urllib.request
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

    def test_second_start_explains_itself(self):
        r = self.cli('start', '--port', str(self.port)); self.assertNotEqual(r.returncode, 0); self.assertIn('already running', r.stderr)


if __name__ == '__main__':
    unittest.main()
