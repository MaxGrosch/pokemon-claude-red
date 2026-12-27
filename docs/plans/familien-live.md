# Implementierungsplan: Live-Meldungen, „Wer ist wo?“ und automatisches Sichern

**Zielgruppe:** Coding Agent · **Basis:** `d9ddfd0` (`main`)
**Branches:** Teil A `feature/familien-live`, Teil B `feature/autosave`, ein Commit je Arbeitspaket
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`), PC-Tastatur, Handy, Tablet oder TV
**Status:** geplant, wartet auf Freigabe
**Schritte und kritische Prüfung:** [`familien-live-umsetzung.md`](familien-live-umsetzung.md). Bei Widerspruch gilt jenes Dokument.
**Merge:** nach Freigabe per Squash, je Teil ein Commit auf `main`

## 1. Ziel und Regeln

Jeder erfährt beim Spielen, was die anderen gerade schaffen, und sieht auf der Karte, wo sie sind. Der TV zeigt links die Bestenliste, rechts Karte und Meldungen (Teil A). Das Spiel sichert sich selbst (Teil B, Abschnitt 8).

| # | Regel | Quelle |
|---|---|---|
| R1 | Umgesetzt werden **Live-Meldungen** (Idee 2), **„Wer ist wo?“ mit Live-Bestenliste** (Idee 3) und **automatisches Sichern alle 30 Sekunden** | Entscheidung |
| R2 | **Kein Mitspieler erscheint in der Spielwelt.** Verschobene Steine, zerschnittene Bäume, besiegte Trainer und Items bleiben Sache jedes Spiels und werden nie übertragen | Entscheidung |
| R3 | Was von anderen kommt, ist **reine Anzeige**. Es ändert weder Spielstand noch Zufall, Tempo oder Eingaben | folgt aus R2 |
| R4 | Eine Meldung hält das Spiel nie an und braucht keinen Tastendruck. Im Kampf und in Textfenstern wartet sie | Vorschlag |
| R5 | Nur im Familienmodus und nur mit Login. Ohne Server oder WLAN läuft das Spiel unverändert weiter | Vorschlag |
| R6 | Name und Edition stehen dabei wie in der Bestenliste (Account-Name, ROT/BLAU) | Ableitung |
| R7 | Die Rangfolge der Bestenliste zählt weiterhin nur **gesicherte** Stände | besteht |
| R8 | **Alle Fänge werden gemeldet:** jede Art, die neu im Pokédex eines Spielers ist, ob gefangen, geschenkt oder entwickelt. Das fünfte TAUBSI meldet niemand | Entscheidung, Auslegung siehe 2 |
| R9 | Jeder kann die Meldungen für sich abschalten: START → `OPTION` → `NEWS: AN/AUS` | Entscheidung |
| R10 | Die Familienkarte liegt unter START → `EXTRAS` → `FAMILIE` | Entscheidung |
| R11 | Die Bestenliste ist für **16:9** gebaut: links Tabelle, rechts Karte und Meldungen | Entscheidung |

**Warum R2 das Problem löst:** Eine gemeinsame Welt müsste jede Abweichung abgleichen. Hier geht nur eine Aussage über die Leitung: „ANNA ist auf ROUTE 3“ oder „ANNA hat ROCKO besiegt“. Die ist in jeder Spielwelt gleich wahr.

**Nicht enthalten:** Figuren auf Routen, Emotes, Zuschauen, Familien-Aufgaben, Push-Nachrichten bei geschlossenem Spiel.

## 2. Entscheidungen

| Frage | Entschieden |
|---|---|
| Welche Fänge melden? | Alle (R8) |
| Karte und Meldungen auf dem TV? | Ja, für 16:9 (R11) |
| Wo öffnet man die Karte? | Unter `EXTRAS` (R10) |
| Abschaltbar? | Ja, unter `OPTION` (R9). Auf der Karte bleibt man sichtbar |

**Annahmen, noch nicht besprochen**
- **A1** „Alle Fänge“ heißt jede *neue* Art je Spiel. Jeden einzelnen Fang zu melden wäre auch möglich, das Spiel führt darüber aber heute nicht Buch.
- **A2** Autosave ist an und unter `EXTRAS` abschaltbar. Das bewusste `SICHERN` bleibt.
- **A3** Autosave gibt es nur mit Login, denn frühere Stände liegen auf dem Server.

## 3. Ausgangslage, am Code geprüft

| Befund | Folge |
|---|---|
| `tools/lounge.py` enthält einen vollständigen WebSocket-Server. Er ist fest mit Räumen, Kämpfen und Tausch verbunden | Eigener Kanal, die Frame-Funktionen (`ws_accept`, `ws_frame`, `ws_read`) werden mitbenutzt |
| `shared()` in `tempo.js` schaltet SCHNELL, ×2 und Vorspulen ab, sobald **die Lounge** verbunden ist | Ein eigener Kanal lässt das Tempo unberührt. Das ist der Hauptgrund gegen eine Erweiterung der Lounge |
| `G.achieve(id, kind, data)` in `share.js` läuft bei jedem Orden, Fang, Champ und jeder Pokédex-Marke, genau einmal je Spielstand, und liegt in `S.achievements` | Fertige Quelle für Meldungen. Keine neuen Haken im Spielablauf |
| Mit EXTRAS erzeugte Pokémon zählen nicht für den Pokédex | Sie erzeugen auch keine Meldung |
| `G.townMap` zeichnet Kanto (158×166) und liefert mit `at(name, x, y)` Punkte für alle 36 Außenkarten. Von 225 Karten sind 189 innen | Innen zählt `S.lastOutdoor`, angezeigt wird trotzdem der echte Ortsname |
| Das Kartenbild ist in beiden Editionen identisch (gleicher Hash) | Ein Bild reicht für den TV |
| `EXTRAS` hat heute 4 Zeilen, Platz ist für 10. Vor dem ersten Pokémon sperrt das Menü alles außer den Schaltern | `FAMILIE` und `AUTOSAVE` passen. `FAMILIE` wird von der Sperre ausgenommen |
| Optionen: 9 Zeilen ab y = 30. Mit einer zehnten würde das Menü scrollen | Menü auf y = 12 schieben, dann ist alles sichtbar |
| Die Bestenliste fragt alle 10 s per HTTP und liest nur geänderte Spielstände neu | Bleibt als Rückfallebene. Der Kanal sagt nur „jetzt neu laden“ |

## 4. Architektur

### 4.1 Überblick

```
Spiel ──ws──> /api/live/ws ──> tools/live.py ──> Spiele   (who, news)
  "ich bin hier", "das habe ich geschafft"  └──> Tafel    (who, news, board)
