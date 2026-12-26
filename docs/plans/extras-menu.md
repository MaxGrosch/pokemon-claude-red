# Implementierungsplan: EXTRAS-Menü (Get Item, Get Pokémon, Tempo ×2)

**Zielgruppe:** Coding Agent · **Branch:** `feature/extras-menu` · **Basis:** `5aedbfe`
**Nutzung:** privat, im Familienkreis, lokal gestartet

**Nachtrag:** GET POKéMON und GET ITEM sind seit Dezember 2026 abgeschaltet (`G.extras.giveaways`).

**Status:** umgesetzt. Abweichungen vom Plan:
- Die Engine hat eine eigene Funktion `tick()` (Schritt plus Zusatzschritt), damit die Tests dieselbe Schleife prüfen wie der Browser.
- `ListPicker` kennt zusätzlich `checked(row)` für Kästchen und `onPick`, um beim Umschalten offen zu bleiben.
- Commits sind nach Themen (Tempo, Menü, Tests und Doku) statt nach Phasen geschnitten.

## 1. Ziel und Umfang

Das START-Menü erhält den Eintrag `EXTRAS` mit drei Funktionen:

| Eintrag | Ergebnis |
|---|---|
| `GET POKéMON` | Eines der 151 Pokémon mit Level und Attacken wählen. Team voll → PC-Box |
| `GET ITEM` | Eines von 124 Items mit Menge wählen. Tasche voll → PC-Itemspeicher |
| `SPEED ×2: ON/OFF` | Laufen, Dialoge und Kämpfe in doppelter Geschwindigkeit |

**Nicht enthalten:** Werte (DVs) einstellen, TM-Attacken im Pokémon-Dialog, Tempo über ×2, Änderungen an Online-Funktionen, öffentliches Hosting.

## 2. Regeln für den Agent

1. Phasen der Reihe nach umsetzen. Eine Phase ist erst fertig, wenn ihre Abnahme grün ist. Danach ein Commit pro Phase.
2. Neue Logik gehört nach `src/game/extras.js`. Bestehende Dateien nur an den Stellen aus Abschnitt 4 ändern, damit Upstream-Merges einfach bleiben.
3. Stil der Codebasis: Vanilla-JS, IIFE `(function (G) { 'use strict'; … })(window.G);`, keine Abhängigkeiten, kein Build, muss per `file://` laufen.
4. Abläufe sind Generatoren: `yield` wartet einen Frame, Unterabläufe mit `yield*`. **Kein** `setTimeout` und kein `async` in der Spiellogik.
5. Logik und UI trennen: Funktionen, die den Spielstand ändern, enthalten keine Dialoge und sind ohne UI testbar.
6. Keine generierten Dateien ändern (`src/data/pokedata.js`, `maps.js`, `music.js`).
7. UI-Texte auf Englisch wie im Spiel. Keine neuen Grafiken; vorhandene Funktionen nutzen (`G.pokeSprite`, `G.ui.frame`).
8. Zeilennummern gelten für `5aedbfe`. Bei Abweichung nach dem Symbolnamen suchen.
9. Weicht der Code vom Plan ab: nicht raten, sondern die Abweichung im Commit nennen. Bei Verhaltensänderungen nachfragen.

## 3. Entscheidungen

### Vom Auftraggeber festgelegt
- **Tempo:** nur an/aus (×1 / ×2).
- **Attacken:** die letzten vier gelernten sind vorausgewählt, ältere können eingetauscht werden.
- **Items:** Story-Items mit Warnung, unechte Einträge ausgefiltert.

### Im Plan getroffen (vor Phase 1 widersprechbar)

| # | Entscheidung | Begründung |
|---|---|---|
| E1 | Ein Eintrag `EXTRAS` mit Untermenü statt drei neuer Einträge | Das START-Menü hat bis zu 8 Einträge, 10 passen ohne Scrollen auf den Schirm |
| E2 | `GET POKéMON` und `GET ITEM` erst nach Erhalt des Starters | Verhindert einen Softlock, siehe H1 |
| E3 | Auch Attacken der Vorentwicklungen sind wählbar | Sonst fehlen bei 21 Arten Attacken, z. B. AGILITY bei RAICHU |
| E4 | Aktuelle Box voll → nächste freie der 12 Boxen wird aktiv | `G.receiveMon` würde das Pokémon sonst verwerfen |
| E5 | Passt eine Itemmenge nicht ganz in die Tasche, geht die **ganze** Menge in den PC | `G.bag.add` arbeitet ebenfalls nach „alles oder nichts“ |
| E6 | Story-Items und HMs: Menge fest 1 | Mehrere Exemplare haben keine Funktion |
| E7 | Jedes Level 1–100 für jede Art erlaubt | Geprüft: alle 15.100 Kombinationen sind gültig |
| E8 | Tempo gilt nur in einer Positivliste von Szenen | Neue oder unbekannte Szenen laufen automatisch sicher mit ×1 |

