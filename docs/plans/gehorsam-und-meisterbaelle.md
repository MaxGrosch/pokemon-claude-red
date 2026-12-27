# Implementierungsplan: Gehorsam nach Orden, fünf MEISTERBÄLLE

**Zielgruppe:** Coding Agent · **Basis:** `6807df3` (`main`) · **Branch:** `feature/gehorsam`
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** umgesetzt
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`

Abweichungen bei der Umsetzung:
- Das Menü im Ordenhaus zeigte die Orden englisch an. Jetzt heißen sie dort wie in den Dialogen.
- `pvpfuzz.js` lässt einen Spieler mit allen Orden gegen einen ohne antreten. Vorher wäre ein Wurf im Link-Kampf nicht aufgefallen.
- Bei der Gegenprobe „auch unter der Grenze würfeln“ zeigte sich der erste Test als zu schwach. Er zählt jetzt die Würfe einer Attacke, die selbst keinen braucht.

## 1. Ziel

Jedes Pokémon des Spielers gehorcht nur bis zu einem Level, das die Orden festlegen, egal ob gefangen, getauscht, geschenkt oder selbst aufgezogen. Der Präsident der SILPH CO. übergibt fünf statt einen MEISTERBALL.

### 1.1 Regeln Gehorsam

| # | Regel | Wert |
|---|---|---|
| G1 | Grenze | nach dem **höchsten** Orden, siehe Tabelle |
| G2 | Ungehorsam | 10 % je Level über der Grenze, ab 7 Leveln fest 70 % |
| G3 | Wen es trifft | alle Pokémon des Spielers, ohne Blick auf die Herkunft |
| G4 | Folge | Die Runde ist verloren. Kein Einschlafen, kein Selbstschaden, keine zufällige Attacke, keine AP verbraucht |
| G5 | Wo es nicht gilt | Kämpfe gegen andere Spieler und Kampfturm |
| G6 | Laufende Spielstände | gilt sofort, ohne Hinweis oder Warnung |

| Höchster Orden | keiner | Fels | Quell | Donner | Farb | Seelen | Sumpf | Vulkan | Erd |
|---|---|---|---|---|---|---|---|---|---|
| **Gehorcht bis Lv** | 20 | 25 | 30 | 35 | 50 | – | 55 | – | alle |
| **Stärkstes der nächsten Arena** | 14 | 21 | 24 | 29 | 43 | 43 | 47 | 50 | TOP 4 |

„–“: Dieser Orden hebt die Grenze nicht an.

| Level über der Grenze | 0 | 1 | 2 | 3 | 4 | 5 | 6 | ab 7 |
|---|---|---|---|---|---|---|---|---|
| **Ungehorsam** | 0 % | 10 % | 20 % | 30 % | 40 % | 50 % | 60 % | 70 % |

### 1.2 Regeln MEISTERBALL

| # | Regel | Wert |
|---|---|---|
| M1 | Menge | 5, einmal je Spielstand |
| M2 | Schon abgeholt | kein Nachreichen |
| M3 | Text | bleibt („got a MEISTERBALL !“) |

**Nicht enthalten:** Warnungen, Anzeige im Bericht, ein Schalter, Änderungen an EP oder Leveln der Gegner, MEISTERBALL als Preis im TREFFPUNKT.

## 2. Kritische Prüfung

Beide Regeln wurden als Prototyp auf einer Kopie gebaut, 13 Testreihen liefen dagegen.

| # | Fund | Folge für den Plan |
|---|---|---|
| **K1** | Ungehorsam gibt es im Spiel bisher nicht, nur Texte darüber | Neue Regel, kein Umbau |
| **K2** | Link-Kämpfe rechnen in zwei Browsern mit derselben Zufallsfolge. Ein Wurf, der von den Orden **eines** Spielers abhängt, brächte sie auseinander | Der Wurf entfällt dort ganz (G5). `pvpfuzz`: 40 Kämpfe, 0 auseinander. `VERSION` in `lounge.js` bleibt |
| **K3** | Mehrrundige Attacken (SOLARSTRAHL, FUCHTLER, GEDULD, RASEREI, WICKEL) laufen über mehrere Züge | Geprüft wird nur beim Befehl, nicht bei der Fortsetzung, wie im Original |
| **K4** | Schlaf, Paralyse und Verwirrung kommen im Kampfzug vorher | Wurf **danach** und **vor** dem AP-Abzug. Es gibt nie zwei Gründe in einer Runde |
| **K5** | ERIKA kann man vor MAJOR BOB besiegen, KOGA vor ERIKA, PYRO vor SABRINA | Der höchste Orden zählt, nicht die Anzahl. Jeder Text spricht über **seinen** Orden, nie über „jetzt“ |
| **K6** | Gegen GIOVANNI (50) braucht man sieben Orden, der SUMPFORDEN ist also immer dabei | Grenze 55, Luft mindestens 5 Level |
| **K7** | `tempotest.js` misst Kämpfe mit Lv-50-Teams ohne Orden und verlängert sich | Der Test bekommt alle Orden: Er misst Tempo, nicht Gehorsam |
| **K8** | Bei mehr als 94 MEISTERBÄLLEN lehnt der Beutel fünf weitere ab | Der vorhandene Text „kein Platz“ greift, der Merker bleibt frei, man kann wiederkommen |

**Gemessen im Kampfzug** (je 4.000 Züge, Grenze 20): Lv 20 0,0 %, Lv 21 10,1 %, Lv 24 39,6 %, Lv 27 68,5 %, Lv 60 71,0 %.

**Folgen, die gewollt sind und bekannt sein sollten**
- Der EP-TEILER hebt das ganze Team. Wer viel trainiert, kommt über die Grenze, und Level lassen sich nicht senken. Auswege: anderes Pokémon einsetzen oder den nächsten Orden holen.
- Festsitzen ist ausgeschlossen: Items, Wechsel, Flucht und Bälle gehen immer, und mindestens 30 % der Befehle klappen.
- Am engsten ist es zwischen DONNER- und FARBORDEN: Die Grenze 35 liegt 6 Level über ERIKA. Auf den Routen 14 bis 18 haben Trainer Level 25 bis 34.
- MEWTU auf Level 70 gehorcht erst ab dem ERDORDEN zuverlässig. Man trifft es ohnehin erst nach dem Champ.

## 3. Architektur

### 3.1 Regel: `src/game/rules.js`
Reine Funktionen und eine Tabelle, wie bei Volltreffern und EP. Zahlen stehen nur hier.
```js
// ---------------- obedience ----------------
// Up to which level POKéMON obey: the highest BADGE counts, whichever order they were won in
const OBEY = [['EARTHBADGE', Infinity], ['MARSHBADGE', 55], ['RAINBOWBADGE', 50],
              ['THUNDERBADGE', 35], ['CASCADEBADGE', 30], ['BOULDERBADGE', 25]];
