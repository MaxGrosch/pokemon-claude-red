# Implementierungsplan: Live-Meldungen und „Wer ist wo?“

**Zielgruppe:** Coding Agent · **Basis:** `d9ddfd0` (`main`)
**Branch:** `feature/familien-live`, ein Commit je Arbeitspaket
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`), PC-Tastatur, Handy, Tablet oder TV
**Status:** geplant, wartet auf Freigabe
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`

## 1. Ziel und Regeln

Jeder erfährt beim Spielen, was die anderen gerade schaffen, und sieht auf der Karte, wo sie sind. Ein Tablet oder TV zeigt dasselbe neben der Bestenliste.

| # | Regel | Quelle |
|---|---|---|
| R1 | Umgesetzt werden nur **Live-Meldungen** (Idee 2) und **„Wer ist wo?“ mit Live-Bestenliste** (Idee 3) | Entscheidung |
| R2 | **Kein Mitspieler erscheint in der Spielwelt.** Verschobene Steine, zerschnittene Bäume, besiegte Trainer und Items bleiben Sache jedes Spiels und werden nie übertragen | Entscheidung |
| R3 | Was von anderen kommt, ist **reine Anzeige**. Es ändert weder Spielstand noch Zufall, Tempo oder Eingaben | folgt aus R2 |
| R4 | Eine Meldung hält das Spiel nie an und braucht keinen Tastendruck. Im Kampf und in Textfenstern wartet sie | Vorschlag |
| R5 | Nur im Familienmodus und nur mit Login. Ohne Server oder WLAN läuft das Spiel unverändert weiter | Vorschlag |
| R6 | Name und Edition stehen dabei wie in der Bestenliste (Account-Name, ROT/BLAU) | Ableitung |
| R7 | Die Rangfolge der Bestenliste zählt weiterhin nur **gesicherte** Stände | besteht |

**Warum R2 das Problem löst:** Eine gemeinsame Welt müsste jede Abweichung abgleichen. Hier geht nur eine Aussage über die Leitung: „ANNA ist auf ROUTE 3“ oder „ANNA hat ROCKO besiegt“. Die ist in jeder Spielwelt gleich wahr.

**Nicht enthalten:** Figuren auf Routen, Emotes, Zuschauen, Familien-Aufgaben, Push-Nachrichten bei geschlossenem Spiel.

## 2. Offene Entscheidungen

| # | Frage | Empfehlung | Alternative |
|---|---|---|---|
| **E1** | Welche Fänge melden? | **Nur besondere:** Starter, legendäre und die Liste in 4.2, dazu Pokédex-Marken (10, 25, 50 …) | Jede neue Art. Das wären bis zu 151 Meldungen je Spiel |
| **E2** | Karte auch auf TV/Tablet? | **Ja**, als fertiges Bild mit Namensschildern | Nur Text „spielt gerade · ROUTE 3“ |
| **E3** | Wo öffnet man die Karte? | **Neuer Eintrag `FAMILIE` im START-Menü**, ab Spielbeginn | Nur in der KARTE, die man erst nach einiger Zeit bekommt |
| **E4** | Abschaltbar? | **Option `NEWS: AN/AUS`** blendet Meldungen aus. Auf der Karte bleibt man sichtbar | Zusätzlich „unsichtbar“ |

Der Plan ist für die Empfehlungen geschrieben.

## 3. Ausgangslage, am Code geprüft