## 4. Betroffene Dateien

| Datei | Änderung |
|---|---|
| `src/game/extras.js` | **neu:** Logik, Auswahldialoge, Menü, Tempo-Regel |
| `index.html` | `<script src="src/game/extras.js">` nach `lounge.js`, vor `src/main.js` |
| `src/game/menus.js` | `G.startMenu`: Eintrag `EXTRAS` und Aufruf |
| `src/core/engine.js` | `step(bonus)` und Zusatzschritt in `loop()` |
| `src/game/overworld.js` | `playTime` im Zusatzschritt nicht zählen |
| `tools/extrastest.js` | **neu:** automatische Tests |
| `README.md` | kurzer Abschnitt und Zeile in der Testtabelle |

`tools/headless.js` liest die Skriptliste aus `index.html`; das neue Modul wird dort also automatisch geladen.

### Vorhandene Bausteine

| Baustein | Ort | Hinweis |
|---|---|---|
| `new G.Mon(species, level, { moves })` | `pokemon.js` | Ohne `moves` greift `defaultMoves()` (letzte vier) |
| `G.receiveMon(mon, null)` | `battleflow.js:21` | Fragt nach Spitznamen, dann Team oder Box |
| `G.dexCaught(species)` | `battleflow.js:16` | Pokédex-Eintrag |
| `G.currentBox()`, `G.fixBoxes(S)` | `menus.js` | Box-Zugriff ohne Lücken |
| `G.bag.add / canAdd / has / isKey / desc` | `bag.js` | 20 Plätze, 99 pro Stapel |
| `G.quantity(max)` | `pc.js:132` | Liefert 0 bei Abbruch |
| `G.choose / G.ask / G.say` | `ui.js` | `choose` liefert -1 bei Abbruch |
| `G.engine.run(scene)` | `engine.js` | Öffnet eine Szene und wartet auf ihr Ergebnis |

## 5. Hürden und Lösungen

**H1 – Softlock beim Starter.** `pallet.js:94` stellt fehlende Starter-Bälle nur wieder her, wenn das Team leer ist. Ein vorher erzeugtes Pokémon umgeht diese Rettung.
→ Freischaltung über `G.flag('EVENT_GOT_STARTER')`. Vorher erscheint ein Hinweistext. Das Tempo ist immer verfügbar.

**H2 – Paket erneut abgeben.** `pallet.js:150` prüft nur, ob `OAKS_PARCEL` in der Tasche ist. Nach der Abgabe erneut erzeugt, startet die Szene mit Rivale und Pokédex noch einmal.
→ `OAKS_PARCEL` sperren, sobald `EVENT_OAK_GOT_PARCEL` gesetzt ist. Andere Story-Items: Warnung.

**H3 – Doppelte Basis-Items.** `bag.add` meldet bei vorhandenem Basis-Item Erfolg, ohne etwas hinzuzufügen. Den PC prüft es nicht.
→ Vorher Tasche **und** `G.state.pc` prüfen und „already have“ melden.

**H4 – Unechte Items.** `G.DATA.items` enthält 153 Einträge. Entfernt werden 29:
- 8 Orden, 14 Etagen (`FLOOR_*`), `ITEM_2C`, `ITEM_32`, `TM_definitions`
- `COIN` (Münzen liegen in `state.coins`), `POKEDEX` (ist ein Flag), `SURFBOARD` (unbenutzt), `SAFARI_BALL` (nur in der Safari-Zone sinnvoll)

→ Es bleiben 124. Der Test prüft diese Zahl.

**H5 – ×2 löst nicht alle Tempo-Probleme.** Die Reduktion hilft, ersetzt aber nicht alle Regeln:

| Problem | Durch ×2 gelöst? | Maßnahme |
|---|---|---|
| Limit von 4 Schritten pro Bild | ja, auf üblichen Bildschirmen | Zusatzschritt zählt nicht zum Limit |
| Menüs scrollen zu schnell | nein (gemessen: 21 statt 9 Zeilen pro Sekunde) | Menüs laufen mit ×1 |
| Online-Partner laufen auseinander | nein | Social Zone und Link-Kämpfe mit ×1 |
| Spielzeit zählt doppelt | nein (gemessen: 640 statt 320) | Im Zusatzschritt nicht zählen |
| Musik | kein Problem | Eigene Uhr, bleibt normal schnell |
| Soundeffekte überlappen | weitgehend | Akzeptiert |

**H6 – Eingaben bei zwei Schritten pro Bild.** `input.pressed` gilt genau einen Schritt. Ein Tastendruck wird also nicht doppelt ausgelöst. `G.preStep` (Share-Hinweise) im Zusatzschritt überspringen, sonst verschwinden die Hinweise doppelt so schnell.

**H7 – Lange Listen.** `G.choose` hat keinen Seitensprung; 151 Einträge wären mühsam.
→ Eigener `ListPicker` mit links/rechts für eine Seite sowie Maus-, Touch- und Mausradbedienung.

## 6. Architektur

```js
// src/game/extras.js – öffentliche Schnittstelle
G.extras = {
  itemList(),              // [{ id, cat, story }]            rein
  giveItem(id, n),         // 'bag' | 'pc' | 'have' | 'blocked'   ändert Spielstand
  moveOptions(sp, lv),     // [{ id, lv, from }]              rein
  findMonRoom(),           // 'party' | Box-Index 0–11 | -1 (alles voll)   rein
  menu, getItem, getMon,   // Generatoren mit UI
};
G.turboActive = () => boolean;   // Regel, von der Engine abgefragt
```

Der Schalter liegt in `G.state.options.turbo` und wird dadurch mitgespeichert. Alte Spielstände ohne dieses Feld bleiben gültig (`undefined` = aus). Eine Migration ist nicht nötig.

## 7. Umsetzung

### Phase 0 – Ausgangslage sichern
- Bestehende Tests ausführen und Ergebnisse notieren. Bekannt auf `5aedbfe`:

| Test | Ergebnis |
|---|---|
| `node tools/fuzzbattle.js` | stuck 0, keine Fehler |
| `node tools/pvpfuzz.js` | out of step 0 |
| `node tools/talkfuzz.js` | errors 0, einige gemeldete Hänger |
| `node -r ./tools/pathaudit.js tools/stepfuzz.js` | errors 0, 1 Hänger |
| `node tools/warpcheck.js` | 1 Hinweis (SilphCo11F) |

Teile der Tests sind zufallsgesteuert. Maßstab ist: keine neuen Fehler (`errors 0`), kein neuer reproduzierbarer Hänger.

### Phase 1 – Gerüst und Menü
1. `extras.js` anlegen, in `index.html` einbinden.
2. In `G.startMenu` `EXTRAS` vor `OPTION` einfügen; der Aufruf läuft wie bei den anderen Einträgen über den Text: `else if (it === 'EXTRAS') yield* G.extras.menu();`
3. `menu()` als Schleife: `GET POKéMON`, `GET ITEM`, `SPEED ×2: ON/OFF`, `CANCEL`. Auswahlposition nach jeder Aktion beibehalten.
4. Starter-Sperre (H1) einbauen.
5. `tools/extrastest.js` mit kleinem Assert-Gerüst anlegen; bei Fehlern Exit-Code 1.

**Abnahme:** Menü öffnet und schließt per A/B; ohne Starter erscheint der Hinweis; `scenes` und `scriptRunning` sind danach wieder auf dem Ausgangswert.

### Phase 2 – ListPicker
Szene mit `update(focused)`, `draw(s)`, `done`, `result`. Vorlage für Bedienung und Layout: `G.pokedex` in `menus.js`.

- Optionen: `rows`, `label(row)`, `detail(s, row)` für den rechten Bereich, `sel` als Startposition.
- Hoch/runter mit Umlauf, links/rechts eine Seite ohne Umlauf, A wählt, B bricht ab (`-1`).
- Klicks außerhalb der Liste mit `Pt.consume()` abfangen, sonst werden sie zu A.
- Bei `focused === false` keine Eingaben verarbeiten.

**Abnahme:** Test mit 0, 1, 8 und 151 Einträgen; erster und letzter Eintrag erreichbar; Auswahl nie außerhalb der Liste.

