# Implementierungsplan: Tausch absichern und „Dein anderes Ich“

**Zielgruppe:** Coding Agent · **Basis:** `9cc1148` (`main`)
**Branch:** `feature/editionstausch`, ein Commit je Arbeitspaket
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`), PC-Tastatur und Handy
**Status:** umgesetzt auf `feature/editionstausch`, wartet auf Freigabe
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`

## 1. Ziel und Regeln

Wer beide Editionen spielt, tauscht mit sich selbst: Blau in der SOCIAL ZONE speichern, zu Rot wechseln, dort die Figur von Blau ansprechen. Außerdem kann kein Tausch mehr ein Pokémon verdoppeln oder verlieren.

| # | Regel | Quelle |
|---|---|---|
| R1 | Die andere Edition erscheint als Figur, wenn ihr **letzter Spielstand in der SOCIAL ZONE** liegt. Sonst ist sie nicht da | Entscheidung |
| R2 | Getauscht wird nur in der SOCIAL ZONE | Entscheidung |
| R3 | Auswahl auf beiden Seiten nur aus dem **Team**, nicht aus den Boxen | Entscheidung |
| R4 | Immer 1:1, kein Verschenken, keine Levelgrenze | Entscheidung |
| R5 | Eier sind ausgeschlossen, geschlüpfte Pokémon nicht | Entscheidung |
| R6 | Der Server ändert beide Spielstände in **einer Datenbank-Transaktion** | Entscheidung |
| R7 | Das Pokémon für die andere Edition liegt sofort in deren Team und entwickelt sich, sobald sie das nächste Mal geladen wird | Entscheidung |
| R8 | Das Pokémon für die laufende Edition entwickelt sich direkt nach dem Tausch, wie heute | Ableitung |
| R9 | Ein Pokémon wandert unverändert: EP, KP, Status, AP, Fleiß- und DV-Werte, Spitzname, OT, Kennzeichen `extra` | Vorschlag 1 |
| R10 | Auch der Live-Tausch zwischen zwei Spielern läuft über R6 | Vorschlag 1 |

**Annahmen, die noch nicht besprochen sind**
- **A1 Speichern:** Ein Tausch speichert das laufende Spiel. Das Spiel sagt es vorher.
- **A2 Login:** Live-Tausch und Tausch mit dir selbst brauchen auf beiden Seiten einen Login. Ohne Account gibt es auf dem Server keinen Spielstand, den er ändern könnte.
- **A3 Entwicklung nicht abbrechbar:** Beim Ankommen lässt sie sich nicht mit B stoppen. Heute geht das beim Live-Tausch, man bekommt die Entwicklung dann aber nie wieder angeboten.
- **A4 Keine Heilung:** Heute heilt der Tausch nebenbei. Mit R9 fällt das weg.

**Nicht enthalten:** Kampf gegen das andere Ich, gemeinsame Box, Tausch-Item, Gehorsam nach Orden. Der Tausch per Link (`TRADE CORNER`) bleibt ein Austausch von Kopien und kann technisch nicht atomar sein. Er bekommt nur R9 für die EP.

**Bei der Umsetzung geändert**
- **`opened` ist eine eigene Tabelle** statt einer neuen Spalte in `saves`. So bleibt die Tabelle mit den Spielständen unberührt.
- **Alter Stand heißt: kleinerer `swaps`-Wert**, nicht nur ein anderer. Muss die Datenbank einmal aus einer Sicherung zurück, können Geräte mit neuerem Stand trotzdem speichern.
- **`POST /api/trade/live` und `/cancel`** heißen im Feld `op` statt `mid`, wie bei `/self`.
- **`CONTINUE` holt vorher den Stand aus dem Account**, höchstens drei Sekunden lang. Sonst könnte ein Gerät, dessen Titelbild noch offen war, den Stand von vor dem Tausch laden.
- **Die Figur versperrt nie den Weg**, wie die anderen Spieler in der SOCIAL ZONE.
- **Antwortet der Server zehn Sekunden nicht**, geht es mit B zum Titelmenü. Der Account weiß, wie der Tausch ausging.

## 2. Ausgangslage, nachgestellt

