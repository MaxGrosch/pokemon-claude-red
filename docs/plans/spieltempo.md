# Implementierungsplan: Schneller spielen (Kampftempo, Text, Vorspulen)

**Zielgruppe:** Coding Agent · **Basis:** `755dea1` (`main`)
**Branch:** `feature/spieltempo`, ein Commit je Arbeitspaket
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`), PC-Tastatur und Handy
**Status:** umgesetzt auf `feature/spieltempo`, wartet auf Freigabe
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`

## 1. Ziel und Regeln

| # | Regel | Vorbild |
|---|---|---|
| **1 Kampftempo** | | |
| T1 | Neue Option `KAMPFTEMPO: NORMAL / SCHNELL`. SCHNELL kürzt Überblendung, Einflug, Ballwurf, KP- und EP-Balken, Treffer und K.o. | pokeemerald-expansion (`B_FAST_HP_DRAIN`, `B_FAST_EXP_GROW`, `B_FAST_INTRO_PKMN_TEXT`) |
| T2 | Die Kampfregeln ändern sich nicht: gleiche Zufallszahlen, gleiches Ergebnis | |
| T3 | Ungekürzt bleiben: Fangwurf mit Ballwackeln, Entwicklung, Auftritt von Arenaleitern, Rivale und Top Vier | |
| T4 | Attacken zeigen bei SCHNELL nur einen kurzen Treffer. NORMAL verhält sich wie heute, auch mit `KAMPFANIMATION: AUS` | |
| T5 | Levelaufstieg bei SCHNELL: eine Wertetafel statt zwei, nur für das kämpfende Pokémon. Die Meldung kommt für alle | |
| **2 Text** | | |
| T6 | Vierte Stufe `TEXTTEMPO: SOFORT`. Das Texttempo gilt künftig auch im Kampf | Shin Pokémon (Zero-Delay Text) |
| T7 | B halten blättert weiter, in Dialogen und im Kampf. Es hält bei jeder Auswahl an und trifft nie eine | Visual Novels (Skip-Taste) |
| T8 | Nur ein **neuer** Druck auf B zählt. Wer mit gehaltenem B in eine Szene rennt, überspringt nichts | eigene Regel |
| **3 Vorspulen** | | |
| T9 | Solange B so gehalten wird, laufen auch Wege, Pausen, Blenden und das Heilen im Center 4-fach | Bravely Default |
| T10 | Vorspulen führt die Szene vollständig aus. Es überspringt nichts, also auch keine Items oder Story-Schritte | |
| **Überall** | | |
| T11 | Link-Kämpfe und SOCIAL ZONE behalten das normale Tempo. Text darf dort trotzdem sofort erscheinen | wie bei `TEMPO ×2` |

**Annahmen, die noch nicht besprochen sind**
- **Voreinstellung:** `KAMPFTEMPO` steht auf SCHNELL, auch bei bestehenden Spielständen. SOFORT gilt nur bei neuen, denn das Texttempo hat dort jeder schon selbst gewählt.
- **Taste:** B statt einer neuen Taste. B ist auf dem Touchpad schon da und bestätigt nie eine Auswahl.
- **T5:** Die Bank zeigt bei SCHNELL keine Wertetafel. Die Werte stehen weiter unter BERICHT.

**Nicht enthalten:** Schnellflucht, selbstlaufender Kampftext, ×3/×4, Sofortsieg, Auto-Kampf (Nr. 4 bis 8 der Übersicht).

**Bei der Umsetzung geändert**
- **Haltedauer:** B gilt erst nach 15 Bildern (0,25 s) als gehalten. Sonst hätte ein normaler Tipp auf B zwei Seiten umgeblättert.
- **Gegner-KI:** Sie würfelte mit `Math.random` am Zufallsgenerator des Kampfes vorbei. Jetzt benutzt sie denselben, sonst wäre kein Kampf wiederholbar.
- **Pausenlängen:** Die Mindestzeit kurzer Meldungen ist 14 Bilder, wo sie heute länger ist. Kürzere bleiben, wie sie sind.
- **`fast()`** gilt auch in der SOCIAL ZONE und bei offener Lounge-Verbindung nicht.
- **Vergleich der Szenen:** Statt sechs ausgewählter laufen alle Schritt-Skripte des Spiels, je ohne und mit allen Story-Flags. Kämpfe darin werden im Test übersprungen.
- **Gemessen am Ende** (zügig, SOFORT): wild 1,9 s, Trainer 2,4 s, Arena 10,0 s, Eichs Szene 4,1 s, Heilen 1,4 statt 3,1 s.

