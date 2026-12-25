# Implementierungsplan: Komfort- und Kampfpaket

**Zielgruppe:** Coding Agent · **Basis:** `1b02a54` (`feature/extras-menu`) · **Branch:** `feature/komfort-und-kampf`, von der Basis abzweigen
**Nutzung:** privat, im Familienkreis, über den Heimserver (`tools/family.py`)
**Status:** umgesetzt, bis auf Phase 7

Änderungen gegenüber dem ursprünglichen Plan (Vorgaben des Auftraggebers):
- **F10 Automatisch speichern ist gestrichen** (Risiko für Spielstände). Phase 7 bleibt als Entwurf für später stehen. `writeSave`, `autosave.js` und `options.autosave` gibt es nicht.
- **Volltreffer:** 26/256 ≈ 10 % statt 6,6 %. Stufen: 10 / 17 / 25 / 33 / 50 %.
- **EP-Teiler:** Bank 25 % statt 50 %.
- **Arenaleiter** kämpfen sofort nach Orden und TM erneut, nicht erst nach dem Champ.
- **Vier Geist-Attacken:** LICK, CONFUSE RAY und NIGHT SHADE waren es schon, DREAM EATER ist neu. Er nutzt weiter SPECIAL: Als Geist-Attacke wäre er sonst physisch und bei GENGAR schwächer (Angriff 65, Spezial 130). Gegen Normal-Pokémon wirkt er jetzt nicht mehr.

Abweichungen bei der Umsetzung:
- Fächer im Kampf: TM/HM fehlt dort ganz, KEY zeigt nur die POKé FLUTE.
- `G.onSelect` steht in `bag.js` statt `fieldmoves.js`, bei den übrigen Taschenfunktionen.
- Der SELECT-Hinweis erscheint nur, wenn ein passendes Item in der Tasche liegt.
- `tools/talkfuzz.js` wählt jetzt Attacken mit AP und kampffähige Pokémon. Durch die Revanchen verliert der Bot erstmals Pokémon und blieb sonst hängen.

## 1. Ziel und Umfang

| # | Feature | Ergebnis für den Spieler |
|---|---|---|
| F1 | Typen-Korrekturen | Geist ist sehr effektiv gegen Psycho; dazu drei weitere Korrekturen aus Gold/Silber |
| F2 | Volltrefferquote | Feste Stufen statt Berechnung aus der Initiative |
| F3 | EP-Teiler modern | Kämpfer erhalten volle EP, der Rest des Teams ein Viertel; abschaltbar |
| F4 | Effektivität bei der Attackenwahl | ▲ / ▼ / × neben jeder Attacke |
| F5 | Tasche mit Fächern | ITEMS, BALLS, TM/HM, KEY; keine Platzgrenze mehr |
| F6 | TMs unbegrenzt nutzbar | Eine TM bleibt nach Gebrauch erhalten |
| F7 | Item auf SELECT | Fahrrad, Angel usw. per Tastendruck |
| F8 | Attacken-Erinnerer | Neuer EXTRAS-Eintrag `REMIND MOVE` |
| F9 | Trainer-Revanche | Besiegte Trainer und Arenaleiter erneut herausfordern |
| ~~F10~~ | ~~Automatisch speichern~~ | gestrichen, siehe Status |

**Nicht enthalten:** Spezial-Trennung, neue Typen, getragene Items, Migration alter Spielstände, zweiter Speicherplatz, Revanche gegen Rivale und Giovanni. Die Top Vier sind schon heute wiederholbar.

## 2. Regeln für den Agent

