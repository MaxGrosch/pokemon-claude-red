# Implementierungsplan: Pokémon-Züchter und Eier

**Zielgruppe:** Coding Agent · **Basis:** `9d2042f` (`main`) · **Branch:** `feature/pokemon-zuechter`
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** umgesetzt
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`

Abweichungen bei der Umsetzung:
- Aus dem Züchter wurde eine Züchterin (Figur `middle_aged_woman`), im Haus leben zwei DITTO.
- Eier schlüpfen nicht im TREFFPUNKT und nicht, solange das Skript eines entkommenen Trainers wartet. Sie schlüpfen beim nächsten freien Schritt danach.
- Beim Schlüpfen fragt dieselbe Funktion nach dem Spitznamen wie beim Fangen (`G.offerNickname`).

## 1. Ziel

In AZURIA CITY wohnt ein Züchter mit eigenen DITTO. Man gibt ein Pokémon ab, läuft eine Weile, holt Pokémon und Ei ab und brütet das Ei im Team aus.

| # | Regel | Wert |
|---|---|---|
| R1 | Zugang | ab Quellorden (`CASCADEBADGE`) |
| R2 | Ei fertig | fest nach 500 Schritten |
| R3 | Brutdauer | halbe Werte aus Kristall: 640 bis 5.120 Schritte, je nach Art |
| R4 | Ort des Eis | im Team, belegt einen Platz |
| R5 | Schlüpft als | Grundform der Entwicklungsreihe, Level 5 |
| R6 | Vererbung | DVs für Verteidigung und Spezial vom abgegebenen Pokémon, Rest zufällig, keine Attacken |
| R7 | Kosten | 500 pro Ei, bezahlt beim Abholen des Eis |
| R8 | Menge | ein Ei pro Abgabe |
| R9 | Wertung | geschlüpfte Pokémon zählen für Pokédex und Bestenliste, das Ei selbst nicht |
| R10 | Tausch | Eier nicht, geschlüpfte Pokémon schon |
| R11 | Sprache | Dialoge englisch mit deutschen Begriffen, Menüs deutsch |

**Ergänzungen aus der Codeanalyse** (noch nicht einzeln besprochen)

| # | Regel | Grund |
|---|---|---|
| E1 | Vor 500 Schritten gibt es das Pokémon kostenlos zurück, aber ohne Ei | niemand soll auf sein Pokémon warten müssen |
| E2 | Pokémon und Ei lassen sich einzeln abholen | bei vollem Team geht sonst nichts |
| E3 | Eier dürfen in die PC-Box, brüten dort aber nicht. Freilassen geht nicht | Schutz vor versehentlichem Verlust |
| E4 | Das abgegebene Pokémon sammelt keine EP | dafür gibt es die Pension auf Route 5 |
| E5 | Mindestens ein geschlüpftes Pokémon bleibt im Team | sonst startet ein Kampf ohne Kämpfer |

**Kein Ei** gibt es von ARKTOS, ZAPDOS, LAVADOS, MEWTU, MEW, DITTO und Glitch-Pokémon. Eier von Pokémon mit der Markierung `extra` erben diese.

**Nicht enthalten:** Geschlechter, Ei-Gruppen, zwei Eltern, Ei-Attacken, schillernde Pokémon, Eiertausch, Änderungen an der Pension.

## 2. Architektur

### 2.1 Regeln und Daten: `src/game/breeding.js` (neu)
Reine Funktionen ohne Oberfläche, damit sie direkt testbar sind:
- `G.breeding.baseForm(species)`: läuft die Entwicklungen rückwärts. Die Vorstufen werden aus `G.DATA.species[*].evos` abgeleitet, nicht von Hand gepflegt.
- `G.breeding.canBreed(mon)`: Ausschlussliste und `sp.glitch`.
- `G.breeding.hatchSteps(species)`: Zyklen × 128. Standard sind 20 Zyklen, nur die Abweichungen stehen in der Tabelle:

| Zyklen | Schritte | Grundformen |
|---|---|---|
| 5 | 640 | MAGIKARP |
| 10 | 1.280 | PIKACHU, CLEFAIRY, JIGGLYPUFF |
| 15 | 1.920 | CATERPIE, WEEDLE, PIDGEY, RATTATA, SPEAROW, ZUBAT, GEODUDE |
| 20 | 2.560 | alle übrigen, auch die Starter |
| 25 | 3.200 | ONIX, HITMONLEE, HITMONCHAN, MR_MIME, SCYTHER, JYNX, ELECTABUZZ, MAGMAR, PINSIR |
| 30 | 3.840 | OMANYTE, KABUTO |
| 35 | 4.480 | EEVEE, AERODACTYL |
| 40 | 5.120 | CHANSEY, LAPRAS, SNORLAX, DRATINI |

- `G.breeding.makeEgg(parent)`: erzeugt das Ei einschließlich DVs und `extra`.
- Konstanten `EGG_READY = 500`, `PRICE = 500`, `HATCH_LEVEL = 5` stehen nur hier.

### 2.2 Datenmodell
```js
mon.egg              // Zahl: verbleibende Schritte. Fehlt das Feld, ist es ein normales Pokémon
get isEgg()          // this.egg !== undefined; 0 heißt "schlüpft gleich"
state.breeder = null | { mon: JSON | null, egg: JSON | null, steps: 0 }
```
- Das Ei ist ein normales `Mon` mit `egg` und **0 KP** (Prinzip aus Kristall). Kampf, EP-Verteilung, Gift und Begleiter prüfen `hp > 0` und überspringen es damit von selbst.
- `name` liefert für Eier immer `EGG`/`EI`, damit die Art nirgends durchsickert.
- `toJSON()` schreibt `egg` nur bei Eiern. Alte Spielstände bleiben ohne Migration gültig.
- `healFull()` kehrt bei Eiern sofort zurück. Eine Stelle deckt damit Pokécenter, Mutter, Blackout und Skriptheilungen ab.
- Das Ei wird **beim Abgeben** ausgewürfelt und gespeichert. Neuladen vor dem Abholen ändert das Ergebnis also nicht.

### 2.3 Auswahl: standardmäßig verboten
`G.partyScreen({ pick })` lehnt Eier zentral ab. Nur wer `eggs: true` setzt, bekommt sie. So sind Items, Steine, TMs, Tauschpartner im Spiel, Namensbewerter, Pension, Züchter und ATTACKE ERINNERN auf einmal abgesichert, ebenso künftige Funktionen. Ausnahme ist nur das Einlagern am PC.

### 2.4 Schritte und Schlüpfen
- Ein Eintrag in `G.stepHooks` zählt `breeder.steps` und jedes Ei im Team.
- Geschlüpft wird **am Ende** von `onPlayerStep` (`src/game/overworld.js`), nach Türen, Kartenskripten, Trainern und wilden Pokémon. Kommt etwas dazwischen, schlüpft das Ei beim nächsten freien Schritt.
- `G.hatchEgg(mon)`: Animation, `egg` entfernen, volle KP, `G.dexOwn(mon)`, Spitzname anbieten. Mehrere fertige Eier schlüpfen nacheinander.

### 2.5 Ort: `src/scripts/breeder.js` (neu)
- Karte `CeruleanBreederHouse`, zur Laufzeit angelegt wie die SOCIAL ZONE. `mapdata.js` ist generiert und bleibt unberührt.
- Tür ins grüne Haus neben dem Supermarkt: Feld **(31, 25)**, Türkachel 19, Warp **hinten anhängen**, weil bestehende Warps über ihren Index verbunden sind. Im Prototyp geprüft. Feld (29, 25) scheidet aus, davor steht eine Figur.
- Innenraum aus dem Tileset `House`, Züchter und ein herumlaufendes DITTO.
- Gebäudestil, Musik und Ortsname ergänzen.

### 2.6 Dialogablauf
| Zustand | Reaktion |
|---|---|
| ohne Quellorden | erklärt, dass er nur mit erfahrenen Trainern arbeitet |
| nichts abgegeben | bietet Zucht an, Auswahl, Regeln und Preis nennen |
| 1–499 Schritte | Hinweis in drei Stufen, Pokémon kostenlos zurück möglich (mit Warnung: kein Ei) |
| ab 500 Schritten | Pokémon und Ei einzeln oder zusammen abholen |
| Team voll oder zu wenig Geld | sagt, was fehlt, alles bleibt sicher liegen |

## 3. Stellen, an denen ein Ei stören könnte

| Bereich | Datei | Maßnahme |
|---|---|---|
| Heilung | `pokemon.js` | `healFull()` überspringt Eier |
| Auswahl | `party.js` | Standard: verboten (2.3) |
| Teamliste, Bericht | `party.js` | Ei-Bild, `EI`, keine KP, kein Level, keine Attacken, Hinweis zur Restdauer |
| Feldattacken | `fieldmoves.js` | Eier in `partyWith` und `fieldMovesFor` auslassen |
| PC | `pc.js` | `EI` ohne Level, Freilassen gesperrt, E5 beim Einlagern |
| Link-Kampf, Kampfturm, Lounge, Tausch | `social.js`, `lounge.js` | zentral in `pickTeam` filtern. **Wichtig:** `lv50()` heilt, ein Ei würde sonst kämpfen. Auch die Abkürzung bei kleinem Team und `Math.min(3, party.length)` anpassen |
| Letztes Pokémon weggeben | `social.js`, `extra.js`, `breeder.js` | gemeinsamer Helfer `G.canPartWith(mon)` für E5 |
| Teambälle im Kampf | `battlescene.js` | Ei nicht als besiegtes Pokémon zeigen |
| Ruhmeshalle | `late.js` | Eier überspringen |
| Teilen-Bild, `S.partyHas` | `share.js`, `story.js` | Eier überspringen |
| Import und Export | `savetransfer.js` | `egg` und `breeder` prüfen (ganze Zahl im erlaubten Bereich), Zusammenfassung ohne Art |
| Bestenliste | `tools/scoreboard.py` | Eier nicht als stärkstes Pokémon werten |

Bei der Umsetzung alle Treffer von `\.party\b` und `boxes` noch einmal gegen diese Tabelle halten.

## 4. Darstellung
- `_EGG` als eigenes Bild über `G.defMon`, wie die Delegator-Puppe. Es verrät die Art nicht.
- Hinweise im Bericht nach Restschritten: über 2.560 „braucht noch lange“, bis 2.560 „bewegt sich manchmal“, bis 640 „Geräusche sind zu hören“, bis 128 „schlüpft gleich“.
- Schlüpfen: Ei wackelt, Risse, Blitz, Pokémon mit Ruf. Mit A abkürzbar.

## 5. Umsetzung in Arbeitspaketen

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| 1 | Regeln und Datenmodell (2.1, 2.2) | Regeltests grün, alte Spielstände laden unverändert |
| 2 | Absicherung (2.3, Abschnitt 3) | ein Ei im Team übersteht jeden Bereich der Tabelle |
| 3 | Haus, Züchter, Dialoge (2.5, 2.6) | Abgeben und Abholen klappen in allen Zuständen |
| 4 | Schritte und Schlüpfen (2.4) | Ei schlüpft auch neben Trainern, Türen und Gras korrekt |
| 5 | Bilder, Animation, deutsche Begriffe | Screenshots geprüft, `langtest` grün |
| 6 | Bestenliste, README, `docs/familien-server.md` | alle Tests grün |

AP 2 kommt bewusst vor AP 3: Erst wenn Eier überall sicher sind, kann man welche bekommen.

## 6. Tests: `tools/breedtest.js` (neu)
- **Regeln:** alle 151 Arten: Grundform, Brutdauer, Ausschlüsse. NIDORINA und NIDOQUEEN ergeben NIDORAN♀.
- **Vererbung:** zwei DVs übernommen, KP-DV korrekt abgeleitet, `extra` vererbt.
- **Speichern:** Hin und zurück mit Ei im Team, in der Box und beim Züchter. Alter Stand ohne die Felder. Manipulierte Werte werden abgelehnt.
- **Schutz:** Heilung, Blackout, BELEBER, SONDERBONBON, TM, Stein, Tausch, Kampf mit Ei auf Platz 1, Link-Team, letztes Pokémon.
- **Ablauf:** Abgabe bis Schlüpfen über echte Eingaben, Grenzen 499/500 Schritte, volles Team, zu wenig Geld, zwei Eier gleichzeitig.
- **Beide Editionen** und beide Sprachen.
- **Server:** Ei nicht in der Bestenliste (`familytest.py`).
- Danach alle bestehenden Tests und Zufallstests. Die neue Karte muss in `warpcheck` erreichbar sein.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Gerät mit alter Spielversion lädt einen Stand mit Ei und verliert das Feld `egg` | nach dem Update auf allen Geräten neu laden, vor dem Update Datenbank sichern |
| Übersehene Stelle im Code | Standard „verboten“, Ei mit 0 KP, Test je Tabellenzeile |
| Schlüpfen kollidiert mit anderer Szene | nur am Ende des Schritts und ohne laufendes Skript |
| Starter-Zucht macht das Spiel leichter | R1, Preis und Brutdauer, alle Werte an einer Stelle änderbar |

## 8. Abnahme
1. Mit Quellorden TAUBOGA abgeben, 500 Schritte laufen, Pokémon und Ei abholen.
2. Mit dem Ei kämpfen, heilen, speichern und auf einem anderen Gerät weiterspielen.
3. Nach 1.920 Schritten schlüpft TAUBSI auf Level 5 und steht im Pokédex.
4. Die Bestenliste zeigt das Ei nie, das geschlüpfte Pokémon schon.