Ein Account, zwei Fenster, Rot und Blau in der SOCIAL ZONE, KADABRA gegen ALPOLLO:

| Befund | Ursache |
|---|---|
| Der Live-Tausch geht zwischen den Editionen, beide entwickeln sich | – |
| Speichert nur Rot und beide laden neu, ist KADABRA weg und ALPOLLO doppelt da | Der Tausch passiert nur im Arbeitsspeicher beider Browser (`doTrade` in `lounge.js`) |
| 22.260 EP werden zu 21.760 | `monOut`/`monIn` in `social.js` übertragen das Level, aber keine EP |
| KP 5 werden zu voll | `monIn` heilt |

Was schon da ist und genutzt wird:
- Ort und Position stehen im Spielstand (`map`, `x`, `y`). R1 braucht also **kein neues Feld**.
- `updated_at` ist pro Spielstand eindeutig und dient als Version (409 bei Konflikt).
- `monOut`/`monIn` bleiben für Link-Kämpfe, Links und Vorschau.

## 3. Architektur

### 3.1 Grundidee: ein Baustein für beide Wege

```
Tausch mit dir selbst                 Live-Tausch
Figur ansprechen, je 1 wählen         wie heute: anbieten, antworten, bestätigen
          │                                   │
   Rot speichert auf dem Server       beide speichern auf dem Server
          └───────────────┬───────────────────┘
              swap(op, Seite A, Seite B)       tools/trade.py
              eine Transaktion, zwei Spielstände
                          │
        jede Seite übernimmt ihren neuen Stand, dann arrive()
```

Der Client schickt **nie ein Pokémon**, sondern nur: welcher Spielstand, welche Version, welcher Platz im Team. Der Server verschiebt die JSON-Objekte zwischen den gespeicherten Ständen. Daraus folgt R9 von selbst.

### 3.2 Server: `tools/trade.py` (neu)

Reine Logik ohne HTTP, damit sie einzeln testbar ist.

```python
side = {'account': 7, 'edition': 'red', 'at': '<updated_at>', 'slot': 0}
swap(db, op, a, b) -> {'state': 'done', ...} | {'state': 'refused', 'why': ...}
```

Ablauf, unter `lock` aus `serve.py`:
1. `BEGIN IMMEDIATE`
2. Steht `op` schon in `trades`? Dann das gespeicherte Ergebnis zurückgeben (**Idempotenz**).
3. Beide Zeilen lesen. `updated_at` muss je Seite passen, sonst `stale`.
4. Prüfen: beide Spielstände verschieden, `map == 'SocialZone'`, `slot` gültig, kein Ei. Sonst `not_here`, `bad_slot` oder `egg`.
5. Pokémon tauschen. Ankommende erhalten `arrived: {op, from, gave}`, abgehende verlieren ein altes `arrived`.
6. In beiden Ständen `swaps` um 1 erhöhen, beide mit neuem `updated_at` schreiben.
7. Zeile in `trades` schreiben, `COMMIT`. Bei jeder Ausnahme `ROLLBACK`.

```sql
CREATE TABLE IF NOT EXISTS trades (
  op TEXT PRIMARY KEY, at TEXT NOT NULL,
  a_account INTEGER NOT NULL, a_edition TEXT NOT NULL, a_mon TEXT NOT NULL,   -- was A abgegeben hat
  b_account INTEGER NOT NULL, b_edition TEXT NOT NULL, b_mon TEXT NOT NULL);
```

Die Tabelle ist zugleich das Protokoll: Damit lässt sich ein Tausch später nachvollziehen. Sie ist nur eine Ergänzung, bestehende Daten werden nicht umgebaut. Zeilen bleiben erhalten, es sind wenige hundert Byte.

### 3.3 API

