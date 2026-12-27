# Implementierungsplan: Aus MEWTUs Ei schlüpft ein MEW

**Zielgruppe:** Coding Agent · **Basis:** `82ed767` (`main`) · **Branch:** `feature/mew-ei`
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** umgesetzt
**Merge:** nach Freigabe per Squash, also ein Commit auf `main`
**Vorgänger:** [`pokemon-zuechter.md`](pokemon-zuechter.md). Dessen Regeln R1 bis R11 und E1 bis E5 gelten weiter, außer hier steht etwas anderes.

Abweichungen bei der Umsetzung:
- Hat man MEWTU schon abgeholt, sagt die Züchterin zum übrigen Ei auch einen eigenen Satz.
- `livetest.js` schlug abends fehl, schon auf `main`: Glühwürmchen aus dem ersten Vergleichslauf verbrauchten im zweiten Zufallszahlen. Eigener Commit, geprüft wird jetzt bei Tag und bei Nacht.
- Ein altes Gerät hat noch seinen eigenen Stand. Nach dem Neuladen fragt es, welcher gilt, wie nach jedem Spiel auf zwei Geräten.

## 1. Ziel

Wer MEWTU bei der Züchterin in AZURIA CITY abgibt, bekommt einmal pro Spielstand ein Ei, aus dem ein MEW schlüpft. Bisher gibt es MEW nur über den Glitch-Trick.

| # | Regel | Wert |
|---|---|---|
| M1 | Elternteil | nur MEWTU. ARKTOS, ZAPDOS, LAVADOS, MEW und DITTO bleiben ohne Ei |
| M2 | Schlüpft als | MEW, Level 5, Attacke PFUND |
| M3 | Menge | **ein Ei pro Spielstand**. Rot und Blau zählen getrennt |
| M4 | Verbraucht ist das Ei | erst beim **Abholen des Eis**, nicht beim Abgeben von MEWTU |
| M5 | Brutdauer | 80 Zyklen = 10.240 Schritte |
| M6 | Preis, Wartezeit, Vererbung | wie bei allen: 500 ¥, 500 Schritte, VERTEIDIGUNG und SPEZIAL von MEWTU |
| M7 | MEWTU mit Markierung `extra` | kein Ei |
| M8 | Geheimnis | Weder Züchterin noch Ei verraten, was schlüpft |
| M9 | Pokédex | Seite FUNDORTE nennt bei MEW das Ei, sobald man MEW gesehen hat |

**Begründungen**
- **M3:** Ohne Grenze gäbe es beliebig viele MEW für je 500 ¥.
- **M4:** Wer MEWTU vor den 500 Schritten zurückholt, bekommt kein Ei (E1). Würde schon das Abgeben zählen, wäre die einzige Chance dann verloren.
- **M5:** Kristall nennt für MEW 120 Zyklen. Nach der Hausregel (Zyklus halbiert auf 128) wären das 15.360 Schritte. Gewählt sind die 80 Zyklen der legendären Vögel, doppelt so lange wie bisher das längste Ei:

| Gemessen | Schritte/s | 10.240 Schritte | 15.360 Schritte |
|---|---|---|---|
| Gehen | 3,6 | 47 min | 71 min |
| Rennen (B) | 7,1 | 24 min | 36 min |
| Rad | 9,3 | 18 min | 27 min |

  `TEMPO ×2` halbiert diese Zeiten.
- **M7:** Ein Pokémon aus dem früheren Menüpunkt `POKéMON ERHALTEN` vererbt seine Markierung. Das MEW zählte nicht für Pokédex und Bestenliste, und das einzige Ei wäre verbraucht.

**Nicht enthalten:** Eier der drei Vögel, Zucht mit MEW, Eiertausch, neue Attacken, eine eigene Animation.

## 2. Kritische Prüfung

Die Idee wurde als Prototyp auf einer Kopie gebaut. `breedtest.js`, `dextest.js` und `langtest.js` meldeten nur, was sich ändern soll (Abschnitt 5).