PUT /api/save ──> live.changed() ──────────────────────> Tafel lädt /api/scoreboard neu
```

**Neu:** `tools/live.py`, `src/game/live.js`, `tools/kanto.js` (erzeugt `tools/kanto.png` und `tools/kanto.json`).

**Verworfen**
- **Lounge auf alle Karten ausweiten:** schaltet das Tempo ab, verlangt gleiche Versionen und zieht Tausch und Kampf mit.
- **Server-Sent Events:** für die Tafel ausreichend, das Spiel muss aber auch senden. Zwei Techniken für eine Aufgabe.
- **Meldungen aus gesicherten Ständen ableiten:** fälschungssicher, käme aber erst beim SICHERN, also oft viel zu spät.

### 4.2 Nachrichten

Alle Nachrichten sind JSON. Protokollversion `V = 1`, unabhängig von der Lounge.

| Richtung | Nachricht | Bedeutung |
|---|---|---|
| Spiel → Server | `{t:'hello', v, ticket, since, trainer, look, at}` | Anmeldung. `since` = letzte bekannte Meldung |
| Tafel → Server | `{t:'watch', v, since}` | Nur zusehen, ohne Login |
| Spiel → Server | `{t:'at', map, out, x, y, away}` | Ort, nur bei Änderung, höchstens alle 3 s |
| Spiel → Server | `{t:'did', list:[{kind, sp, cls, n, age}]}` | Erfolge |
| Server → alle | `{t:'who', l:[…]}` | **Vollständige** Liste der Anwesenden, höchstens 1× je Sekunde |
| Server → alle | `{t:'news', l:[{id, name, edition, kind, sp, cls, n, age}]}` | Neue Meldungen |
| Server → Tafel | `{t:'board'}` | Ein Stand wurde gesichert |

- **Zustand statt Änderungen:** `who` ist immer die ganze Liste. Geht eine Nachricht verloren, stimmt die nächste wieder. Bei einer Familie sind das wenige hundert Byte.
- **Ereignisse mit Nummer:** `news.id` ist der Schlüssel der Datenbankzeile. Nach einem Abbruch liefert der Server alles nach `since`, höchstens 30.
- **Keine Texte auf der Leitung:** Übertragen werden nur Kennungen aus festen Listen. Den Satz baut der Empfänger. So kann niemand fremden Text einschleusen, und deutsche Namen bleiben an einer Stelle.

**Gemeldete `kind`:** `leader`, `elite`, `champion`, `hof`, `starter`, `dex`, `giovanni`, `caught`, `got`, `evolved`. Nicht gemeldet: Rivale, Duellturm, Link-Kampf und Tausch.

**Gegen die Meldungsflut**, denn R8 bedeutet bis zu 151 Meldungen je Spiel:
- **Groß** sind Orden, Top Vier, Champ, legendäre Pokémon und Pokédex-Marken. Sie bekommen einen eigenen Streifen und kommen zuerst.
- **Klein** sind alle übrigen Fänge. Mehrere wartende desselben Spielers werden ein Streifen: „ANNA hat 3 neue Pokémon: TAUBSI, RATTFRATZ, RAUPY“.
- Zwischen zwei kleinen Streifen liegen mindestens 15 s.

Champ und Ruhmeshalle folgen direkt aufeinander. Gemeldet wird nur `hof`, falls beide innerhalb einer Minute kommen.

### 4.3 Server: `tools/live.py`

- **Verbindung:** `Client` mit `account`, `edition`, `name`, Ort und einer Ausgangs-Warteschlange (`maxlen=100`). Ein Thread liest, einer schreibt, Ping alle 20 s. Wer nicht mitkommt, wird getrennt und holt per `since` auf. Ein hängendes Handy bremst so niemanden.
- **Anmeldung:** Browser können bei WebSockets keinen `Authorization`-Header setzen. Deshalb wie in der Lounge ein Einmal-Ticket über `POST /api/lounge/ticket`. Account und Name bestimmt der Server, nie der Client.
- **Mehrere Geräte:** Je Account und Edition ein Eintrag, die jüngste Verbindung gilt. Rot und Blau gleichzeitig sind zwei Einträge.
- **Abwesend:** `away`, sobald der Tab im Hintergrund ist. Nach Verbindungsende bleibt der Eintrag 15 s, damit ein WLAN-Wackler nicht flackert.
- **Grenzen:** 40 Verbindungen, 8 je IP, 16 KB je Nachricht, 300 Erfolge je Account und Stunde.
- **Prüfung:** `kind`, `sp`, `cls`, `map` und `out` nur aus bekannten Listen, Zahlen begrenzt. Unbekanntes wird verworfen, die Verbindung bleibt.
- **Nur Familienmodus:** Der öffentliche Server antwortet auf `/api/live/ws` mit 404.
- **Sperren:** `live.LOCK` und die Datenbank-Sperre werden nie gleichzeitig gehalten. Erst Zeile schreiben, dann freigeben, dann verteilen.

Neue Tabelle, vorhandene bleiben unberührt:

```sql
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account INTEGER NOT NULL, edition TEXT NOT NULL,
  trainer INTEGER NOT NULL,  -- ein neues Spiel darf ROCKO erneut melden
  key TEXT NOT NULL,         -- z. B. 'leader:BROCK', baut der Server
  data TEXT NOT NULL, at TEXT NOT NULL,
  UNIQUE (account, edition, trainer, key));