1. Phasen der Reihe nach umsetzen. Fertig ist eine Phase erst mit grüner Abnahme. Danach ein Commit pro Phase.
2. Vanilla-JS, IIFE `(function (G) { 'use strict'; … })(window.G);`, keine Abhängigkeiten, kein Build, lauffähig per `file://`.
3. Abläufe sind Generatoren (`yield` = ein Frame). Kein `setTimeout` und kein `async` in der Spiellogik. Ausnahme: der Upload in `cloudsave.js`, der schon Promises nutzt.
4. Regeln und UI trennen: Rechenfunktionen ohne Dialoge und ohne Zustandsänderung, damit sie headless testbar sind.
5. Generierte Dateien nicht ändern (`src/data/pokedata.js`, `maps.js`, `music.js`).
6. Neue Felder nur in `newState()` (`overworld.js:16`) mit Standardwert anlegen. `loadSave` ergänzt fehlende Felder der obersten Ebene daraus. `options` wird dabei **als Ganzes** ersetzt, deshalb Schalter so prüfen, dass `undefined` dem Standard entspricht (`!== false` für „an“).
7. Balancewerte als benannte Konstanten an einer Stelle (`rules.js`, `rematch.js`), keine verstreuten Zahlen.
8. UI-Texte auf Englisch wie im Spiel. Die Schrift hat ▲ ▼ ×, aber kein ½ oder ★.
9. Zeilennummern gelten für die Basis. Bei Abweichung nach dem Symbolnamen suchen.
10. Weicht der Code vom Plan ab: nicht raten, sondern die Abweichung im Commit nennen. Bei Verhaltensänderungen nachfragen.

## 3. Entscheidungen

### Vom Auftraggeber festgelegt
- Die zehn Features oben.
- Keine Rückwärtskompatibilität, es gibt noch keine Spielstände.

### Im Plan getroffen (vor Phase 1 widersprechbar)

| # | Entscheidung | Begründung |
|---|---|---|
| E1 | F1 und F2 gelten immer, ohne Schalter | Im Link-Kampf rechnen beide Browser getrennt. Unterschiedliche Regeln ließen die Kämpfe auseinanderlaufen |
| E2 | Alle vier Typen-Änderungen aus Gen. 2 zwischen den vorhandenen Typen | „Typen-Korrekturen“ ist Plural; nur eine zu übernehmen ergäbe eine Mischtabelle |
| E3 | Volltreffer: 26/256 normal, 64/256 bei SLASH & Co. Schaden bleibt unverändert | Vorgabe „ca. 10 %“, Stufenprinzip aus Gold/Silber |
| E4 | EP: Kämpfer 100 %, Bank 25 %, Schalter in EXTRAS, Standard **an** | Prinzip aus Gen. 6, Anteil vom Auftraggeber festgelegt, siehe H1 |
| E5 | `EXP_ALL` wirkt nur noch bei ausgeschaltetem EP-Teiler, dann wie bisher | Sonst würden sich beide überlagern. Aus = Originalregel |
| E6 | Effektivität wird immer angezeigt, auch bei unbekannten Gegnern | Kinderfreundlich und einfach. Das Original ab Gen. 7 zeigt sie erst nach der ersten Begegnung |
| E7 | Keine Platzgrenze in der Tasche, Stapel weiter bis 99 | Unbegrenzte TMs würden 20 Plätze verstopfen (55 TMs/HMs) |
| E8 | TMs verhalten sich wie Basis-Items: genau eine, nicht verkäuflich, nicht wegwerfbar | Mehrere Exemplare haben keinen Nutzen mehr |
| E9 | Beim Ersetzen per TM oder Erinnerer übernimmt die neue Attacke die restlichen AP | Sonst wären TMs eine kostenlose AP-Heilung. Regel aus Gen. 5 |
| E10 | Revanche: Trainer und Arenaleiter sofort nach dem Sieg. Danach 300 Schritte Pause pro Trainer | Schritte statt Uhrzeit: unabhängig von Tempo ×2 und Systemuhr |
| E11 | Revanche-Level: Team wird so angehoben, dass der Stärkste 2 Level unter dem stärksten eigenen Pokémon liegt, nie unter Originallevel | Bleibt fordernd, ohne unfair zu sein |

## 4. Architektur

Neue Dateien, je mit einer Aufgabe:

| Datei | Inhalt | Position in `index.html` |
|---|---|---|
| `src/game/rules.js` | Typen-Korrekturen, Volltrefferstufen, EP-Verteilung | nach `pokemon.js`, vor `battle.js` |
| `src/game/rematch.js` | Revanche-Regeln und Dialog | nach `scripts/extra.js`, vor `share.js` |

Geänderte Dateien: `battle.js`, `battlescene.js`, `bag.js`, `pc.js`, `extras.js`, `fieldmoves.js`, `battleflow.js`, `pokemon.js`, `menus.js`, `overworld.js`, `title.js`, `main.js`, `cloudsave.js`, `glitches.js`, `lounge.js`, `scripts/early.js`, `scripts/mid.js`, `scripts/late.js`, `tools/lounge.py`, `tools/build_site.js`, `README.md`.

