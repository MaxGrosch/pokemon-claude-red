# Implementierungsplan: Alltag (A) und Pokédex-Fundorte (B)

**Zielgruppe:** Coding Agent · **Basis:** `8518bcc` (`main`)
**Branches:** A = `feature/alltag`, danach B = `feature/pokedex-fundorte` vom neuen `main`
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** Teil A in `main`, Teil B umgesetzt auf `feature/pokedex-fundorte`
**Merge:** je Teil nach Freigabe per Squash, also zwei Commits auf `main`

## 1. Ziel und Regeln

### Teil A: Alltag

| # | Regel | Vorbild |
|---|---|---|
| A1 | Ein Pokémon geht nie verloren. Ist die aktive Box voll, kommt es in die nächste freie, und diese wird aktiv (mit Meldung) | Komfort späterer Editionen |
| A2 | Sind Team und alle 12 Boxen voll, wird der Ball nicht geworfen und nicht verbraucht, der Zug bleibt | Rot/Blau |
| A3 | Läuft ein Schutz ab und ist noch einer derselben Sorte da: „Noch einen einsetzen?“ | Schwarz 2/Weiß 2 |
| A4 | Solange ein Schutz wirkt, wird ein weiterer abgelehnt und nicht verbraucht | Feuerrot |
| A5 | Gift zieht unterwegs weiter 1 KP je 4 Schritte ab. Bei 1 KP endet die Vergiftung, niemand wird besiegt | Gen 4 |
| A6 | VM-Attacken lassen sich ersetzen, wenn die VM im Beutel liegt und das Pokémon sie wieder lernen kann | Attacken-Verlerner, Gen 2 |
| A7 | A-Knopf am Felsen fragt nach STÄRKE | Gen 2 |
| A8 | TMs, VMs und Steine: Das Team zeigt vorher „KANN ES“, „KANN ES NICHT“ oder „KENNT ES SCHON“ | Rot/Blau, dritter Zustand neu |

### Teil B: Pokédex

| # | Regel | Vorbild |
|---|---|---|
| B1 | Jeder gesehene Eintrag hat einen zweiten Reiter FUNDORT: Karte mit blinkenden Orten und Liste | Rot/Blau (AREA) |
| B2 | Je Ort: Art der Begegnung, Level und Häufigkeit in Prozent | eigene Ergänzung |
| B3 | Ohne wilden Fundort steht dort der Weg: Geschenk, Tausch, Preis, Entwicklung oder „nur in der blauen/roten Edition“ | eigene Ergänzung |
| B4 | Der Ruf erklingt beim Öffnen und erneut mit A | Rot/Blau (CRY) |
| B5 | Zweite Ansicht NACH GEBIET: je Gebiet alle Arten mit „gefangen 3/7“ | Schwarz 2/Weiß 2 |
| B6 | Nie gesehene Arten bleiben `----------`. Gebiete und Anzahlen sind immer sichtbar | Schutz vor Spoilern |

**Annahmen, die noch nicht besprochen sind:** A5 folgt Gen 4 statt Gen 5, damit das GEGENGIFT nützlich bleibt. B2 zeigt Prozente. B6 zeigt alle Gebiete, nicht nur besuchte: Das braucht kein neues Speicherfeld und wirkt sofort bei bestehenden Spielständen.

**Nicht enthalten:**
- Attacken ganz ohne Ersatz verlernen. Verlernen und neu beibringen würde die AP kostenlos auffüllen. Das Ersetzen verhindert das schon heute (`keepPP`).
- BLITZ per A-Knopf: Dafür gibt es kein Feld, vor dem man stehen kann.
- Boxen als Bilderraster und Boxzugriff überall (Paket C), Schillernde.

## 2. Grundsätze

1. **Regeln getrennt von der Oberfläche.** Reine Funktionen in eigenen Modulen, direkt testbar. Bildschirme rufen sie nur auf.
2. **Ableiten statt pflegen.** Fundorte, Türen und Entwicklungen kommen aus den Spieldaten. Von Hand gepflegt wird nur, was nirgends in den Daten steht (Geschenke, Tauschorte, RELAXO).
3. **Eine Stelle je Regel.** Heute schreiben drei Stellen Pokémon in Boxen und zwei Stellen zählen den Schutz. Danach je eine.
4. **Vollständig statt stichprobenartig prüfen.** 151 Arten × 2 Editionen sind klein genug, um alle zu testen.
5. **Spielstände bleiben gültig.** Einziges neues Feld ist `state.repelItem`, optional. Tauschformat und Link-Kampf ändern sich nicht, `VERSION` in `lounge.js` bleibt.
6. Generierte Dateien (`pokedata.js`, `maps.js`, `editions.js`) nicht ändern.

