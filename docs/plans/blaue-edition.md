# Implementierungsplan: Blaue Edition und Editionswechsel

**Zielgruppe:** Coding Agent · **Basis:** `0ed7270` (`main`) · **Branch:** `feature/blaue-edition`
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** umgesetzt
**Merge:** per Squash, also ein Commit auf `main`

Abweichungen bei der Umsetzung:
- Die Account-Fälle aus Abschnitt 6 laufen in einem echten Browser: `tools/editionsync.js` (braucht Playwright). `tools/editiontest.js` prüft den Rest ohne Browser.
- Ein im Spiel gesicherter Stand gehört sofort dem eingeloggten Spieler, auch wenn der Server gerade nicht erreichbar ist. Vorher war er bis zum ersten Hochladen herrenlos.
- Login: Liegt nur in der anderen Edition ein Spielstand, sagt die Meldung das.
- Abfragen von Spielständen brechen nach 8 Sekunden ab, damit ein schlafender Laptop das Titelmenü nicht blockiert.
- Zusätzlich korrigiert: Dem kleinen Font fehlte das É („POK DEX“).

## 1. Ziel

Jeder Spieler kann beide Editionen spielen und zwischen ihnen wechseln. Jede Edition hat pro Account einen eigenen Spielstand.

| # | Anforderung | Quelle |
|---|---|---|
| A1 | Rot und Blau stehen jedem Account offen, ohne zweites Login | Auftrag |
| A2 | Ein Spielstand pro Account **und** Edition, auf Gerät und Server | Auftrag |
| A3 | `EDITIONSWECHSEL` im Titelmenü, Standard ist Rot | Auftrag |
| A4 | Blau hat eigene wilde Pokémon, Spielhallenpreise und Standardnamen | Original |
| A5 | Titelbild mit TURTOK und blauem Schriftzug | Empfehlung |
| A6 | Tausch und Link-Kampf zwischen den Editionen | Empfehlung |
| A7 | Bestehende Spielstände bleiben erhalten und sind Rot | Empfehlung |

**Nicht enthalten:** andere Farben im Spiel, andere Symbole am Spielautomaten, mehrere Spielstände pro Edition, Gelbe Edition.

## 2. Entscheidungen

| Frage | Entscheidung | Grund |
|---|---|---|
| Wo wechselt man? | Nur im Titelmenü, nicht im START-Menü während des Spiels | Dort läuft kein Spiel, also kann kein ungesicherter Fortschritt verloren gehen |
| Was merkt sich das Gerät? | Die zuletzt gewählte Edition, am Anfang Rot. Beim Login und Logout bleibt sie stehen | Niemand muss bei jedem Start neu wählen |
| Bestenliste | Eine Zeile pro Spieler und Edition, mit Kennzeichen ROT oder BLAU | Beide Spielstände zählen, nichts wird vermischt |
| Quiz-Fortschritt (WER IST DAS POKéMON?) | Gehört wie heute zum Spielstand, also pro Edition | Er wird schon jetzt zusammen mit dem Spielstand übertragen |
| Tasten und Touch-Steuerung | Pro Account, für beide Editionen gleich | Hängt am Spieler, nicht am Spiel |
| `POKéMON ERHALTEN` | Weiter alle 151 in beiden Editionen | Zählt ohnehin nicht für Pokédex und Bestenliste |
| Standardnamen in Blau | Spieler BLUE, GARY, JOHN; Rivale RED, ASH, JACK | Wie im Original. Schreibweise wie heute, weil der Glitch-Code diese Namen liest |

## 3. Architektur

Ein Programm, zwei Datensätze. Schon das Original baut beide Module aus einem Quelltext (`IF DEF(_RED)` / `IF DEF(_BLUE)`). Ein zweiter Fork würde jeden Bugfix verdoppeln.

```
src/data/editions.js   erzeugt      Unterschiede: wilde Pokémon, Preise
src/core/edition.js    von Hand     G.edition: Auswahl, Zugriff, Aussehen
src/core/slots.js      von Hand     G.slots: einzige Stelle, die Schlüssel für Spielstände kennt
```

### 3.1 Vier Regeln

