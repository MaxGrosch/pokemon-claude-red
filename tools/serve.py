#!/usr/bin/env python3
# Serves the built game (dist/) plus the small site API, all stored in one SQLite file (data/claudered.db):
#   POST /api/subscribe           email signup from the Levy St. bar (src/game/topbar.js), forwarded to the newsletter
#   POST /api/hit, GET /api/hits  the late-90s hit counter
#   POST /api/account/signup|login|logout, GET|PUT /api/save   accounts + cloud saves (src/game/cloudsave.js)
#   GET /api/twin, POST /api/trade/self|live|cancel, /api/opened  trades between two saves (tools/trade.py)
#   GET /api/history, POST /api/history/restore  earlier states of a save; family mode only (tools/history.py)
#   /api/live/ws                  who is playing where, and what they achieved; family mode only (tools/live.py)
#   /api/lounge/*                 the live SOCIAL ZONE: presence, chat, offers, link battles (tools/lounge.py, in memory)
#   POST /api/events              anonymous gameplay analytics (src/game/analytics.js)
#
#   python3 tools/serve.py [port] [web dir]      serve (default 8784, dist/)
#   python3 tools/serve.py export                print the email list (bar signups + opted-in accounts) as CSV
#   python3 tools/serve.py sync-newsletter       re-send any signup the newsletter didn't accept yet
#   python3 tools/serve.py stats [days]          gameplay report: visitors, the progress funnel, milestones, leaderboard
#   python3 tools/serve.py accounts              list the accounts and when each last saved
#   python3 tools/serve.py set-password <login>  give an account a new password (asked for, not echoed) and log it out everywhere
#
# CLAUDERED_HOST is the address to listen on (default 127.0.0.1: this computer only). CLAUDERED_FAMILY=1 is for playing
# on a home network, set by tools/family.py: accounts have a name instead of an email, nothing is forwarded to the
# newsletter or logged as analytics, and only private addresses may connect. CLAUDERED_PROXY=1 is for running behind a
# reverse proxy (Caddy): the visitor's address is the last one in X-Forwarded-For. Only set it when nobody can get past the proxy.
#
# Newsletter: every signup is kept here first, then forwarded to the Levy Street list on Notifuse in the background
# (NEWSLETTER_URL / NEWSLETTER_WORKSPACE / NEWSLETTER_LIST override the defaults below; its status is in `synced`).
#
# Passwords are never stored: only a salted scrypt hash (n=2^17, r=8, p=1, the OWASP minimum). Sessions are random
# 256-bit tokens held by the browser; the server keeps only their SHA-256. The database sits outside the web root,
# is git-ignored, and nothing here reads emails back over HTTP.
import base64, collections, csv, getpass, hashlib, hmac, http.server, ipaddress, json, os, re, secrets, sqlite3, statistics, sys, threading, time, unicodedata, urllib.error, urllib.request
import history, saves, trade

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.environ.get('CLAUDERED_DB', os.path.join(ROOT, 'data', 'claudered.db'))
EMAIL = re.compile(r'^[^@\s"<>]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
NAME = re.compile(r"^[^\W_][\w .'-]{0,18}[^\W_]$")  # family mode: 2-20 letters (any language), digits, spaces, _ . ' -
SESSION_DAYS, MAX_SAVE = 365, 512 * 1024
HOST, FAMILY, PROXY = os.environ.get('CLAUDERED_HOST', '127.0.0.1'), os.environ.get('CLAUDERED_FAMILY') == '1', os.environ.get('CLAUDERED_PROXY') == '1'
NEWSLETTER_URL = os.environ.get('NEWSLETTER_URL', 'https://notifuse.mogged.email/subscribe')
NEWSLETTER_WORKSPACE = os.environ.get('NEWSLETTER_WORKSPACE', 'levystreet')
NEWSLETTER_LIST = os.environ.get('NEWSLETTER_LIST', 'levystreetainewsletter')
now_iso = lambda: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())

def login_id(raw):
    """what the accounts table calls this login (its email column), or None: an email, or in family mode a name.
    Names ignore case and spacing, so 'Anna', 'anna' and ' ANNA ' are one account"""
    if FAMILY:
        name = ' '.join(unicodedata.normalize('NFKC', str(raw or '')).split())
        return unicodedata.normalize('NFKC', name.casefold()) if NAME.match(name) else None
    email = str(raw or '').strip().lower()
    return email if len(email) <= 254 and EMAIL.match(email) else None

OTHER = {'red': 'blue', 'blue': 'red'}
EDITIONS = ('red', 'blue')  # src/core/edition.js; no edition given means RED: older saves, and browsers that still run an older page
SAVES_TABLE = '''CREATE TABLE IF NOT EXISTS {} (account INTEGER NOT NULL, edition TEXT NOT NULL CHECK (edition IN ('red', 'blue')), data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (account, edition));'''

def split_saves_by_edition(db):
    """databases from before there were editions hold one save per account: it becomes the RED one. SQLite can't change a primary key,
    so the table is rebuilt, in one transaction and after a backup of its own (the daily one may be hours old)"""
    old = lambda: 'edition' not in [r[1] for r in db.execute('PRAGMA table_info(saves)')]
    if not old(): return
    folder = os.path.join(os.path.dirname(DB), 'backups'); os.makedirs(folder, exist_ok=True)
    copy = sqlite3.connect(os.path.join(folder, 'before-editions-' + os.path.basename(DB)))
    try: db.backup(copy)
    finally: copy.close()
    db.execute('BEGIN IMMEDIATE')
    try:
        if old():  # nobody else was faster
            count = lambda table: db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]
            db.execute(SAVES_TABLE.format('saves_new'))
            db.execute("INSERT INTO saves_new (account, edition, data, updated_at) SELECT account, 'red', data, updated_at FROM saves")
            if count('saves_new') != count('saves'): raise sqlite3.DatabaseError('not every save was copied')
            db.execute('DROP TABLE saves'); db.execute('ALTER TABLE saves_new RENAME TO saves')
        db.commit()
    except sqlite3.Error as e:
        db.rollback(); sys.exit(f'The saves in {DB} could not be sorted by edition ({e}). Nothing was changed; a copy is in {folder}.')