`tools/headless.js` liest die Skriptliste aus `index.html`. Neue Dateien sind damit automatisch in allen Tests und im Website-Build aktiv.

**Neue Felder in `newState()`:**

```js
registered: null,   // Item-ID auf SELECT
rematch: {},        // Trainer-Schlüssel → steps, ab denen er wieder kämpft
bagPocket: 0,       // zuletzt offenes Fach
options: { …, expShare: true }
```

`newState()` steht vor `bag.js` und `rules.js`; hier nur einfache Werte, keine Aufrufe.

---

## Phase 1: Kampfregeln (F1, F2)

**1a. Typen** in `rules.js`. `G.DATA.typeChart` ist eine Liste `[Angriff, Verteidigung, Faktor]`. Direkt dort ersetzen, dann stimmen Kampf, Gegner-KI und Website-Build ohne weitere Änderung:

```js
const FIXES = [['GHOST','PSYCHIC_TYPE',2], ['BUG','POISON',0.5], ['POISON','BUG',1], ['ICE','FIRE',0.5]];
for (const [a, d, x] of FIXES) {
  const row = G.DATA.typeChart.find(r => r[0] === a && r[1] === d);
  if (row) row[2] = x; else G.DATA.typeChart.push([a, d, x]);
}
```

ICE→FIRE fehlt heute in der Tabelle und muss angehängt werden. Faktor 1 ist zulässig, `typeMult` multipliziert nur.

**1b. Volltreffer** in `rules.js`, verwendet in `Battle.calcDamage` (`battle.js:396`):

```js
const CRIT = [26, 43, 64, 85, 128];           // von 256, je Stufe
G.rules.critChance = (high, focus) => CRIT[Math.min(4, (high ? 2 : 0) + (focus ? 1 : 0))];
```

- In `calcDamage` ersetzt das die drei `base`-Zeilen. **Weiterhin genau ein `rnd(256)`**, sonst verschiebt sich die gemeinsame Zufallsfolge im Link-Kampf.
- `HIGH_CRIT` in `battle.js` bleibt die einzige Liste.

**1c. Version:** `VERSION` von 1 auf 2 in `lounge.js:14` **und** `tools/lounge.py:13`. Der Server lehnt dann Browser mit altem Stand ab, statt sie falsch rechnen zu lassen.

**1d. Website-Texte:** Der Hinweis „famous Generation I bug“ für GHOST und der passende für PSYCHIC in `tools/build_site.js` (um Zeile 456) stimmen nicht mehr. Auch die Texte zu FOCUS_ENERGY (Zeile 352) und Volltreffern dort anpassen.

**Abnahme**
- Alle 15×15 Typenpaare gegen die Ausgangstabelle: genau 4 Abweichungen.
- LICK trifft ALAKAZAM mit Faktor 2.
- 100.000 Würfe je Stufe: 10,2 % / 16,8 % / 25 % / 33,2 %, Toleranz 0,5 Punkte; gleiche Quote bei ELECTRODE und SLOWPOKE.
- `pvpfuzz` und `fuzzbattle` ohne neue Fehler; `node tools/build_site.js` läuft.

---

## Phase 2: Effektivität bei der Attackenwahl (F4)

**Logik**, rein lesend, auf `Battle`:

```js
moveHint(side, md) → 0 | 0.25 | 0.5 | 1 | 2 | 4 | null   // null = nichts anzeigen
```

- Typen über `this.types(foe)`, nicht über die Art. Nur so stimmen TRANSFORM und CONVERSION.
- `null` bei `md.power === 0`, `SPECIAL_DAMAGE`, `SUPER_FANG`, `COUNTER` und `BIDE`: Dort zählt der Faktor nicht.
- `OHKO`: nur 0 oder `null`.
- `null`, solange der Gegner ein unerkannter Geist im Pokémon-Turm ist (`opts.ghost`), sonst verrät die Anzeige die Art.

**Anzeige** in `BattleScene.chooseMove` (Zeichenfunktion um `battlescene.js:358`), rechts neben dem Namen bei `cx + 74`:

| Faktor | Zeichen | Farbe |
|---|---|---|
| 4 / 2 | ▲▲ / ▲ | grün |
| 0,5 / 0,25 | ▼ / ▼▼ | orange |
| 0 | × | grau |
| 1, `null` | nichts | |

- Platz ist vorhanden: Der längste Name misst 71 px, zwei Zeichen enden bei `cx + 85`, der nächste Cursor beginnt bei `cx + 90`.
- Form **und** Farbe unterscheiden sich, damit es auch bei Farbsehschwäche lesbar ist.
- Hinweise beim Öffnen des Menüs einmal berechnen, nicht in jedem Frame. Nach dem Tauschen per SELECT neu berechnen.

**Abnahme**
- Für alle 165 Attacken gegen alle 151 Arten: Hinweis stimmt mit `G.typeMult` überein oder ist nach obiger Regel `null`.
- Screenshots mit ▲▲, ▼▼, × und vier langen Namen: keine Überlappung.
- Turm ohne SILPH SCOPE: keine Zeichen.

---

## Phase 3: Tasche, TMs, SELECT (F5, F6, F7)

Die Reihenfolge ist wichtig: erst Fächer, dann dauerhafte TMs.

**3a. Modell** in `bag.js`. Der Speicher bleibt **eine flache Liste**, Fächer sind nur eine Ansicht darauf. So funktionieren alle Skripte weiter, die `G.bag.has/add/remove` nutzen.

```js
const POCKETS = ['ITEMS', 'BALLS', 'TM / HM', 'KEY'];
bag.pocketOf(id)   // Index; /_BALL$/ → BALLS, /^(TM|HM)_/ → TM / HM, KEY → KEY, sonst ITEMS
bag.isKey(id)      // jetzt: KEY, HM **oder TM**
```

- `add`, `canAdd` und `remove` prüfen heute `KEY.has(id)`. In `add` und `canAdd` auf `bag.isKey(id)` umstellen: Dann bleibt die Menge von TMs und HMs immer 1.
- In `canAdd` entfällt die Grenze von 20 Plätzen. Die Dialoge für „Tasche voll“ bleiben, sie greifen weiter bei Stapeln über 99.
- `remove` bleibt bei `KEY.has(id)`; Einlagern im PC muss auch TMs entfernen können.
- `isKey` wird bereits von Wegwerfen, Verkauf (`pc.js:187`), Mengenanzeige und EXTRAS genutzt. Diese Stellen gelten damit automatisch auch für TMs. `extras.js:catOf` prüft Maschinen vor KEY und bleibt richtig; trotzdem alle Aufrufer mit `grep isKey` durchgehen.
- `G.bag.has('TM_DIG')` wird in `early.js:524` abgefragt und verhält sich wie zuvor.

**3b. Kaufen:** `add` meldet bei vorhandenen Basis-Items Erfolg. Ohne Prüfung würde der Spieler für eine zweite TM bezahlen. Neue Funktion `bag.owns(id)` (Tasche **oder** PC) und Ablehnung „You already have that TM!“ an beiden Kaufstellen:
- `pc.js`, Verkaufsschleife (CELADON MART führt 9 TMs); Menge dort fest 1.
- `mid.js:1042` `G.prizeMenu`, vor dem Abzug der Münzen.

`extras.js:itemRefusal` auf `bag.owns` umstellen, dort steht dieselbe Prüfung schon.

**3c. TM-Einsatz:** Zwei Stellen entfernen die TM heute: `applyToMon` liefert `learned && !it.hm`, danach ruft `useItemField` (`bag.js:256`) `bag.remove(id)`. In `useItemField` die Bedingung auf `!(it && it.move)` ändern und `applyToMon` `learned` zurückgeben lassen.

**3d. AP übernehmen (E9):** `Mon.replaceMove(slot, id, keepPP)` in `pokemon.js:70`, bei `keepPP` gilt `pp = Math.min(neuesMax, altePP)`. `G.learnMoveFlow(m, mv, ui, opts)` reicht `opts.keepPP` durch. Setzen bei TM/HM und Erinnerer, **nicht** beim Levelaufstieg.