## 2. Ausgangslage, gemessen

Testspieler ohne Oberfläche, Mittel aus 8 Kämpfen mit starkem Team, Texttempo SCHNELL. „Zügig“ drückt ständig A, „lesend“ wartet 0,6 s je Meldung. Die Werte für SCHNELL stammen aus einem Wegwerf-Prototypen **ohne** T5.

| Sekunden | heute, zügig | heute mit ×2 | SCHNELL, zügig | heute, lesend | SCHNELL, lesend |
|---|---|---|---|---|---|
| Wilder Kampf | 7,4 | 4,7 | **1,8** | 10,8 | 3,6 |
| Trainer | 9,1 | 5,5 | **1,9** | 13,8 | 5,3 |
| Arena (MAJOR BOB, Auftritt ungekürzt) | 24 | 14 | **9,8** | 39,9 | 18,3 |
| Eichs Abholszene | 13,9 | 7,5 | **3,9** (B gehalten) | 20,9 | – |

**Schluss daraus:** Nicht die Attacken bremsen, sondern alles darum herum. `KAMPFANIMATION: AUS` spart in der Arena nur 0,2 s. In Eichs Szene sind nur 4,3 der 13,9 s Text.

## 3. Befunde aus der Codeanalyse

| Befund | Folge | Beleg |
|---|---|---|
| Kampftext ignoriert `TEXTTEMPO` (fest 2 Zeichen je Bild) | T6: eine gemeinsame Funktion für beide Textboxen | `battlescene.js:228`, `ui.js:69` |
| Regeln und Darstellung sind schon getrennt: `battle.js` ruft nur `ui.*` auf | SCHNELL lässt sich ganz in der Darstellung lösen | `battle.js:67` |
| `pressed` bleibt ein ganzes Bild lang wahr | **Falle:** Wer Wartecode im Zeitraffer laufen lässt, schließt mit einem Druck mehrere Meldungen (4.2) | `input.js:86` |
| `intro`, `sendOut` und `trainerDefeated` mischen Bewegung und Meldungen | vor dem Raffen aufteilen | `battlescene.js:237`, `:464`, `:496` |
| Partikel altern beim Zeichnen, nicht je Schritt | Geraffte Attacken hinterlassen Partikel, die nachhinken. Deshalb T4 statt Raffen | `vfx.js:22` |
| Beim Rennen ist B ständig gedrückt | T8, sonst verpasst man jeden ersten Satz | `overworld.js:245` |
| Entwicklung und Menüs reagieren nur auf neue Drücke (`pressed.b`) | Gehaltenes B bricht nichts ab. Per Test absichern | `battleflow.js:111` |
| `RNG` merkt sich `Math.random` beim Laden, nur Link-Kämpfe setzen einen eigenen Generator ein | Für T2 einen Generator als Kampfoption zulassen | `battle.js:7`, `:63` |
| Das Optionsmenü vergleicht feste Zeilennummern | In eine Tabelle umbauen, bevor eine Zeile dazukommt. 9 Zeilen passen genau | `menus.js:104` |
| Ein Logikschritt kostet 0,003 bis 0,24 ms, ein Bild zeichnen 0,4 bis 0,9 ms (Node, Container) | 4 Schritte je Bild sind günstiger als ein zusätzliches Bild. Am Handy nachmessen | Messung |

## 4. Architektur