def backup_before(db, table, what):
    """one copy of the database as it was before something new: `table` arrives with it"""
    tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
    if table in tables or 'saves' not in tables or not db.execute('SELECT 1 FROM saves LIMIT 1').fetchone(): return
    folder = os.path.join(os.path.dirname(DB), 'backups'); os.makedirs(folder, exist_ok=True)
    copy = sqlite3.connect(os.path.join(folder, f'before-{what}-' + os.path.basename(DB)))
    try: db.backup(copy)
    finally: copy.close()

def connect():
    """opens the database and brings it up to date. Every change is one transaction and can be repeated; a failure ends the process (rules: CLAUDE.md)"""
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    old = os.path.join(os.path.dirname(DB), 'subscribers.db')  # the first version's file name
    if not os.path.exists(DB) and os.path.exists(old): os.rename(old, DB)
    db = sqlite3.connect(DB, check_same_thread=False, timeout=30)  # the daily backup holds up writers for as long as the disk takes
    try: basic_tables(db); db.commit()
    except BaseException: db.rollback(); raise
    split_saves_by_edition(db); backup_before(db, 'trades', 'trades'); backup_before(db, 'history', 'history'); trade.prepare(db); return db

def basic_tables(db):
    db.executescript('''BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS subscribers (
        email TEXT PRIMARY KEY,   -- lower-cased
        created_at TEXT NOT NULL, -- UTC, ISO 8601
        source TEXT,              -- ?ref= / ?utm_source= on the link, else the referring host, else "direct"
        referrer TEXT,
        consent TEXT);            -- which wording they agreed to: topbar-v1 (the bar), account-v1 (the sign-up box)
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, created_at TEXT NOT NULL, source TEXT);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account INTEGER NOT NULL, created_at REAL NOT NULL);
      ''' + SAVES_TABLE.format('saves') + '''
      CREATE TABLE IF NOT EXISTS settings (account INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);  -- keys and touch pad (src/game/controls.js)
      CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS events (   -- gameplay analytics: no emails, no IP addresses
        id INTEGER PRIMARY KEY,
        at TEXT NOT NULL,         -- UTC, when the server got it
        bid TEXT, sid TEXT,       -- random browser id, random page-load id
        pid TEXT,                 -- random id of the save (it travels with cloud saves and transfers)
        kind TEXT NOT NULL,       -- open, new_game, continue, moment, area, blackout, save, ping, share, ... (KINDS)
        map TEXT, badges INTEGER, dex INTEGER, playtime INTEGER,  -- where the player was: map, badges, Pokémon caught, seconds played
        data TEXT,                -- the event's details, JSON
        country TEXT);            -- from Cloudflare's CF-IPCountry
      CREATE INDEX IF NOT EXISTS events_pid ON events (pid);
      CREATE INDEX IF NOT EXISTS events_kind ON events (kind, at);''')
    if 'synced' not in [r[1] for r in db.execute('PRAGMA table_info(subscribers)')]:
        db.execute('ALTER TABLE subscribers ADD COLUMN synced TEXT')  # newsletter status: NULL = not sent yet, 'ok', or the error
    if 'name' not in [r[1] for r in db.execute('PRAGMA table_info(accounts)')]:
        db.execute('ALTER TABLE accounts ADD COLUMN name TEXT')  # family mode: the name as typed, for the scoreboard (email holds its lower-case form)

BUTTONS, KEY_CODE = ('up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'), re.compile(r'^[A-Za-z0-9]{1,24}$')
def clean_settings(d):
    """what the controls screen may store, rebuilt from scratch so nothing else gets in; None when it isn't settings at all"""
    if not isinstance(d, dict) or not isinstance(d.get('keys'), dict) or not isinstance(d.get('touch'), dict): return None
    keys = {b: [c for c in v if isinstance(c, str) and KEY_CODE.match(c)][:3] if isinstance(v := d['keys'].get(b), list) else [] for b in BUTTONS}
    t = d['touch']
    return {'v': 1, 'keys': keys, 'touch': {'size': t.get('size') if t.get('size') in ('S', 'M', 'L') else 'M', 'left': t.get('left') is True, 'buzz': t.get('buzz') is not False}}