1. **Im Spiel zählt `G.state.edition`**, nicht die Auswahl auf dem Gerät. Sonst könnte ein zweiter Tab, der die Edition wechselt, einen roten Spielstand auf den blauen Platz speichern.
2. **Kein `if (blue)` in der Spiellogik.** Unterschiede stehen in Daten, der Code fragt `G.edition` danach.
3. **`G.DATA` wird nie umgeschrieben.** Blau liegt als Schicht darüber: `blue.wild[ort] || G.DATA.wild[ort]`. So kann beim Wechsel nichts von der anderen Edition zurückbleiben.
4. **Fehlt die Edition, ist es Rot.** Das gilt für alte Spielstände, Import-Links, Sicherungsdateien und Browser mit altem Stand im Cache.

### 3.2 Schnittstelle

```js
G.edition.selected()        // 'red' | 'blue': Auswahl auf dem Gerät
G.edition.select(id)        // nur im Titelmenü
G.edition.current()         // G.state ? G.state.edition || 'red' : selected()
G.edition.wild(mapConst)    // Tabelle der laufenden Edition
G.edition.prizes(which)
G.edition.info(id)          // Name, Titel-Pokémon, Logofarben, Standardnamen

G.slots.get(ed, 'save'), .set(...), .del(...)   // Felder: save, wtp, owner
G.slots.parked(ed, accountId)
```

### 3.3 Schlüssel im Browser

| Inhalt | Rot (unverändert) | Blau (neu) |
|---|---|---|
| Spielstand | `pkmn_pixel_red_save` | `pkmn_pixel_blue_save` |
| Quiz | `claudered_wtp` | `claudered_blue_wtp` |
| Besitzer | `claudered_owner` | `claudered_blue_owner` |
| Zurückgelegt | `claudered_parked_<id>` | `claudered_blue_parked_<id>` |
| Auswahl | `claudered_edition` (für beide) | |

Rot behält seine Schlüssel. Im Browser ist deshalb **keine Migration** nötig. `claudered_parked_blue_<id>` wäre falsch: Das kollidiert mit einem roten Account namens `blue_<id>`.

### 3.4 Datenbank

```sql
CREATE TABLE saves (
  account INTEGER NOT NULL,
  edition TEXT NOT NULL DEFAULT 'red' CHECK (edition IN ('red', 'blue')),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account, edition));
```

SQLite kann einen Primärschlüssel nicht ändern. Die Tabelle wird daher neu angelegt, befüllt und umbenannt:

1. Fehlt die Spalte `edition`? Sonst ist nichts zu tun.
2. **Eigene Sicherung** nach `data/backups/` schreiben. Die Tagessicherung reicht nicht, denn sie läuft nur einmal am Tag und kann schon älter sein.
3. In **einer** Transaktion: `saves_new` anlegen, alle Zeilen mit `'red'` kopieren, Anzahl vergleichen, alte Tabelle löschen, umbenennen.
4. Bei einem Fehler alles zurückrollen und den Start mit verständlicher Meldung abbrechen.

### 3.5 Server-Schnittstelle

| Aufruf | Änderung |
|---|---|
| `GET /api/save?edition=blue` | Ohne Angabe Rot, unbekannter Wert ergibt 400 |
| `PUT /api/save?edition=blue` | Wie oben. Widerspricht `save.edition` der Angabe, ergibt das 400 statt einer Speicherung auf dem falschen Platz |
| `POST /api/account/login` | Zusätzlich `saves: {red: Zeit, blue: Zeit}`; `saveAt` bleibt für alte Browserstände |
| `GET /api/scoreboard` | Jede Zeile hat zusätzlich `edition` |

Der Schutz vor Überschreiben (`base`, 409) gilt künftig pro Edition.

## 4. Unterschiede zwischen den Editionen

Geprüft gegen die Disassembly: Für Rot liefert der Konverter genau die Tabellen, die heute im Spiel sind. Blau weicht in 34 Gebieten ab, das sind rund 8 KB.

**Preise in der Spielhalle** (Münzen, Level)

| Theke | Rot (heute) | Blau |
|---|---|---|
| 1 | ABRA 180 Lv9, PIEPI 500 Lv8, NIDORINA 1200 Lv17 | ABRA 120 Lv6, PIEPI 750 Lv12, NIDORINO 1200 Lv17 |
| 2 | DRATINI 2800 Lv18, SICHLOR 5500 Lv25, PORYGON 9999 Lv26 | PINSIR 2500 Lv20, DRATINI 4600 Lv24, PORYGON 6500 Lv18 |