```

`INSERT OR IGNORE` macht das Melden **idempotent**: Wer nach einem Absturz denselben Orden noch einmal holt, wird nicht doppelt gemeldet. Die Tabelle wird nicht gekürzt, sie wächst je Spiel um höchstens einige hundert kurze Zeilen.

### 4.4 Spiel: `src/game/live.js`

- **Verbinden als Abgleich:** Ein Takt je Sekunde vergleicht Soll und Ist. Soll = Familienmodus, eingeloggt, Spiel geladen. So sind Titelmenü, Editionswechsel, Logout und WLAN-Ausfall ein einziger Fall. Neuer Versuch nach 1 bis 15 s mit Zufallsanteil, damit nach einem Serverneustart nicht alle gleichzeitig kommen.
- **Erfolge:** Ein Wrapper um `G.achieve` stößt das Senden an. Bei jeder Verbindung gehen alle Einträge der letzten 24 h aus `S.achievements` erneut hinaus. Doppelte verwirft der Server. Damit ist die vorhandene Liste zugleich der Postausgang, ein eigener ist nicht nötig.
- **Alter statt Uhrzeit:** `age` in Sekunden, weil Geräteuhren verschieden gehen.
- **Einblendung:** schmaler Streifen oben, 4 s nach echter Uhr, also auch bei ×2 gleich lang lesbar.
  - Sichtbar nur, wenn die Spielwelt die oberste Szene ist, kein Skript läuft und nicht abgeblendet wird.
  - Die eigene Erfolgsmeldung hat Vorrang.
  - Eigene Erfolge und Meldungen älter als 10 Minuten werden nicht eingeblendet, stehen aber in der Liste.
  - Warten nach dem Bündeln mehr als drei, erscheint „4 Neuigkeiten · EXTRAS: FAMILIE“.
  - Mit `NEWS: AUS` erscheint nichts. Die Liste unter `FAMILIE` bleibt.
  - In der SOCIAL ZONE unter der Anzeige `ONLINE`, damit sich nichts überdeckt.
- **Ton:** kurzes `blip`, nur ohne STUMM.

**Bildschirm `FAMILIE`** (START → `EXTRAS`): links die Karte aus `G.townMap.draw`, rechts die Liste.
- Köpfe aus dem Aussehen der Spieler, Rahmen in Rot oder Blau, der eigene blinkt.
- Mehrere am selben Ort stehen nebeneinander, nicht übereinander.
- ↑/↓ oder Antippen wählt einen Spieler, sein Kopf wird hervorgehoben, darunter steht sein Ort.
- SOCIAL ZONE hat keinen Punkt auf der Karte und steht nur in der Liste.
- A wechselt zu den letzten 20 Meldungen, B schließt.
- Ohne Login oder Verbindung steht dort ein Satz, was zu tun ist.

### 4.5 Tafel: `tools/scoreboard.html`, für 16:9

```
┌──────────────────────────────────────┬─────────────────────────┐
│ BESTENLISTE                          │ KANTO                   │
│ 1  ANNA  ROT   ●●●●○○○○   34/151     │        [ANNA]           │
│    spielt gerade · ROUTE 9    12:40  │   ·  ·      ·           │
│ 2  TOM   BLAU  ●●●○○○○○   28/151     │ [MAX]    ·     [TOM]    │
│    spielt gerade · AZURIA CITY       │       ·     ·           │
│ 3  MAX   ROT   ●●○○○○○○   19/151     ├─────────────────────────┤
│    gesichert vor 20 min              │ NEUIGKEITEN             │
│ …                                    │ TOM hat ENTON gefangen  │
│                                      │ ANNA hat MISTY besiegt  │
└──────────────────────────────────────┴─────────────────────────┘
```

- **Aufteilung bei 1920×1080:** links 62 %, rechts 38 %. Die Karte wird genau vierfach vergrößert (632×664 px, gestochen scharf), darunter fünf bis sechs Meldungen. Bei 1280×720 zweifach.
- **Kein Scrollen:** Alles passt auf einen Schirm, bis zu 10 Zeilen (5 Personen mit beiden Editionen). Ab 6 Zeilen rückt die Tabelle zusammen, ab 11 blättert sie alle 12 s.
- **Aus 3 m lesbar:** Schrift skaliert mit der Schirmhöhe, bei 1080p nie unter 24 px. 5 % Rand, weil manche TVs das Bild beschneiden.
- **Neue Meldung:** wird 5 s hervorgehoben, ohne Ton. Der Spieler leuchtet dabei auf der Karte auf.
- **Ab Seitenverhältnis 3:2 und 1100 px Breite.** Tablet hochkant und Handy zeigen alles untereinander.
- **Ältere TV-Browser:** keine Syntax jünger als etwa 2020. Fehlt WebSocket, bleibt die Abfrage.
- **Bildschirmschoner:** Eine Webseite kann ihn nur über HTTPS unterdrücken, im Heimnetz läuft HTTP. Die Anleitung sagt, dass man ihn am TV ausschaltet. Am besten den Laptop per HDMI anschließen, Taste F11.

**Technik**
- `watch` beim Öffnen. `board` löst ein Neuladen aus, höchstens alle 5 s. Ohne Verbindung bleibt es bei der Abfrage alle 10 s, mit Verbindung alle 60 s.
- `tools/kanto.js` erzeugt `kanto.png` und `kanto.json` (Punkte und deutsche Ortsnamen) aus den Spieldaten. Ein Test vergleicht sie mit dem aktuellen Stand. Namensschilder liegen als HTML darüber und weichen einander aus.
- Alles Fremde kommt als `textContent` hinein. Farbe ist nie das einzige Merkmal, Namen und ROT/BLAU stehen immer dabei.

## 5. Arbeitspakete

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| **1** | `tools/live.py`, Route, Tabelle, `changed()` nach `PUT /api/save` | `livetest.py` grün |
| **2** | `src/game/live.js`: Verbindung, Ort, Erfolge | Zwei Browser sehen sich gegenseitig in `who` |
| **3** | Einblendung, Option `NEWS`, Übersetzungen | R3 und R4 im Test belegt |
| **4** | Bildschirm `FAMILIE`, Eintrag unter `EXTRAS` | per Tastatur und Touch bedienbar, Bilder geprüft |
| **5** | `tools/kanto.js`, Tafel mit Karte und Neuigkeiten | auf 1920×1080, 1280×720, Tablet und iPhone-Profil geprüft, mit 1, 5, 10 und 14 Zeilen |
| **6** | README, `docs/familien-server.md`, alle Suiten | alles grün |

Nach AP 3 ist Idee 2 fertig, AP 4 und 5 ergeben Idee 3. Teil B folgt danach als AP 7 bis 10, siehe 8.6.

## 6. Tests

**`tools/livetest.py`** (Server)
- Ticket fehlt, ist verbraucht oder abgelaufen. `watch` darf nichts senden.
- Doppelte Erfolge, neues Spiel mit gleichem Orden, `since` nach Abbruch, Neustart des Servers.
- Zwei Geräte, ein Account. Rot und Blau gleichzeitig. 15 s Nachlauf.
- Unsinn: falsche Typen, riesige Zahlen, unbekannte Karten, HTML im Namen, 17 KB.
- Ein Client, der nie liest, bremst die anderen nicht.
- 20 Clients gleichzeitig mit Speichern und Melden: keine Verklemmung.
- Ohne Familienmodus 404.

**`tools/livetest.js`** (Spiel ohne Browser)
- **Wichtigster Test, R3:** dieselbe Partie mit gleichem Startwert einmal ohne und einmal mit einem Dauerfeuer an Meldungen. Spielstand und Zufallsfolge müssen identisch sein, das Tempo auch.
- Warteregeln für Kampf, Text und Blende, Sammelmeldung, eigene Meldung zuerst, Altersgrenze.
- Alle `kind` ergeben einen deutschen Satz, der in den Streifen passt, auch bei 10 Zeichen langen Namen.
- Jede der 225 Karten ergibt einen Kartenpunkt oder ausdrücklich „ohne Punkt“.
- `EXTRAS` und Optionen passen vollständig auf 180 px. `FAMILIE` geht auch vor dem ersten Pokémon.
- 40 Fänge in kurzer Zeit: gebündelt, große Meldungen zuerst.

**`tools/livesync.js`** (echter Server, echte Browser)
- PC und iPhone-Profil: Orden auf dem einen, Meldung auf dem anderen, Zeile auf der Tafel.
- Server beenden und neu starten: Spiel läuft weiter, Meldung kommt nach.
- Tab schließen, Editionswechsel, Logout, Handy im Hintergrund.
- SICHERN aktualisiert die Tafel ohne Wartezeit.

**Gegenproben:** `UNIQUE` entfernt, Ticketprüfung entfernt, Zufall in der Einblendung benutzt, Meldung im Kampf erlaubt, Warteschlange unbegrenzt. Jede muss auffallen.

Danach alle vorhandenen Suiten in beiden Editionen, parallel in Teilen.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Meldungen nerven oder verraten zu viel | Bündeln, Abstand 15 s, höchstens vier Sekunden, Option `NEWS` |
| Meldung ohne gesicherten Stand: Orden gemeldet, danach ohne SICHERN beendet | Mit Teil B selten. Die Rangfolge zählt nur Gesichertes, beim zweiten Mal kommt keine doppelte Meldung |
| Handy schläft ein | Nach spätestens 50 s ohne Lebenszeichen trennen, beim Aufwachen neu verbinden |
| Tafel ohne Login zeigt jetzt auch Aufenthaltsorte | Nur im Heimnetz und im Familienmodus, wie die Bestenliste heute |
| Alte Seite nach dem Update | `v` passt nicht: Der Kanal bleibt still aus, das Spiel läuft |

**Zurücknehmen (Teil A):** `git revert` genügt. Die Tabelle `news` bleibt ungenutzt liegen und stört nicht. Spielstände werden nicht verändert.

---

## 8. Teil B: Automatisch sichern

### 8.1 Kurzantwort

**Alle 30 Sekunden automatisch sichern geht gut**, die Kosten sind winzig. Der WebSocket ist dafür aber weder nötig noch der bessere Weg. Das Risiko liegt nicht in der Technik, sondern im einzigen Spielstand: Heute kann man neu laden, wenn etwas schiefging. Mit Autosave ist der Fehler nach 30 Sekunden mitgesichert. Deshalb war es im Paket „Komfort und Kampf“ gestrichen. Tragbar wird es erst mit **früheren Ständen** (8.4).

### 8.2 Gemessen

| | Wert |
|---|---|
| Größe eines Standes | 3 KB am Anfang, 64 KB mit allen 151 Arten |
| Sichern im Spiel, voller Stand | rund 0,2 ms, ein Bild dauert 16 ms (Container, Handy langsamer) |
| Schreiben in die Datenbank | rund 1 ms (Container, Laptop langsamer) |
| **Auf dem Meer sichern und neu laden** | **Der Spieler steht fest**, bis er wieder SURFER einsetzt. Betrifft schon heute das normale SICHERN |
| **Stein verschieben, sichern, neu laden** | **Der Stein liegt wieder am Anfang.** Der Spieler kann dadurch eingeschlossen sein |

### 8.3 Einwände und Antworten

| # | Einwand | Antwort |
|---|---|---|
| 1 | **Kein Zurück mehr:** MEWTU besiegt statt gefangen, falsches Pokémon freigelassen, falsche Entwicklung. Für Karmesin/Purpur raten Ratgeber genau deshalb, Autosave vor Legendären [auszuschalten](https://game8.co/games/Pokemon-Scarlet-Violet/archives/394377) | Frühere Stände (8.4), Schalter `AUTOSAVE` |
| 2 | **Ein einziger Platz ist ein bekannter Fehler:** Wird in einer aussichtslosen Lage gesichert, ist das Spiel verloren. Empfohlen werden [mindestens zwei wechselnde Dateien](https://developers.meta.com/horizon/documentation/native/ps-save-game-best-practices/) | Frühere Stände |
| 3 | **Starre 30 Sekunden treffen den falschen Moment:** Kampf, Dialog, Sprung | Nach 30 s wird es *fällig*. Geschrieben wird erst im nächsten sicheren Moment |
| 4 | Verschobene Steine | Kein Autosave, bis man die Karte verlässt |
| 5 | Surfen | Fehler beheben: Wer beim Laden auf Wasser steht, surft. Hilft auch alten Ständen |
| 6 | **Zwei Geräte mit demselben Spiel** würden sich gegenseitig überschreiben | Der Server lehnt veraltete Stände schon heute ab (409). Das ältere Gerät hört auf und sagt es. Autosave erzwingt nie |
| 7 | **NEUES SPIEL** würde den alten Stand nach 30 s still ersetzen | Autosave beginnt erst nach `WEITER`, nach dem ersten bewussten `SICHERN`, oder wenn es keinen Stand gab |
| 8 | Der Server erlaubt 120 Sicherungen je Stunde. **30 Sekunden schöpfen das genau aus**, SICHERN würde abgelehnt | Im Familienmodus 600 |
| 9 | Handy wechselt die App: Der letzte Moment fehlt | Beim Verbergen der Seite sofort lokal sichern. Dafür ist `visibilitychange` [verlässlicher als `beforeunload`](https://igvita.com/2015/11/20/dont-lose-user-and-app-state-use-page-visibility). Mitten im Kampf gilt der Stand davor |

**Was besser wird**
- Leerer Akku oder geschlossener Tab kosten meist höchstens 30 Sekunden, nach einem Kampf entsprechend mehr.
- Vom PC aufs Handy wechseln geht ohne vorheriges SICHERN.
- Orden zählen fast sofort in der Bestenliste (R7).
- Die Lücke beim Tausch schließt sich weitgehend: Wer weiterspielt, wird gesichert.
- **Geändert:** Die eigene andere Edition steht auch ohne SICHERN in der SOCIAL ZONE, wenn man das Spiel dort verlässt.

### 8.4 Frühere Stände

Der Server legt beim Sichern eine Kopie ab:

| Art | Aufbewahrt |
|---|---|
| Bewusst mit `SICHERN` | die letzten 3 |
| Automatisch | alle 10 Minuten einer, die letzten 6 |
| Ersetzter Stand, etwa durch NEUES SPIEL oder Zurückholen | die letzten 2 |
| Direkt nach einem Tausch | der letzte |

```sql
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account INTEGER NOT NULL, edition TEXT NOT NULL,
  trainer INTEGER NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL,  -- 'manual' | 'auto' | 'replaced' | 'trade'
  data TEXT NOT NULL, at TEXT NOT NULL);