const NO_BADGE = 20, PER_LEVEL = 0.1, AT_MOST = 7; // levels over the limit that still make it worse

obeyLevel(badges)          // höchste Grenze, sonst NO_BADGE
disobeys(level, badges)    // Wahrscheinlichkeit 0 … 0.7
```
Die Chance wird aus ganzen Zahlen gebildet (`Math.min(AT_MOST, over) / 10`), damit 0,7 genau 0,7 ist.

### 3.2 Kampf: `src/game/battle.js`, `doMove`
Direkt nach der Berechnung von `continuing`, vor dem AP-Abzug:
```js
if (side.isPlayer && !continuing && !this.o.noBadgeBoost && (yield* this.ignores(A, name))) return;
```
- `noBadgeBoost` tragen genau die Kämpfe, in denen Orden nicht zählen: Link-Kampf und Kampfturm. Kein neues Feld nötig.
- `ignores(mon, name)` würfelt nur, wenn die Chance über 0 liegt. Wer unter der Grenze bleibt, verbraucht keine Zufallszahl und spielt exakt wie bisher.
- Gibt eine von vier Meldungen aus. Vorlage sind die unbenutzten Texte in `general.js`:

| Englisch (Schlüssel) | Deutsch |
|---|---|
| `{0} is slacking off.` | `{0} trödelt herum.` |
| `{0} refuses to obey!` | `{0} gehorcht nicht!` |
| `{0} looked away instead!` | `{0} wendet sich ab!` |
| `{0} paid no attention to orders!` | `{0} beachtet den Befehl nicht!` |

- `v.lastMove` und `v.lastUsed` bleiben unberührt: Es wurde keine Attacke eingesetzt, SPIEGELTRICK sieht also auch keine.
- Kein Speicherfeld, keine Migration, keine Änderung am Server.

### 3.3 MEISTERBALL: `src/scripts/mid.js`
`giveItem(…, 'SilphCo11FSilphPresidentNoRoomText', 5)`. Die Funktion kennt die Anzahl schon.

### 3.4 Texte: `src/data/text/maps_a.js`, `maps_b.js`
Dialoge englisch mit deutschen Begriffen wie überall. `\f` trennt Seiten, Seiten bleiben unter 90 Zeichen, wie die längsten heutigen.

**Arenaleiter**

| Leiter | Art | Neuer Text |
|---|---|---|
| ROCKO | neuer Baustein | That's an official POKéMON LEAGUE BADGE!`\f`Whoever holds it sees their POKéMON grow stronger!`\f`With the BOULDERBADGE, POKéMON up to level 25 obey you. Without any BADGE it's only 20!`\f`Higher ones may ignore your orders, even those you raised yourself!`\f`It also lets you use FLASH whenever you like! |
| MISTY | umformuliert | The CASCADEBADGE gets POKéMON up to level 30 to obey you!`\f`That goes for all of them: caught, traded or raised by yourself!`\f`(Rest wie bisher: CUT, TM) |
| MAJOR BOB | neuer Baustein | The THUNDERBADGE boosts your POKéMON's SPEED stat!`\f`And POKéMON up to level 35 take orders from whoever wears it, kid!`\f`(Rest wie bisher: FLY, TM) |
| ERIKA | ergänzt | With the RAINBOWBADGE, POKéMON up to level 50 will obey you.`\f`Those above may not listen, however gently you ask.`\f`(Rest wie bisher: STRENGTH, TM) |
| KOGA | neuer Baustein | Now that you hold the SOULBADGE, your POKéMON's DEFENSE gets a boost!`\f`But it won't make stronger POKéMON obey. For that, seek the MARSHBADGE!`\f`(Rest wie bisher: SURF, TM) |
| SABRINA | Zahl ersetzt | The MARSHBADGE keeps POKéMON up to level 55 listening to you!`\f`(Rest wie bisher) |
| PYRO | neuer Baustein | Hah!`\f`The VOLCANOBADGE boosts your POKéMON's SPECIAL stat!`\f`But hotheads above your limit stay hotheads! Only the EARTHBADGE tames them all!`\f`(Rest wie bisher: TM) |
| GIOVANNI | unverändert | sagt schon „any POKéMON … no matter its level“ |

**Weitere Stellen, die sonst Falsches sagen**

| Stelle | Änderung |
|---|---|
| Ordenhaus in AZURIA CITY, 8 Texte | Fels 25, Donner 35, Sumpf 55 neu. Seelen und Vulkan: „It doesn't raise the level that obeys you.“ Quell, Farb, Erd stimmen schon |
| Haus mit NIDORAN in MARMORIA CITY | erklärt die Grenze 20 **vor** der ersten Arena. Der Satz, nur getauschte Pokémon seien ungehorsam, entfällt |
| `tools/build_site.js`, Arenatabelle | „traded … up to level 70“ → alle Orden mit neuer Grenze |

Das Ordenhaus ist wichtig für laufende Spielstände: Arenaleiter erklären ihren Orden nur einmal, dort kann man jederzeit nachfragen.

## 4. Umsetzung in Arbeitspaketen

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| 1 | Regeltests, dann 3.1 | Tabelle für alle 256 Kombinationen von Orden geprüft |
| 2 | Kampf (3.2), deutsche Meldungen, `tempotest` anpassen | Kampftests, `pvpfuzz`, `langtest`, `tempotest` grün |
| 3 | Texte (3.4) | Text und Regel stimmen im Test überein, Bilder geprüft |
| 4 | MEISTERBALL (3.3) | Übergabe per Tastendruck getestet |
| 5 | Anleitung, README, Planstatus, alle Tests | alles grün, Branch gepusht |

Je Arbeitspaket ein Commit auf dem Branch.

## 5. Tests: `tools/obeytest.js` (neu)
- **Regel:** alle 256 Kombinationen der 8 Orden gegen eine unabhängig formulierte Erwartung. Jede Stufe von 0 bis 7 darüber, Lv 100, Glitch-Level bis 255.
- **Kampf mit festem Zufall:** knapp unter und knapp über der Schwelle. Verweigert: Gegner unverändert, AP unverändert, Runde verbraucht, Gegner greift an.
- **Häufigkeit:** Startwert fest, 10 %, 40 % und 70 % innerhalb enger Schranken.
- **Kein Wurf unter der Grenze:** Die Zahl gezogener Zufallszahlen ist gleich mit und ohne Regel.
- **Herkunft:** eigenes, getauschtes, gefangenes und geschlüpftes Pokémon verhalten sich gleich.
- **Mehrrundig:** Eine begonnene Attacke wird immer beendet, eine neue wird geprüft.
- **Nur ein Grund je Runde:** schlafend, eingefroren, paralysiert und verwirrt ohne zusätzliche Meldung.
- **Ausnahmen:** Gegner, Kampfturm und Link-Kampf verweigern nie.
- **Immer möglich:** Item, Wechsel, Flucht und Ball mit Lv 100 ohne Orden.
- **Orden mitten im Spiel:** Nach dem nächsten Orden gehorcht dasselbe Pokémon.
- **Texte gegen Regel:** Der Test liest die Zahlen aus den Texten von Arenaleitern und Ordenhaus und vergleicht sie mit `obeyLevel`. So laufen Text und Regel nie auseinander.
- **MEISTERBALL:** Übergabe per Tastendruck ergibt 5 und setzt den Merker. Zweites Ansprechen gibt nichts. Bei 95 im Beutel: Text „kein Platz“, Merker frei. Stand mit Merker und 1 Ball bleibt bei 1.
- **Beide Editionen** (`EDITION=blue`).

**Gegenproben:** `Infinity` durch 100 ersetzen (Glitch-Level), Ausnahme für Link-Kämpfe entfernen, `continuing` nicht beachten, Prüfung hinter den AP-Abzug setzen, eine Zahl im Text ändern, 5 durch 1 ersetzen. Jede muss einen Test rot machen.

**Zum Schluss** alle Reihen aus der README. Reihen, die `family.py` starten, laufen nacheinander.

## 6. Dokumentation
- `docs/familien-server.md`: neuer Abschnitt „Gehorsam“ mit beiden Tabellen, dazu die fünf MEISTERBÄLLE.
- `README.md`: Punkt bei den geänderten Kampfregeln, neue Zeile in der Testtabelle.
- Kopfkommentar in `rules.js`.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Kinder mit stark trainiertem Starter sind frustriert | sanfter Anstieg, Hinweis im NIDORAN-Haus vor der ersten Arena. Alle Zahlen an einer Stelle änderbar |
| Laufende Spielstände werden plötzlich schwerer | gewollt (G6). Vor dem Update in der Familie ansagen |
| Link-Kämpfe geraten auseinander | kein Wurf dort, `pvpfuzz` und eigene Gegenprobe |
| Text nennt eine andere Zahl als die Regel | Test „Texte gegen Regel“ |

## 8. Abnahme
1. Ohne Orden: Ein Pokémon auf Level 20 gehorcht immer, auf Level 27 meistens nicht.
2. ROCKO besiegen: Er nennt Level 25, danach gehorcht ein Pokémon auf Level 25 immer.
3. Im Ordenhaus jeden Orden abfragen: Die Angaben passen zur Tabelle.
4. Mit demselben Pokémon gegen ein Familienmitglied kämpfen: Es gehorcht immer.
5. SILPH CO. befreien: Der Präsident gibt 5 MEISTERBÄLLE.
