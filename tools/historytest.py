#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Checks that earlier states bring back what was lost and never a POKéMON that was traded away:  uv run tools/historytest.py"""
import collections, json, os, random, signal, sqlite3, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import history, saves, trade

SAVES = 'CREATE TABLE IF NOT EXISTS saves (account INTEGER NOT NULL, edition TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (account, edition));'
SIDES = [(1, 'red'), (1, 'blue'), (2, 'red'), (2, 'blue')]
mon = lambda n: {'species': 'ABRA', 'level': 10, 'dv': {'atk': 1, 'def': 2, 'spd': 3, 'spc': 4}, 'uid': n}
game = lambda name='A', id_=1, **more: {'name': name, 'trainerId': id_, 'map': trade.ZONE, 'edition': 'red', 'party': [mon(1)], **more}
wrap = lambda save: {'save': save, 'wtp': None}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.path = Path(self.tmp.name) / 't.db'; self.t = 1e9; self.open()
    def open(self): self.db = sqlite3.connect(self.path); self.db.executescript(SAVES); trade.prepare(self.db)
    def tearDown(self): saves.checkpoint = trade.checkpoint = lambda where: None; self.db.close(); self.tmp.cleanup()
    def at(self, acc=1, ed='red'): return saves.current(self.db, acc, ed)[1]
    def now(self, acc=1, ed='red'): return saves.current(self.db, acc, ed)[0]['save']
    def store(self, save, acc=1, ed='red', **more): return saves.store(self.db, acc, ed, wrap(save), **{'base': self.at(acc, ed), 'now': self.t, **more})
    def rows(self, acc=1, ed='red'): return history.rows(self.db, acc, ed)
    def kinds(self): return [k for k, in self.db.execute("SELECT kind FROM history WHERE account = 1 AND edition = 'red' ORDER BY id")]