def send_to_newsletter(email):
    """POST one contact to the newsletter list; returns 'ok' or a short error"""
    body = json.dumps({'workspace_id': NEWSLETTER_WORKSPACE, 'list_ids': [NEWSLETTER_LIST], 'contact': {'email': email}}).encode()
    req = urllib.request.Request(NEWSLETTER_URL, data=body, headers={'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=10) as r: return 'ok' if 200 <= r.status < 300 else f'http {r.status}'
    except urllib.error.HTTPError as e: return f'http {e.code}: ' + e.read(200).decode('utf-8', 'replace')
    except Exception as e: return 'error: ' + str(e)[:200]

# ---------------------------------------------------------------- gameplay analytics
KINDS = {'open', 'new_game', 'continue', 'save', 'ping', 'bye', 'moment', 'share', 'area', 'blackout', 'glitch', 'quiz', 'account', 'lounge', 'link_battle', 'tower', 'error'}
EV_ID = re.compile(r'^[A-Za-z0-9]{6,24}$')
def event_rows(d, country):
    """validate a batch from src/game/analytics.js -> rows for the events table"""
    bid, sid = str(d.get('bid', '')), str(d.get('sid', ''))
    if not EV_ID.match(bid) or not EV_ID.match(sid): return []
    def n(v, hi):
        try: return max(0, min(hi, int(v)))
        except Exception: return None
    rows, at = [], now_iso()
    for e in (d.get('ev') if isinstance(d.get('ev'), list) else [])[:40]:
        if not isinstance(e, dict) or e.get('k') not in KINDS: continue
        pid, data = str(e.get('pid') or ''), e.get('d')
        data = json.dumps(data, separators=(',', ':')) if isinstance(data, dict) else None
        if data and len(data) > 3000: data = json.dumps({'truncated': True})
        rows.append((at, bid, sid, pid if EV_ID.match(pid) else None, e['k'], re.sub(r'[^A-Za-z0-9_]', '', str(e.get('map') or ''))[:40] or None,
                     n(e.get('b'), 8), n(e.get('x'), 255), n(e.get('pt'), 10 ** 7), data, re.sub(r'[^A-Z]', '', str(country or ''))[:2] or None))
    return rows

# the adventure in order: a player's stage is the furthest step they're known to have reached
STAGES = [('In the game', lambda p: True), ('Got a starter', lambda p: p['starter'] or p['dex'] > 0 or p['badges'] > 0),
    ('Viridian City', 'ViridianCity'), ('Viridian Forest', 'ViridianForest'), ('Pewter City', 'PewterCity'), ('BOULDER BADGE', 1), ('Mt. Moon', 'MtMoon1F'),
    ('Cerulean City', 'CeruleanCity'), ('CASCADE BADGE', 2), ('Vermilion City', 'VermilionCity'), ('S.S. Anne', 'SSAnne1F'), ('THUNDER BADGE', 3),
    ('Lavender Town', 'LavenderTown'), ('Celadon City', 'CeladonCity'), ('4 badges', 4), ('Pokémon Tower', 'PokemonTower1F'), ('Saffron City / Silph Co.', 'SilphCo1F'),
    ('Fuchsia City', 'FuchsiaCity'), ('5 badges', 5), ('6 badges', 6), ('Cinnabar Island', 'CinnabarIsland'), ('7 badges', 7), ('8 badges', 8),
    ('Victory Road', 'VictoryRoad1F'), ('Indigo Plateau', 'IndigoPlateauLobby'), ('CHAMPION', lambda p: 'champion' in p['moments'] or p['hof'] > 0)]
def stage_of(p):
    best = 0
    for i, (_, test) in enumerate(STAGES):
        ok = test(p) if callable(test) else p['badges'] >= test if isinstance(test, int) else test in p['areas']
        if ok: best = i
    return best

def stats(db, days):
    since = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - days * 86400))
    ev = [(at, bid, sid, pid, kind, mp, b, x, pt, json.loads(data) if data else {}, c) for at, bid, sid, pid, kind, mp, b, x, pt, data, c in
          db.execute('SELECT at, bid, sid, pid, kind, map, badges, dex, playtime, data, country FROM events WHERE at >= ? ORDER BY id', (since,))]
    if not ev: return print('No events yet.')
    C = collections.Counter
    top = lambda c, n=10: ', '.join(f'{k} {v}' for k, v in c.most_common(n)) or '-'
    of = lambda kind: [e for e in ev if e[4] == kind]
    head = lambda t: print('\n' + t + '\n' + '-' * len(t))
    opens = of('open')
    print(f'{len(ev)} events, {ev[0][0][:16]} to {ev[-1][0][:16]} UTC')
    print(f'{len({e[1] for e in ev})} browsers, {len({e[2] for e in ev})} visits, {len({e[3] for e in ev if e[3]})} saves (players)')
    head('Visits')
    print('From:     ', top(C(e[9].get('ref') or 'direct' for e in opens)))
    print('Countries:', top(C(e[10] or '?' for e in opens)))
    print('Devices:  ', f"{sum(1 for e in opens if e[9].get('touch'))} touch, {sum(1 for e in opens if not e[9].get('touch'))} keyboard/mouse;",
          f"{sum(1 for e in opens if e[9].get('returning'))} returning visits; landed on:", top(C(e[9].get('land') for e in opens if e[9].get('land'))))
    print('Games:    ', len(of('new_game')), 'new games,', len(of('continue')), 'continues,', len(of('save')), 'saves,', len(of('account')), 'accounts made/logged in')

    players = {}
    for at, bid, sid, pid, kind, mp, b, x, pt, d, c in ev:
        if not pid: continue
        p = players.setdefault(pid, {'name': None, 'badges': 0, 'dex': 0, 'pt': 0, 'map': None, 'last': None, 'first': at, 'hof': 0, 'moments': set(), 'areas': set(), 'starter': None, 'lead': 0})
        p['badges'], p['dex'], p['pt'] = max(p['badges'], b or 0), max(p['dex'], x or 0), max(p['pt'], pt or 0)
        p['map'], p['last'] = mp or p['map'], at
        if d.get('name'): p['name'] = d['name']
        if d.get('lead'): p['lead'] = max(p['lead'], d['lead'])
        if kind == 'area' and mp: p['areas'].add(mp)
        if kind == 'moment':
            p['moments'].add(d.get('kind')); p['moments'].add(d.get('id'))
            if d.get('kind') == 'starter': p['starter'] = d.get('sp')
            if d.get('kind') == 'hof': p['hof'] += 1
    for p in players.values(): p['stage'] = stage_of(p)
    head('How far players get (reached at least)')
    n = len(players) or 1
    furthest = max((p['stage'] for p in players.values()), default=0)
    for i, (label, _) in enumerate(STAGES[:furthest + 2]):
        k = sum(1 for p in players.values() if p['stage'] >= i)
        print(f'  {label:26} {k:5}  {100 * k / n:5.1f}%  ' + '#' * round(40 * k / n))
    head('Where players were last seen (not yet champion)')
    print(' ', top(C(p['map'] for p in players.values() if p['stage'] < len(STAGES) - 1 and p['map']), 15))

    moments = of('moment')
    head('Milestones')
    print('Moments:  ', top(C(e[9].get('kind') for e in moments), 20))
    print('Starters: ', top(C(p['starter'] for p in players.values() if p['starter'])))
    mins = collections.defaultdict(list)
    for e in moments:
        if e[9].get('kind') == 'leader' and e[8] is not None: mins[e[9].get('badge')].append(e[8])
    for badge, v in sorted(mins.items(), key=lambda kv: statistics.median(kv[1])):
        print(f'  {badge:14} {len(v):4} players, median {statistics.median(v) / 3600:.1f} h of play')
    print('Caught:   ', top(C(e[9].get('sp') for e in moments if e[9].get('kind') == 'caught'), 15))
    print('Evolved:  ', top(C(e[9].get('sp') for e in moments if e[9].get('kind') == 'evolved'), 10))
    hof = [e for e in moments if e[9].get('kind') == 'hof']
    if hof: print('Hall of Fame teams:', top(C(sp for e in hof for sp in e[9].get('team', [])), 12))
    head('Blackouts (where players lose)')
    bl = of('blackout')
    print(f'  {len(bl)} blackouts. By place and foe:', top(C(f"{e[9].get('at')} vs {e[9].get('foe')}" for e in bl), 12))
    head('Sharing')
    sh = of('share')
    print(f'  {len(sh)} shares of {len(moments)} moments.', 'By moment:', top(C(e[9].get('kind') for e in sh)), '| How:', top(C(e[9].get('how') for e in sh)), '| Result:', top(C(e[9].get('result') for e in sh), 5))
    head('Who\'s That Pokémon?, the SOCIAL ZONE, glitches')
    q = of('quiz'); daily = [e[9].get('score', 0) for e in q if e[9].get('mode') == 'daily']
    print(f'  Quiz: {len(q)} games; daily average {statistics.mean(daily):.1f}/10' if daily else f'  Quiz: {len(q)} games', '| best endless', max([e[9].get('score', 0) for e in q if e[9].get('mode') == 'endless'] or [0]))
    print('  Lounge:', top(C(e[9].get('a') for e in of('lounge'))), '| link battles', len(of('link_battle')), '| tower runs', len(of('tower')),
          '(best streak', max([e[9].get('best', 0) for e in of('tower')] or [0]), end=')\n')
    print('  Glitches:', top(C(e[9].get('what') for e in of('glitch'))))
    errs = of('error')
    if errs: head(f'Errors ({len(errs)})'); [print('  ', v, 'x', k[:150].replace('\n', ' ')) for k, v in C(e[9].get('m', '') for e in errs).most_common(8)]
    head('Leaderboard')
    board = sorted(players.values(), key=lambda p: (p['stage'], p['badges'], p['dex'], p['pt']), reverse=True)[:15]
    for i, p in enumerate(board, 1):
        print(f"  {i:2}. {str(p['name'] or '?'):10} {STAGES[p['stage']][0]:24} badges {p['badges']}  caught {p['dex']:3}  best Lv {p['lead']:3}  {p['pt'] / 60:6.0f} min  last at {p['map']} {p['last'][:16]}")