```

- Die Kopie entsteht in **derselben Transaktion**, in der gesichert wird.
- Titelmenü → Spielername → `FRÜHERER STAND`: Liste mit Uhrzeit, Ort, Orden und Art. Der verdrängte Stand kommt selbst in die Liste, das Zurückholen ist also umkehrbar.
- **Tausch bleibt sicher:** Stände von vor einem Tausch haben einen kleineren Zähler `swaps`. Der Tausch löscht sie in derselben Transaktion. Sonst ließen sich Pokémon verdoppeln.
- **Platz:** höchstens 12 × 64 KB je Spiel, bei 8 Personen mit beiden Editionen rund 12 MB. Die Tageskopien wachsen entsprechend mit.

### 8.5 Ablauf

**Warum weiter HTTP statt WebSocket?** `PUT /api/save` hat alles, was Sichern braucht: genau eine Antwort je Anfrage, Versionsprüfung, 409 bei Konflikt. Über den WebSocket müsste man das nachbauen, und ein großer Stand hielte die kleinen Live-Nachrichten auf. Außerdem funktioniert Sichern so auch, wenn der Live-Kanal ausfällt. Dieser meldet nur, *dass* gesichert wurde.

**Fällig** wird Autosave 30 s nach dem letzten Sichern (echte Uhr) sowie nach Kampfende und Kartenwechsel, dann mit mindestens 10 s Abstand.

**Sicher** ist nur, wenn alles gilt:
- Spielwelt oben, kein Skript, keine Blende, Spieler steht, kein erzwungener Weg
- kein verschobener Stein auf dieser Karte, `G.glitch.blocked()` ist falsch
- mindestens ein Pokémon im Team, und `validSave` nimmt den Stand an

**Ablauf**
1. Hat sich außer Spielzeit und Zeitstempel nichts geändert: nichts tun. Ein liegen gelassenes Handy schreibt nicht.
2. Vor dem Schreiben prüfen, ob der Stand im Browser noch der eigene letzte ist. Sonst war ein anderer Tab dran: aufhören, einmal sagen.
3. Lokal schreiben, sofort.
4. An den Server senden, höchstens alle 30 s, mit `auto: true` und nie mit `force`. Das Spiel läuft weiter.
5. `SICHERN` und Tausch warten auf eine laufende Übertragung. Sonst bekämen sie einen Konflikt mit sich selbst.
6. **409:** Autosave auf diesem Gerät aus. Meldung: „Dieses Spiel läuft auf einem anderen Gerät weiter.“ Das bewusste SICHERN fragt dann wie heute.
7. **Server weg:** lokal weitersichern, nach 2 Minuten einmal hinweisen, später nachsenden.

**Anzeige:** kleines Diskettensymbol unten rechts, eine Sekunde, ohne Ton.
**Schalter:** START → `EXTRAS` → `AUTOSAVE: AN/AUS`.

### 8.6 Arbeitspakete Teil B

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| **7** | Surf-Fehler beim Laden beheben, **als eigener Commit vorweg** | Laden auf jeder Wasserkarte: Spieler kann sich bewegen |
| **8** | `history`, Limit, `auto`, `FRÜHERER STAND` | Servertests grün |
| **9** | `src/game/autosave.js`, Übertragung nacheinander, Schalter, Symbol | Spieltests grün |
| **10** | Browsertests, `docs/familien-server.md` (dort steht „kein automatisches Speichern“) | alles grün |

AP 8 kommt bewusst vor AP 9: Es gibt nie einen Stand mit Autosave, aber ohne Rückweg.

### 8.7 Tests Teil B

**`tools/autosavetest.js`** (Spiel ohne Browser)
- An 500 zufälligen Stellen automatisch sichern, neu laden, weiterspielen: Zustand gleich, Spieler kann sich bewegen.
- Nie in Kampf, Text, Menü, Blende, Sprung, nach verschobenem Stein, ohne Pokémon.
- NEUES SPIEL bei vorhandenem Stand: nach 5 Minuten unverändert.
- Dieselbe Partie mit und ohne Autosave: gleicher Zufall, gleicher Verlauf.

**`tools/familytest.py`, `tools/tradetest.py`** (Server)
- Aufbewahrung nach 1.000 Sicherungen, Zurückholen und wieder zurück, `kill -9` dazwischen.
- **2.000 Zufallstausche, jetzt mit Autosave und Zurückholen dazwischen:** Jedes Pokémon gibt es genau einmal.
- 8 Spieler, je 120 Autosaves je Stunde plus SICHERN: keine Ablehnung.

**`tools/autosavesync.js`** (echte Browser)
- Zwei Geräte, dasselbe Spiel: Das ältere hört auf, nichts wird überschrieben.
- SICHERN und Tausch während einer langsamen Übertragung.
- Server aus und wieder an. Handy im Hintergrund. PC → Handy ohne SICHERN.

**Gegenproben:** Steinregel, NEUES-SPIEL-Schutz, Warteschlange, `swaps`-Prüfung beim Zurückholen und Änderungsprüfung je einmal entfernen. Jede muss auffallen.

### 8.8 Zurücknehmen

Schalter aus genügt im Alltag. `git revert` entfernt Autosave ganz, die Tabelle `history` bleibt ungenutzt liegen. Stände bleiben lesbar, ihr Format ändert sich nicht.
