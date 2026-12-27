#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Play on the home network: serves the game to every device in the WLAN, with accounts by name and password.

  uv run tools/family.py                        start (Ctrl+C stops)
  uv run tools/family.py start --port 9000      start on another port
  uv run tools/family.py accounts               who has an account, and when they last saved
  uv run tools/family.py set-password <name>    for a forgotten password

Needs nothing but uv: no Node, no packages, no internet. Accounts and saves live in data/claudered.db, which is created
on the first start; once a day, at the start or while it runs, a copy goes to data/backups/. The server itself is tools/serve.py.
"""
import argparse, datetime, hashlib, ipaddress, json, os, re, runpy, shutil, signal, socket, sqlite3, subprocess, sys, threading, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / 'dist-lan'  # generated, git-ignored; only this folder is served, never the repository with the database
DB = Path(os.environ.get('CLAUDERED_DB', ROOT / 'data' / 'claudered.db'))
ICONS = ('favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png')  # made by tools/icons.js
# makes the page installable as an app. There's no service worker on purpose: nothing is kept offline, so after an update
# every device gets the new version the next time it loads the page
MANIFEST = {
    'id': '/', 'name': 'Pokémon Claude Red', 'short_name': 'Claude Red', 'lang': 'de', 'start_url': '/', 'scope': '/',
    'display': 'fullscreen', 'orientation': 'any', 'background_color': '#0d0c16', 'theme_color': '#0d0c16',
    'icons': [{'src': f'/icon-{n}.png', 'sizes': f'{n}x{n}', 'type': 'image/png', 'purpose': purpose} for purpose in ('any', 'maskable') for n in (192, 512)],
}
KEEP_BACKUPS = 14
BACKUP_CHECK = float(os.environ.get('CLAUDERED_BACKUP_CHECK', 600))  # seconds between two looks whether today's copy is there; the tests don't wait that long


def build():
    """index.html + src/, without the publisher's bar (newsletter, links) and marked as family mode for the page's scripts"""
    html, n = re.subn(r'<header id="lsbar".*?</header>\n?', '', (ROOT / 'index.html').read_text('utf-8'), flags=re.S)
    if n != 1 or html.count('</head>') != 1: sys.exit('index.html has changed: tools/family.py no longer finds the page bar to remove.')
    html = html.replace('</head>', '<meta name="family" content="1">\n</head>')
    # a content hash on every script link, so browsers never mix an old file into a new version
    stamp = lambda m: f'<script src="{m[1]}?v={hashlib.sha256((ROOT / m[1]).read_bytes()).hexdigest()[:10]}"></script>'
    html = re.sub(r'<script src="(src/[^"?]+\.js)"></script>', stamp, html)
    # open pages compare this with version.json and offer to load the new one (src/game/update.js). Same content, same version: a restart alone is no update
    version = hashlib.sha256(html.encode()).hexdigest()[:16]
    html = html.replace('</head>', f'<meta name="version" content="{version}">\n</head>')
    shutil.rmtree(WEB, ignore_errors=True)
    shutil.copytree(ROOT / 'src', WEB / 'src')
    (WEB / 'index.html').write_text(html, 'utf-8')
    (WEB / 'version.json').write_text(json.dumps({'version': version}), 'utf-8')
    for name in ICONS: shutil.copy(ROOT / 'tools' / 'icons' / name, WEB)
    (WEB / 'site.webmanifest').write_text(json.dumps(MANIFEST, ensure_ascii=False, indent=2), 'utf-8')
    page = (ROOT / 'tools' / 'scoreboard.html').read_text('utf-8')
    for name in ('scoreboard.js', 'kanto.png', 'kanto.json'):
        if page.count(f'"/{name}"') != 1: sys.exit(f'tools/scoreboard.html no longer refers to {name}.')
        shutil.copy(ROOT / 'tools' / name, WEB); page = page.replace(f'"/{name}"', f'"/{name}?v={hashlib.sha256((ROOT / "tools" / name).read_bytes()).hexdigest()[:10]}"')
    (WEB / 'scoreboard.html').write_text(page, 'utf-8')


def todays_copy(): return DB.parent / 'backups' / f'{DB.stem}-{datetime.date.today():%Y-%m-%d}.db'


def copy_database():
    """check the database, then copy it once a day (SQLite's own backup, safe at any moment). Raises when something is wrong"""
    target = todays_copy(); folder = target.parent
    src = sqlite3.connect(DB)
    try:
        if src.execute('PRAGMA quick_check').fetchone()[0] != 'ok': raise sqlite3.DatabaseError('quick_check failed')
        if not target.exists():
            folder.mkdir(exist_ok=True)
            part = target.with_suffix('.part'); part.unlink(missing_ok=True)
            dst = sqlite3.connect(part)
            try: src.backup(dst)
            finally: dst.close()
            part.replace(target)
    finally: src.close()
    for old in sorted(folder.glob(f'{DB.stem}-*.db'))[:-KEEP_BACKUPS]: old.unlink()  # only the daily ones: before-*.db and update-*.db stay


def backup():
    """at the start: a damaged database stops it"""
    if not DB.exists(): return
    try: copy_database()
    except sqlite3.DatabaseError as e:
        sys.exit(f'The database {DB} is damaged ({e}).\nMove it away and copy the newest file from {DB.parent / "backups"} in its place.')


def backup_daily():
    """while the server runs, which may be for weeks. Has its own connection; whatever goes wrong is logged and tried again, the game goes on"""
    while True:
        time.sleep(BACKUP_CHECK)
        try:
            if DB.exists() and not todays_copy().exists(): copy_database(); print(f'backup: {todays_copy()}', flush=True)
        except Exception as e: print(f'backup failed, next try in {BACKUP_CHECK:g} s: {e!r}', file=sys.stderr, flush=True)


def lan():
    """(address, network) of the interface that leads out of this computer, or (None, None). Sends nothing"""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try: s.connect(('192.0.2.1', 9)); ip = s.getsockname()[0]
        except OSError: return None, None
    try:
        for link in json.loads(subprocess.run(['ip', '-j', '-4', 'addr'], capture_output=True, text=True, check=True).stdout):
            for a in link.get('addr_info', []):
                if a.get('local') == ip: return ip, ipaddress.ip_network(f"{ip}/{a['prefixlen']}", strict=False)
    except (OSError, ValueError, subprocess.CalledProcessError): pass
    return ip, None


def firewall_on():
    try: return re.search(r'^ENABLED=yes', Path('/etc/ufw/ufw.conf').read_text(), re.M) is not None
    except OSError: return False


def stay_awake():
    """no automatic standby while the server runs; systemd lifts the block when this process is gone, however it ended"""
    if not shutil.which('systemd-inhibit'): return
    subprocess.Popen(['systemd-inhibit', '--what=sleep:idle', '--who=Family game server', '--why=Others are playing',
                      'tail', f'--pid={os.getpid()}', '-f', '/dev/null'],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def start(port):
    signal.signal(signal.SIGTERM, signal.default_int_handler)  # stop as cleanly as with Ctrl+C, also when a shell started it with & and SIGINT is ignored. First of all: as a container's process 1 it would otherwise not be stopped by SIGTERM at all
    with socket.socket() as s:  # find out before building, and say so in plain words
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try: s.bind(('0.0.0.0', port))
        except OSError as e: sys.exit(f'Port {port} is not available ({e.strerror}). Is the server already running? Otherwise try --port {port + 1}.')
    backup(); build(); stay_awake()
    ip, net = lan()
    print(f'\n  On this laptop:     http://localhost:{port}')
    if ip:
        print(f'  Everyone else:      http://{ip}:{port}')
        if Path('/run/avahi-daemon/socket').exists(): print(f'  or, on most devices: http://{socket.gethostname()}.local:{port}')
        print(f'  Scoreboard:         http://{ip}:{port}/scoreboard')
        print('\n  Always use the same address on a device: logins belong to the address.')
    else: print('\n  No network found: connect the laptop to the WLAN and start again.')
    if firewall_on(): print(f'\n  The firewall is on. If other devices get no answer, run once:\n    sudo ufw allow from {net or "192.168.0.0/16"} to any port {port} proto tcp')
    print('\n  Ctrl+C stops the server. Accounts and saves are kept.\n', flush=True)
    os.environ['CLAUDERED_HOST'] = '0.0.0.0'
    threading.Thread(target=backup_daily, daemon=True).start()
    serve(str(port), str(WEB))


def serve(*args):
    os.environ.update(CLAUDERED_FAMILY='1', CLAUDERED_DB=str(DB))
    sys.argv = ['serve.py', *args]
    runpy.run_path(str(ROOT / 'tools' / 'serve.py'), run_name='__main__')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd')
    sub.add_parser('start', help='serve the game (the default)').add_argument('--port', type=int, default=8784)
    sub.add_parser('accounts', help='list the accounts')
    sub.add_parser('set-password', help='give an account a new password').add_argument('name', nargs='+')
    a = p.parse_args()
    os.umask(0o077)  # the database is nobody else's business on a shared laptop
    if a.cmd == 'accounts': serve('accounts')
    elif a.cmd == 'set-password': serve('set-password', *a.name)
    else: start(getattr(a, 'port', 8784))


if __name__ == '__main__':
    main()