if len(sys.argv) > 1 and sys.argv[1] == 'stats':
    stats(connect(), float(sys.argv[2]) if len(sys.argv) > 2 else 36500); sys.exit()
if len(sys.argv) > 1 and sys.argv[1] == 'export':
    w = csv.writer(sys.stdout); w.writerow(['email', 'created_at', 'source', 'referrer', 'consent', 'synced'])
    w.writerows(connect().execute('SELECT email, created_at, source, referrer, consent, synced FROM subscribers ORDER BY created_at'))
    sys.exit()
if len(sys.argv) > 1 and sys.argv[1] == 'sync-newsletter':
    db = connect(); rows = db.execute("SELECT email FROM subscribers WHERE synced IS NULL OR synced != 'ok'").fetchall()
    for (email,) in rows:
        status = send_to_newsletter(email); db.execute('UPDATE subscribers SET synced = ? WHERE email = ?', (status, email)); db.commit()
        print(status.ljust(8)[:60], email)
    print(len(rows), 'sent'); sys.exit()

# ---------------------------------------------------------------- passwords + sessions
N, R, P = 2 ** 17, 8, 1
hashing = threading.BoundedSemaphore(2)  # each hash takes ~128 MB, so at most two at once
def kdf(pw, salt, n=N, r=R, p=P):
    with hashing: return hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=256 * 1024 * 1024)
def hash_pw(pw):
    salt = secrets.token_bytes(16)
    return f'scrypt${N}${R}${P}$' + base64.b64encode(salt).decode() + '$' + base64.b64encode(kdf(pw, salt)).decode()