| Aufruf | Zweck |
|---|---|
| `GET /api/twin?edition=red` | Liefert die **andere** Edition des Accounts: `{name, edition, look, x, y, at, party, opened}`, oder `{twin: null, why: 'none' \| 'elsewhere' \| 'live'}`. Nur das Team, nicht der ganze Spielstand |
| `POST /api/trade/self` | `{op, edition, at, slot, twin: {at, slot}}` → `swap` |
| `POST /api/trade/live` | `{mid, edition, at, slot}`. Der erste Aufruf bekommt `waiting`, mit dem zweiten läuft `swap`. Wiederholen ist erlaubt und ändert nichts |
| `POST /api/trade/cancel` | `{mid}` → verbindlich `cancelled` **oder** `done`, nie „weiß nicht“ |
| `POST /api/lounge/ticket` | Einmal-Ticket (60 s) für die Lounge, siehe 3.5 |
| `POST /api/opened?edition=red` | Beim Laden eines Spiels, siehe 3.6 |

- Alle Aufrufe brauchen den Login. Account und Partner bestimmt der Server, nie der Client.
- `done` enthält den eigenen neuen Spielstand samt Version. Bei `trade/self` zusätzlich den der anderen Edition.
- Eigenes Limit: 60 Tausche pro Stunde und Account.

### 3.4 Schutz vor alten Kopien

Das ist die wichtigste Falle: Hat ein anderes Gerät noch einen Blau-Stand von **vor** dem Tausch, würde „Ersetzen? Ja“ beim Speichern das getauschte Pokémon zurückholen. Es wäre doppelt da.

- Jeder Spielstand hat den Zähler `swaps` (fehlt er, gilt 0). Nur `swap` erhöht ihn.
- `PUT /api/save` lehnt mit 409 `traded` ab, wenn der neue Stand zum **selben Spiel** gehört (gleiche `trainerId` und gleicher Name) und einen anderen `swaps`-Wert hat. **Auch mit `force`.**
- Ein `NEUES SPIEL` hat eine andere `trainerId` und darf weiterhin ersetzen.
- Der Client erklärt es: „In dieser Edition wurde inzwischen getauscht. Lade den Spielstand aus deinem Account.“ Der lokale Stand bleibt liegen, bis man das tut.

### 3.5 Lounge: wer ist wer?

Die Lounge kennt heute nur Namen, keine Accounts. Für R10 und „ist Blau gerade live da?“ muss sie es wissen.
- Der Client holt per HTTP ein **Einmal-Ticket** und schickt es im `hello` mit. Das Login-Token geht nie über die WebSocket und landet in keinem Protokoll.
- `Player` erhält `account` und `edition` (nur auf dem Server). Eigene andere Verbindungen bekommen in `join`/`welcome` das Feld `mine: true`.
- Ist die andere Edition live in der SOCIAL ZONE, liefert `/api/twin` `live`: keine Figur aus dem Spielstand, stattdessen Tausch mit der laufenden. So steht Blau nie doppelt da.
- `trade/live` prüft gegen `matches`: Nur die zwei Beteiligten dürfen bestätigen. Das Pokémon auf `slot` muss dem gezeigten entsprechen (Art, Level, DVs).
- `VERSION` steigt auf 3 (`lounge.js` und `lounge.py`), damit ein alter Tab zum Neuladen aufgefordert wird.
- **Sperren:** immer erst `lounge.LOCK`, freigeben, dann `lock`. Nie verschachtelt, sonst droht ein Deadlock.

### 3.6 Läuft die andere Edition noch woanders?

Steht Blau auf dem Handy offen, aber nicht in der SOCIAL ZONE, weiß der Server nur vom letzten Speichern. `saves.opened_at` (neue Spalte) wird beim Laden gesetzt und beim Speichern gelöscht. Ist sie gesetzt, fragt das Spiel nach: „BLAU wurde um 14:05 geöffnet und seitdem nicht gespeichert. Was dort noch offen ist, geht beim Tausch verloren. Trotzdem?“ Das ist nur eine Warnung, vor Verdopplung schützt 3.4.

### 3.7 Client: `src/game/trade.js` (neu)

| Funktion | Aufgabe |
|---|---|
| `G.trade.arrive()` | Für jedes Pokémon im Team mit `arrived`: Meldung, `dexOwn`, Tauschzähler und Moment, `G.evolve(m, to, true)`, Kennzeichen löschen. Danach speichern |
| `G.trade.commit(req)` | Eigenen Stand sichern, `op` erzeugen, senden, bei Netzfehler **denselben** `op` wiederholen, neuen Stand übernehmen |
| `G.trade.twinHere()` | Figur beim Betreten der Zone holen und aufstellen |
| `twinMenu(twin)` | Ansprechen, auswählen, bestätigen |

