# Umsetzung in Schritten: Live-Meldungen, Familienkarte, TV-Tafel, Autosave

**Zielgruppe:** Coding Agent · **Basis:** `d9ddfd0` (`main`)
**Konzept und Regeln R1–R11:** [`familien-live.md`](familien-live.md). Bei Widerspruch gilt dieses Dokument.
**Status:** Alle Schritte umgesetzt (Teil A auf `feature/familien-live`, Teil B auf `feature/autosave`)

**Abweichungen in Teil A**
- `GET /api/twin` meldet `running` als eigenes Feld statt über `opened`. So kann das Spiel „läuft gerade“ und „wurde um … geöffnet“ unterscheiden.
- Der Sieg gegen den Champ wird nur als Eintrag in die Ruhmeshalle gemeldet, der unmittelbar folgt. Ein Zusammenfassen nach Zeit entfällt.
- Zum Ping schickt der Server eine leere Liste: Skripte sehen Pings nicht und merken sonst erst nach Minuten, dass das WLAN weg ist.
- Die TV-Tafel zeigt weder stärkstes Pokémon noch Speicherzeit, damit Namen und Orte Platz haben. Auf Handy und Tablet stehen beide.
- Der Dauerlauf dauerte 50 s mit 8.453 Nachrichten statt 10 min Spielzeit.

**Abweichungen in Teil B**
- Sichern und Zurückholen liegen in `tools/saves.py`, die Kopien in `tools/history.py`. So lässt sich jede Änderung ohne Server und mit `kill -9` testen.
- `history` hat statt `trainer` und `name` die Spalten `game` und `swaps`, mit demselben Schlüssel wie `played`. Aufbewahrt wird **je Spiel**, dazu die letzten zwei ersetzten Spiele: Sonst hätten zwei Klicks auf Zurückholen ein altes Spiel verdrängt.
- Mehrfaches `SICHERN` an derselben Stelle belegt nur einen Platz. Der jetzige Stand steht nicht in der Liste.
- Neu ist `aside` im `PUT`: Wer den Stand aus dem Account wählt, legt den eigenen vorher als Kopie ab.
- Ging nur die Antwort verloren, ist das kein Konflikt: Das Gerät merkt sich, welche Stände es gesendet hat.
- Kommt ein Autosave an die Reihe und ist schon alles gesendet, sendet er nichts. Sonst entwertete er die Version, mit der gerade getauscht wird. Der Browsertest hat das gefunden.
- `ANDEREN LADEN` lädt die Seite neu und spielt direkt weiter, damit nichts vom alten Spiel übrig bleibt.
- Autosave gibt es nur im Familienmodus und nur mit Account, denn sonst fehlt der Rückweg.
- `family.py` ließ sich nicht beenden, wenn es mit `&` gestartet war. Behoben.

## 1. Kritische Prüfung des Konzepts

Das Konzept wurde gegen den Code getestet, nicht nur gelesen. Zwölf Punkte mussten geändert werden.

### 1.1 Fehler, die schon auf `main` sind

| # | Fund | Nachweis | Schritt |
|---|---|---|---|
| **F1** | **Ein Tausch lässt sich doch verdoppeln.** Der Schutzzähler `swaps` wird nur mit dem *aktuellen* Stand verglichen. Startet man nach dem Tausch ein neues Spiel und sichert es, ist der Zähler weg. Ein Gerät mit einer Kopie von vor dem Tausch darf dann wieder sichern | Am echten Server: danach KADABRA in Rot **und** in Blau. Braucht drei bewusste Schritte, darunter ein bestätigtes Ersetzen | 1 |
| **F2** | **Auf dem Wasser gesichert, danach festgesessen.** `ow.surfing` steht nicht im Spielstand | 25 von 35 zufälligen Wasserstellen auf allen Karten. SURFER erneut einsetzen befreit | 2 |

### 1.2 Fehler im bisherigen Plan