| # | Fund | Folge für den Plan |
|---|---|---|
| **K1** | MEWTU ist in den Daten keine Entwicklung von MEW. `baseForm('MEWTWO')` liefert MEWTU | Eigene Tabelle in der Zuchtregel. Ein Eintrag in `evos` wäre falsch: MEW könnte sich dann entwickeln |
| **K2** | `validEgg` begrenzt die Schritte über `hatchSteps`. Heute gelten für MEW 2.560, ein Ei mit 10.240 fällt durch | MEW in `OTHER_CYCLES` eintragen, sonst weist das Spiel den eigenen Spielstand ab |
| **K3** | Ein nicht neu geladenes Gerät kann einen Stand mit diesem Ei **nicht lesen**. `validSave` der jetzigen Version gibt `false` | Laut Code meldet es „konnte nicht gelesen werden“ und überschreibt nichts. Das gehört in Test und Anleitung |
| **K4** | `canBreed` ist heute eine reine Artprüfung und kennt keinen Grund für ein Nein | Neue Funktion `refusal(mon)` mit Grund, `canBreed` leitet sich daraus ab |
| **K5** | FUNDORTE ist nur bei MEW leer, `dextest.js` prüft genau das | Neue Art `egg` in `habitat.js`. Danach hat jede der 151 Arten einen Eintrag |
| **K6** | Liegt das Ei noch bei der Züchterin, ist `state.breeder` belegt | Ein zweites MEWTU lässt sich so nicht dazwischenschieben. Kein Zusatzcode nötig |

**Schlupflöcher**

| Versuch | Ergebnis |
|---|---|
| MEWTU nach dem Abholen noch einmal abgeben | Merker gesetzt, eigener Text |
| Fremdes MEWTU eintauschen | hilft nicht, der Merker gehört zum Spielstand |
| `FRÜHERER STAND` vor dem Abholen laden | Merker und Ei sind beide weg, kein Gewinn |
| MEW vertauschen, dann `FRÜHERER STAND` | gesperrt, hinter einen Tausch geht es nicht zurück |
| Neu laden, um bessere Werte zu bekommen | Das Ei steht schon beim Abgeben fest. Vor dem Abgeben neu laden geht, wie bei jedem Ei |
| `NEUES SPIEL` | erlaubt ein weiteres MEW, verlangt aber wieder den Weg bis MEWTU. Bewusst zugelassen |

## 3. Architektur

### 3.1 Regel: `src/game/breeding.js`
Die Ausnahme steht als Daten an einer Stelle, der Ablauf bleibt für alle Arten gleich.
```js
// one egg per save, and not of their own kind. MEWTWO isn't an evolution of MEW, so the evolutions don't know this one
const ONCE = { MEWTWO: { child: 'MEW', flag: 'EVENT_GOT_MEW_EGG' } };

childOf(species)   // ONCE[species]?.child, sonst baseForm(species)
refusal(mon)       // null | 'never' | 'again'
canBreed(mon)      // !refusal(mon)
taken(egg)         // setzt den Merker, wenn egg.species ein child aus ONCE ist
```
- `refusal` prüft in dieser Reihenfolge: Ei oder Glitch → `never`; in `ONCE`: `extra` → `never`, Merker gesetzt → `again`, sonst `null`; in `NO_EGGS` → `never`.
- `makeEgg` nutzt `childOf` statt `baseForm`. `hatchSteps` bleibt bei `baseForm`, denn es bekommt die Art **im** Ei.
- `OTHER_CYCLES` erhält `MEW: 80`.
- `baseForm` bleibt unverändert. Es beschreibt Entwicklungen, keine Zucht.

### 3.2 Datenmodell
Nur ein Merker: `state.flags.EVENT_GOT_MEW_EGG`. Kein neues Feld, keine Migration, keine Änderung am Server. Alte Stände haben den Merker nicht, das bedeutet richtig „noch kein Ei geholt“.