| Befund | Folge |
|---|---|
| `tools/lounge.py` enthält einen vollständigen WebSocket-Server. Er ist fest mit Räumen, Kämpfen und Tausch verbunden | Eigener Kanal, die Frame-Funktionen (`ws_accept`, `ws_frame`, `ws_read`) werden mitbenutzt |
| `shared()` in `tempo.js` schaltet SCHNELL, ×2 und Vorspulen ab, sobald **die Lounge** verbunden ist | Ein eigener Kanal lässt das Tempo unberührt. Das ist der Hauptgrund gegen eine Erweiterung der Lounge |
| `G.achieve(id, kind, data)` in `share.js` läuft bei jedem Orden, Fang, Champ und jeder Pokédex-Marke, genau einmal je Spielstand, und liegt in `S.achievements` | Fertige Quelle für Meldungen. Keine neuen Haken im Spielablauf |
| Mit EXTRAS erzeugte Pokémon zählen nicht für den Pokédex | Sie erzeugen auch keine Meldung |
| `G.townMap` zeichnet Kanto (158×166) und liefert mit `at(name, x, y)` Punkte für alle 36 Außenkarten. Von 225 Karten sind 189 innen | Innen zählt `S.lastOutdoor`, angezeigt wird trotzdem der echte Ortsname |
| Das Kartenbild ist in beiden Editionen identisch (gleicher Hash) | Ein Bild reicht für den TV |
| START-Menü: höchstens 9 Zeilen zu 15 px. Eine zehnte endet bei 168 von 180 px | `FAMILIE` passt genau, danach ist das Menü voll |
| Optionen: 9 Zeilen ab y = 30. Mit einer zehnten wären es 192 px | Menü auf y = 12 schieben |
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

**Welche `kind` gemeldet werden:** `leader`, `elite`, `champion`, `hof`, `starter`, `dex`, `giovanni` und `caught`/`got`/`evolved` für diese Arten:
- legendär: ARTICUNO, ZAPDOS, MOLTRES, MEWTWO, MEW
- besonders: LAPRAS, SNORLAX, EEVEE, PORYGON, DITTO, CHANSEY, TAUROS, SCYTHER, PINSIR, KANGASKHAN, HITMONLEE, HITMONCHAN, AERODACTYL, OMANYTE, KABUTO, DRATINI, DRAGONITE, GYARADOS

Champ und Ruhmeshalle folgen direkt aufeinander. Gemeldet wird nur `hof`, falls beide innerhalb einer Minute kommen.

### 4.3 Server: `tools/live.py`

- **Verbindung:** `Client` mit `account`, `edition`, `name`, Ort und einer Ausgangs-Warteschlange (`maxlen=100`). Ein Thread liest, einer schreibt, Ping alle 20 s. Wer nicht mitkommt, wird getrennt und holt per `since` auf. Ein hängendes Handy bremst so niemanden.
- **Anmeldung:** Browser können bei WebSockets keinen `Authorization`-Header setzen. Deshalb wie in der Lounge ein Einmal-Ticket über `POST /api/lounge/ticket`. Account und Name bestimmt der Server, nie der Client.
- **Mehrere Geräte:** Je Account und Edition ein Eintrag, die jüngste Verbindung gilt. Rot und Blau gleichzeitig sind zwei Einträge.
- **Abwesend:** `away`, sobald der Tab im Hintergrund ist. Nach Verbindungsende bleibt der Eintrag 15 s, damit ein WLAN-Wackler nicht flackert.
- **Grenzen:** 40 Verbindungen, 8 je IP, 16 KB je Nachricht, 60 Erfolge je Account und Stunde.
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

`INSERT OR IGNORE` macht das Melden **idempotent**: Wer nach einem Absturz denselben Orden noch einmal holt, wird nicht doppelt gemeldet. Die Tabelle wird nicht gekürzt, sie wächst nur um einige Dutzend Zeilen je Spiel.

### 4.4 Spiel: `src/game/live.js`

- **Verbinden als Abgleich:** Ein Takt je Sekunde vergleicht Soll und Ist. Soll = Familienmodus, eingeloggt, Spiel geladen. So sind Titelmenü, Editionswechsel, Logout und WLAN-Ausfall ein einziger Fall. Neuer Versuch nach 1 bis 15 s mit Zufallsanteil, damit nach einem Serverneustart nicht alle gleichzeitig kommen.
- **Erfolge:** Ein Wrapper um `G.achieve` stößt das Senden an. Bei jeder Verbindung gehen alle Einträge der letzten 24 h aus `S.achievements` erneut hinaus. Doppelte verwirft der Server. Damit ist die vorhandene Liste zugleich der Postausgang, ein eigener ist nicht nötig.
- **Alter statt Uhrzeit:** `age` in Sekunden, weil Geräteuhren verschieden gehen.
- **Einblendung:** schmaler Streifen oben, 4 s nach echter Uhr, also auch bei ×2 gleich lang lesbar.
  - Sichtbar nur, wenn die Spielwelt die oberste Szene ist, kein Skript läuft und nicht abgeblendet wird.
  - Die eigene Erfolgsmeldung hat Vorrang.
  - Eigene Erfolge und Meldungen älter als 10 Minuten werden nicht eingeblendet, stehen aber in der Liste.
  - Warten mehr als drei, erscheint „4 Neuigkeiten · START: FAMILIE“.
  - In der SOCIAL ZONE unter der Anzeige `ONLINE`, damit sich nichts überdeckt.