### 4.1 Eine Stelle für Tempo: `src/game/tempo.js` (neu)
```js
G.tempo = {
  steps(),        // Logikschritte je Bild: 1, 2 (TEMPO ×2) oder 4 (Vorspulen); fragt die Engine
  skipping(),     // B wird seit einem neuen Druck gehalten (T8)
  fast(battle),   // SCHNELL gilt für diesen Kampf; nie in Link-Kämpfen und der SOCIAL ZONE
  fold(gen, n),   // führt n Schritte einer reinen Bewegung in einem Bild aus
  textStep(n, total), // nächste Zeichenzahl; eine Regel für Dialog und Kampf
  PACE,           // Tabelle: Bewegung → Faktor
}
```
- `G.turboActive` zieht aus `extras.js` hierher um. Die Ausnahmen (SOCIAL ZONE, Link, Lounge) stehen danach nur noch einmal da.
- Der Schalter `TEMPO ×2` bleibt im EXTRAS-Menü und lässt sich mit SCHNELL kombinieren.

### 4.2 Kampf: Bewegungen raffen, Eingaben nie
```js
function* fold(gen, n) {            // n = 1: unverändert
  for (let i = 1; ; i++) {
    const r = gen.next(); if (r.done) return r.value;
    if (i % n === 0) yield;
  }
}
```
**Warum so:** Jede Bewegung läuft vollständig durch, es fallen nur Zwischenbilder weg. Endzustand, Geräusche und Aufräumen bleiben ohne zweiten Codepfad identisch.

**Regel:** `fold` umschließt nur Generatoren ohne Meldung, Menü oder Eingabe. Dafür werden aufgeteilt:

| Heute | Danach |
|---|---|
| `intro` | `slideIn`, `foeAppears`, `trainerLeaves`, `playerThrows`, dazwischen die Meldungen |
| `trainerDefeated` | `trainerReturns` + Meldungen |
| `sendOut`, `withdraw` | Meldung + `ballOpen` bzw. `recall` |
| `transition` in `battleflow.js` | bleibt, wird beim Aufruf gerafft |

**Startwerte in `PACE`** (am Bildschirm nachjustieren):

| Bewegung | Faktor | Bilder heute → SCHNELL |
|---|---|---|
| Überblendung | 5 | 62 → 12 |
| Einflug | 5 | 40 → 8 |
| Ballwurf und Erscheinen | 5 | 41 → 8 |
| KP-Balken | 4 | bis 48 → 12 |
| EP-Balken | 5 | bis 60 → 12 |
| Trefferblinken | 3 | 16 → 5 |
| K.o. | 3 | 20 → 7 |
| Statuseffekte | 3 | 24 → 8 |
| Blenden am Ende | 3 | 24 → 8 |

- **Attacken (T4):** `anim()` ruft bei SCHNELL den vorhandenen kurzen Treffer `impact` auf, bei Statusattacken nur den Statuseffekt.
- **Kurze Meldungen** („PIKACHU setzt DONNERBLITZ ein!“) bleiben mindestens 14 Bilder allein stehen und danach während des Treffers sichtbar.
- **Auftritt (T3):** `transition: 'boss'` schaltet das Raffen für Überblendung und `intro` ab, nicht für den Rest. Das gilt automatisch auch für Revanchen.
- **Fangwurf:** `ballThrow` steht nicht in `PACE`.

### 4.3 Text und gehaltenes B
- `G.textSpeed = 4` heißt SOFORT: Die Seite steht im ersten Bild vollständig da. `textStep` ersetzt die Zeichenzählung in `TextBox`, `msg` und `askYesNo`.
- **Scharfschalten (T8):** ein kleiner Zustand in `tempo.js`, je Logikschritt aktualisiert:

| Ereignis | Zustand |
|---|---|
| B neu gedrückt, während Skript, Textbox oder Kampf läuft | scharf |
| B losgelassen | aus |
| B war schon vorher gedrückt | bleibt aus |