**3e. Taschenbildschirm** (`BagScreen`):
- Links/rechts wechselt das Fach. Das letzte Fach steht in `state.bagPocket`; Cursor und Scrollposition je Fach merken.
- Titel statt festem `ITEMS` mit Fachname und vier Punkten; Tippen auf die linke Hälfte = nächstes Fach (Maus und Touch).
- `list()` filtert nach Fach und liefert Verweise auf die echten Einträge. **Sortieren per SELECT muss über den Index in `state.bag` laufen**, nicht über die Anzeigeposition: heute wird direkt mit `i` getauscht.
- TM-Zeilen mit Attackenname (vorhandenes `extras.js:itemLabel` nach `bag.js` ziehen und dort wiederverwenden).
- Leeres Fach: nur `CANCEL`. Nach dem Verbrauch des letzten Items Cursor begrenzen.
- Im Kampf nur ITEMS und BALLS, dazu KEY für die POKé FLUTE.
- Verkaufs- und Einlagerlisten in `pc.js` nutzen `G.choose` und dürfen flach bleiben.

**3f. MISSINGNO.-Trick:** `glitches.js:127` erhöht die Menge des 6. Eintrags der flachen Liste. Auf den 6. Eintrag des Fachs ITEMS ändern, damit er für Spieler sichtbar und nutzbar bleibt.

**3g. Item auf SELECT:**
- Registrierbar: `BICYCLE`, `OLD_ROD`, `GOOD_ROD`, `SUPER_ROD`, `ITEMFINDER`, `TOWN_MAP`, `POKE_FLUTE`, `COIN_CASE`.
- Im Taschenmenü dieser Items zusätzlich `SELECT` bzw. `DESELECT`, gespeichert in `state.registered`. In der Liste kleine Marke an der Zeile. `onPick` prüft heute feste Positionen (`r === 0`, `r === 1`); auf Namen umstellen.
- `G.onSelect` in `fieldmoves.js` setzen, also **vor** `lounge.js`. Die Lounge umschließt die vorhandene Funktion und behält in der Social Zone Vorrang.
- `G.fieldItems[id](scr)` erwartet einen Taschenbildschirm (`scr.say`, `scr.done`). Ersatzobjekt übergeben: `{ say: t => G.say(t), done: false }`. Danach `G.closeMenus = false`, sonst schließt sich später das nächste Menü von selbst.
- Vorher prüfen: `G.bag.has(id)` und `!(G.glitch && G.glitch.blocked())`. Ohne registriertes Item kurzer Hinweis „No item is set to SELECT.“
- Erfolgsmeldungen fangen SELECT bereits vorher ab (`share.js`). Das bleibt so.

**Abnahme**
- Alle 124 Items liegen in genau einem Fach (45 / 4 / 55 / 20).
- Je 1× alle Items hinzufügen: alles in der Tasche, nichts im PC.
- Dieselbe TM auf zwei Pokémon, danach noch genau eine vorhanden. Zweiter Kauf kostet kein Geld und keine Münzen.
- AP: 5/35 ersetzt durch Attacke mit 15 AP → 5/15. Levelaufstieg → volle AP.
- Sortieren in Fach 2 ändert andere Fächer nicht.
- SELECT: Fahrrad auf/ab, im Haus Ablehnung, Angel, Social Zone öffnet weiter die Spielerliste.
- Tastatur, Maus und Touch im Browser geprüft.

---

## Phase 4: Attacken-Erinnerer (F8)

In `extras.js`, Eintrag `REMIND MOVE`, erst nach `EVENT_GOT_STARTER`.

1. `G.partyScreen` → Pokémon wählen.
2. `remindOptions(m)` = `moveOptions(m.species, m.level)` ohne die aktuellen Attacken. `moveOptions` liefert höchstens 12 Einträge und kennt Vorentwicklungen.
3. `ListPicker` mit der Attackenanzeige aus `GET POKéMON`.
4. `G.learnMoveFlow(m, mv, null, { keepPP: true })`. Der Ablauf schützt HM-Attacken bereits vor dem Löschen.

Kostenlos wie die übrigen EXTRAS. Leere Liste: „There's nothing to remember.“ Glitch-Pokémon (`species.glitch`) ablehnen, sie haben keine reguläre Lernliste.