## 3. Befunde aus der Codeanalyse

| Befund | Folge | Beleg |
|---|---|---|
| Team und aktive Box voll: Fang verschwindet, Ball ist weg | **Datenverlust**, wird mit A1/A2 behoben | nachgestellt: 26 Pokémon vorher und nachher |
| Link-Tausch legt ohne Platzprüfung in die aktive Box (`social.js:482`, `:553`) | Box kann über 20 wachsen | Code |
| Ein neuer Schutz überschreibt den alten: 240 Schritte werden zu 100 | A4 | nachgestellt |
| `glitches.js:169` ersetzt `G.encounters.check` komplett und verwirft die Ausnahmen aus `early.js:224` und `mid.js:338` | In der Fossilienecke im MONDBERG gibt es nach dem Kampf wieder wilde Pokémon. Das Original verhindert das. Wird in AP A3 mit behoben | nachgestellt: 118 Kämpfe in 3.000 Prüfungen. Im POKéMON-TURM fängt ein Schrittskript den Fall ab |
| VM-Attacken lassen sich nirgends ersetzen (`battleflow.js:52`) | A6 | Code |
| `S.giftMon` prüft nur die aktive Box | Geschenk wird verweigert, obwohl andere Boxen frei sind | Code |

## 4. Architektur Teil A

### 4.1 Ablage: `src/game/storage.js` (neu)
```js
G.storage = { BOXES: 12, BOX_SIZE: 20, PARTY_SIZE: 6,
  room(),   // 'party' | Boxnummer | -1; ändert nichts
  store(m)  // legt ab → { where: 'party' | 'box' | 'full', box, switched }
}
```
- `room()` ist das heutige `findMonRoom` aus `extras.js`, dorthin verschoben. `extrastest` prüft sie jetzt dort.
- `store()` ist die **einzige** Stelle, die neue Pokémon in Team oder Box schreibt. Aufrufer:

| Aufrufer | Änderung |
|---|---|
| `G.receiveMon` (`battleflow.js`) | nutzt `store()`, meldet „BOX voll, gewechselt zu BOX n“ |
| `receive` und TAKE BACK (`social.js`) | nutzen `store()`. Bei `-1` **vorher** ablehnen, Angebot und Antwort bleiben erhalten |
| `S.giftMon` (`story.js`) | prüft `room() === -1` statt nur die aktive Box |
| GET POKéMON (`extras.js`) | eigener Boxwechsel entfällt |

Bewusst ausgenommen: Ablegen und Abholen am PC, Pension, Züchter und Tausch im Spiel. Dort wählt der Spieler den Platz, oder er ist gerade frei geworden.

**Wurfsperre (A2):** Prüfung in `useItem`, **bevor** der Ball aus dem Beutel genommen wird, Rückgabe `'cancel'`. Der Kampf fragt dann einfach neu nach der Aktion, dieser Weg existiert schon. `safariAction` braucht dieselbe Prüfung vor `safariBalls--`; `playerAction` muss dort `'cancel'` wie bei Items mit `continue` behandeln. Trainer- und Nicht-fangbar-Meldungen kommen weiterhin zuerst.

### 4.2 Schutz: `src/game/repel.js` (neu)
```js
G.repel = { STEPS: { REPEL: 100, SUPER_REPEL: 200, MAX_REPEL: 250 },
  use(id),   // false, wenn schon einer wirkt; sonst verbrauchen, state.repel und state.repelItem setzen
  tick()     // ein Schritt; true genau beim Ablaufen
}
```
- Beide `check`-Funktionen (`battleflow.js`, `glitches.js`) rufen `tick()` auf. Beim Ablaufen startet ein Skript: Meldung, dann bei `G.bag.has(repelItem)` die Frage.
- Alter Spielstand mit laufendem Schutz und ohne `repelItem`: nur die Meldung.
- `savetransfer.js`: `repelItem` muss fehlen, `null` sein oder in `STEPS` stehen, `repel` eine ganze Zahl von 0 bis 250.
- **Verbotszonen:** `G.encounters.blocked(map, x, y)` als gemeinsame Regel. `early.js` und `mid.js` tragen ihre Zonen dort ein, statt `check` zu umwickeln. `glitches.js` fragt sie ab. So kann ein späteres Ersetzen sie nicht mehr verlieren. Der Schutz zählt in diesen Zonen wie bisher nicht herunter.