def check_pw(pw, stored):
    _, n, r, p, salt, key = stored.split('$')
    return hmac.compare_digest(kdf(pw, base64.b64decode(salt), int(n), int(r), int(p)), base64.b64decode(key))
DUMMY = hash_pw(secrets.token_hex(8))  # checked when the email is unknown, so a wrong email takes as long as a wrong password
tok_hash = lambda t: hashlib.sha256(t.encode()).hexdigest()

if len(sys.argv) > 1 and sys.argv[1] == 'accounts':
    db, when = connect(), lambda at: at[:16].replace('T', ' ') + ' UTC' if at else 'never'.ljust(20)
    for acc, who, made in db.execute('SELECT id, email, created_at FROM accounts ORDER BY email').fetchall():
        saves = dict(db.execute('SELECT edition, updated_at FROM saves WHERE account = ?', (acc,)))
        print(f'{who:24} created {made[:10]}   last save ' + '   '.join(f'{ed}: {when(saves.get(ed))}' for ed in EDITIONS))
    sys.exit()
if len(sys.argv) > 1 and sys.argv[1] == 'set-password':
    db, who = connect(), login_id(' '.join(sys.argv[2:]))
    row = who and db.execute('SELECT id FROM accounts WHERE email = ?', (who,)).fetchone()
    if not row: sys.exit('No such account. "accounts" lists them.')
    pw = getpass.getpass(f'New password for {who}: ') if sys.stdin.isatty() else sys.stdin.readline().rstrip('\n')
    if not 8 <= len(pw) <= 200: sys.exit('Use 8 to 200 characters.')
    db.execute('UPDATE accounts SET pw = ? WHERE id = ?', (hash_pw(pw), row[0])); db.execute('DELETE FROM sessions WHERE account = ?', row); db.commit()
    print('Done. Log in with the new password on every device.'); sys.exit()

import live, lounge  # after the CLI commands above: they start threads of their own
import scoreboard
from urllib.parse import parse_qs

WEB = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(ROOT, 'dist')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8784
db, lock, limits, recent = connect(), threading.Lock(), threading.Lock(), {}
board = scoreboard.Scoreboard()
family = None  # the live channel. live.py takes its own lock and this one in turns, so never talk to `family` while holding `lock`
if FAMILY:
    db.executescript(live.TABLE)
    with open(os.path.join(ROOT, 'tools', 'kanto.json'), encoding='utf-8') as f: kanto = json.load(f)
    news = live.News(db, lock); family = live.Live(live.Rules(kanto['maps'], kanto['species']), news.store, news.after, news.name)

def forward(email):
    def run():
        status = send_to_newsletter(email)
        with lock: db.execute('UPDATE subscribers SET synced = ? WHERE email = ?', (status, email)); db.commit()
        if status != 'ok': print('newsletter:', status, flush=True)
    threading.Thread(target=run, daemon=True).start()