- **Ton:** kurzes `blip`, nur ohne STUMM.

**Bildschirm `FAMILIE`:** links die Karte aus `G.townMap.draw`, rechts die Liste.
- Köpfe aus dem Aussehen der Spieler, Rahmen in Rot oder Blau, der eigene blinkt.
- Mehrere am selben Ort stehen nebeneinander, nicht übereinander.
- ↑/↓ oder Antippen wählt einen Spieler, sein Kopf wird hervorgehoben, darunter steht sein Ort.
- SOCIAL ZONE hat keinen Punkt auf der Karte und steht nur in der Liste.
- A wechselt zu den letzten 20 Meldungen, B schließt.
- Ohne Login oder Verbindung steht dort ein Satz, was zu tun ist.

### 4.5 Tafel: `tools/scoreboard.html`

- `watch` beim Öffnen. Jede Zeile zeigt „spielt gerade · ROUTE 3“ oder „gesichert vor 20 min“.
- `board` löst sofort ein Neuladen aus. Ohne Verbindung bleibt es bei der Abfrage alle 10 s, mit Verbindung alle 60 s.
- Neue Bereiche **Karte** und **Neuigkeiten**. Breiter Schirm: neben der Tabelle, Handy: darunter.
- Karte: `kanto.png`, pixelig vergrößert, Namensschilder als HTML darüber. `tools/kanto.js` erzeugt Bild und `kanto.json` (Punkte und deutsche Ortsnamen) aus den Spieldaten. Ein Test vergleicht sie mit dem aktuellen Stand.
- Alles Fremde kommt als `textContent` hinein. Farbe ist nie das einzige Merkmal, Namen und ROT/BLAU stehen immer dabei.
- Hinweis: „Rangfolge nach gesichertem Stand“. Ein gemeldeter Orden erscheint dort erst nach dem SICHERN.

## 5. Arbeitspakete

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| **1** | `tools/live.py`, Route, Tabelle, `changed()` nach `PUT /api/save` | `livetest.py` grün |
| **2** | `src/game/live.js`: Verbindung, Ort, Erfolge | Zwei Browser sehen sich gegenseitig in `who` |
| **3** | Einblendung, Option `NEWS`, Übersetzungen | R3 und R4 im Test belegt |
| **4** | Bildschirm `FAMILIE`, START-Eintrag | per Tastatur und Touch bedienbar, Bilder geprüft |
| **5** | `tools/kanto.js`, Tafel mit Karte und Neuigkeiten | auf 1920×1080, Tablet und iPhone-Profil geprüft |
| **6** | README, `docs/familien-server.md`, alle Suiten | alles grün |

Nach AP 3 ist Idee 2 fertig, AP 4 und 5 ergeben Idee 3.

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
- START-Menü und Optionen passen vollständig auf 180 px.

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
| Meldungen nerven oder verraten zu viel | E1, höchstens vier Sekunden, Sammelmeldung, Option `NEWS` |
| Meldung ohne gesicherten Stand: Orden gemeldet, danach ohne SICHERN beendet | Hingenommen. Die Rangfolge zählt nur Gesichertes, beim zweiten Mal kommt keine doppelte Meldung |
| Handy schläft ein | Nach spätestens 50 s ohne Lebenszeichen trennen, beim Aufwachen neu verbinden |
| Tafel ohne Login zeigt jetzt auch Aufenthaltsorte | Nur im Heimnetz und im Familienmodus, wie die Bestenliste heute |
| Alte Seite nach dem Update | `v` passt nicht: Der Kanal bleibt still aus, das Spiel läuft |

**Zurücknehmen:** `git revert` genügt. Die Tabelle `news` bleibt ungenutzt liegen und stört nicht. Spielstände werden nicht verändert.