**Umgesetzt (genauer als geplant):** `G.encounters.check` ist jetzt der feste Rahmen (Zonen, Schutz) und ruft `G.encounters.roll` auf. `glitches.js` ersetzt nur noch `roll`. Die Zonen melden sich mit `noBattlesAt(test)` an.

### 4.3 Gift: `G.rules.poisonStep(party)`
Reine Funktion, liefert die geheilten Pokémon:
```js
m.hp = Math.max(1, m.hp - 1);
if (m.hp === 1) { m.status = null; recovered.push(m); }
```
`onPlayerStep` zeigt je Pokémon eine Meldung. Der Zweig „kampfunfähig“ und der Blackout durch Gift entfallen, weil sie nicht mehr eintreten können. Eier und Besiegte (`hp <= 0`) bleiben unberührt. Im Kampf ändert sich nichts.

**Umgesetzt (zusätzlich):** Was das Feld auslöst, steht in `landOnTile()` und läuft nach der Meldung weiter. Sonst hätte sie auf einer Türschwelle die Tür verschluckt. Während eine Szene die Figur bewegt, wirkt Gift nicht, wie im Original.

### 4.4 VM ersetzen: `G.canForget(m, move)`
```js
!hmMoves.includes(move) || (G.bag.has(hmItemFor(move)) && m.canLearnTM(move))
```
- `learnMoveFlow` ersetzt damit die feste Sperre. Sonst erscheint ein Grund: „Ohne die VM im Beutel könntest du ZERSCHNEIDER nicht zurückholen.“
- **Warum die Bedingung:** VMs nutzen sich bei uns nicht ab und lassen sich weder wegwerfen noch verkaufen, aber in den PC legen. Liegt SURFER dort und man steht auf einer Insel, säße man fest.
- ATTACKE ERINNERN nutzt denselben Weg und funktioniert damit automatisch. Die AP-Regel `keepPP` bleibt unangetastet.

### 4.5 STÄRKE am Felsen
- Ein Felsen ist eine Figur, kein Kartenfeld. Deshalb in `G.scripts.talk` (`story.js`) nach den Kartenskripten: `a.obj.sprite === 'boulder'` → `G.strengthInteract()` in `fieldmoves.js`.

| Zustand | Reaktion |
|---|---|
| STÄRKE wirkt schon | „Felsen lassen sich jetzt bewegen.“ |
| Attacke oder Farborden (`RAINBOWBADGE`) fehlt | bisheriger Text |
| beides da | fragen, bei JA `G.ow.strength = true` |

- Der Menüweg ruft dieselbe Funktion `doStrength(m)` auf. Klick und Tipp auf einen Felsen funktionieren mit, weil sie `interact()` nutzen.

### 4.6 Anzeige im Team
- Neue Option `G.partyScreen({ note: m => ({ text, tone }) | null })`. Ist sie gesetzt, steht der Hinweis anstelle von KP-Balken und KP-Zahl.
- Regel als reine Funktion `G.bag.fit(id, m)` → `'can' | 'cannot' | 'knows' | null`, für TM/VM über `canLearnTM`, für Steine über `evoByItem`. Bei Eiern `null`.
- Gemessene Breiten in kleiner Schrift: 28, 52 und 56 Pixel. Der Platz des KP-Balkens hat 60, im ersten Feld 66.
- Nur Anzeige: Auswählen bleibt immer möglich, die bisherigen Meldungen bleiben.

## 5. Architektur Teil B

### 5.1 Fundort-Index: `src/game/habitat.js` (neu)
```js
G.habitat = {
  of(species, ed),  // → { spots: [{ area, how, min, max, pct }], ways: [{ kind, … }] }
  areas(ed),        // → [{ id, name, doors, species: [{ sp, how, min, max, pct }] }]
  doors(map)        // → Felder auf der Kartenansicht
}
```
Einmal je Edition berechnet und gemerkt, erst beim ersten Öffnen des Pokédex.