def allow(key, n, window):
    """sliding-window rate limit: True if this key has used fewer than n tries in the last `window` seconds"""
    t = time.time()
    with limits:
        hits = [x for x in recent.get(key, []) if t - x < window]
        recent[key] = hits + [t]
        return len(hits) < n

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json'}  # older Pythons don't know it
    def __init__(self, *a, **k): super().__init__(*a, directory=WEB, **k)

    def end_headers(self):
        # the page itself always revalidates: its script links carry ?v=<content hash> (tools/build_dist.js), so a
        # fresh page is all it takes for every visitor to pick up a deploy
        p = self.path.split('?')[0]
        if self.command in ('GET', 'HEAD') and p.endswith(('/', '.html', '.webmanifest')): self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def body(self, limit=4096):
        n = int(self.headers.get('Content-Length') or 0)
        if not 0 < n <= limit: raise ValueError(n)
        d = json.loads(self.rfile.read(n))
        if not isinstance(d, dict): raise ValueError('not an object')
        return d
    def ip(self):
        if PROXY:  # the last entry is the proxy's own; the ones before it are whatever the visitor sent
            try: return str(ipaddress.ip_address(','.join(self.headers.get_all('X-Forwarded-For', [])).split(',')[-1].strip()))
            except ValueError: return self.client_address[0]
        return (not FAMILY and self.headers.get('CF-Connecting-IP')) or self.client_address[0]  # the tunnel passes the visitor's address
    def token(self):
        m = re.match(r'Bearer ([A-Za-z0-9_-]{20,100})$', self.headers.get('Authorization') or '')
        return m and m.group(1)
    def account(self):
        t = self.token()
        if not t: return None
        with lock: row = db.execute('SELECT account, created_at FROM sessions WHERE token = ?', (tok_hash(t),)).fetchone()
        return row[0] if row and time.time() - row[1] < SESSION_DAYS * 86400 else None
    def edition(self):
        """?edition= of a save request; None when there's no such edition"""
        ed = parse_qs(self.path.partition('?')[2], keep_blank_values=True).get('edition', ['red'])[-1]
        return ed if ed in EDITIONS else None
    def new_session(self, account):
        t = secrets.token_urlsafe(32)
        with lock: db.execute('INSERT INTO sessions VALUES (?, ?, ?)', (tok_hash(t), account, time.time())); db.commit()
        return t

    def upgrade(self):
        self.close_connection = True
        self.wfile.write(('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
                          + lounge.ws_accept(self.headers['Sec-WebSocket-Key']) + '\r\n\r\n').encode())
    def do_GET(self):
        path = self.path.split('?')[0].rstrip('/')
        if path == '/api/lounge/ws':
            if 'websocket' not in (self.headers.get('Upgrade') or '').lower() or not self.headers.get('Sec-WebSocket-Key'): return self.reply(400, {'ok': False})
            if not allow(('lounge', self.ip()), 30, 60): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            self.upgrade()
            try: lounge.serve_ws(self, self.ip())
            except Exception: pass
            return
        if path == '/api/live/ws' and family:
            if 'websocket' not in (self.headers.get('Upgrade') or '').lower() or not self.headers.get('Sec-WebSocket-Key'): return self.reply(400, {'ok': False})
            if not live.same_site(self.headers): return self.reply(403, {'ok': False, 'error': 'wrong origin'})
            if not allow(('live', self.ip()), 60, 60): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            self.upgrade()
            try: family.serve(self, self.ip())
            except OSError: pass  # gone before it said hello
            return
        if path == '/api/lounge/poll':
            q = parse_qs(self.path.partition('?')[2])
            try: since = int((q.get('since') or ['0'])[0])
            except ValueError: since = 0
            out = lounge.poll((q.get('k') or [''])[0], since)
            if out is None: return self.reply(410, {'ok': False, 'error': 'gone'})
            body = out.encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        if path == '/api/hits':
            with lock: row = db.execute("SELECT value FROM counters WHERE name = 'hits'").fetchone()
            return self.reply(200, {'ok': True, 'hits': row[0] if row else 0})
        if path == '/api/save':
            acc = self.account()
            if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
            ed = self.edition()
            if not ed: return self.reply(400, {'ok': False, 'error': 'unknown edition'})
            with lock: row = db.execute('SELECT data, updated_at FROM saves WHERE account = ? AND edition = ?', (acc, ed)).fetchone()
            return self.reply(200, {'ok': True, 'save': json.loads(row[0]) if row else None, 'updatedAt': row[1] if row else None})
        if path == '/api/twin':  # the same account's other edition, if it was saved in the SOCIAL ZONE
            acc, ed = self.account(), self.edition()
            if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
            if not ed: return self.reply(400, {'ok': False, 'error': 'unknown edition'})
            if lounge.live(acc, OTHER[ed]): return self.reply(200, {'ok': True, 'twin': None, 'why': 'live'})
            running = bool(family and family.playing(acc, OTHER[ed]))  # asked first: never while holding the database lock
            with lock: found, why = trade.twin(db, acc, OTHER[ed])
            if found: found['running'] = running  # what's played there now would be lost
            return self.reply(200, {'ok': True, 'twin': found, 'why': why})
        if path == '/api/history' and family:  # earlier states of a save (tools/history.py)
            acc, ed = self.account(), self.edition()
            if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
            if not ed: return self.reply(400, {'ok': False, 'error': 'unknown edition'})
            if not allow(('history', acc), 300, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            with lock: now, at = saves.current(db, acc, ed); found = history.rows(db, acc, ed, now)
            return self.reply(200, {'ok': True, 'states': found, 'updatedAt': at})
        if path == '/api/settings':
            acc = self.account()
            if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
            with lock: row = db.execute('SELECT data FROM settings WHERE account = ?', (acc,)).fetchone()
            return self.reply(200, {'ok': True, 'settings': json.loads(row[0]) if row else None})
        if path == '/api/scoreboard' and FAMILY:  # open to everyone at home, no login; the public server has none
            if not allow(('board', self.ip()), 120, 60): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            with lock: players = board.rows(db)
            return self.reply(200, {'ok': True, 'players': players})
        if path.startswith('/api/'): return self.reply(404, {'ok': False, 'error': 'not found'})
        if path == '/scoreboard' and FAMILY: self.path = '/scoreboard.html'
        return super().do_GET()

    def do_PUT(self):
        path = self.path.split('?')[0].rstrip('/')
        if path not in ('/api/save', '/api/settings'): return self.send_error(404)
        acc = self.account()
        if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
        if path == '/api/settings':  # the last change wins: there's nothing in here worth asking about
            if not allow(('settings', acc), 240, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            try: s = clean_settings(self.body().get('settings'))
            except Exception: s = None
            if not s: return self.reply(400, {'ok': False, 'error': 'bad request'})
            with lock: db.execute('INSERT OR REPLACE INTO settings VALUES (?, ?, ?)', (acc, json.dumps(s), now_iso())); db.commit()
            return self.reply(200, {'ok': True})
        if not allow(('save', acc), 600 if family else 120, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
        try: d = self.body(MAX_SAVE)
        except Exception: return self.reply(400, {'ok': False, 'error': 'bad request'})
        if not isinstance(d.get('save'), dict): return self.reply(400, {'ok': False, 'error': 'bad request'})
        ed = self.edition()
        if not ed or d['save'].get('edition', 'red') != ed: return self.reply(400, {'ok': False, 'error': 'wrong edition'})  # never into the other one's slot
        if d.get('aside') is True:  # {save, aside}: only a copy, the account keeps its save
            if not family: return self.reply(400, {'ok': False, 'error': 'bad request'})
            with lock: state, = saves.aside(db, acc, ed, {'save': d['save'], 'wtp': d.get('wtp')})
            return self.reply(200 if state == 'ok' else 409, {'ok': state == 'ok', 'error': None if state == 'ok' else state})
        with lock: state, *got = saves.store(db, acc, ed, {'save': d['save'], 'wtp': d.get('wtp')}, d.get('base'), bool(d.get('force')), auto=d.get('auto') is True, copies=bool(family))
        if state == 'ok':
            if family: family.changed()
            return self.reply(200, {'ok': True, 'updatedAt': got[0]})
        old, at = got; more = {}
        if state == 'traded':  # replaced: the account has gone on with another game, so there's no newer copy of this one to load
            now = (old or {}).get('save'); more = {'replaced': not isinstance(now, dict) or trade.game(now) != trade.game(d['save'])}
        self.reply(409, {'ok': False, 'error': state, 'save': old, 'updatedAt': at, **more})

    def do_POST(self):
        path = self.path.split('?')[0].rstrip('/')
        if FAMILY and path in ('/api/events', '/api/subscribe'): return self.reply(404, {'ok': False, 'error': 'not found'})
        if path == '/api/events':  # analytics batches: about one every few seconds while someone plays
            if not allow(('ev', self.ip()), 600, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
            try: rows = event_rows(self.body(96 * 1024), self.headers.get('CF-IPCountry'))
            except Exception: return self.reply(400, {'ok': False, 'error': 'bad request'})
            with lock:
                db.executemany('INSERT INTO events (at, bid, sid, pid, kind, map, badges, dex, playtime, data, country) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', rows); db.commit()
            return self.reply(200, {'ok': True, 'n': len(rows)})
        if path in ('/api/lounge/hello', '/api/lounge/send'):
            try: d = self.body(lounge.MAX_MSG * 4)
            except Exception: return self.reply(400, {'ok': False, 'error': 'bad request'})
            if path == '/api/lounge/hello':
                if not allow(('lounge', self.ip()), 30, 60): return self.reply(429, {'ok': False, 'error': 'too many tries'})
                return self.reply(200, lounge.poll_hello(d, self.ip()))
            ok = lounge.poll_send(str(d.get('k', '')), d.get('m') if isinstance(d.get('m'), list) else [])
            return self.reply(200 if ok else 410, {'ok': ok})
        if path == '/api/hit':  # counts at most 60 visits an hour from one address
            counted = allow(('hit', self.ip()), 60, 3600)
            with lock:
                if counted: db.execute("INSERT INTO counters VALUES ('hits', 1) ON CONFLICT(name) DO UPDATE SET value = value + 1"); db.commit()
                row = db.execute("SELECT value FROM counters WHERE name = 'hits'").fetchone()
            return self.reply(200, {'ok': True, 'hits': row[0] if row else 0})
        if path in ('/api/opened', '/api/lounge/ticket') or path.startswith('/api/trade/'):
            acc = self.account()
            if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
            return self.trade_post(path, acc)
        if path == '/api/history/restore' and family: return self.restore_post()
        if path == '/api/account/logout':
            t = self.token()
            if t:
                with lock: db.execute('DELETE FROM sessions WHERE token = ?', (tok_hash(t),)); db.commit()
            return self.reply(200, {'ok': True})
        if path not in ('/api/subscribe', '/api/account/signup', '/api/account/login'): return self.send_error(404)
        # 20 tries an hour per address for the bar (offices and campuses share one), 30 per 15 min for accounts
        if not (allow(('sub', self.ip()), 20, 3600) if path == '/api/subscribe' else allow(('auth', self.ip()), 30, 900)):
            return self.reply(429, {'ok': False, 'error': 'too many tries'})
        try: d = self.body()
        except Exception: return self.reply(400, {'ok': False, 'error': 'bad request'})
        if d.get('website'): return self.reply(200, {'ok': True})  # honeypot: only bots fill the hidden field
        email = login_id(d.get('email'))
        if not email: return self.reply(400, {'ok': False, 'error': 'invalid email'})
        shown = ' '.join(str(d['email']).split()) if FAMILY else email  # as typed, for the screen
        clip = lambda v: str(v or '')[:300]
        if path == '/api/subscribe':
            with lock:
                db.execute('INSERT OR IGNORE INTO subscribers (email, created_at, source, referrer, consent) VALUES (?, ?, ?, ?, ?)', (email, now_iso(), clip(d.get('source')), clip(d.get('referrer')), clip(d.get('consent'))))
                db.commit(); status = db.execute('SELECT synced FROM subscribers WHERE email = ?', (email,)).fetchone()[0]
            if status != 'ok': forward(email)
            return self.reply(200, {'ok': True})

        pw = str(d.get('password', ''))
        if path == '/api/account/signup':
            if not 8 <= len(pw) <= 200: return self.reply(400, {'ok': False, 'error': 'weak password'})
            with lock: exists = db.execute('SELECT 1 FROM accounts WHERE email = ?', (email,)).fetchone()
            if exists: return self.reply(409, {'ok': False, 'error': 'exists'})
            h = hash_pw(pw)
            with lock:
                try: cur = db.execute('INSERT INTO accounts (email, pw, created_at, source, name) VALUES (?, ?, ?, ?, ?)', (email, h, now_iso(), clip(d.get('source')), shown if FAMILY else None))
                except sqlite3.IntegrityError: return self.reply(409, {'ok': False, 'error': 'exists'})
                optin = d.get('updates') is True and not FAMILY  # the opt-in box, unticked by default
                if optin: db.execute('INSERT OR IGNORE INTO subscribers (email, created_at, source, referrer, consent) VALUES (?, ?, ?, ?, ?)', (email, now_iso(), clip(d.get('source')), clip(d.get('referrer')), 'account-v1'))
                db.commit(); acc = cur.lastrowid
            if optin: forward(email)
            return self.reply(200, {'ok': True, 'token': self.new_session(acc), 'email': shown, 'id': email, 'saves': {}, 'saveAt': None})

        # login: 10 wrong passwords an hour per email, then it waits
        # (family mode counts per device, so nobody can lock a brother or sister out)
        tries = ('login', email, self.ip() if FAMILY else '')
        if not allow(tries, 10, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
        with lock: row = db.execute('SELECT id, pw FROM accounts WHERE email = ?', (email,)).fetchone()
        if not (check_pw(pw, row[1] if row else DUMMY) and row): return self.reply(401, {'ok': False, 'error': 'wrong'})
        with limits: recent.pop(tries, None)
        with lock:
            if FAMILY: db.execute('UPDATE accounts SET name = ? WHERE id = ? AND name IS NULL', (shown, row[0])); db.commit()  # accounts from before names were kept
            versions = dict(db.execute('SELECT edition, updated_at FROM saves WHERE account = ?', (row[0],)))
        return self.reply(200, {'ok': True, 'token': self.new_session(row[0]), 'email': shown, 'id': email, 'saves': versions, 'saveAt': versions.get('red')})  # saveAt: for pages from before there were editions

    def restore_post(self):
        """back to an earlier state {id, base}: base is the version the player was looking at, so nothing newer gets replaced unseen"""
        acc, ed = self.account(), self.edition()
        if not acc: return self.reply(401, {'ok': False, 'error': 'log in'})
        if not allow(('history', acc), 300, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})
        try: d = self.body()
        except Exception: d = {}
        if not ed or type(d.get('id')) is not int: return self.reply(400, {'ok': False, 'error': 'bad request'})
        with lock: state, *got = saves.restore(db, acc, ed, d['id'], d.get('base'))
        if state != 'ok': return self.reply(409, {'ok': False, 'error': state})
        family.changed()
        self.reply(200, {'ok': True, 'updatedAt': got[0], 'save': got[1]})

    # ---- trades: tools/trade.py changes the saves, the lounge knows who agreed to what
    def trade_post(self, path, acc):
        if not allow(('trade', acc), 1500, 3600): return self.reply(429, {'ok': False, 'error': 'too many tries'})  # a page that waits asks twice a second
        if path in ('/api/opened', '/api/lounge/ticket'):
            ed = self.edition()
            if not ed: return self.reply(400, {'ok': False, 'error': 'unknown edition'})
            if path == '/api/lounge/ticket': return self.reply(200, {'ok': True, 'ticket': lounge.ticket(acc, ed)})
            with lock: db.execute('INSERT OR REPLACE INTO opened VALUES (?, ?, ?)', (acc, ed, now_iso())); db.commit()
            return self.reply(200, {'ok': True})
        try: d = self.body()
        except Exception: return self.reply(400, {'ok': False, 'error': 'bad request'})
        op, ed = d.get('op'), d.get('edition')
        if not isinstance(op, str) or not re.match(r'^[A-Za-z0-9-]{8,40}$', op) or ed not in EDITIONS: return self.reply(400, {'ok': False, 'error': 'bad request'})
        mine = {'account': acc, 'edition': ed, 'at': d.get('at'), 'slot': d.get('slot')}
        if path == '/api/trade/self':
            other = d.get('twin') if isinstance(d.get('twin'), dict) else {}
            theirs = {'account': acc, 'edition': OTHER[ed], 'at': other.get('at'), 'slot': other.get('slot')}
            live = lounge.live(acc, OTHER[ed])  # asked before taking the database lock, never while holding it
            with lock: state = trade.swap(db, op, mine, theirs) if not live or trade.known(db, op, acc) else 'live'
            return self.traded(state, acc, ed, OTHER[ed])
        if path == '/api/trade/live':
            state, sides = lounge.agree(op, mine)
            if state == 'commit':
                try:
                    with lock: state = trade.swap(db, op, *sides)
                finally: lounge.committed(op, state == 'done')
            elif state == 'gone':
                with lock: state = 'done' if trade.known(db, op, acc) else 'cancelled'
            return self.traded(state, acc, ed)
        if path == '/api/trade/cancel':
            state = lounge.call_off(op, acc)
            if state == 'gone':
                with lock: state = 'done' if trade.known(db, op, acc) else 'cancelled'
            return self.traded(state, acc, ed)
        return self.reply(404, {'ok': False, 'error': 'not found'})
    def traded(self, state, acc, *editions):
        """done: with the account's saves as they are now, so the page can take them over"""
        if state != 'done': return self.reply(200, {'ok': True, 'state': state})
        if family: family.changed()
        with lock: rows = db.execute('SELECT edition, data, updated_at FROM saves WHERE account = ?', (acc,)).fetchall()
        return self.reply(200, {'ok': True, 'state': 'done', 'saves': {ed: {'save': json.loads(data), 'updatedAt': at} for ed, data, at in rows if ed in editions}})

    def log_message(self, fmt, *args):  # keep the log to API calls and errors, not every sprite script or lounge message
        if (self.path.startswith(('/api/lounge/', '/api/live/')) or self.path.startswith('/api/events')) and not (len(args) > 1 and str(args[1])[:1] == '5'): return
        if self.command in ('POST', 'PUT') or (len(args) > 1 and str(args[1])[:1] in '45'): super().log_message(fmt, *args)

class Server(http.server.ThreadingHTTPServer):
    def verify_request(self, request, client):  # family mode has no HTTPS of its own: never answer the internet, even if a router forwards the port. This is the direct connection, so behind a proxy it's the proxy's address
        return not FAMILY or ipaddress.ip_address(client[0]).is_private

server = Server((HOST, PORT), Handler)
print(f'serving {WEB} on http://{HOST}:{PORT}  (data -> {DB})', flush=True)
try: server.serve_forever()
except KeyboardInterrupt: pass
finally:
    server.server_close()
    with lock: db.close()