- Bei `skipping()` steht jede Seite sofort da und bleibt **6 echte Bilder** (0,1 s). Gezählt werden nur Schritte mit `!G.engine.bonus`, sonst wäre sie beim Vorspulen viermal so schnell weg.
- `Menu`, `gridMenu`, `moveMenu` und Ja/Nein fragen `skipping()` **nicht** ab. Sie brauchen weiter einen neuen Druck.
- Beim Vorspulen gibt es kein `blip` je Seite.
- Die Wertetafel (`waitA`) lässt sich ebenfalls mit gehaltenem B schließen.

### 4.4 Szenen vorspulen
```js
function tick() {                       // engine.js
  step();
  for (let i = 1; i < G.tempo.steps(); i++) step(true);   // nach jedem Schritt neu gefragt
}
```
- `steps()` liefert 4, wenn `skipping()` gilt, ein Skript läuft und oben die Welt oder eine Textbox liegt. Öffnet sich mitten im Bild ein Menü oder ein Kampf, endet das Vorspulen sofort.
- **Fester Zeitschritt:** Es laufen mehr gleich große Schritte, keine größeren. Kollisionen, Trigger und Reihenfolge bleiben dadurch gleich.
- Entwicklung, Schlüpfen, Abspann und Spielautomaten stehen nicht auf der Liste und laufen normal.
- Spielzeit zählt weiter echte Bilder (`bonus`, schon vorhanden).
- **Anzeige:** `▶▶▶` oben rechts, solange vorgespult wird, `▶▶` bleibt für ×2.
- **Entdeckbarkeit:** Die Textbox zeigt klein `B ▶▶` neben dem Pfeil, bis der Spieler es einmal benutzt hat (`options.skipKnown`). Der Tastenname kommt aus den Tasten des Kontos, am Handy steht `B`.

### 4.5 Optionen und Spielstand
- Neue Felder in `state.options`, beide optional: `battleSpeed: 'fast' | 'normal'` (fehlt = `fast`) und `skipKnown`. `textSpeed` darf zusätzlich 4 sein.
- Ältere Spielversionen kennen die Stufe 4 nicht und zeigen dort „undefined“ im Optionsmenü, der Text läuft aber. Unkritisch, denn alle laden vom selben Server.
- Kampfregeln und Link-Protokoll ändern sich nicht, `VERSION` in `lounge.js` bleibt.
- `src/game/tempo.js` in `index.html` vor `ui.js` eintragen. Der Familienserver übernimmt es von dort.

## 5. Arbeitspakete

| AP | Inhalt | Größe | Fertig, wenn |
|---|---|---|---|
| **1** | `tools/tempotest.js` mit Messung des heutigen Stands, Kampfoption `rng` | S | Ausgangswerte aus Abschnitt 2 sind reproduzierbar |
| **2** | `tempo.js`, `turboActive` umziehen, Optionsmenü als Tabelle | S | Verhalten unverändert, `extrastest` grün |
| **3** | Text: SOFORT, gemeinsame Regel, B halten (T6 bis T8) | M | kein Menü wird durch Halten bestätigt |
| **4** | Szenenmethoden aufteilen, ohne Tempoänderung | M | NORMAL braucht gleich viele Bilder wie vorher |
| **5** | SCHNELL mit `PACE`, T3 bis T5 | M | gleiches Ergebnis wie NORMAL, Zeitbudgets eingehalten |
| **6** | Vorspulen, Anzeige, Hinweis (T9, T10) | M | gleicher Spielstand mit und ohne Vorspulen |
| **7** | Deutsche Texte, README, `docs/familien-server.md`, Durchlauf im Browser | S | alle Tests grün, dann Freigabe zum Merge |

AP 1 kommt zuerst, damit jede Änderung gegen echte Zahlen läuft. AP 4 ist bewusst ein reiner Umbau: Geht dabei etwas kaputt, liegt es nicht am Tempo.

## 6. Tests