### Phase 3 – Get Item
1. `itemList()` nach H4 filtern und gruppieren:

| Kategorie | Anzahl | Regel |
|---|---|---|
| BALLS | 4 | `/_BALL$/` |
| ITEMS | 40 | übrige |
| STONES | 5 | `/_STONE$/` |
| TM / HM | 55 | `/^(TM\|HM)_/`, Anzeige `TM06 TOXIC` |
| STORY | 20 | `G.bag.isKey(id)` ohne HMs |

2. Logik (Prüfungen vor jeder Änderung):

```js
function giveItem(id, n) {
  const S = G.state, inPc = S.pc.find(e => e.id === id);
  if (id === 'OAKS_PARCEL' && G.flag('EVENT_OAK_GOT_PARCEL')) return 'blocked';
  if (G.bag.isKey(id)) { if (G.bag.has(id) || inPc) return 'have'; n = 1; }
  if (G.bag.add(id, n)) return 'bag';
  if (inPc) inPc.n += n; else S.pc.push({ id, n });
  return 'pc';
}
```

3. Ablauf: Kategorie → Item (mit `G.bag.desc`) → Warnung bei STORY → Menge 1–99 (entfällt bei `isKey`) → Meldung mit Ziel → zurück zur Itemliste.
4. Warntext: `This is a story item. It may skip or confuse events. Take it anyway?` Landet ein Story-Item im PC, darauf hinweisen: Es wirkt erst in der Tasche.

**Abnahme:** 124 Items, keine doppelten Namen; Tasche mit 20 Plätzen → PC; Stapel 95 + 10 → alle 10 im PC, Tasche unverändert; vorhandener PC-Stapel wächst; Basis-Item doppelt → `have`; Paket nach Abgabe → `blocked`; Abbruch auf jeder Stufe ändert nichts.

### Phase 4 – Get Pokémon
1. Artenliste aus `G.DATA.dexOrder[1..151]`. **Nicht** `Object.keys(species)` nutzen: Dort stehen 221 Einträge samt Glitch-Pokémon. Rechts Sprite, Nummer und Typen anzeigen.
2. Platz **vor** der Auswahl prüfen:

```js
function findMonRoom() {
  const S = G.state;
  if (S.party.length < 6) return 'party';
  for (let k = 0; k < 12; k++) {
    const i = (S.box + k) % 12;
    if ((S.boxes[i] || []).length < 20) return i;
  }
  return -1;
}
```

   Bei `-1` mit Meldung abbrechen. Die Funktion ändert nichts; umgeschaltet wird erst bei der Übergabe (Schritt 6). So bleibt ein Abbruch folgenlos.
3. Level 1–100, Startwert 5; hoch/runter ±1, links/rechts ±10. Eigene kleine Szene, da `G.quantity` keinen Startwert kennt.
4. `moveOptions(sp, lv)`, ohne Dubletten:
   - eigene `moves1` und alle `learn`-Einträge bis `lv`
   - rekursiv dasselbe für Vorentwicklungen (über `evos[].to` rückwärts suchen)
   - Obergrenze für Vorentwicklungen: bei `type: 'level'` `min(lv, evo.level)`, sonst `lv`
   - Zyklusschutz über ein Set besuchter Arten
5. Attacken-Dialog: Start mit den Attacken aus `new G.Mon(sp, lv)`. A schaltet um, höchstens vier, mindestens eine. `DONE` bestätigt. Rechts Typ, Stärke, Genauigkeit, AP. Bei vier gewählten verweigert eine fünfte mit Hinweis.
6. Bestätigung mit Art, Level und Attacken, dann:

```js
const room = G.extras.findMonRoom();
if (typeof room === 'number') G.state.box = room;   // Boxwechsel dem Spieler melden
const m = new G.Mon(sp, lv, { moves });
G.dexCaught(sp);
yield* G.receiveMon(m, null);   // Spitzname, dann Team oder Box
```

**Abnahme:** alle 151 Arten auf Level 1, 5, 50, 100 mit 1–4 gültigen, eindeutigen Attacken; Vorschlag entspricht `defaultMoves()` und ist Teil von `moveOptions`; CHARIZARD Lv 50 bietet SCRATCH, GROWL und EMBER zusätzlich an; RAICHU bietet AGILITY auf passendem Level; Team 5 → Team, Team 6 → Box, Box voll → nächste Box, alles voll → keine Änderung; Speichern und Laden erhält alles.

