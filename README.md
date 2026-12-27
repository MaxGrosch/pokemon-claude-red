<p align="center">
  <img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/title.png" width="760" alt="Pokémon Claude Red title screen">
</p>

<h1 align="center">Pokémon Claude Red</h1>

<p align="center">
  <b>Pokémon Red, rebuilt from raw pixels by Claude Opus 5.5.</b><br>
  Every sprite, tile, building, battle effect and song is drawn or played by code.<br>
  There is not a single image file in the game.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/image_files-0-e08a5f?style=flat-square" alt="0 image files">
  <img src="https://img.shields.io/badge/built_with-Claude_Opus_5.5-d97757?style=flat-square" alt="Built with Claude Opus 5.5">
  <img src="https://img.shields.io/badge/dependencies-none-5fd3b0?style=flat-square" alt="No dependencies">
  <img src="https://img.shields.io/badge/runs_in-any_browser-4a90d8?style=flat-square" alt="Runs in any browser">
  <img src="https://img.shields.io/badge/phones-Game_Boy_controls-8a83a8?style=flat-square" alt="Phone controls">
</p>

<p align="center"><a href="https://claudered.dev"><b>▶ Play it now at claudered.dev</b></a></p>

---

## The prompt

The whole project started from one message typed into [Claude Code](https://claude.com/claude-code):

> using only pixels directly remake a beautiful pokemon red remake but with better graphics, environments and vfx. visualise everything perfectly as pixel art using raw pixels. absolute pixel art perfection. keep the story exactly as pokemon red (research on web for all dialogue etc)

Everything in this repository grew from that sentence, followed by a few days of playing it and asking for fixes.

## Screenshots

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/pallet.png" alt="Pallet Town"></td>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/battle-flamethrower.png" alt="Charizard uses Flamethrower"></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/cerulean.png" alt="Cerulean City"></td>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/battle-thunderbolt.png" alt="Pikachu uses Thunderbolt"></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/celadon-night.png" alt="Celadon City at night"></td>
    <td><img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/missingno.png" alt="A wild MISSINGNO. appeared"></td>
  </tr>
</table>

<p align="center">
  <img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/pokemon-151.png" width="760" alt="All 151 Pokémon, drawn from shapes">
  <br><sub>All 151 Pokémon. Each one is a list of ellipses, polygons and curves that the game rasterises, shades and outlines at runtime.</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/phone-portrait.png" height="420" alt="Game Boy controls on a phone">
  &nbsp;
  <img src="https://raw.githubusercontent.com/levy-street/pokemon-claude-red/media/screens/phone-landscape.png" height="195" alt="GBA-style controls in landscape">
  <br><sub>On phones: Game Boy layout when held upright, GBA layout when turned sideways.</sub>
</p>

<sub>Screenshots are rendered by the game itself and live on the <a href="https://github.com/levy-street/pokemon-claude-red/tree/media"><code>media</code></a> branch, so <code>main</code> stays 100% code.</sub>

## Play

Play it in your browser at **[claudered.dev](https://claudered.dev)**, on a computer or a phone.

To run it yourself, there's no install and no build step. Clone the repo and open `index.html` in a browser.

```sh
git clone https://github.com/levy-street/pokemon-claude-red.git
cd pokemon-claude-red
open index.html            # or double-click it
```

To run the full site (email sign-up, accounts with cloud saves, the hit counter), serve it with the bundled
server. It needs only Python 3:

```sh
node tools/build_dist.js      # bundles index.html + src/ into dist/
python3 tools/serve.py        # http://localhost:8784
```

### Play on your home network

`uv run tools/family.py` serves the game to every device in the WLAN, with accounts by name and password. It needs only
[uv](https://docs.astral.sh/uv/). `/scoreboard` is made for the TV: everyone's badges and Pokédex, a map of who is playing where, and the latest news.
In the game, the others' badges and catches show up while you walk (**OPTION → NEWS** switches that off), and **EXTRAS → FAMILY** has the same map.
The game saves itself every 30 seconds (**EXTRAS → AUTOSAVE**), and the title menu can go back to an **EARLIER STATE**. Guide (in German): [docs/familien-server.md](docs/familien-server.md).

### Controls

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Move / navigate | Arrow keys or WASD | D-pad, or tap a tile to walk there | D-pad / left stick |
| A: talk, confirm | Z, J or Space | A, or tap a person, sign or menu item | A |
| B: cancel, hold to run | X, K, Backspace or Esc | B | B |
| START: menu | Enter | START | Start |
| SELECT | Shift or C | SELECT | Select |

**OPTION → CONTROLS** changes the keys (up to three per button, or a preset: STANDARD, WASD, LEFT-HANDED) and the touch pad (size, left-handed, vibration).
Arrow keys, Enter and Esc always work. With an account, these settings follow you to every device right away, without SAVE.

On a computer, the mouse also works: click to walk or pick menu entries, right-click for B or the START menu, and scroll lists with the wheel.
Progress saves to the browser. An optional free account keeps a copy on the server, so the game survives in-app browsers that wipe storage and can move between devices.

## What's in it

- **The complete Kanto story**: all 224 maps, every trainer, the eight gyms, Team Rocket, Silph Co., the Elite Four, the
  Champion and Cerulean Cave, with Red's event order and gating. All ~2,500 lines of dialogue follow the original
  beat for beat, rewritten in new words.
- **Every pixel is code.**
  - The game draws into a 320×180 framebuffer (`Uint32Array`), then scales it up with crisp nearest-neighbour pixels.
  - Each map cell has a semantic label ("tall grass", "roof", "bookshelf"), and a procedural painter draws it with shading and texture.
  - Buildings are painted as whole objects with roofs, windows, doors and shadows.
  - There's a day/night cycle with lit windows, fireflies and flickering torches.
  - Every one of the 165 moves has its own animation.
- **151 Pokémon from shapes.** A small drawing language (ellipses, polygons, spots, stripes, eyes) is rasterised into
  outlined, shaded pixel art, and back sprites and party icons are derived from the same description.
- **The original music, re-voiced.** The note data of all 52 songs is converted from the disassembly. A sequencer that
  keeps the Game Boy's exact frame timing plays it through new Web Audio instruments: chorused pulse leads, a wave
  bass with a sub layer, and noise drums with body.
- **A character customiser**: hair, hats, skin, clothes and bag colours, carried through every sprite and portrait.
- **Social Zone**, entered through any Pokémon Center's Cable Club:
  - a live lounge: everyone online walks around the same room, with name tags, chat bubbles and a list of who's in;
  - real-time link battles and trades: talk to anyone to challenge them, or join the random-match queue;
  - a level-50 Battle Tower;
  - battles and trades with friends through shareable links, and a two-player versus mode on one screen.
- **Who's That Pokémon?** A daily and endless silhouette quiz.
- **EXTRAS** in the START menu (once you have your first Pokémon):
  - **REMIND MOVE**: teaches a POKéMON again what it, or its earlier forms, could have learned by now.
  - **EXP SHARE**: on by default. Everyone who fought gets full EXP., the rest of the party a quarter. Off brings back the original rules.
  - **SPEED ×2**: walking, dialogue and battles at double speed, available from the start. Menus and online play keep normal speed.
  - *Switched off for now:* GET POKéMON (any of the 151) and GET ITEM. `giveaways: true` in `src/game/extras.js` brings them back. POKéMON made with them stay in the saves, but never count for the Pokédex or the family scoreboard, even evolved or traded.
- **Comfort from later generations:**
  - ▲ / ▼ / × beside each move shows whether it's super effective, not very effective or useless against the foe;
  - a bag with four pockets and no slot limit (left/right to switch), and machines that never wear out;
  - a key item such as the BICYCLE on SELECT (choose it in the bag);
  - rematches: beaten trainers and gym leaders fight again when you talk to them, grown to about your level.
- **Everyday comforts:**
  - a caught POKéMON always finds a place: a full box makes the next one with room the active one, and with all 12 full the BALL isn't thrown;
  - when a REPEL wears off, the game offers the next one, and a second one isn't wasted while the first still works;
  - poison ends at 1 HP while walking, so nobody faints from it outside battle;
  - an HM move can be replaced while its HM is in the bag, and A on a boulder offers STRENGTH;
  - the party shows who can use a TM, HM or evolution stone before you pick.
- **Trades that can't go wrong, and trading with yourself** (`src/game/trade.js`, `tools/trade.py`): save one edition in the SOCIAL ZONE, go there with the other, and your other self stands there to trade with. The server changes both saves in one database transaction, so no POKéMON is ever copied or lost. Live trades with others work the same way. Both sides need to be logged in.
- **Play as fast as you like** (`src/game/tempo.js`):
  - BATTLE SPEED: FAST (the default) shortens everything around the moves, such as the wipe, the send-outs and the HP bars. The rules, the numbers and the messages stay the same. Throwing a BALL, evolving and the entrance of leaders and rivals keep their length;
  - TEXT SPEED: INSTANT, in dialogue and in battle;
  - hold B to turn pages and to wind scenes forward at four times the speed. It stops at every question and never answers one.
- **A POKéDEX that shows where to look** (`src/game/habitat.js`): every entry has an AREA page with the places marked on the map, how the POKéMON is met there, at which levels and how often, or the other way to get it (gift, trade, evolution, the other edition). SELECT lists what lives in each area and how much of it you have.
- **Breeding and eggs**, after Gold/Silver (`src/game/breeding.js`): once you have the CASCADEBADGE, leave a POKéMON with the breeder in CERULEAN CITY, in the green house beside the MART. Her DITTO do the rest, so one is enough. After 500 steps there's an egg (¥500); carry it in your party for 640 to 5,120 steps, depending on the species, and its base form hatches at level 5 with the parent's DEFENSE and SPECIAL DVs. The legendary birds, MEW and DITTO lay none. MEWTWO does, once per save: after 10,240 steps a MEW hatches, the one honest way to all 151.
- **Two editions, Red and Blue**: SWITCH EDITION on the title screen. Blue has its own wild POKéMON, GAME CORNER prizes and title screen; every player has a save for each, and both trade and battle with each other. How it works: [Editions](#editions).
- **German names and menus**: POKéMON, moves, items, places, trainers, menus and battle messages as in the German Red (GLURAK, FLAMMENWURF, MARMORIA CITY). People still speak English, with the German names in their sentences. How it works: [Language](#language).
- **Battle rules changed from the original** (`src/game/rules.js`): Ghost is super effective against Psychic, three more type matchups follow Gold/Silver, DREAM EATER is a Ghost move, and critical hits land 10% of the time (25% for SLASH and its kind) whatever the Speed.
- **Obedience by BADGE** (`src/game/rules.js`): every POKéMON, traded or raised by yourself, obeys up to level 20, then 25, 30, 35, 50 and 55 with the BOULDER-, CASCADE-, THUNDER-, RAINBOW- and MARSHBADGE, and always with the EARTHBADGE. Each level above that is another 10% that it ignores an order, up to 70%. Link battles and the Battle Tower don't ask. SILPH's president hands over five MASTER BALLs.
- **Share cards**: every badge, capture, evolution and Hall of Fame entry can become a pixel-art card or a link.
- **Classic glitches, recreated from how the original code works:**
  - [MissingNo.](#missingno) with its +128 item quantity and Hall of Fame corruption;
  - the [Mew trick](#the-mew-trick).
- **Easter eggs**: the world has opinions about AI. Talk to everyone.

### Link battles

A live link battle runs in both players' browsers at once. Each game shows its own team at the bottom and sends only
its picks (a move, a switch, a replacement) through the server. Both games roll from the same random seed, so they
work out identical turns. Each turn the host also sends a checksum and a snapshot of the battle, and if the other game
ever drifts it takes the host's numbers. `node tools/pvpfuzz.js` battles two copies of the game against each other
to check they stay in step.

### MissingNo.

The old man's catching demo in Viridian City backs your name up into the memory that holds the area's wild Pokémon
list. Only maps that have grass encounters overwrite that list. The shore squares just east of Cinnabar Island take
their encounter rate from the water, but their Pokémon list from that leftover memory.

1. Watch the old man's demo.
2. Fly to Cinnabar without walking through any grass or caves.
3. Surf up and down the east coast.

The letters of your name, read as level/species bytes, decide what appears: MISSINGNO., 'M, and sometimes a
Lv 132 Mewtwo. Meeting MissingNo. adds 128 to the sixth item in your bag.

### The Mew trick

1. Press START mid-step as a far-off trainer spots you, then Fly away. That route's script is left waiting to start
   the battle, and START won't open until you finish a trainer battle.
2. The next battle overwrites the trainer bytes that script will read. Let the Route 25 Youngster's Slowpoke be that
   battle: its Special stat is 21, which is Mew's internal ID.
3. Walk back onto the route. The START menu opens by itself; close it and a wild Lv 7 Mew appears.

## How it's built

```
index.html          the page: canvas, phone controller, account box, script list
src/core/           framebuffer + drawing primitives, pixel font, language layer, editions, save slots, input, main loop, audio synth + GB sequencer
src/art/            procedural renderers: terrain, buildings, interiors, characters, Pokémon, battle scenes, VFX
src/data/           maps, species, moves, trainers, music (converted from pokered), dialogue, Pokémon shape files
src/game/           overworld, battles, menus, PC, bag, Pokédex, Social Zone, sharing, cloud saves, glitches
src/scripts/        the story, map by map, following Red's event scripts
tools/              data converters, headless runner, fuzzers, map/sprite/VFX sheet renderers, the site server
docs/               how maps, sprites, dialogue and story scripts are authored
```

It's plain JavaScript loaded with classic `<script>` tags. There are no frameworks and no bundler, and it runs from `file://`.

### Rebuilding the data

Map layouts, collision, warps, trainers, wild encounters, species, moves and the music's note data are converted from
the [pret/pokered](https://github.com/pret/pokered) disassembly. No graphics or original text are taken from it.

```sh
git clone https://github.com/pret/pokered ../pokered
node tools/convert_maps.js  ../pokered
node tools/convert_data.js  ../pokered
node tools/convert_music.js ../pokered
```

### Editions

One game with two sets of data, like the original, whose two cartridges were built from one source.

- `src/data/editions.js` (generated by `tools/convert_data.js`): what's different, that is 34 wild tables and the prizes. The shared data in `G.DATA` is Red's and is never rewritten; ask `G.edition.wild(map)` and `G.edition.prizes(n)` instead.
- `src/core/edition.js`: names, title screen, and which edition counts. In a running game that's `G.state.edition`, not the choice on the title screen.
- `src/core/slots.js`: the only place that knows the browser's keys for saves. On the server a save belongs to an account and an edition. A save without an edition is Red.

### Language

Ids, saves, trades and the texts in the source stay English; the German comes on top when the game loads.

- `src/core/i18n.js`: `G.T('{0} fainted!', name)` for sentences, `G.label('SAVE')` for menu rows (translated when drawn, so scripts compare the English one). Write new texts this way, whole sentences instead of pieces.
- `src/data/lang/de.js`: the words. A sentence without a translation stays English and only has its proper nouns replaced; that is how the dialogue works, too.
- `src/data/lang/de_names.js`: POKéMON, moves, items, trainers and types, generated by `node tools/convert_de.js <German disassembly>`.
- Without the two `src/data/lang/` lines in `index.html` the game is English again. The website's pages (`tools/build_site.js`) are built in English.

### Testing

`tools/headless.js` runs the entire game inside Node's `vm` with no browser, and can save any frame as a PNG. Test
drivers are built on top of it:

| Tool | What it does |
| --- | --- |
| `node tools/talkfuzz.js` | Visits all 225 maps, talks to every NPC and reads every sign (1,000+ conversations), playing out any battles. |
| `node tools/fuzzbattle.js` | Random battles with random species, levels and movesets; reports exceptions and stuck battles. |
| `node tools/pvpfuzz.js` | Two copies of the game fight random link battles through their picks alone; every turn must match in both. |
| `node -r ./tools/pathaudit.js tools/stepfuzz.js` | Fires every step/enter script on every walkable cell under random story states; flags anyone walking through a wall. |
| `node tools/komforttest.js` | House rules and comfort features: type changes, critical hits, EXP SHARE, move hints, bag pockets, machines, the SELECT item, the move reminder, rematches. |
| `node tools/obeytest.js` | Obedience: every combination of BADGEs, how often an order is ignored and what it costs, and that everyone who names a level names the right one; the five MASTER BALLs. |
| `node tools/alltagtest.js` | Everyday comforts: boxes that never lose a POKéMON, REPEL, poison while walking, replacing HM moves, STRENGTH at the boulder, who can use a machine or stone. |
| `uv run tools/tradetest.py` | Trades on the server: 2,000 random ones with breakdowns, old copies and repeats, after which every POKéMON exists exactly once; also `kill -9` in the middle. |
| `node tools/tradetest.js` | Trades in the game: what travels, arriving and evolving, the other edition's figure, eggs, lost replies. |
| `node tools/tradesync.js` | Both together in real browsers (needs Playwright): your other edition, live trades, a closed tab, a phone with an old copy. |
| `node tools/tempotest.js` | The pace: 200 battles end the same in FAST and NORMAL, every scripted scene leaves the same world behind when wound forward, holding B never picks anything, and time budgets for battles and scenes. |
| `node tools/dextest.js` | The POKéDEX and where POKéMON live: all 151 in both editions against the game's real encounters, the marks on the map, nothing unseen given away, the screens by button and touch. |
| `node tools/breedtest.js` | Breeding: every species' egg, MEWTWO's only one, saves, everything an egg must stay out of (battles, items, trades, healing), the breeder and hatching by button. |
| `node tools/controlstest.js` | CONTROLS: rules for keys, the input layer, the screens, and syncing with an account (offline, late answers, changing players). |
| `node tools/fullscreentest.js` | The full screen button in a real browser (needs Playwright): on, off, refused, the iPhone's hint, installed as an app, and its place at ten screen sizes, clear of everything. |
| `node tools/updatetest.js` | The notice of a new version in a real browser (needs Playwright): when it shows, that a tap saves before it loads, and what happens when it can't. |
| `node tools/extrastest.js` | The EXTRAS menu as it ships, and the switched-off GET POKéMON and GET ITEM: every item, all 151 POKéMON and their moves, full boxes, the screens by button, double speed. |
| `node tools/langtest.js` | The German layer: every name and sentence translated, no value lost, nothing English left over, all characters in the font, rows that fit. |
| `node tools/editiontest.js` | Red and Blue: the data, separate saves, older saves and links, trades between the two. |
| `node tools/editionsync.js` | The same in a browser (needs Playwright): logging in and out, several players and devices, a server that's away. |
| `EDITION=blue node tools/stepfuzz.js` | Any of the fuzz tests in Blue. |
| `uv run tools/historytest.py` | Earlier states: 2,000 random saves, trades, NEW GAMEs and ways back, with `kill -9` in between, after which no POKéMON is there twice. |
| `node tools/autosavetest.js` | Autosave: when, never at a wrong moment, 500 random places saved and loaded again, the same game with and without it. |
| `node tools/autosavesync.js` | One game on several devices in real browsers (needs Playwright): every combination of what device and account hold, a slow line, a server that goes away, two tabs, a page from before an update. |
| `node tools/livetest.js` | The family's news and map in the game: connecting, reporting, what is shown when; the same game with and without news ends the same. |
| `uv run tools/livetest.py` | The server's side: who is there, each success told once, nonsense, limits, foreign pages, a crowd with one device that never listens. |
| `node tools/livesync.js` | An evening with a PC, a phone and the TV in real browsers (needs Playwright), with a restart of the server; the scoreboard at seven sizes. |
| `uv run tools/familytest.py` | The home network server: names, passwords, saves after a restart, backups, nothing sent outside. |
| `node tools/warpcheck.js` | Walks the warp graph and checks every exit leads back where it came from. |
| `node tools/rendermap.js <Map> out.png` | Renders a whole map. `monsheet.js`, `vfxsheet.js` and `charsheet.js` do the same for Pokémon, move animations and characters. |

### Hosting

`node tools/build_dist.js https://your.site/` writes a static `dist/` (plus a `preview.png` for link previews) that any
web host can serve. Set `CF_BEACON_TOKEN=<site token>` to include Cloudflare Web Analytics, which is cookieless.

`tools/serve.py` adds the small site API: email sign-ups, accounts, cloud saves and the hit counter. It stores
everything in one SQLite file under `data/`. It also runs the live Social Zone (`tools/lounge.py`): presence, chat,
offers and the link battle relay, kept in memory and sent over WebSockets, with long polling as a fallback. Passwords are stored only as salted scrypt hashes, and session tokens only
as SHA-256 hashes.

The game also sends a small, anonymous gameplay log (`src/game/analytics.js`): every shareable moment (badges, catches,
evolutions, the Hall of Fame, Tower streaks, link battles, trades), first visits to towns and dungeons, blackouts,
saves, quiz scores, shares and a heartbeat. Each save and each browser gets a random id; there are no emails, and the
server keeps a visitor's country but never their IP address. Browsers that send Do Not Track or Global Privacy Control
send nothing. `python3 tools/serve.py stats [days]` prints the report: where visitors come from, how far players get
(a funnel from starter to Champion), where they stop and black out, what they catch and share, and a leaderboard.

Newsletter sign-ups are kept locally, then forwarded to the Levy Street list. If the page is hosted without the
server, it signs up with the list directly. `python3 tools/serve.py export` prints the email list as CSV, and
`python3 tools/serve.py sync-newsletter` retries any sign-up the list hasn't accepted yet.

## Credits

- Built by **Claude Opus 5.5** in [Claude Code](https://claude.com/claude-code), directed by
  [Levy Street](https://levystreet.com), from September 24 to 27, 2026.
- Maps, trainers, encounters, game data and the music's note data are converted from
  [pret/pokered](https://github.com/pret/pokered). Huge thanks to everyone who worked on it.

## Legal

Pokémon © 1996 Nintendo / Creatures Inc. / GAME FREAK inc. This is a free, non-commercial fan project. It is not
affiliated with or endorsed by Nintendo, The Pokémon Company, GAME FREAK, Creatures Inc., Anthropic or OpenAI.

## Levy Street

Levy Street works at the frontier of **AI × gaming × consumer**. Sign up for updates from the bar at the top of the
game, or say hello at [hello@levystreet.com](mailto:hello@levystreet.com).