Die TM-Preise sind gleich.

**Nur in einer Edition**, inklusive Entwicklungen:
- **Rot:** RETTAN, ARBOK, MYRAPLA, DUFLOR, GIFLOR, MENKI, RASAFF, FUKANO, ARKANI, SICHLOR, ELEKTEK
- **Blau:** SANDAN, SANDAMER, VULPIX, VULNONA, MAUZI, SNOBILIKAT, KNOFENSA, ULTRIGARIA, SARZENIA, MAGMAR, PINSIR

## 5. Umsetzung

### Phase 1: Spielstände pro Edition, noch ohne Blau
- `src/core/slots.js` anlegen. `menus.js`, `cloudsave.js`, `savetransfer.js` und `wtp.js` greifen nur noch darüber zu. Die viermal vorhandene Konstante `SAVE_KEY` entfällt.
- `newState()` erhält `edition`. `saveGame()` schreibt auf den Platz von `G.state.edition`. `loadSave()` ergänzt Rot, wenn die Angabe fehlt.
- **Fertig, wenn** alle vorhandenen Tests unverändert grün sind.

### Phase 2: Datenschicht
- `tools/convert_data.js`: beide Editionen lesen, `pokedata.js` bleibt Byte für Byte gleich, die Unterschiede gehen nach `src/data/editions.js`. Preise und Level kommen aus `prizes.asm` und `prize_mon_levels.asm`.
- `src/core/edition.js` anlegen.
- Auf `G.edition.wild()` umstellen: `battleflow.js` (1 Stelle) und `glitches.js` (3 Stellen). `mid.js` nutzt `G.edition.prizes()` statt der festen Liste `PRIZES`.
- **Fertig, wenn** Rot dieselben Werte liefert wie vorher und jede blaue Tabelle 10 gültige Einträge hat.

### Phase 3: Server
- Migration, Schnittstelle und Befehl `accounts` (zeigt beide Editionen) in `serve.py`.
- `scoreboard.py`: Der Zwischenspeicher nutzt `(account, edition)` als Schlüssel, sonst zeigt eine Edition die Werte der anderen.
- **Fertig, wenn** eine Datenbank im alten Format nach dem Start alle Spielstände als Rot enthält und ein zweiter Start nichts mehr ändert.

### Phase 4: Account und Abgleich
Das ist der schwierigste Teil, denn `cloudsave.js` kennt bisher genau einen Spielstand pro Browser.

- `own`, `dirty`, `mine`, `install`, `park`, `unpark`, `upload` und `acct.synced` gelten künftig pro Edition. Ein vorhandenes `acct.synced` wird als Rot übernommen.
- **Login:** beide Editionen nacheinander prüfen, am Ende **eine** gemeinsame Meldung. Rückfragen nur, wenn ein Spielstand unklar ist.
- **Logout:** beide Editionen hochladen oder zurücklegen. Ausgeloggt wird erst, wenn beide sicher sind.
- **Editionswechsel:** Der andere Spielstand bleibt auf seinem Platz liegen. Danach gleicht das Spiel die gewählte Edition mit dem Server ab. Ohne Verbindung geht es mit dem Stand auf dem Gerät weiter.
- **Fertig, wenn** alle Fälle aus Abschnitt 6 bestehen.

### Phase 5: Oberfläche
Titelmenü:

```
WEITER                    (nur, wenn diese Edition einen Spielstand hat)
NEUES SPIEL
EDITIONSWECHSEL: ROT
WER IST DAS POKéMON?
SPIELER: MAX
SPIELSTAND KOPIEREN
BESTENLISTE
OPTION
```