class Copies(Base):
    def test_what_is_kept(self):
        for i in range(1000):  # eight hours: saved every 30 seconds, and with SAVE every now and then
            self.t += 30; self.assertEqual(self.store(game(steps=i), auto=i % 100 != 99)[0], 'ok')
        self.assertEqual(collections.Counter(self.kinds()), {'manual': 3, 'auto': 6})
        ages = sorted((self.t - r['at']) / 60 for r in self.rows() if r['kind'] == 'auto'); self.assertTrue(all(9.9 <= b - a <= 10.1 for a, b in zip(ages, ages[1:])), ages); self.assertLess(ages[0], 10)
        self.assertEqual([r['at'] for r in self.rows()], sorted((r['at'] for r in self.rows()), reverse=True))
        self.t -= 5000; self.store(game(steps=-1), auto=True); self.assertIn(self.t, [r['at'] for r in self.rows()], 'the clock was set back: goes on copying')

    def test_save_three_times_on_one_spot(self):
        for i in range(3): self.store(game(steps=i))
        for i in range(5): self.t += 9; self.store(game(steps=2, playTime=i, savedAt=i))
        self.assertEqual(self.kinds(), ['manual'] * 3); self.assertEqual([r['at'] for r in self.rows()], [self.t, 1e9, 1e9], 'the two older ones are still there'); self.assertEqual(self.now()['playTime'], 4)

    def test_a_new_game_and_back(self):
        self.store(game(steps=1)); self.store(game('B', 2), base=self.at(), auto=True); self.assertEqual(self.kinds(), ['manual', 'replaced', 'auto'])
        old = [r for r in self.rows() if r['name'] == 'A']; self.assertEqual(len(old), 1, 'listed once'); state, at, data = saves.restore(self.db, 1, 'red', old[0]['id'], self.at())
        self.assertEqual((state, data['save'], self.now(), self.at()), ('ok', game(steps=1), game(steps=1), at))
        b = [r for r in self.rows() if r['name'] == 'B']; self.assertEqual(len(b), 1); self.assertEqual(saves.restore(self.db, 1, 'red', b[0]['id'], at)[0], 'ok'); self.assertEqual(self.now()['name'], 'B', 'and back again')
        for i in range(9): self.t += 700; self.store(game('B', 2, steps=i))  # playing on doesn't push the other game out
        for r in [r for r in self.rows() if r['name'] == 'B'] * 3: saves.restore(self.db, 1, 'red', r['id'], self.at())
        self.assertIn('A', [r['name'] for r in self.rows()])
        self.store(game('C', 3)); self.assertEqual({r['name'] for r in self.rows()}, set('ABC')); self.store(game('D', 4)); self.assertEqual({r['name'] for r in self.rows()}, set('BCD'))

    def test_another_device(self):
        self.store(game(steps=1)); before = self.at(); self.store(game(steps=2), auto=True); rows = self.db.execute('SELECT * FROM history').fetchall()
        for base in (before, None, 'x'): self.assertEqual(self.store(game(steps=3), base=base, auto=True), ('newer save', wrap(game(steps=2)), self.at()))
        self.assertEqual(self.db.execute('SELECT * FROM history').fetchall(), rows, 'nothing happened, nothing is copied')
        self.assertEqual(self.store(game(steps=3), base=before, force=True)[0], 'ok'); self.assertEqual(self.kinds(), ['manual', 'auto', 'replaced', 'manual'])
        self.assertEqual(json.loads(self.db.execute("SELECT data FROM history WHERE kind = 'replaced'").fetchone()[0])['save']['steps'], 2, "the other device's state can be brought back")

    def test_put_aside(self):
        self.store(game(steps=1)); before = self.db.execute('SELECT * FROM saves').fetchall(); self.assertEqual(saves.aside(self.db, 1, 'red', wrap(game(steps=9)), now=self.t), ('ok',)); self.assertEqual(self.db.execute('SELECT * FROM saves').fetchall(), before)
        self.assertEqual(self.kinds(), ['manual', 'replaced']); trade.note(self.db, 1, 'red', game(swaps=1)); self.db.commit(); self.assertEqual(saves.aside(self.db, 1, 'red', wrap(game(steps=8))), ('traded',)); self.assertEqual(self.kinds(), ['manual', 'replaced'])

    def test_who_may_go_back(self):
        self.store(game(steps=1)); self.store(game(steps=2)); id_ = self.rows()[-1]['id']; self.store(game(), acc=2); rows = self.db.execute('SELECT * FROM saves').fetchall()
        for args, why in (((2, 'red', id_, self.at(2)), 'gone'), ((1, 'blue', id_, None), 'gone'), ((1, 'red', 999, self.at()), 'gone'), ((1, 'red', id_, 'old'), 'newer save'), ((1, 'red', id_, None), 'newer save')): self.assertEqual(saves.restore(self.db, *args), (why,))
        trade.note(self.db, 1, 'red', game(swaps=1)); self.db.commit(); self.assertEqual(saves.restore(self.db, 1, 'red', id_, self.at()), ('traded',), 'the second lock')
        self.assertEqual(self.db.execute('SELECT * FROM saves').fetchall(), rows); self.assertFalse(self.db.in_transaction)

    def test_odd_saves(self):
        for odd in ({}, {'name': None, 'party': 'x', 'badges': 5}, {'party': [None, 7, {}]}): self.assertEqual(self.store(odd)[0], 'ok'); self.rows()
        self.db.execute("UPDATE saves SET data = '[]'"); self.db.commit(); self.assertEqual(self.store(game(), force=True)[0], 'ok')

    def test_other_places_of_a_game_stay_as_they_are(self):
        self.store({**game(steps=1), 'party': []}); saves.store(self.db, 1, 'red', {'save': game(steps=2), 'wtp': {'best': 9}}, self.at()); r = self.rows()[-1]
        self.assertEqual((r['party'], r['badges'], r['map']), ([], 0, trade.ZONE)); self.assertEqual(saves.restore(self.db, 1, 'red', r['id'], self.at())[2]['wtp'], {'best': 9}, 'the quiz record is not part of the adventure')