| Quelle | Ergebnis |
|---|---|
| `G.EDITIONS[ed].wild[map] \|\| G.DATA.wild[map]` | Gras oder Höhle, Wasser. Häufigkeit = Summe der `slotChances` je Art ÷ 256 |
| `G.DATA.superRod` | SUPERANGEL je Karte, aber nur mit Wasser (AZURIA-HÖHLE 2F hat Daten, aber keins) |
| `goodRod`, KARPADOR | „überall am Wasser“, ohne Kartenmarken |
| `obj.mon` in den Karten | feste Pokémon: MEWTU, ARKTOS, ZAPDOS, LAVADOS, VOLTOBAL, LEKTROBAL |
| `species.evos` | „entwickelt sich aus …“ mit Level, Stein oder Tausch |
| `editions.js` (`prizes`) | Preise der Spielhalle |
| Vergleich beider Editionen | „nur in der anderen Edition“ |
| kleine Tabelle `SPECIAL` in `habitat.js` | Starter, RELAXO (Route 12 und 16), EVOLI, KICKLEE, NOCKCHAN, LAPRAS, Fossilien, Orte der Tauschpartner |

`G.edition.wild(map)` kennt nur die laufende Edition. Für den Vergleich bekommt es einen optionalen zweiten Parameter `ed`.

**Gebiete:** Stockwerke werden über `G.mapDisplayName` zusammengefasst. Im Prototyp ergeben sich **45 Gebiete**, etwa ein MONDBERG statt drei Etagen. Reihenfolge: Routen nach Nummer, dann Orte.

**Höhlen auf der Karte:** Suche in die Breite von allen Außentüren nach innen. Jede Innenkarte erbt **alle gleich nahen** Türen. Im Prototyp geprüft: DIGDAS HÖHLE liefert Route 2 und Route 11, der FELSTUNNEL beide Eingänge auf Route 10, die SAFARI-ZONE FUCHSANIA CITY. Eine einfache Suche mit nur einer Tür hätte bei DIGDAS HÖHLE Route 2 verschluckt.

### 5.2 Kartenansicht: `townmap.js` aufteilen
`G.townMap = { size(), draw(s, x, y, t, { marks }) }` herauslösen. TOWN MAP, FLIEGEN und Fundort zeichnen damit dieselbe Karte. Für TOWN MAP und FLIEGEN darf sich kein Pixel ändern (Bildvergleich vor und nach dem Umbau).

### 5.3 Pokédex-Bildschirme (`pokedex.js`)

**Umgesetzt (abweichend):** Der Pokédex ist aus `menus.js` in eine eigene Datei gezogen. Im Reiter FUNDORT blättern HOCH/RUNTER durch die Orte statt durch die Einträge, der gewählte Ort leuchtet auf der Karte. Der Ruf wartet beim Blättern einen Moment. Einmalige Pokémon stehen im Eintrag, zählen aber nicht zum Gebiet.

| Bildschirm | Bedienung |
|---|---|
| Liste nach Nummer | wie heute, SELECT oder Tippen auf den Reiter wechselt zu NACH GEBIET |
| Liste nach Gebiet | Gebiete links, Arten rechts, „gefangen n/m“; startet beim aktuellen Gebiet |
| Eintrag | LINKS/RECHTS: Reiter EINTRAG und FUNDORT. HOCH/RUNTER: voriger/nächster gesehener Eintrag. A: Ruf. B: zurück |

- `G.dexPage(sp, fromCatch)` wird auch nach dem Fang, bei Bills Bildern, im Dojo und am Fernglas benutzt. Dort bleibt alles wie heute: eine Seite, A oder B schließt. Die neuen Reiter gibt es nur mit `{ browse: true }` aus der Liste.
- Reiter sind tippbar (`Pt.in`), damit am Handy kein SELECT nötig ist.
- Die Karte im Reiter FUNDORT ist schon verkleinert. Marken blinken und haben einen dunklen Rand, sind also nicht nur über Farbe erkennbar.

## 6. Arbeitspakete

| AP | Inhalt | Größe | Fertig, wenn |
|---|---|---|---|
| **A1** | Ablage und Wurfsperre (4.1) | M | der nachgestellte Verlust ist ein grüner Test |
| **A2** | Gift (4.3) | S | 1-KP-Grenze getestet, `breedtest` angepasst |
| **A3** | Schutz und Verbotszonen (4.2) | M | Frage, Ablehnung, alter Spielstand, MONDBERG |
| **A4** | VM ersetzen, STÄRKE am Felsen (4.4, 4.5) | S–M | alle fünf VMs mit und ohne VM im Beutel |
| **A5** | Anzeige im Team (4.6) | S | Screenshots geprüft |
| **A6** | Deutsche Texte, README, `docs/familien-server.md` | S | alle Tests grün, dann Freigabe zum Merge |
| **B1** | Fundort-Index (5.1) | M | alle 151 Arten in beiden Editionen haben eine Antwort |
| **B2** | Kartenansicht aufteilen (5.2) | S | Bildvergleich ohne Abweichung |
| **B3** | Eintrag mit Reitern und Ruf (B1–B4) | M | Tastatur, Maus und Touch |
| **B4** | Ansicht nach Gebiet (B5, B6) | M | Zahlen stimmen mit dem Index überein |
| **B5** | Deutsche Texte, README | S | alle Tests grün, dann Freigabe zum Merge |