- `arrive()` läuft an **zwei** Stellen mit demselben Code: nach dem Tausch und in `CONTINUE` nach dem Einblenden (`title.js`). Bricht das Spiel mitten in der Entwicklung ab, holt das nächste Laden sie nach.
- `Mon.toJSON` nimmt `arrived` auf, `newState()` erhält `swaps: 0`.
- `cloudsave.js` exportiert `G.cloud.commitSave()` (speichern und hochladen, liefert die Version) und `G.cloud.adopt(ed, save, at)` (neuen Stand in den Platz einer Edition legen).
- **Zu prüfen:** `keep()` schreibt das ganze `acct` zurück. Zwei Tabs desselben Browsers überschreiben sich so die Version der jeweils anderen Edition. `keep()` muss den gespeicherten Wert lesen und nur die eigene Edition ändern.

### 3.8 Ablauf im Spiel

1. Rot betritt die SOCIAL ZONE. Blau steht dort, wo gespeichert wurde, mit eigenem Aussehen und Schild `DEIN BLAU`. Ist der Platz belegt, das nächste freie Feld.
2. Ansprechen: `TAUSCHEN` / `ZURÜCK`.
3. Eigenes Pokémon wählen (`pickTeam`, Eier gesperrt).
4. Pokémon von Blau wählen: derselbe Teambildschirm mit neuem Parameter `party`. Dort nur ansehen und wählen, kein Umsortieren.
5. „KADABRA Lv30 gegen ALPOLLO Lv30 tauschen? Das Spiel wird dabei gespeichert.“
6. Tausch auf dem Server, dann Tauschanimation, `arrive()`, noch einmal speichern.
7. Beim nächsten Laden von Blau: „KADABRA ist von ROT angekommen!“, dann die Entwicklung zu SIMSALA.

Fehlt Blau, erklärt es die Helferin am `TRADE CORNER`: „Speichere BLAU hier in der SOCIAL ZONE, dann könnt ihr tauschen.“

## 4. Fehlerfälle

| Fall | Ergebnis |
|---|---|
| Server stürzt mitten im Tausch ab | SQLite rollt zurück, beide Stände sind unverändert |
| Antwort geht verloren, Tausch ist erfolgt | Der Client wiederholt denselben `op` und bekommt `done` |
| Browser wird nach dem Tausch geschlossen | Der Server hat den neuen Stand. Der nächste Start holt ihn, `arrive()` läuft dann |
| Danach offline mit altem Stand weitergespielt | Speichern wird abgelehnt (3.4). Verdoppelt wird nichts, dieser Fortschritt ist aber nicht übernehmbar |
| Server nicht erreichbar | Kein Tausch, nichts geändert |
| Partner verschwindet vor der zweiten Bestätigung | Nach 45 s `trade/cancel`, eindeutige Antwort |
| Zwei Tausche mit Blau zur gleichen Zeit | Der zweite bekommt `stale` und lädt die Figur neu |
| Das zuletzt erhaltene Pokémon wird vor dem Laden zurückgetauscht | Es kommt als dasselbe zurück. `arrived` wird ersetzt, Blau zeigt nur den letzten Stand |

## 5. Arbeitspakete

| AP | Inhalt | Dateien |
|---|---|---|
| **1** | Server: `trades`, `swaps`-Schutz, `swap()`, `trade/self`, `twin`, `opened` | `trade.py`, `serve.py`, `familytest.py` |
| **2** | EP in `monOut`/`monIn` (optionales Feld, alte Links bleiben gültig), `arrived`, `swaps`, `arrive()` | `pokemon.js`, `social.js`, `trade.js`, `overworld.js`, `title.js` |
| **3** | `commitSave`, `adopt`, `keep()`, Meldung für `traded` | `cloudsave.js` |
| **4** | Dein anderes Ich: Figur, Menü, Teambildschirm mit fremdem Team | `trade.js`, `party.js`, `social.js` |
| **5** | Live-Tausch: Ticket, `trade/live`, `trade/cancel`, `VERSION` 3. `doTrade` ändert den Spielstand nicht mehr selbst | `lounge.py`, `serve.py`, `lounge.js` |
| **6** | Deutsch, README, `docs/familien-server.md`, Browsertest, alle Suiten | |