### 3.3 Züchterin: `src/scripts/breeder.js`
- `takeEgg`: Merker, Geld, Team und `b.egg = null` ändern sich **vor** dem ersten `yield`, also im selben Bild. Einen halben Zustand kann so niemand sichern.
- Texte, Dialoge englisch mit deutschen Begriffen (R11):

| Moment | Text |
|---|---|
| Ablehnung `never` | wie heute: `{0} won't find an EGG here.` |
| Ablehnung `again` | `{0} won't find another EGG.` |
| Abholen, wenn das MEW-Ei dabei ist | `There you are! We found an EGG, but I've never seen one like it! It feels warm, and my DITTO won't leave its side.` Danach die gewohnten Sätze zu Preis und Rückgabe |

- Die Ablehnung steht in einer Zeile der Teamauswahl, Platz sind 212 Pixel. Gemessen: mit MEWTU 149, mit dem Spitznamen FEUERTEUFEL 185.
- Der Text beim Abholen richtet sich nach der Art des Eis (`ONCE`), nicht nach dem Pokémon: MEWTU kann schon abgeholt sein.

### 3.4 Pokédex: `src/game/habitat.js`, `src/game/pokedex.js`
- `SPECIAL.MEW = [{ kind: 'egg', at: 'CeruleanCity', from: 'MEWTWO' }]`, neue Zeile in `wayRow`: `EGG OF {0}` / `EI VON {0}`.
- Der Name läuft über `nameOf`. Wer MEWTU nie gesehen hat, liest ihn also nicht.
- Den Kommentar „both empty only for MEW“ anpassen.

### 3.5 Was ohne Änderung funktioniert
- **Schlüpfen:** `HatchScene`, Ruf, Spitzname und `G.dexOwn`. Bilder von vorn, hinten und als Symbol sind vorhanden.
- **Live-Meldung:** Das Schlüpfen löst den Erfolg `mon_MEW` aus. MEW steht in `LEGENDARY` und gilt damit als große Meldung („… erhält MEW!“).
- **Bestenliste:** MEW zählt, damit sind 151 möglich. Die Meldung zum vollständigen POKéDEX gibt es schon.
- **Diplom:** zählt MEW weiterhin nicht mit, 150 genügen wie im Original.
- **Tausch, PC, Kampf, Heilung:** Das Ei ist ein gewöhnliches Ei.

## 4. Umsetzung in Arbeitspaketen

| AP | Inhalt | Fertig, wenn |
|---|---|---|
| 1 | Regeltests umstellen und ergänzen, sie schlagen zuerst fehl. Dann 3.1 | Regeltests grün, die 145 übrigen Arten mit Ei liefern dasselbe wie vorher |
| 2 | Züchterin (3.3) mit Tests per Tastendruck | alle Zustände aus Abschnitt 5 grün |
| 3 | Pokédex (3.4) und deutsche Texte | `dextest`, `langtest` grün, Screenshot geprüft |
| 4 | Spielstand, zwei Geräte, Server (K3) | alte Version überschreibt nichts, Bestenliste zählt richtig |
| 5 | Anleitung, README, Planstatus, alle Tests | alles grün, Branch gepusht |

Je Arbeitspaket ein Commit auf dem Branch.

## 5. Tests

**Bestehende Prüfungen, die sich ändern**

| Datei | Heute | Künftig |
|---|---|---|
| `breedtest.js` | MEWTU steht in der Liste ohne Ei | fünf Arten ohne Ei, MEWTU eigens geprüft |
| `breedtest.js` | die Züchterin lehnt MEWTU ab | ARKTOS übernimmt diesen Fall |
| `dextest.js` | nur MEW ohne Fundort | keine Art ohne Fundort, beide Editionen |

