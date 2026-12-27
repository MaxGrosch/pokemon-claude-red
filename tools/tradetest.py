#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks that no trade can copy or lose a POKéMON, whatever goes wrong:  uv run tools/tradetest.py"""
import collections, json, os, random, signal, sqlite3, subprocess, sys, tempfile, threading, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import trade

SAVES = 'CREATE TABLE saves (account INTEGER NOT NULL, edition TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (account, edition));'
mon = lambda n, **more: {'species': 'ABRA', 'level': 10, 'exp': 1000 + n, 'hp': n % 7, 'dv': {'atk': 1, 'def': 2, 'spd': 3, 'spc': 4}, 'uid': n, **more}
bare = lambda m: json.dumps({k: v for k, v in m.items() if k != 'arrived'}, sort_keys=True)


class Trades(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.path = Path(self.tmp.name) / 't.db'
        self.db = sqlite3.connect(self.path, check_same_thread=False); self.db.executescript(SAVES); trade.prepare(self.db)
        self.sides, n = [(1, 'red'), (1, 'blue'), (2, 'red'), (2, 'blue')], 0
        for acc, ed in self.sides:
            self.put(acc, ed, {'name': f'{ed}{acc}'.upper(), 'trainerId': acc * 10 + (ed == 'red'), 'map': trade.ZONE, 'edition': ed, 'party': [mon(n + i) for i in range(4)] + [mon(90 + n, egg=5)]}); n += 5
        trade.checkpoint = lambda where: None

    def tearDown(self): trade.checkpoint = lambda where: None; self.db.close(); self.tmp.cleanup()
    def put(self, acc, ed, save): self.db.execute('INSERT OR REPLACE INTO saves VALUES (?, ?, ?, ?)', (acc, ed, json.dumps({'save': save, 'wtp': {'n': 1}}), trade.stamp())); self.db.commit()
    def get(self, acc, ed): d, at = self.db.execute('SELECT data, updated_at FROM saves WHERE account = ? AND edition = ?', (acc, ed)).fetchone(); return json.loads(d)['save'], at
    def side(self, k, slot=0, **more): acc, ed = self.sides[k]; return {'account': acc, 'edition': ed, 'at': self.get(acc, ed)[1], 'slot': slot, **more}
    def everyone(self): return collections.Counter(bare(m) for s in self.sides for m in self.get(*s)[0]['party'])
    def rows(self): return self.db.execute('SELECT * FROM saves ORDER BY account, edition').fetchall(), self.db.execute('SELECT * FROM trades').fetchall()

    def test_a_trade(self):
        a, b = self.get(1, 'red')[0]['party'][1], self.get(1, 'blue')[0]['party'][2]
        one, two = self.side(0, 1), self.side(1, 2); self.assertEqual(trade.swap(self.db, 'op-1', one, two), 'done')
        (r, ra), (bl, _) = self.get(1, 'red'), self.get(1, 'blue')
        self.assertEqual(r['party'][1], {**b, 'arrived': {'op': 'op-1', 'from': 'BLUE1', 'edition': 'blue', 'gave': 'ABRA'}}); self.assertEqual(bare(bl['party'][2]), bare(a), 'EXP, HP and all')
        self.assertEqual((r['swaps'], bl['swaps']), (1, 1)); self.assertNotEqual(ra, one['at'])
        before = self.rows(); self.assertEqual(trade.swap(self.db, 'op-1', one, two), 'done'); self.assertEqual(self.rows(), before, 'asked again: the same answer, nothing changes')
        self.assertEqual(trade.swap(self.db, 'op-1', self.side(2), self.side(3)), 'stale', "somebody else's op"); self.assertEqual(self.rows(), before)

    def test_refusals(self):
        before = self.rows(); no = lambda why, a, b: (self.assertEqual(trade.swap(self.db, 'op-x', a, b), why), self.assertEqual(self.rows(), before), self.assertFalse(self.db.in_transaction))
        for at in ('old', None, 5): no('stale', {**self.side(0), 'at': at}, self.side(1)); no('stale', self.side(0), {**self.side(1), 'at': at})
        for slot in (-1, 5, None, '0', True, 1.0): no('bad_slot', self.side(0), self.side(1, slot))
        no('egg', self.side(0, 4), self.side(1)); no('egg', self.side(0), self.side(1, 4)); no('same', self.side(0), self.side(0, 1))
        no('stale', self.side(0), {**self.side(1), 'account': 9})
        good = {'s': 'ABRA', 'l': 10, 'd': [1, 2, 3, 4]}
        for bad in ({**good, 's': 'MEW'}, {**good, 'l': 11}, {**good, 'd': [1, 2, 3, 5]}, 7): no('changed', self.side(0, offer=bad), self.side(1))
        self.assertEqual(trade.swap(self.db, 'op-ok', self.side(0, offer=good), self.side(1, offer=good)), 'done')
        save, _ = self.get(1, 'blue'); self.put(1, 'blue', {**save, 'map': 'PalletTown'}); before = self.rows(); no('not_here', self.side(0), self.side(1))
        self.assertEqual(trade.twin(self.db, 1, 'blue'), (None, 'elsewhere')); self.assertEqual(trade.twin(self.db, 7, 'blue'), (None, 'none')); self.assertEqual(trade.twin(self.db, 1, 'red')[0]['name'], 'RED1')

    def test_nothing_is_ever_copied_or_lost(self):
        rnd, all_, done, old = random.Random(5), self.everyone(), 0, []
        for i in range(2000):
            a, b = rnd.sample(range(4), 2) if rnd.random() < .95 else (0, 0)
            x, y, op = self.side(a, rnd.randrange(6)), self.side(b, rnd.randrange(6)), f'op-{i if rnd.random() < .9 else rnd.randrange(i + 1)}'
            if rnd.random() < .1: x['at'] = 'old'
            if rnd.random() < .1: # the server breaks down somewhere on the way
                left = [rnd.randrange(5)]
                def fail(where):
                    left[0] -= 1
                    if left[0] < 0 and where != 'done': raise OSError('gone')
                trade.checkpoint = fail
            try: done += trade.swap(self.db, op, x, y) == 'done'
            except OSError: pass
            trade.checkpoint = lambda where: None
            # a device saves: what it had loaded now, or an old copy
            acc, ed = self.sides[rnd.randrange(4)]; now = self.get(acc, ed)[0]; old.append((acc, ed, now)); acc, ed, copy = rnd.choice(old[-30:]); now = self.get(acc, ed)[0]
            if not trade.outdated(self.db, acc, ed, copy): self.put(acc, ed, copy)
            else: self.assertNotEqual(bare(copy), bare(now))
        self.assertEqual(self.everyone(), all_); self.assertGreater(done, 500)
        self.assertGreater(sum(trade.outdated(self.db, a, e, s) for a, e, s in old), 1500, 'old copies were turned away')

    def test_the_power_goes_out(self):
        all_ = self.everyone(); before = self.rows()[0]
        for at in ('begun', 'saved', 'noted', 'done'):
            code = f'import sys, os, sqlite3, json; sys.path.insert(0, {str(Path(__file__).resolve().parent)!r}); import trade\ndef stop(w):\n  if w == {at!r}: os.kill(os.getpid(), 9)\ntrade.checkpoint = stop\ntrade.swap(sqlite3.connect({str(self.path)!r}), "op-kill", json.loads(sys.argv[1]), json.loads(sys.argv[2]))'
            self.assertEqual(subprocess.run([sys.executable, '-c', code, json.dumps(self.side(0)), json.dumps(self.side(1))]).returncode, -signal.SIGKILL)
            self.assertEqual(self.everyone(), all_, at); self.assertEqual(self.rows()[0] == before, at != 'done', at)

    def test_twenty_at_once(self):
        lock, sides, out, all_ = threading.Lock(), [(self.side(0), self.side(1 + i % 3)) for i in range(20)], [], self.everyone()
        def go(i):
            with lock: out.append(trade.swap(self.db, f'op-{i}', *sides[i]))
        ts = [threading.Thread(target=go, args=(i,)) for i in range(20)]; [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(collections.Counter(out), {'done': 1, 'stale': 19}); self.assertEqual(self.everyone(), all_)

    def test_new_games_in_between(self):
        """the same with NEW GAMEs that replace a save, and every copy ever saved trying to come back: no POKéMON is ever there twice"""
        rnd, copies, uid, traded, refused, back = random.Random(8), [(a, e, self.get(a, e)[0]) for a, e in self.sides], 1000, 0, 0, 0
        for i in range(2000):
            a, b = rnd.sample(range(4), 2); traded += trade.swap(self.db, f'op-{i}', self.side(a, rnd.randrange(4)), self.side(b, rnd.randrange(4))) == 'done'
            copies += [(*self.sides[k], self.get(*self.sides[k])[0]) for k in (a, b)]
            if rnd.random() < .1:
                acc, ed = self.sides[rnd.randrange(4)]; uid += 10
                fresh = {'name': 'NEU', 'trainerId': uid, 'map': trade.ZONE, 'edition': ed, 'party': [mon(uid + n) for n in range(4)]}; self.put(acc, ed, fresh); copies.append((acc, ed, fresh))
            acc, ed, copy = rnd.choice(copies if rnd.random() < .5 else copies[-12:])
            if trade.outdated(self.db, acc, ed, copy): refused += 1
            else: back += trade.game(copy) != trade.game(self.get(acc, ed)[0]); self.put(acc, ed, copy)
            twice = [m for m, n in self.everyone().items() if n > 1]; self.assertEqual(twice, [], f'step {i}')
        for what, n in (('traded', traded), ('refused', refused), ('replaced games that came back', back)): self.assertGreater(n, 50, what)

    def test_old_copies(self):
        old = lambda ed='red', acc=1, **s: trade.outdated(self.db, acc, ed, s); trade.note(self.db, 1, 'red', {'name': 'A', 'trainerId': 5, 'swaps': 2})
        for less in ({}, {'swaps': 1}, {'swaps': 'x'}, {'swaps': -3}, {'swaps': True}): self.assertTrue(old(name='A', trainerId=5, **less), less)
        for n in (2, 3): self.assertFalse(old(name='A', trainerId=5, swaps=n))
        for other in ({'name': 'A', 'trainerId': 6}, {'name': 'B', 'trainerId': 5}, {}, {'ed': 'blue', 'name': 'A', 'trainerId': 5}, {'acc': 2, 'name': 'A', 'trainerId': 5}): self.assertFalse(old(**other), other)
        trade.note(self.db, 1, 'red', {'name': 'A', 'trainerId': 5, 'swaps': 1}); self.assertTrue(old(name='A', trainerId=5, swaps=1), 'the number never goes down')

    def test_a_database_from_before(self):
        self.db.execute('DROP TABLE played'); save = {**self.get(1, 'red')[0], 'swaps': 3}; self.put(1, 'red', save)
        self.db.execute("INSERT INTO saves VALUES (8, 'red', 'broken', 'v'), (9, 'red', '[]', 'v')"); self.db.commit(); before = self.rows()
        for _ in range(2): trade.prepare(self.db); self.assertEqual(self.db.execute('SELECT account, edition, swaps FROM played').fetchall(), [(1, 'red', 3)])
        self.assertTrue(trade.outdated(self.db, 1, 'red', {**save, 'swaps': 2})); self.assertEqual(self.rows(), before, 'the saves stay as they are')


if __name__ == '__main__': unittest.main()