| # | Fund | Änderung |
|---|---|---|
| **P1** | **Autosave löscht die Tauschwarnung.** Jedes Sichern entfernt die Zeile in `opened`. Läuft Blau noch auf dem Handy, würde Rot nach spätestens 30 s nicht mehr gewarnt | Der Live-Kanal weiß, wer gerade spielt. Die Warnung fragt künftig beides. Deshalb kommt Teil A zwingend vor Teil B |
| **P2** | **Bewusstes SICHERN wäre nicht wiederfindbar.** Geplant war, beim Ersetzen den *alten* Stand wegzulegen. Dabei ist unbekannt, ob er bewusst gesichert war | Kopiert wird der *neue* Stand, im Moment des Sicherns, mit seiner Art |
| **P3** | **Frühere Stände wären ein neuer Weg zum Verdoppeln** (wie F1) | Ein Tausch löscht ältere Stände derselben Partie in derselben Transaktion und legt den Stand danach neu ab |
| **P4** | **Meldungen gehen verloren.** Bei jeder Verbindung alles neu zu senden verbraucht bei wackligem WLAN das Stundenlimit | Der Server bestätigt, der Client sendet nur Unbestätigtes. Doppelte zählen nicht zum Limit |
| **P5** | **Doppelte Meldung** bei Fang und späterer Entwicklung zur selben Art | Ein gemeinsamer Schlüssel `mon:ART` für gefangen, erhalten und entwickelt |
| **P6** | **Nach Rückspielen einer Datenbank-Sicherung bleiben Geräte stumm**, weil ihr `since` größer ist als alles Neue | Der Server nennt seine höchste Nummer. Ist `since` größer, beginnt der Client neu |
| **P7** | **Im Titelmenü gilt man als „spielt gerade“.** `G.state` und `G.ow` bleiben dort bestehen, OPTION legt sogar ein leeres Spiel an | Maßgeblich ist, ob `G.ow` in `G.engine.scenes` liegt |
| **P8** | **Fremde Webseiten könnten mithören.** WebSockets kennen keine Same-Origin-Sperre, und die Tafel braucht keinen Login | `Origin` beim Verbinden prüfen, wie [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet) empfiehlt |
| **P9** | **Nach einem Konflikt spielt man stundenlang ohne Autosave** und merkt es nicht | Sofort fragen, welcher Stand gilt. Solange Autosave aus ist, bleibt ein Symbol stehen |
| **P10** | **TV-Maße gelten nur im Vollbild.** Mit Browserleisten bleiben etwa 950 px Höhe. 3 % Rand sind zu knapp, [üblich sind 5 %](https://developer.amazon.com/docs/fire-tv/design-and-user-experience-guidelines.html) | Karte in ganzen Stufen: ×4 ab 1000 px Höhe, ×3 ab 760, sonst ×2. Rand 5 % |

### 1.3 Bestätigt

- **Sichern an beliebiger Stelle ist unkritisch:** 429 zufällige Stellen auf allen Karten gesichert und neu geladen. Der Stand war gleich, bis auf den Glücksautomaten und das Mülleimer-Rätsel in ORANIA CITY. Beide werden auch bei normalem Betreten neu ausgelost.
- **Nichtstun ist erkennbar:** Nach 2 Minuten Stillstand unterscheiden sich nur `playTime` und `savedAt`.
- **Der sichere Moment existiert schon:** In `Overworld.update` liegt direkt hinter `if (p.moving) …` ein Punkt, der nach jedem Schritt und nur ohne Skript, Sperre oder Menü erreicht wird.
- **`PUT /api/save` bleibt der Weg zum Sichern.**

### 1.4 Bewusst hingenommen

- Wer ein legendäres Pokémon besiegt statt fängt, verliert beim Zurückgehen bis zu 10 Minuten, sofern er nicht vorher bewusst gesichert hat.
- BLITZ und STÄRKE müssen nach dem Laden neu eingesetzt werden, wie heute.
- Meldungen verraten, welche Pokémon es gibt. Wer das nicht will, schaltet `NEWS` aus.

## 2. Leitlinien

| Prinzip | Hier konkret |
|---|---|
| **Simulation und Darstellung trennen** | `live.js` liest den Spielzustand und schreibt ihn nie. Es benutzt weder den Zufall noch die Bildzählung des Spiels |
| **Zustand als Ganzes, Ereignisse mit Nummer** | `who` ist immer vollständig, `news` ist nummeriert und wird bestätigt |
| **Idempotent** | Jede Meldung, jedes Sichern und jeder Tausch darf doppelt ankommen |
| **Der Server entscheidet** | Name, Account, Nummer, Zeit und Version kommen nie vom Client |
| **Ausfall ist der Normalfall** | Ohne Kanal keine Wartezeit, kein Dialog, kein Fehler |
| **Eingesetzte Zeit statt Uhr** | Beide Module bekommen `now()` von außen, damit Tests die Zeit steuern |
| **Vorhandenes nutzen** | Keine neue Bibliothek, kein Build. Frames aus `lounge.py`, Karte aus `townmap.js`, Erfolge aus `share.js` |
| **Kleine Schritte** | Nach jedem Schritt ist das Spiel vollständig spielbar und alle Tests sind grün |

**Sperren:** `lounge.LOCK`, `live.LOCK` und die Datenbank-Sperre werden nie ineinander genommen. Ein Test ersetzt sie durch Sperren, die einen Verstoß sofort melden.

## 3. Reihenfolge

```
Vorab      1 Tausch-Lücke ── 2 Surfen
Teil A     3 Server-Kanal ── 4 Client ── 5 Einblendung ── 6 FAMILIE ── 7 Karte als Datei ── 8 TV-Tafel ── 9 Abschluss
Teil B     10 Frühere Stände ── 11 Konflikte ── 12 Autosave ── 13 Abschluss
```

| Merge auf `main` | Branch | Commit |
|---|---|---|
| 1 | `fix/tausch-und-surfen` | je Fehler einer |
| 2 | `feature/familien-live` | einer |
| 3 | `feature/autosave` | einer |

Schritt 1 und 2 sind unabhängig vom Rest und sollten vor dem nächsten Tausch-Abend auf den Laptop.

---

## 4. Vorab: Fehler beheben

### Schritt 1: Zähler übersteht ein neues Spiel (F1)

**Dateien:** `tools/trade.py`, `tools/serve.py`, `tools/tradetest.py`

1. Test zuerst: Ablauf aus F1 am echten Server. Er muss heute fehlschlagen.
2. Tabelle `played (account, edition, trainer, name, swaps, PRIMARY KEY (account, edition, trainer, name))`: höchster Zähler je Partie, unabhängig vom aktuellen Stand.
3. Beim Start einmal aus `saves` füllen, wiederholbar.
4. `swap()` erhöht die Zeile in derselben Transaktion.
5. `outdated()` fragt diese Tabelle statt des alten Standes. `PUT` antwortet wie bisher `409 traded`.

**Falle:** Die 409-Antwort liefert heute den aktuellen Stand mit. Das kann jetzt eine *andere* Partie sein. Der Text muss dann heißen: „Dieses Spiel hat getauscht und wurde ersetzt.“

**Fertig, wenn:** F1 ergibt 409. Die 2.000 Zufallstausche laufen mit eingestreuten neuen Spielen, jedes Pokémon gibt es genau einmal.

### Schritt 2: Surfend laden (F2)

**Dateien:** `src/game/overworld.js`, `src/main.js`, `tools/alltagtest.js`

1. In `G.startGame`, nach `ow.load`: Steht der Spieler auf Wasser, dann `surfing = true` mit passender Figur und Musik.
2. Aus der Position ableiten, nicht speichern. So werden auch alte Stände repariert.

**Falle:** Brücken und Stege. Nur wo `isWater` gilt und `passable` nicht.

**Fertig, wenn:** Laden an allen Wasserstellen aller Karten lässt Bewegung zu, Landstellen bleiben unverändert.

---

## 5. Teil A: Live

### Schritt 3: Server-Kanal

**Dateien:** neu `tools/live.py`, `tools/livetest.py`. Geändert `tools/serve.py`

1. **Trennung:** `live.py` kennt weder `serve.py` noch die Datenbank. Es bekommt beim Start zwei Funktionen: `store(items) → neue Zeilen` und `after(id) → Zeilen`. So bleibt es ohne Server testbar, und kein Import läuft im Kreis.
2. **Tabelle** `news` wie im Konzept 4.3, `INSERT OR IGNORE`, Schlüssel baut der Server (P5).
3. **Handshake** `GET /api/live/ws`: nur Familienmodus, `Origin` gleich `Host` (P8), sonst 403. Fehlt `Origin`, ist es kein Browser: erlaubt.
4. **Nachrichten**, gegenüber dem Konzept ergänzt:

| Nachricht | Zusatz |
|---|---|
| `welcome` (neu) | `{last, news, who}`. `since > last` heißt: von vorn (P6) |
| `did` → `ack` (neu) | `ack` nennt alle angenommenen Schlüssel, auch doppelte und verworfene. Verworfene nie wieder senden (P4) |

5. **Zustellung:** je Verbindung ein Schreib-Thread. `who` und `board` sind Flaggen, keine Warteschlange: Wer langsam ist, bekommt nur den neuesten Stand. `news` wird aus der Datenbank nachgeladen. Dadurch gibt es nichts, was unbegrenzt wachsen kann.
6. **`playing(account, edition)`**: Verbindung offen oder seit höchstens 15 s weg. `GET /api/twin` nutzt es (P1): `opened` ist gesetzt, wenn `playing` **oder** die Zeile existiert. `playing` wird abgefragt, *bevor* die Datenbank-Sperre genommen wird, wie heute `lounge.live`.
7. **`changed()`** nach jedem erfolgreichen `PUT /api/save` und jedem Tausch, erst nach Freigabe der Sperre.

**Fertig, wenn:** `livetest.py` deckt Konzept 6 ab, dazu P1, P4, P5, P6, P8 und die Sperren-Prüfung. Ein Client, der nie liest, verzögert andere um weniger als 100 ms.

### Schritt 4: Client-Verbindung

**Dateien:** neu `src/game/live.js` (in `index.html` nach `trade.js`), `tools/livetest.js`

1. **Zwei Hälften:** `core` (Zustand, Warteregeln, Bündeln, reine Funktionen, läuft ohne Browser) und `net` (WebSocket, nur im Browser). Nur `core` enthält Logik.
2. **Abgleich je Sekunde** mit `setInterval`:
   `soll = Familienmodus && loggedIn && G.engine.scenes.includes(G.ow)` (P7).
   Verglichen werden auch Account, Edition und `trainerId`. Ändert sich etwas: trennen, neu verbinden.
3. **Ort:** `map`, dazu `out`/`x`/`y` für die Karte: draußen die eigene Position, drinnen `lastOutdoor`. Nur bei Änderung, höchstens alle 3 s.
4. **Erfolge:** aus `S.achievements`, letzte 24 h, ohne bestätigte. `age` aus der Differenz der eigenen Uhr, negativ wird 0.
5. **Abbau:** Wartezeit 1, 2, 4, 8, 15 s, jeweils ±30 %. `error: version` heißt: bis zum Neuladen still aus.

**Falle:** `G.achieve` ist schon von anderen Modulen umhüllt und gibt `null` bei Bekanntem zurück. Rückgabewert unverändert durchreichen.

**Fertig, wenn:** zwei Browser stehen gegenseitig in `who`. Titelmenü, Logout und Editionswechsel entfernen den Eintrag.

### Schritt 5: Einblendung und Option `NEWS`

**Dateien:** `live.js`, `menus.js`, `lang/de.js`

1. Zeichnen in `G.postDraw`, Reihenfolge der vorhandenen Umhüllungen beibehalten.
2. **Zeigen nur, wenn:** oberste Szene ist `G.ow`, kein Skript, keine Blende, kein Kartenbanner (`ow.banner`), keine eigene Erfolgsmeldung.
3. **Beginnt währenddessen ein Kampf oder Text:** ausblenden, Restzeit merken, danach weiterzeigen.
4. **Reihenfolge:** große Meldungen vor kleinen, kleine je Spieler gebündelt, 15 s Abstand.
5. **Länge:** Der Streifen fasst rund 280 px. Zu lange Bündel enden mit „und 2 weitere“, nie mitten im Wort.
6. `NEWS` in `OPTIONS`, Voreinstellung AN: `options.news !== false`, damit alte Stände nichts brauchen. Menü auf y = 12.

**Wichtigster Test (R3):** dieselbe aufgezeichnete Partie mit Kampf, Laufen und Menüs, einmal ohne und einmal mit 500 Meldungen. Spielstand, Zufallsfolge und Zahl der Spielschritte müssen gleich sein.

**Fertig, wenn:** Idee 2 läuft zwischen PC und Handy. Bilder jeder Meldungsart sind geprüft.

### Schritt 6: Bildschirm `FAMILIE`

**Dateien:** `live.js`, `extras.js`, `townmap.js`

1. Eigene Szene nach dem Muster von `townMapScreen`, gezeichnet mit `G.townMap.draw`.
2. Köpfe einmal je Aussehen erzeugen und behalten, nicht je Bild. Beim Schließen freigeben.
3. **Gleicher Ort:** nebeneinander, höchstens 4, dann „+2“.
4. Neue `who`-Listen dürfen die Auswahl nicht verschieben. Sie hängt an Account und Edition, nicht an der Zeile.
5. Eintrag in `extras.js` **vor** der Sperre `EVENT_GOT_STARTER`.
6. Leere Zustände: nicht eingeloggt, keine Verbindung, sonst niemand da.

**Fertig, wenn:** mit Tastatur, Maus und Touch bedienbar. Alle 225 Karten haben einen Punkt oder ausdrücklich keinen.

### Schritt 7: Karte als Datei

**Dateien:** neu `tools/kanto.js`, `tools/kanto.png`, `tools/kanto.json`. Geändert `tools/family.py`

1. Aus `G.townMap` ein PNG schreiben, nur mit `zlib` aus Node.
2. `kanto.json`: je Karte Punkt und deutscher Name, dazu die Artennamen aus `de_names.js`.
3. **Beide Dateien einchecken:** Auf dem Laptop läuft nur Python, kein Node.
4. `livetest.js` erzeugt sie im Speicher neu und vergleicht. So veralten sie nicht unbemerkt.
5. `family.py` kopiert sie mit Inhalts-Hash im Namen, sonst zeigt der TV alte Bilder aus dem Zwischenspeicher.

### Schritt 8: TV-Tafel

**Dateien:** `tools/scoreboard.html`, neu `tools/scoreboard.js`

1. Skript aus der HTML-Datei lösen, damit es prüfbar wird.
2. Raster: `@media (min-aspect-ratio: 3/2) and (min-width: 1100px)`, sonst untereinander wie heute.
3. Größen in `vh`, Karte in ganzen Stufen (P10), Rand 5 %, Mindestschrift 24 px bei 1080p. Als Richtwert gelten [20 pt](https://www.oreilly.com/library/view/building-web-apps/9781449307998/ch04.html).
4. Zeilen: bis 5 groß, bis 10 kompakt, darüber blättern.
5. Schilder auf der Karte: feste Reihenfolge, bei Überdeckung nach unten schieben, Linie zum Punkt.
6. **Drei Zustände sichtbar:** live, Abfrage alle 10 s, Server weg. Ein stehen gebliebenes Bild darf nicht aktuell aussehen.
7. `prefers-reduced-motion` beachten. Einbrennschutz: Das Raster verschiebt sich jede Minute um wenige Pixel.

**Fertig, wenn:** Bilder bei 1920×1080, 1920×950, 1280×720, Tablet und iPhone-Profil mit 1, 5, 10 und 14 Zeilen angesehen sind. Nichts überlappt, nichts scrollt im 16:9-Format.

### Schritt 9: Abschluss Teil A

1. `tools/livesync.js`: echter Server, PC, iPhone-Profil und Tafel gleichzeitig. Orden, Serverneustart, Tab schließen, Flugmodus.
2. **Dauerlauf:** 8 simulierte Spieler, 10 Minuten Spielzeit gerafft. Speicher, Threads und offene Verbindungen bleiben konstant.
3. Gegenproben: `UNIQUE`, `Origin`, `ack`, Kampfsperre, Zufallsverbot, `playing` je einmal entfernen.
4. Alle vorhandenen Suiten in beiden Editionen, dazu README und `docs/familien-server.md`.

---

## 6. Teil B: Autosave

### Schritt 10: Frühere Stände

**Dateien:** neu `tools/history.py`. Geändert `serve.py`, `trade.py`, `cloudsave.js`

1. Tabelle `history` wie im Konzept 8.4, zusätzlich `trainer` und `name`.
2. **Was kopiert wird** (P2), immer in der Transaktion des Sicherns:

| Anlass | Kopie | Aufbewahrt |
|---|---|---|
| `SICHERN` | der neue Stand, `manual` | 3 |
| Autosave, letzte Auto-Kopie älter als 10 Minuten | der neue Stand, `auto` | 6 |
| Andere Partie im selben Platz | der **alte** Stand, `replaced` | 2 |
| Zurückholen | der alte Stand, `replaced` | zählt mit |
| Tausch | der Stand **nach** dem Tausch auf beiden Seiten, `trade` | 1 |

3. **Tausch löscht** alle Kopien derselben Partie mit kleinerem Zähler, in derselben Transaktion (P3).
4. `GET /api/history`: Zeit, Art, Ort, Orden, Team, ohne den ganzen Stand. `POST /api/history/restore {id, base}` tauscht auf dem Server, prüft Eigentümer, `base` und `played`.
5. Titelmenü → Spielername → `FRÜHERER STAND`, mit Rückfrage. Danach denselben Weg wie `SPIELSTAND LADEN`.

**Falle:** Läuft das Spiel gerade auf einem anderen Gerät, bekommt dieses beim nächsten Sichern einen Konflikt. Das ist richtig so, siehe Schritt 11.

**Fertig, wenn:** 2.000 zufällige Folgen aus Sichern, Tauschen, Zurückholen und neuem Spiel, mit `kill -9` dazwischen, jedes Pokémon genau einmal zeigen.

### Schritt 11: Konflikte zwischen Geräten

Erst danach kommt Autosave, denn es macht Konflikte vom Sonderfall zum Alltag.

**Dateien:** `cloudsave.js`, `title.js`

1. **Eine Übertragung je Platz:** `SICHERN`, Tausch und Autosave laufen durch dieselbe Reihe. Wartet schon ein Autosave, ersetzt ihn der neuere.
2. **`CONTINUE` bei zwei verschiedenen Ständen:** Hat das Gerät Ungesendetes *und* der Account Neueres, fragen: „DIESES GERÄT, vor 5 min, ROUTE 3“ oder „ACCOUNT, vor 1 min, AZURIA CITY“. Heute lädt das Spiel still den lokalen.
3. **Konflikt im laufenden Spiel** (P9): einmal am nächsten sicheren Punkt fragen: `HIER WEITERSPIELEN` (der andere Stand bleibt unter `FRÜHERER STAND`) oder `ANDEREN STAND LADEN`.
4. **`409 traded`** kennt nur eine Antwort: den richtigen Stand laden.
5. Gibt es nur Ungesendetes und nichts Neueres, wird es beim nächsten Start still nachgesendet.

**Fertig, wenn:** Eine Tabelle mit allen Kombinationen (lokal neu/alt, Account neu/alt, eigen/fremd, getauscht) durchgetestet ist. Kein Fall verliert einen Stand ohne Rückfrage oder Kopie.

### Schritt 12: Autosave

**Dateien:** neu `src/game/autosave.js`, `tools/autosavetest.js`. Geändert `overworld.js`, `fieldmoves.js`, `extras.js`, `menus.js`

1. **Haken** in `Overworld.update`, direkt hinter der Bewegungsprüfung: `if (G.autosave) G.autosave.tick()`. Eine Zeile, kein Timer.
2. **Zustände:** `aus` → `scharf` → `fällig` → `sendet` → `scharf`, dazu `konflikt`. Eine Tabelle mit erlaubten Übergängen, kein Bündel einzelner Schalter.
3. **Scharf** nach `WEITER`, nach bewusstem `SICHERN` oder im neuen Spiel, wenn der Platz auf Gerät **und** Account leer war.
4. **Steine:** `tryPushBoulder` setzt `ow.moved = true`. `Overworld.load` löscht es.
5. **Änderung erkennen:** fertigen JSON-Text ohne `playTime` und `savedAt` mit dem letzten vergleichen.
6. **`writeSave()` von `saveGame()` trennen**, damit Statistik und Ton nur beim bewussten Sichern laufen.
7. **Seite verborgen:** lokal sichern, wenn der Moment sicher ist, dann senden. `keepalive` nur unter 60 KB, denn Browser begrenzen solche Anfragen auf 64 KB. Volle Stände sind genau so groß und werden sonst beim nächsten Start nachgesendet.
8. **Speicher voll oder gesperrt:** einmal sagen, Symbol zeigen, weiterspielen.
9. Limit im Familienmodus auf 600 je Stunde. `auto: true` im `PUT`.
10. `AUTOSAVE` in `EXTRAS`, Voreinstellung AN. Der Schalter gilt je Spielstand.

**Fertig, wenn:** Konzept 8.7 grün ist. Zusätzlich:
- 429 zufällige Stellen erneut, diesmal mit Autosave statt SICHERN, danach **vor und nach** dem Laden dieselben Bewegungen möglich.
- Aufgezeichnete Partie mit und ohne Autosave: gleicher Verlauf, gleicher Zufall.
- Auf dem iPhone-Profil mit vierfach gebremster CPU: kein Bild länger als 16 ms durch das Sichern.

### Schritt 13: Abschluss Teil B

1. `tools/autosavesync.js` im echten Browser: PC → Handy ohne SICHERN, zwei Geräte zugleich, Server aus und an, Tausch während einer langsamen Übertragung.
2. Gegenproben: Steinregel, Scharfstellen, Reihe, Löschen beim Tausch, Änderungsprüfung, `played` beim Zurückholen.
3. `docs/familien-server.md`: Abschnitt „kein automatisches Speichern“ ersetzen, `FRÜHERER STAND` erklären.
4. Sicherung `before-history-…db` beim ersten Start, wie beim Tausch.

---

## 7. Aufwand und Risiko

| Schritt | Umfang | Risiko | Warum |
|---|---|---|---|
| 1 Tausch-Lücke | klein | mittel | Ändert die Prüfung, an der alle Spielstände hängen |
| 2 Surfen | klein | gering | |
| 3 Server-Kanal | mittel | mittel | Threads und Sperren |
| 4 Client | mittel | gering | Fällt bei Fehlern still aus |
| 5 Einblendung | mittel | gering | Reine Anzeige |
| 6 `FAMILIE` | mittel | gering | |
| 7 Karte als Datei | klein | gering | |
| 8 TV-Tafel | mittel | gering | |
| 10 Frühere Stände | mittel | **hoch** | Schreibt Spielstände zurück |
| 11 Konflikte | mittel | **hoch** | Viele Kombinationen |
| 12 Autosave | mittel | **hoch** | Sichert ohne Nachfrage |

**Haltepunkte:** Nach Schritt 2, 9 und 13 wird gefragt und gemergt. Teil B lohnt sich erst, wenn Teil A einen Familienabend überstanden hat, denn P1 verlässt sich auf den Live-Kanal.

## 8. Rückweg

| Teil | Zurücknehmen |
|---|---|
| Vorab | Nicht zurücknehmen, sonst ist F1 wieder offen |
| Teil A | `git revert`. `news` bleibt ungenutzt liegen |
| Teil B | Schalter aus, oder `git revert`. Stände bleiben lesbar, `history` bleibt liegen |