- Das Menü hat mit `WEITER` acht Zeilen und muss auf 180 Pixel Höhe passen. Vorher messen, notfalls den Zeilenabstand verringern.
- Die Auswahl zeigt je Edition den Stand, zum Beispiel `BLAUE EDITION: MAX, 3 ORDEN` oder `NOCH KEIN SPIEL`.
- Beim Wechsel ändern sich Logo (`CLAUDE BLUE`), großes Pokémon (TURTOK) und die durchlaufenden Pokémon sofort. Der Zwischenspeicher in `G.titleLogo` braucht dafür die Edition als Schlüssel, und der Schrift fehlt eventuell das `B`.
- `NEUES SPIEL` startet in der gewählten Edition mit deren Standardnamen. `DEFAULT_NAMES` in `glitches.js` hat in Blau die umgekehrte Reihenfolge.
- Die Edition steht im Trainerpass, im Abspann, auf der Share-Karte und in der Bestenliste.
- `SPIELSTAND KOPIEREN`: Die Edition im Spielstand bestimmt den Platz. Der Dialog nennt sie, und nach dem Import wechselt das Spiel dorthin.
- Alle Texte über `G.T` / `G.label` mit Einträgen in `de.js`.

### Phase 6: Tausch
- **Live und Link-Kampf:** keine Änderung. Die Kampfregeln sind gleich, deshalb bleibt `VERSION` in `lounge.py`.
- **Tausch per Link:** Der Posteingang `claudered_social_inbox` gilt für das ganze Gerät und wird heute vom nächsten Spielstand geleert, der den TREFFPUNKT betritt. Mit zwei Editionen kann eine Antwort so im falschen Spielstand landen. Neu: Eine Antwort wird nur übernommen, wenn ihre `id` in `outgoing` steht, sonst bleibt sie mit Hinweis liegen.

### Phase 7: Abschluss
- README, `docs/familien-server.md` und dieser Plan (Status und Abweichungen).
- Alle Tests, Bilder von PC und Smartphone ansehen, Squash-Merge nach Freigabe.

## 6. Tests

Neu ist `tools/editiontest.js`; `tools/familytest.py`, `tools/langtest.js` und der Browsertest werden erweitert.

| Bereich | Prüfung |
|---|---|
| Daten | Rot unverändert; Blau: gültige Arten und Level, je 10 Einträge; Preise; Listen aus Abschnitt 4 |
| Trennung | Zufällige Folge aus Wechseln, Speichern und Laden: Der Platz der anderen Edition bleibt Byte für Byte gleich |
| Zwei Tabs | Tab A spielt Rot, Tab B wählt Blau, Tab A speichert: landet auf Rot |
| Altbestand | Spielstand, Import-Link und Datei ohne Edition werden Rot |
| Migration | Alte Datenbank, leere Datenbank, zweiter Start, Abbruch mittendrin |
| Server | Rot und Blau unabhängig, 409 pro Edition, 400 bei Widerspruch, alter Browserstand ohne Angabe |
| Account | Login und Logout mit zwei Spielständen: beide gleich, einer neuer, beide neuer, Server weg |
| Zwei Spieler | Max und Anna wechseln sich an einem Browser ab, je zwei Editionen: vier getrennte Spielstände |
| Tausch | Rotes Pokémon nach Blau und zurück; Antwort auf ein rotes Angebot in Blau geht nicht verloren |
| Regression | alle vorhandenen Tests; die Zufallstests laufen zusätzlich in Blau |

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Spielstand landet auf dem falschen Platz | Regel 1, Prüfung auf dem Server, Zufallstest |
| Migration beschädigt die Familien-Datenbank | Eigene Sicherung, eine Transaktion, Vergleich der Anzahl |
| Logout verliert die gerade nicht gewählte Edition | Logout behandelt immer beide, eigener Test |
| Browser mit altem Stand im Cache | Ohne Angabe gilt Rot, `saveAt` bleibt erhalten |
| Zurück auf die alte Version | Der alte Server kennt die neue Tabelle nicht. Dafür die Sicherung aus 3.4 zurückspielen; blaue Spielstände gehen dabei verloren |

## 8. Aufwand und Reihenfolge

| Phase | Aufwand | Hängt ab von |
|---|---|---|
| 1 Spielstände pro Edition | mittel | – |
| 2 Datenschicht | klein | 1 |
| 3 Server | mittel | – |
| 4 Account und Abgleich | **groß** | 1, 3 |
| 5 Oberfläche | mittel | 2, 4 |
| 6 Tausch | klein | 1 |
| 7 Abschluss | klein | alle |

Nach Phase 1 verhält sich das Spiel genau wie vorher. Fehler aus dem Umbau fallen so auf, bevor Blau dazukommt.