**Abnahme:** alle 151 Arten auf Level 1, 50, 100 ohne Fehler; keine doppelten Attacken; Abbruch an jeder Stelle ändert nichts; HM bleibt erhalten.

---

## Phase 5: EP-Teiler (F3)

**Reine Funktion** in `rules.js`:

```js
G.rules.BENCH = 0.25;
// → [{ mon, amt, bench }], Kämpfer zuerst
G.rules.expShares(party, participants, base, mode)   // mode: 'modern' | 'expall' | 'classic'
```

- `modern`: jeder lebende Kämpfer `base`, jeder andere Lebende `floor(base * BENCH)`, mindestens 1. Anders als bisher wird unter Kämpfern **nicht** geteilt.
- `expall` und `classic`: heutige Formeln unverändert hierher verschieben.
- `giveExp` (`battle.js:733`) nutzt nur noch das Ergebnis. Getauschte Pokémon behalten den Faktor 1,5. Statuserfahrung (`sexp`) erhalten alle Empfänger wie heute bei `EXP_ALL`.
- `noExp` bleibt die erste Prüfung: Link-Kampf und Battle Tower sind unberührt, der Schalter darf deshalb pro Spieler gelten.

**Meldungen:** Bei Bank-Pokémon keine Einzelzeile, sondern einmal „The rest of your team gained EXP. too!“. Levelaufstieg und neue Attacken weiter einzeln.

**Schalter:** EXTRAS `EXP SHARE: ON/OFF`. EXTRAS hat dann sechs Einträge; Auswertung auf Namen statt Positionen umstellen.

**Abnahme:** Tabellentest für 1, 2 und 6 Kämpfer, besiegte Pokémon, Level 100 und alle drei Modi. `classic` und `expall` liefern dieselben Werte wie vor der Phase. Bank-Pokémon entwickelt sich nach dem Kampf (`leveledInBattle`).

---

## Phase 6: Trainer-Revanche (F9)

**Regeln** in `rematch.js`, rein:

```js
const COOLDOWN = 300, GAP = 2;
ready(key)                       // state.steps >= (state.rematch[key] || 0)
team(cls, n, party)              // neues Team mit angehobenen Leveln
```

- `shift = max(0, stärkstes eigenes Level − GAP − stärkstes Originallevel)`; auf **alle** Mitglieder addieren, Obergrenze 100. So bleibt die Abstufung im Team erhalten.
- Levelentwicklungen nachziehen (`evoByLevel` wiederholt), Stein- und Tauschentwicklungen nicht.
- `G.makeTrainerParty` um einen optionalen Parameter `shift` erweitern, damit Spezialattacken der Leiter und Trainer-DVs aus einer Quelle kommen. Entwicklung **vor** dem Setzen der Spezialattacken.
- Übergabe als `opts.enemyParty` an `G.startTrainerBattle`; `opts` überschreibt dort bereits das Standardteam.

**Normale Trainer** (310 mit Kopfdaten `obj.th`; die übrigen 24 sind Leiter, Rivalen und Skriptkämpfe): In `G.trainerTalk` (`battleflow.js:328`) nach dem `after`-Text, wenn `ready`: „Want a rematch?“
- Bei Ja `G.startTrainerBattle` direkt aufrufen, **nicht** `G.trainerBattleFlow`: `mid.js:88` hängt daran Ereignisse wie das Öffnen von Türen.
- Sieg-Flag nicht anfassen. Es steuert Blickkontakt und Handlung.
- Sieg setzt `state.rematch[flag] = steps + COOLDOWN`. Niederlage: normaler Blackout, keine Pause.

**Arenaleiter** (7, ohne Giovanni, der nach dem Sieg verschwindet): `G.rematch.offer(cls, n)` nach dem `after`-Text, sobald die TM übergeben ist. Vier Aufrufstellen:
- `early.js:178` `leaderTalk` (Brock, Misty, Lt. Surge)
- `late.js:101` `gymLeader` (Koga, Blaine). Giovanni läuft durch dieselbe Funktion: ausschließen
- `mid.js:742` Erika, `mid.js:1149` Sabrina

Orden, TM und Ereignisse werden nicht erneut vergeben. Erfolge sind über ihre ID schon einmalig (`share.js:30`).