AP 1 bis 4 ergeben schon das komplette „andere Ich“. AP 5 sichert danach den Tausch in der Familie.

## 6. Tests

**`tools/tradetest.py`** (neu, `swap` direkt gegen eine Wegwerf-Datenbank)
- **Erhaltungssatz:** 2.000 zufällige Tausche zwischen 4 Spielständen, dazwischen Speichern, alte Kopien, Wiederholungen. Danach ist die Menge aller Pokémon **exakt dieselbe**.
- **Absturz an jeder Stelle:** Fehler nach jeder SQL-Anweisung auslösen, einmal auch den Prozess mit `kill -9` beenden. Immer ist alles alt oder alles neu.
- 20 gleichzeitige Tausche mit demselben Pokémon: genau einer gelingt.
- Jede Ablehnung einzeln: falsche Version, Ei, falscher Platz, nicht in der SOCIAL ZONE, fremder Account.

**`tools/tradetest.js`** (neu, ohne Browser)
- `arrive()`: alle vier Tausch-Entwicklungen, Pokédex, `extra`, Spitzname, B gehalten, Abbruch und erneutes Laden.
- Teambildschirm mit fremdem Team ändert `G.state` nicht.

**`tools/tradesync.js`** (neu, echter Server und Browser, nach dem Muster von `editionsync.js`)
- Der Versuch aus Abschnitt 2, jetzt mit richtigem Ergebnis nach dem Neuladen.
- Blau speichern, zu Rot wechseln, tauschen, zu Blau wechseln, Entwicklung sehen.
- Antwort des Servers unterdrücken, Tab mitten im Tausch schließen, zweites Gerät mit altem Stand.
- iPhone-Profil per Tippen.

**Gegenproben:** Transaktion entfernt, `swaps`-Prüfung entfernt, `op` ignoriert, Ei erlaubt, `arrived` nicht gelöscht. Jede muss auffallen.

**Bestehende Suiten:** alle, in beiden Editionen. `pvpfuzz` wegen `VERSION`, `langtest` wegen neuer Texte.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Ein Fehler beschädigt echte Spielstände | Tägliche Sicherung besteht. Zusätzlich vor dem ersten Start mit neuer Tabelle eine Kopie `before-trades-…`, wie bei den Editionen |
| `swaps`-Schutz sperrt jemanden aus | Laden aus dem Account geht immer, `NEUES SPIEL` auch. Eigener Test für beides |
| Alte Browser-Tabs | `VERSION` 3 für die Lounge. Ohne `swaps` gilt 0, der Schutz greift also |
| Tausch als Abkürzung für neue Spiele | Bewusst erlaubt (R4) |

## 8. Abnahme

1. Blau in der SOCIAL ZONE speichern, zu Rot wechseln, KADABRA gegen ALPOLLO tauschen: Rot sieht die Entwicklung zu GENGAR sofort, Blau die zu SIMSALA beim nächsten Laden.
2. Speichert Blau in ALABASTIA, ist die Figur nicht da.
3. Nach keinem Test aus Abschnitt 6 ist ein Pokémon doppelt oder verschwunden.
4. EP, KP und AP sind nach dem Tausch gleich.
5. Zwei Spieler tauschen live auf PC und Handy, beide laden neu, beide Stände stimmen.

## 9. Grundlagen

- Atomare Transaktion, optimistische Sperre über die Version (`updated_at`), Idempotenz-Schlüssel (`op`) und ein Zähler gegen veraltete Schreiber (*fencing token*, hier `swaps`) sind Standardmuster für Übergaben zwischen zwei Konten.
- Der Klon-Fehler der Originale entsteht durch genau das, was hier fehlt: Ein Abbruch zwischen Senden und Empfangen lässt ein Pokémon doppelt zurück ([Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Clone_glitch), nur als Suchauszug gelesen).