### Phase 5 – Tempo ×2
**Prinzip:** Das Spiel nutzt einen *Fixed Timestep*, jeder Logikschritt entspricht 1/60 s. Für ×2 läuft ein zweiter, gleich großer Schritt. Größere Schritte wären falsch, da Kollisionen und Animationen pro Schritt gerechnet werden.

1. `engine.js`:

```js
function step(bonus) {
  frame++; G.frame = frame;
  G.engine.bonus = !!bonus;
  G.input.update();
  if (G.preStep && !bonus) G.preStep();
  // … Rest unverändert
}
// in loop():
while (acc >= STEP && n < 4) {
  step(); acc -= STEP; n++;
  if (G.turboActive && G.turboActive()) step(true);   // nach jedem Schritt neu prüfen
}
```

   `bonus: false` im Objekt `G.engine` ergänzen. `step()` ohne Argument verhält sich wie bisher; die vorhandenen Testwerkzeuge bleiben gültig.
2. `overworld.js`: `if (S && !G.engine.bonus) S.playTime++;`
3. Regel in `extras.js`:

```js
G.turboActive = function () {
  const S = G.state, top = G.engine.top(), L = G.lounge;
  if (!S || !S.options || !S.options.turbo || !top) return false;
  if (G.ow && G.ow.map && G.ow.map.name === G.socialInternals.ZONE) return false;
  if (L && (L.link || L.net.want)) return false;
  if (top === G.ow || top instanceof G.ui.TextBox) return true;
  return top instanceof G.BattleScene && !top.menu;
};
```

   `G.socialInternals.ZONE` ist die vorhandene Konstante aus `social.js`; keinen zweiten Namen anlegen.
4. Anzeige: kleines `▶▶` in einer Ecke, solange `turboActive()` gilt. `G.postDraw` verketten wie in `share.js:144`, nicht ersetzen. Position so wählen, dass sie keine HP-Anzeige verdeckt.

**Abnahme:** Für den Test die Schleife aus `loop()` nachbilden. Schritte pro Bild: Oberwelt 2, Textbox 2, Kampfanimation 2, Kampfmenü 1, START-Menü 1, Social Zone 1, Titelbild 1. `playTime` wächst wie bei ×1. Ein Tastendruck blättert genau eine Textseite weiter. Schalter überlebt Speichern und Laden.

### Phase 6 – Gesamtprüfung und Doku
1. Alle Tests aus Phase 0 und `node tools/extrastest.js` ausführen.
2. `fuzzbattle` zusätzlich mit nachgebildetem ×2 laufen lassen: keine Hänger.
3. Im Browser (Chromium/Playwright) alle drei Abläufe per Tastatur und einmal per Touch durchspielen; Screenshots auf abgeschnittene Texte prüfen (Auflösung 320×180).
4. README ergänzen.

## 8. Spieleentwicklung: angewandte Best Practices
- **Fester Zeitschritt** statt variabler Schrittweite: reproduzierbares Verhalten bei ×1 und ×2.
- **Datengetrieben:** Arten, Attacken und Items stammen aus `G.DATA`; keine zweite Liste pflegen.
- **Erst prüfen, dann ändern:** Ein Abbruch hinterlässt nie einen halben Zustand.
- **Sichere Voreinstellung:** Tempo ist aus und gilt nur in freigegebenen Szenen.
- **Spielstände bleiben kompatibel:** nur ein optionales Feld kommt hinzu.
- **Gleiche Bedienung** für Tastatur, Gamepad, Maus und Touch.

## 9. Restrisiken
- Story-Items können trotz Warnung Ereignisse überspringen. Empfehlung an Spieler: vorher speichern.
- Der Spielstand liegt im Browser und je Adresse. Bei Wechsel von `file://` zu einem lokalen Server vorher exportieren.
- Das Repository hat keine Lizenz, die Marke gehört Dritten. Den Fork nicht öffentlich hosten.
- Upstream-Änderungen an `engine.js` und `menus.js` können Merge-Konflikte auslösen; der Eingriff ist dort bewusst klein.

## 10. Fertig, wenn
- [x] Alle Abnahmen der Phasen 1–5 sind durch `tools/extrastest.js` abgedeckt und grün
- [x] Bestehende Tests zeigen keine neuen Fehler
- [x] Browserprüfung mit Tastatur und Touch erledigt
- [x] Ein alter Spielstand lädt und speichert fehlerfrei
- [x] README aktualisiert