**Abnahme**
- Alle Teams aus `G.DATA.parties` mit Verschiebung 0, 20, 60, 99: gültige Arten, 1–4 Attacken, Level ≤ 100, Spezialattacke der Leiter vorhanden.
- Headless: Trainer besiegen → Revanche → Flags vorher und nachher identisch → Pause aktiv → nach 300 Schritten wieder möglich.
- Kein besiegter Trainer startet von selbst einen Kampf.
- `talkfuzz` ohne neue Fehler (Ja/Nein-Frage kommt jetzt nach jedem besiegten Trainer).

---

## Phase 7: Automatisch speichern (F10), gestrichen

> Nicht umgesetzt. Entwurf für einen späteren Anlauf.

Zum Schluss, weil es alle neuen Felder mitspeichert.

**7a. Speichern aufteilen** (`menus.js:20`): `writeSave()` schreibt nur; `G.saveGame()` ruft es auf und bleibt der bewusste Speichervorgang. Autosave nutzt `writeSave()` direkt, sonst zählt `analytics.js:93` jeden Autosave als Speichern durch den Spieler.

**7b. Anfordern und ausführen trennen.** Auslöser setzen nur ein Kennzeichen, geschrieben wird am nächsten sicheren Punkt:

- Auslöser: Kartenwechsel, Kampfende, Heilung, Fund oder Geschenk, spätestens alle 2 Minuten. Mindestabstand 10 Sekunden.
- Sicher ist nur: `G.engine.top() === G.ow`, `!G.scriptRunning`, `!ow.locks`, Spieler steht, `G.fadeLevel === 0`, nicht in der Social Zone, `!G.glitch.blocked()`, `!ow.surfing`. Die Bedingungen von `lounge.js:234` `free()` sind die Vorlage.
- Surfen ist ausgenommen, weil `ow.surfing` nicht gespeichert wird und der Spieler sonst nach dem Laden im Wasser steht.
- Prüfung einmal pro Schritt der Overworld, nicht per Timer. Bei Tempo ×2 wie `playTime` den Zusatzschritt ignorieren.

**7c. Scharfstellen (wichtigster Schutz):** `NEW GAME` darf nie still einen vorhandenen Spielstand überschreiben. Autosave ist nur aktiv, wenn
- das Spiel per `CONTINUE` geladen wurde **oder**
- der Spieler in dieser Sitzung einmal bewusst gespeichert hat **oder**
- beim Start eines neuen Spiels kein Spielstand im Browser lag.

Zusätzlich vor jedem Schreiben `savedAt` im Speicher mit dem zuletzt selbst geschriebenen Wert vergleichen. Abweichung heißt: anderer Tab oder anderer Spieler. Dann abschalten und einmal hinweisen.

**7d. Server** (`cloudsave.js`): neue Funktion `G.cloudAuto()`, ohne Dialoge und ohne das Spiel anzuhalten.
- Nur angemeldet; in der Familienversion nur, wenn der Stand diesem Konto gehört (`mine()`).
- Höchstens alle 60 Sekunden und nie zwei Uploads gleichzeitig. Das Limit liegt bei 120 pro Stunde und Konto, so bleibt Reserve für bewusstes Speichern.
- `409` (anderes Gerät war schneller): Auto-Upload aus bis zum nächsten bewussten Speichern, dort greift der vorhandene Dialog. **Nie** mit `force`.
- Netzfehler: still bleiben, beim nächsten Auslöser erneut.
- `upload()` und das bewusste Speichern teilen sich dieselbe laufende Anfrage, sonst erzeugt das eigene Autosave einen 409.
- `synced()` merkt sich heute den Stand **nach** der Antwort. Wird während des Uploads lokal erneut gespeichert, gälte der neue Stand fälschlich als übertragen. `savedAt` und `wtp` deshalb beim Absenden festhalten und übergeben.

**7e. Anzeige:** kleines `SAVED` in der Ecke für 60 Frames über `G.postDraw`, kein Ton. Bei `localStorage`-Fehler einmaliger Hinweis statt Stille.

**7f. Schalter:** OPTION `AUTOSAVE: ON/OFF`. Achtung, `optionsMenu` wertet feste Positionen aus (`r === 6` ist Abbrechen).