**`tools/tempotest.js` (neu)**
- **Vergleichstest (T2):** 200 Kämpfe mit festem Startwert je einmal in NORMAL und SCHNELL, wild und Trainer, beide Editionen. Ergebnis, KP, AP, EP, Level, Status, Geld, Beutel und die Reihenfolge der Meldungen sind gleich.
- **Zeitbudgets** wie ein Leistungstest, zügiger Spieler: wild höchstens 2,5 s, Trainer 3 s, Arena 11 s, Eichs Szene 5 s. Wird später etwas langsamer, schlägt der Test an.
- **NORMAL bleibt NORMAL:** Bilderzahl fester Kämpfe wie vor dem Umbau, bei `TEXTTEMPO: MITTEL` (dort war der Kampftext schon gleich schnell).
- **Ein Druck, eine Meldung:** in NORMAL, SCHNELL und SCHNELL mit ×2, mit Taste und Tipp.
- **B halten:** schließt Dialog- und Kampfseiten, bleibt stehen bei Ja/Nein, Kampfmenü, Attackenwahl, Attacke verlernen, Laden, PC und Spitznamen.
- **Scharfschalten:** B schon vor der Szene gedrückt → nichts wird übersprungen. Loslassen und neu drücken → es läuft.
- **Szenen (T10):** Eich, Rivale auf Route 22, S.S. ANNE, Museum, Heilen im Center und ein Trainer auf Sicht. Der Spielstand (ohne Spielzeit) ist mit und ohne Vorspulen gleich.
- **T3:** Fangwurf, Entwicklung und Auftritt der Arenaleiter dauern gleich lang. Gehaltenes B bricht keine Entwicklung ab.
- **T11:** Link-Kampf und SOCIAL ZONE: ein Schritt je Bild, `fast()` ist falsch.
- **Alte Spielstände** ohne die neuen Felder.
- **Gegenprobe:** gezielt eingebaute Fehler müssen auffallen (Raffen über eine Meldung, fehlendes Scharfschalten, SCHNELL im Link-Kampf, Menü reagiert auf Halten).

**Bestehende Tests:** `extrastest` zieht bei `turboActive` mit um. `fuzzbattle` läuft in NORMAL und SCHNELL, `stepfuzz` und `talkfuzz` zusätzlich mit gehaltenem B. Dazu `pvpfuzz` und alle übrigen in beiden Editionen. Danach `familytest` und `editionsync` nacheinander, beide bauen `dist-lan`.

**Von Auge:** Bildfolgen von Einstieg, Treffer, K.o., Statuseffekt und Levelaufstieg. Dazu Chromium mit iPhone-Profil und CPU-Drosselung: Vorspulen in PALLET TOWN und auf der S.S. ANNE ohne Ruckeln.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| SCHNELL ist zu hektisch, wichtige Treffermeldungen gehen unter | Diese Meldungen warten weiter auf A. Alle Faktoren stehen in einer Tabelle, NORMAL ist einen Schalter entfernt |
| Blinken im Zeitraffer flackert stark | Trefferblinken höchstens 3 Wechsel, Überblendung bei SCHNELL ohne weißes Blitzen |
| Mit B überspringt jemand eine wichtige Auskunft | Personen lassen sich erneut ansprechen. Der Hinweis erscheint nur, bis man die Funktion kennt |
| Skripte hängen an echter Zeit statt an Schritten | Alle Pausen zählen Schritte (`G.engine.wait`). Fanfaren laufen nach, `S.wait` vor Musikwechseln im Durchlauf anhören |
| Vier Schritte je Bild überfordern ein altes Handy | Messung in AP 6. Notfalls Faktor 3, ein Wert in `tempo.js` |

## 8. Abnahme

1. Auf Route 1 ein schwaches Pokémon besiegen: etwa 2 Sekunden, jede Zahl und Meldung ist zu sehen.
2. Pokémon fangen: Der Ball wackelt wie gewohnt.
3. Arenaleiter ansprechen: voller Auftritt, danach schneller Kampf.
4. Mit gehaltenem B in Eichs Szene laufen: Der erste Text bleibt stehen. B neu drücken und halten: Die Szene spult bis ins Labor vor.
5. Im Pokémon-Center B halten: Es hält bei der Ja/Nein-Frage an. Nach JA läuft die Heilung im Zeitraffer.
6. `KAMPFTEMPO: NORMAL` einstellen: alles wie bisher.
7. Alles einmal am Handy per Touch.