A1 kommt zuerst, weil es Datenverlust verhindert. Je AP ein Commit auf dem Branch, damit sich A1 bei Bedarf einzeln übernehmen lässt.

## 7. Tests

**`tools/alltagtest.js` (neu, Teil A)**
- **Ablage, Eigenschaftstest:** 500 zufällige Belegungen, je ein neues Pokémon. Immer gilt: Gesamtzahl +1 oder ausdrücklich abgelehnt, keine Box wächst durch die Ablage über 20.
- Fang mit voller Box, mit 246 Pokémon (Ball und Zug bleiben), dasselbe in der Safari-Zone, Geschenk, Link-Tausch, TAKE BACK.
- Schutz: Grenzen 1 und 0, JA, NEIN, letzter verbraucht, zweiter abgelehnt, alter Stand ohne `repelItem`, manipulierter Import.
- Verbotszonen über das **endgültige** `G.encounters.check`, nicht über die einzelne Datei.
- Gift: 3, 2 und 1 KP, zwei Vergiftete gleichzeitig, Ei im Team.
- VM: im Beutel, im PC, nicht vorhanden; AP werden durch Hin- und Hertauschen nie mehr.
- STÄRKE: alle drei Zustände über echte Tastendrücke, danach lässt sich der Felsen schieben.

**`tools/dextest.js` (neu, Teil B)**
- **Vollständigkeit:** Jede Art hat in jeder Edition mindestens einen Fundort oder Weg. Einzige Ausnahme ist MEW, ausdrücklich im Test genannt.
- **Gegenprobe:** Aus dem Index zurückgerechnete Begegnungen entsprechen den Rohdaten. Prozente je Gebiet und Begegnungsart ergeben 100 (Rundung ±1).
- Jede Marke liegt auf der Karte. Jedes Innengebiet hat mindestens eine Tür.
- Exklusive Arten: Rot zeigt bei SANDAN „nur in der blauen Edition“, Blau bei RETTAN umgekehrt.
- Ungesehene Arten erscheinen in keiner Ansicht mit Namen.
- Bildvergleich für TOWN MAP und FLIEGEN.

**Bestehende Tests:** `breedtest` (Zeile 119 ff.) erwartet heute einen Gifttod und wird auf A5 umgestellt. Danach alle vorhandenen Tests und Zufallstests in beiden Editionen. `familytest` und `editionsync` nacheinander, beide bauen `dist-lan`.

## 8. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Schutz-Frage erscheint beim schnellen Laufen und wird weggeklickt | Vorauswahl NEIN würde nerven, daher JA. Kosten im Fehlerfall: ein Schutz |
| Gerät mit alter Spielversion | unkritisch, `repelItem` wird dort ignoriert |
| Glitches brauchen das alte Verhalten | Verbotszonen greifen nur an den zwei Stellen des Originals. Zufallstests mit Trainer-Fly und MISSINGNO. wiederholen |
| Prozentwerte täuschen Genauigkeit vor | Angabe gilt je Begegnung, nicht je Schritt. So in der Fußzeile benennen |
| Handgepflegte Tabelle `SPECIAL` veraltet | Der Vollständigkeitstest meldet fehlende Arten |

## 9. Abnahme

**Teil A**
1. Volle Box, volles Team: Pokémon fangen. Es liegt in der nächsten Box, eine Meldung nennt sie.
2. Schutz auslaufen lassen, mit JA verlängern, danach einen zweiten versuchen: abgelehnt, nicht verbraucht.
3. Vergiftet laufen: Bei 1 KP endet die Vergiftung.
4. ZERSCHNEIDER durch eine andere Attacke ersetzen und wieder beibringen.
5. In der SIEGESSTRASSE am Felsen A drücken und ihn schieben.
6. TM öffnen: Das Team zeigt, wer sie lernen kann.

**Teil B**
1. PIKACHU öffnen: Ruf, Reiter FUNDORT zeigt VERTANIA-WALD und KRAFTWERK.
2. In Rot und Blau dieselbe exklusive Art vergleichen.
3. NACH GEBIET öffnen: Das aktuelle Gebiet ist ausgewählt, die Zahl steigt nach einem Fang.
4. Alles einmal am Handy per Touch.