**Abnahme**
- Autosave → neu laden: Team, Tasche, Position, `registered`, `rematch` identisch.
- Neues Spiel bei vorhandenem Stand: alter Stand nach 5 Minuten unverändert.
- Kein Schreiben in Kampf, Dialog, Menü, Überblendung, Social Zone, beim Surfen.
- Zwei Tabs: der ältere hört auf zu schreiben.
- Server: ≤ 60 Uploads pro Stunde; 409 überschreibt nichts; Server aus → Spiel läuft weiter; lokales Speichern während eines langsamen Uploads bleibt als „nicht übertragen“ markiert.
- Spielerwechsel in der Familienversion: `familytest.py` und Browser-Szenario grün.

---

## Phase 8: Abschluss

- `README.md` und `docs/familien-server.md`: neue Funktionen, Schalter und den Hinweis, dass nach dem Update alle Browser neu laden müssen (Phase 1c).
- Status und Abweichungen oben in diesem Dokument eintragen.
- Gesamte Testmatrix einmal komplett.

## 5. Hürden und Risiken

| # | Risiko | Umgang |
|---|---|---|
| H1 | **EP-Teiler macht das Spiel leicht.** Rechnung mit allen 334 Trainern je einmal, ohne wilde Pokémon, Wachstum wie PIKACHU: Ein gleichmäßig genutztes Sechserteam landet bei etwa Level 57 statt 44. Der stärkste Trainer im Spiel hat Level 70 | `BENCH = 0.25` gewählt; mit 0,5 wären es etwa 67. Schalter in EXTRAS |
| H2 | Volltreffer werden seltener: heute im Schnitt 13 % (3–27 % je Art), künftig 10 %. SLASH trifft heute bei 84 Arten praktisch immer kritisch, künftig zu 25 % | Gewollt. Im README nennen |
| H3 | Geist-Korrektur wirkt wenig: LICK hat Stärke 20, NIGHT SHADE festen Schaden | DREAM EATER (Stärke 100) wird Geist-Attacke |
| H5 | Alte und neue Browserstände im selben Link-Kampf | `VERSION` 2, Phase 1c |
| H6 | Revanche als EP- und Geldquelle | 300 Schritte Pause. Für private Nutzung ausreichend |
| H7 | Upstream ändert dieselben Stellen | Neue Logik in eigenen Dateien, kleine Eingriffe im Bestand |

## 6. Teststrategie

- Neues `tools/komforttest.js` nach dem Muster von `tools/extrastest.js`, je Phase ein Abschnitt. Regeln als Tabellentests, Abläufe über die Headless-Umgebung.
- **Vor Phase 1** Ausgangswerte aller Werkzeuge festhalten. Bekannte Altbefunde: `stepfuzz` 1 Hänger (PokemonTower6F), `warpcheck` 1 Fund (SilphCo11F), einige gemeldete Hänger in `talkfuzz`. Bewertet wird nur die Differenz.

| Werkzeug | Nach Phase |
|---|---|
| `komforttest.js`, `extrastest.js` | jeder |
| `fuzzbattle.js`, `pvpfuzz.js` | 1, 2, 5, 6 |
| `talkfuzz.js` | 3, 6 |
| `stepfuzz.js` | 6, 7 |
| `familytest.py`, Browser-Szenario | 7 |
| Playwright-Screenshots | 2, 3, 4, 7 |

`extrastest.js` prüft heute die 20er-Grenze der Tasche und TM-Mengen. Diese Erwartungen in Phase 3 bewusst anpassen, nicht die neue Logik.

## 7. Aufwand

| Phase | Größe | Risiko |
|---|---|---|
| 1 Kampfregeln | S | mittel (Link-Kampf) |
| 2 Effektivität | S | niedrig |
| 3 Tasche, TM, SELECT | L | mittel |
| 4 Erinnerer | S | niedrig |
| 5 EP-Teiler | S–M | niedrig |
| 6 Revanche | M | mittel |
| 7 Autosave (gestrichen) | M–L | **hoch** (Datenverlust) |
| 8 Abschluss | S | niedrig |

Jede Phase ist einzeln lauffähig. Bei Zeitdruck kann Phase 7 entfallen, ohne die übrigen zu berühren.