**Neu in `breedtest.js`**
- **Regeln:** MEWTU → MEW, Level 5, 10.240 Schritte, zwei DVs von MEWTU, 0 KP. `baseForm('MEWTWO')` bleibt MEWTU, MEW entwickelt sich nicht.
- **Unverändert:** Grundform und Brutdauer aller übrigen Arten, gegen die bestehende Verteilungstabelle.
- **Ablauf per Tastendruck:** abgeben, 500 Schritte, abholen, ausbrüten, MEW im Team und im Pokédex.
- **Merker (M4):** nach vorzeitigem Zurückholen nicht gesetzt, nach Abholen nur von MEWTU nicht, nach dem Ei gesetzt. Danach Ablehnung `again`, auch mit einem zweiten MEWTU, mit Spitznamen und nach Speichern und Laden.
- **Abbruch:** zu wenig Geld und volles Team setzen den Merker nicht und kosten nichts.
- **`extra` (M7):** MEWTU mit Markierung wird abgelehnt, der Merker bleibt frei.
- **Speichern:** Ei im Team, in der Box und bei der Züchterin. 10.240 gültig, 10.241 und -1 abgelehnt.
- **Geheimnis (M8):** Kein gezeichneter Text und keine Zusammenfassung enthält vor dem Schlüpfen `MEW` als eigenes Wort.
- **Beide Editionen** (`EDITION=blue`).

**In anderen Dateien**
- `dextest.js`: Zeile bei MEW, MEWTU ungesehen → Name verborgen.
- `livetest.js`: Schlüpfen meldet `got` mit MEW, als große Meldung.
- `familytest.py`: Ei zählt nicht, geschlüpftes MEW ergibt 151.
- `autosavesync.js`: Ein Gerät bekommt aus dem Account einen unlesbaren Stand. Es meldet das, der Account bleibt unverändert.

**Gegenproben:** Merker nicht setzen, Merker schon beim Abgeben setzen, `extra` nicht prüfen, `MEW: 80` entfernen. Jede muss mindestens einen Test rot machen.

**Zum Schluss** alle Reihen aus der README, auch `stepfuzz`, `fuzzbattle` und `pvpfuzz`. Reihen, die `family.py` starten, laufen nacheinander.

## 6. Dokumentation
- `docs/familien-server.md`: MEWTU aus der Liste ohne Eier nehmen. Eigener Punkt „Ein besonderes Ei“ ohne Auflösung, damit die Überraschung bleibt. Hinweis zum Neuladen aller Geräte.
- `README.md`: Absatz Breeding ergänzen, englisch und mit Auflösung wie beim MEW-Trick.
- Kopfkommentar in `breeding.js`.

## 7. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Gerät mit alter Seite kann den Stand nicht lesen (K3) | überschreibt nichts, Test, Hinweis: nach dem Update alle Seiten neu laden |
| Zurück zur alten Version, während ein solches Ei existiert | erst ausbrüten: Ein geschlüpftes MEW liest auch die alte Version. Oder die Sicherung in `data/backups/` nutzen |
| 10.240 Schritte sind zu lang oder zu kurz | eine Zahl in `OTHER_CYCLES`. Nach unten gilt: Vorhandene Eier mit mehr Restschritten würden ungültig, also vorher ausbrüten |
| Merker sitzt an der falschen Stelle, die einzige Chance geht verloren | M4, eigene Tests und Gegenproben in beide Richtungen |

## 8. Abnahme
1. MEWTU bei der Züchterin abgeben, vor 500 Schritten zurückholen, wieder abgeben: klappt.
2. Nach 500 Schritten MEWTU und Ei abholen. Text und Bericht verraten nichts.
3. Nach 10.240 Schritten schlüpft MEW auf Level 5. Bei den anderen erscheint die Meldung, die Bestenliste zählt eins mehr.
4. MEWTU noch einmal abgeben: Die Züchterin findet kein weiteres Ei.
5. Am Handy weiterspielen: Ei oder MEW sind da.