class Chaos(Base):
    """2,000 random steps, and the power goes out again and again"""
    def step(self, rnd, uid):
        k = rnd.random(); acc, ed = SIDES[rnd.randrange(4)]; self.t += rnd.choice((30, 700))
        if k < .3:
            a, b = rnd.sample(SIDES, 2); side = lambda s: {'account': s[0], 'edition': s[1], 'at': self.at(*s), 'slot': rnd.randrange(4)}
            return 'trade' if trade.swap(self.db, f'op-{uid}', side(a), side(b)) == 'done' else 'refused'
        if k < .6:
            rows = self.rows(acc, ed)
            if rows: return 'back' if saves.restore(self.db, acc, ed, rnd.choice(rows)['id'], self.at(acc, ed), now=self.t)[0] == 'ok' else 'refused'
        if k < .68: return 'new' if self.store({**game('N', uid, party=[mon(uid * 10 + i) for i in range(4)]), 'edition': ed}, acc, ed)[0] == 'ok' else 'refused'
        if k < .83 and self.old: # a device that slept through all of it
            acc, ed, save = rnd.choice(self.old[-40:]); kept = rnd.random() < .4
            return ('aside' if kept else 'old copy') if (saves.aside(self.db, acc, ed, wrap(save), now=self.t) if kept else self.store(save, acc, ed, force=True))[0] == 'ok' else 'too old'
        save = self.now(acc, ed); save['steps'] = uid
        if rnd.random() < .2: save['party'][rnd.randrange(4)] = mon(uid * 10)  # caught one, let one go
        return 'save' if self.store(save, acc, ed, auto=rnd.random() < .7)[0] == 'ok' else 'refused'

    def look(self, what):
        seen = collections.Counter(m['uid'] for s in SIDES for m in self.now(*s)['party']); self.assertEqual([u for u, n in seen.items() if n > 1], [], f'twice, {what}'); self.assertEqual(sum(seen.values()), 16, what)
        for acc, ed, data in self.db.execute('SELECT account, edition, data FROM history'): self.assertFalse(trade.outdated(self.db, acc, ed, json.loads(data)['save']), f'a copy from before a trade is still there, {what}')
        # whatever anybody goes back to now, a POKéMON that is in somebody's party can't come back a second time
        for acc, ed, data in self.db.execute('SELECT account, edition, data FROM history'):
            mine = {m['uid'] for m in json.loads(data)['save']['party']}; others = {m['uid'] for s in SIDES if s != (acc, ed) for m in self.now(*s)['party']}; self.assertEqual(mine & others, set(), what)

    def test_everything_at_once(self):
        rnd = random.Random(int(os.environ.get('SEED', 3))); self.old, did, killed, uid = [], collections.Counter(), collections.Counter(), 100
        for i, (acc, ed) in enumerate(SIDES): self.store({**game('S', i, party=[mon(i * 10 + n + 1) for n in range(4)]), 'edition': ed}, acc, ed)
        for n in range(2000):
            uid += 1
            if rnd.random() < .1:  # kill -9 at a random point of the next change
                self.db.close(); seed, left = rnd.random(), rnd.randrange(8); r, w = os.pipe(); pid = os.fork()
                if not pid:
                    try:
                        self.open(); count = [left]
                        def stop(where):
                            count[0] -= 1
                            if count[0] < 0: os.write(w, where.encode()); os.kill(os.getpid(), signal.SIGKILL)
                        saves.checkpoint = trade.checkpoint = stop; self.step(random.Random(seed), uid)
                    finally: os._exit(0)
                os.close(w); os.waitpid(pid, 0); killed[os.read(r, 20).decode() or 'got through'] += 1; os.close(r); self.open()
            else: did[self.step(rnd, uid)] += 1
            s = rnd.choice(SIDES); self.old.append((*s, self.now(*s))); self.look(f'step {n}')
        for what, least in (('trade', 250), ('back', 250), ('new', 80), ('save', 150), ('old copy', 40), ('aside', 25), ('too old', 30)): self.assertGreater(did[what], least, did)
        for where in ('begun', 'saved', 'copied', 'noted', 'done'): self.assertGreater(killed[where], 5, killed)
        print(dict(did), 'killed at', dict(killed))


if __name__ == '__main__': unittest.main()
