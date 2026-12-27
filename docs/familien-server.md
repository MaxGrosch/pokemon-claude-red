# Spielen im Heimnetz

Ein Laptop startet den Server, alle anderen Geräte im WLAN spielen im Browser. Jeder hat einen eigenen Account mit Name und Passwort.

## Einrichten (einmalig, Linux Mint)

```sh
curl -LsSf https://astral.sh/uv/install.sh | sh      # nur falls uv noch fehlt
git clone https://github.com/MaxGrosch/pokemon-claude-red.git
cd pokemon-claude-red
```

Mehr ist nicht nötig: kein Node.js, keine Python-Pakete. Fehlt ein passendes Python (ab 3.10), lädt uv es selbst.

## Starten und beenden

```sh
uv run tools/family.py
```

Das Skript zeigt die Adresse für die anderen Geräte an, z. B. `http://192.168.178.20:8784`. `Strg+C` beendet den Server. Accounts und Spielstände bleiben erhalten.

- **Kein Zugriff von anderen Geräten?** Ist die Firewall (ufw) aktiv, zeigt das Skript den passenden Freigabebefehl an. Bei einem Gast-WLAN sind Geräte oft voneinander getrennt: dann das normale WLAN nutzen.
- **Feste Adresse:** Dem Laptop im Router eine feste IP zuweisen (FRITZ!Box: „Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen“). Browser speichern Login und lokalen Spielstand je Adresse. Auf einem Gerät also immer dieselbe Adresse verwenden.
- **Standby:** Solange der Server läuft, verhindert das Skript den automatischen Standby. Den Deckel offen lassen.
- **Anderer Port:** `uv run tools/family.py start --port 9000`

## Als Container

Statt auf dem Laptop kann der Server dauerhaft als Container laufen, z. B. auf einem Raspberry Pi 5 hinter Caddy unter `https://pokemon.home.ma-lindner.de`. Das `Dockerfile` liegt hier, Compose-Datei, Caddy und Update-Befehl in einem anderen Repo.

```sh
docker build -t claudered .
docker run -d --name claudered --read-only --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /tmp --tmpfs /app/dist-lan:uid=1000,gid=1000 -v /pfad/zu/data:/data -e CLAUDERED_PROXY=1 claudered
docker exec claudered python3 tools/family.py accounts                  # verwalten wie unten beschrieben
docker exec -it claudered python3 tools/family.py set-password Anna
```

- **Daten:** Alles liegt im Ordner, der als `/data` eingebunden ist. Er muss dem Benutzer 1000:1000 gehören. Für den Umzug den Laptop-Server beenden und `data/claudered.db` dorthin kopieren.
- **`CLAUDERED_PROXY=1`** gehört hinter einen Proxy. Sonst sieht der Server nur dessen Adresse, und alle Geräte teilen sich 8 Live-Verbindungen und die Login-Versuche. Gezählt wird der letzte Eintrag in `X-Forwarded-For`, denn nur den schreibt der Proxy selbst.
- **Port 8784 dann nicht veröffentlichen.** Wer am Proxy vorbeikommt, könnte sich jede Adresse geben. Caddy erreicht den Container über das gemeinsame Docker-Netz.
- **Nur im Heimnetz:** Hinter dem Proxy sieht die Sperre für öffentliche Adressen nur noch den Proxy. Fremde fernhalten müssen also Router und Caddy.
- **Neue Adresse, neuer Browser-Speicher:** Vor dem Wechsel auf jedem Gerät unter der alten Adresse `SICHERN`, danach unter der neuen einloggen. Spielstände ohne Account ziehen nicht mit um.
- Die Adressen im Startprotokoll gelten im Container nur für ihn selbst.

## Spielen

1. Im Titelmenü `EINLOGGEN` → `ACCOUNT ANLEGEN`. Name: 2 bis 20 Zeichen, Groß- und Kleinschreibung egal. Passwort: mindestens 8 Zeichen.
2. Spielen. Das erste Spiel sichert sich ab dem ersten Pokémon selbst, siehe [Automatisch sichern](#automatisch-sichern).
3. An einem anderen Gerät einloggen: Der Spielstand ist da.

**Mehrere Personen an einem Gerät:** im Titelmenü `SPIELER: NAME` → `AUSLOGGEN`, dann loggt sich die nächste Person ein. War der Server beim Ausloggen nicht erreichbar, bleibt der Spielstand auf diesem Gerät liegen und kommt beim nächsten Login zurück.

**Zwei Geräte gleichzeitig mit demselben Spiel:** vermeiden. Das Spiel fragt dann, welcher Stand gilt, `HIER WEITER` oder `ANDEREN LADEN`. Der andere bleibt unter `FRÜHERER STAND`.

## Als App aufs Handy

Als App läuft das Spiel ohne Browserleisten und hat ein eigenes Symbol. Dafür braucht es HTTPS, also den Server [als Container](#als-container) unter `https://pokemon.home.ma-lindner.de`.

**Android (Chrome):** Seite öffnen → Menü `⋮` → `Zum Startbildschirm hinzufügen` → `Installieren`. Login und Spielstand kommen aus Chrome mit.

**iPhone (Safari):**
1. Im Browser zuerst `SICHERN`.
2. `Teilen` → `Zum Home-Bildschirm`. Gibt es dort den Schalter `Als Web-App öffnen`, muss er an sein.
3. Die App öffnen und **einmal neu einloggen**. Sie hat einen eigenen Speicher, getrennt von Safari. Ein Spielstand ohne Account zieht nicht mit um.

- **Nur kurz Vollbild?** Der Knopf mit den vier Ecken neben oder über dem Bild schaltet es im Browser ein und aus, auch ohne HTTPS. iPhones erlauben das nur Videos, dort zeigt der Knopf den Weg zur App.
- **Nach einem Update** meldet sich das Spiel selbst, siehe [unten](#nach-einem-update-des-spiels). Offline gespeichert wird nichts: Beim Öffnen lädt die App immer die neue Version.
- **Symbole ändern:** Zeichnung in `tools/icons.js` anpassen, dann `node tools/icons.js`. Die Dateien in `tools/icons/` mit einchecken, denn der Server selbst hat kein Node.

## Automatisch sichern

- Das Spiel sichert sich **alle 30 Sekunden**, nach einem Kampf oder auf einer neuen Karte schon nach 10. Es wartet immer auf einen ruhigen Moment: nie im Kampf, in Texten oder Menüs. Unten rechts erscheint kurz eine **Diskette**.
- **SICHERN** gibt es weiterhin. Vor einem legendären Pokémon oder einer anderen wichtigen Entscheidung lohnt es sich: Bewusst gesicherte Stände bleiben länger erhalten.
- **NEUES SPIEL**, obwohl es schon eines gibt: Das alte bleibt, bis du einmal `SICHERN` wählst. Erst danach sichert sich das neue selbst.
- **Verschobene Felsen:** Bis du die Karte verlässt, wird nicht automatisch gesichert. Nach dem Laden lägen die Felsen wieder am Anfang.
- **Diskette mit rotem Zeichen:** Der Laptop ist seit 2 Minuten nicht erreichbar, der Browser hat keinen Platz, oder das Spiel läuft auf einem anderen Gerät oder in einem anderen Tab. Ohne Laptop kannst du weiterspielen. Das Gerät sichert selbst und sendet später.
- Ausschalten: START → `EXTRAS` → `AUTOSAVE`. Der Schalter gilt für diesen Spielstand und wird mit ihm gesichert. Nach dem Ausschalten also einmal `SICHERN`.
- Ohne Account sichert sich nichts selbst, denn dann gäbe es keinen Weg zurück.

### Früherer Stand

Titelmenü → `SPIELER: NAME` → **`FRÜHERER STAND`**: Liste mit Uhrzeit, Art, Ort und Team. Der jetzige Stand kommt dabei selbst in die Liste, das Zurückgehen lässt sich also rückgängig machen.

| Art | Was | Aufbewahrt je Spiel |
|---|---|---|
| `GESICHERT` | mit `SICHERN` | die letzten 3 |
| `AUTOMATISCH` | alle 10 Minuten einer | die letzten 6 |
| `ERSETZT` | was ein anderer Stand verdrängt hat | die letzten 2 |
| `NACH TAUSCH` | direkt nach einem Tausch | der letzte |

- Auch die letzten zwei Spiele, die ein `NEUES SPIEL` ersetzt hat, bleiben erhalten.
- **Hinter einen Tausch geht es nicht zurück.** Sonst gäbe es ein Pokémon doppelt.

## Rot und Blau

Im Titelmenü wechselt `EDITIONSWECHSEL` zwischen der Roten und der Blauen Edition. Jeder Account hat für jede Edition einen eigenen Spielstand, auf dem Gerät und auf dem Server. Am Anfang ist Rot gewählt, danach merkt sich das Gerät die letzte Wahl.

- **Unterschiede:** wilde Pokémon, Preise in der Spielhalle, Titelbild. Story, Karten und Trainer sind gleich.
- **Nur in Rot:** RETTAN, ARBOK, MYRAPLA, DUFLOR, GIFLOR, MENKI, RASAFF, FUKANO, ARKANI, SICHLOR, ELEKTEK
- **Nur in Blau:** SANDAN, SANDAMER, VULPIX, VULNONA, MAUZI, SNOBILIKAT, KNOFENSA, ULTRIGARIA, SARZENIA, MAGMAR, PINSIR
- Tauschen und Link-Kämpfe gehen auch zwischen den Editionen.
- Der Quiz-Fortschritt gehört zum Spielstand, zählt also pro Edition. Die Tasteneinstellungen gelten für beide.
- Einloggen und Ausloggen betrifft immer beide Spielstände.

## Sprache

Pokémon, Attacken, Items, Orte, Menüs und Kampfmeldungen sind deutsch, mit den Namen der Roten Edition. Die Dialoge bleiben englisch, darin stehen aber die deutschen Namen. Alte Spielstände, Tauschangebote und Links funktionieren weiter. Umlaute sind in Namen erlaubt.

## Extras

Im START-Menü unter `EXTRAS`: `ATTACKE ERINNERN`, `EP-TEILER`, `TEMPO ×2`, `AUTOSAVE` und `FAMILIE`.

`POKéMON ERHALTEN` und `ITEM ERHALTEN` sind bis auf Weiteres abgeschaltet. Bereits Erhaltenes bleibt in den Spielständen. Zum Einschalten in `src/game/extras.js` `giveaways: false` auf `true` setzen, den Server neu starten und das Spiel auf allen Geräten neu laden.

## Wer spielt wo, und was gibt es Neues?

- **Neuigkeiten:** Oben im Bild steht kurz, was die anderen gerade geschafft haben: Orden, TOP VIER, Champ, jede neue Pokémon-Art. Das erscheint nur beim Laufen, nie im Kampf oder während eines Textes. Mehrere Fänge werden zusammengefasst.
- **Abschalten:** START → `OPTION` → `NEWS: AUS`. Das gilt nur für dich, die anderen lesen deine Erfolge weiterhin.
- **Karte:** START → `EXTRAS` → `FAMILIE` zeigt, wer gerade wo ist. A wechselt zu den letzten 20 Neuigkeiten. Blasse Figuren sind kurz weg (anderer Tab, Handy gesperrt).
- Dafür muss man angemeldet sein. In deiner Spielwelt tauchen die anderen nicht auf: Dort liegen Felsen und Bäume anders als bei ihnen.
- Fällt das WLAN aus, läuft das Spiel weiter. Erfolge der letzten 24 Stunden werden nachgemeldet.

## Gehorsam

Pokémon hören nur bis zu einem bestimmten Level zuverlässig auf dich, **egal ob gefangen, getauscht, geschenkt oder selbst aufgezogen**. Es zählt dein höchster Orden:

| Orden | keiner | Fels | Quell | Donner | Farb | Seelen | Sumpf | Vulkan | Erd |
|---|---|---|---|---|---|---|---|---|---|
| **Gehorcht bis Lv** | 20 | 25 | 30 | 35 | 50 | 50 | 55 | 55 | alle |

- **Darüber:** Je Level steigt die Chance um 10 %, dass das Pokémon einen Befehl ignoriert, höchstens auf 70 %. Mit Grenze 20 sind das auf Lv 21 10 %, auf Lv 24 40 % und ab Lv 27 70 %.
- **Die Runde ist dann weg**, AP kostet es keine. Items, Wechsel, Flucht und Bälle gehen immer.
- **Kämpfe gegeneinander und der Kampfturm** sind ausgenommen.
- **Nachfragen** kann man im Haus der Orden in AZURIA CITY.
- Es gilt ab dem Update sofort, auch in laufenden Spielen.

Alle Werte stehen in `src/game/rules.js`. Wer sie ändert, passt auch die Texte an: `node tools/obeytest.js` vergleicht beides.

**MEISTERBÄLLE:** Der Präsident der SILPH CO. gibt fünf statt einen. Wer seinen schon abgeholt hat, bekommt keine weiteren.

## Tauschen

**Mit dir selbst, zwischen Rot und Blau**
1. Mit der einen Edition in die SOCIAL ZONE gehen und dort `SICHERN`. Danach nicht wieder hinausgehen, denn das würde sich auch sichern.
2. Im Titelmenü die Edition wechseln und mit der anderen in die SOCIAL ZONE gehen. Dort steht dein anderes Ich mit dem Schild `DEIN BLAU` oder `DEIN ROT`.
3. Ansprechen, je ein Pokémon aus beiden Teams wählen, bestätigen.

Dein neues Pokémon entwickelt sich sofort. Das andere liegt im Team der anderen Edition und entwickelt sich, sobald du sie wieder lädst. Wurde die andere Edition woanders gesichert, steht dort niemand.

**Mit anderen:** wie bisher in der SOCIAL ZONE ansprechen und `TAUSCH` wählen. Beide müssen angemeldet sein.

- Läuft deine andere Edition gerade auf einem anderen Gerät, warnt das Spiel vor dem Tausch. Dort kurz warten, bis die Diskette erscheint, oder `SICHERN`.
- Ein Tausch sichert dein Spiel. Der Server ändert beide Spielstände gemeinsam oder gar nicht.
- Pokémon wandern unverändert, mit EP, KP und AP. Geheilt werden sie nicht. Eier lassen sich nicht tauschen.
- Hat ein anderes Gerät noch einen Stand von vor dem Tausch, sagt es das und macht mit dem richtigen weiter. Was dort seit dem Tausch gespielt wurde, ist verloren.
- Das gilt auch, wenn im Account inzwischen ein `NEUES SPIEL` begonnen wurde. Ein Stand von **nach** dem Tausch lässt sich weiter sichern.
- Nach dem Update alle offenen Seiten neu laden. Vor dem ersten Start legt der Server die Kopie `before-trades-claudered.db` im Ordner `backups` an.

## Tempo

- **KAMPFTEMPO** (START → `OPTIONEN`): `SCHNELL` ist voreingestellt und kürzt alles rund um die Attacken. Regeln, Zahlen und Meldungen bleiben gleich. `NORMAL` bringt die vollen Animationen zurück.
- **TEXTTEMPO: SOFORT** zeigt jede Seite auf einmal, auch im Kampf. Bestehende Spielstände behalten ihr Texttempo, dort bitte selbst umstellen.
- **B halten** (Tastatur: X, K oder Rücktaste, am Handy der B-Knopf) blättert durch Texte und spult Szenen 4-fach vor, erkennbar an `▶▶▶`. Bei jeder Frage hält es an. B muss dafür neu gedrückt werden: Wer rennend in eine Szene läuft, überspringt nichts.
- Fangwurf, Entwicklung und der Auftritt von Arenaleitern und Rivale bleiben ungekürzt. Kämpfe gegeneinander laufen im normalen Tempo.

## Alltag

- **Boxen:** Ist die aktive BOX voll, kommt ein neues Pokémon in die nächste freie, und die ist danach aktiv. Sind alle 12 voll, wird kein Ball geworfen.
- **SCHUTZ:** Läuft er ab, fragt das Spiel nach dem nächsten derselben Sorte. Ein zweiter lässt sich nicht einsetzen, solange der erste wirkt.
- **Gift:** Unterwegs endet die Vergiftung bei 1 KP. Im Kampf gilt sie wie bisher.
- **VM-Attacken:** Sie lassen sich durch andere ersetzen, wenn die VM im Beutel liegt. Mit ihr bringt man sie jederzeit wieder bei.
- **Felsen:** A drücken, dann fragt das Spiel nach STÄRKE.
- **TM, VM und Steine:** Das Team zeigt vor dem Einsatz, wer sie nutzen kann.

## POKéDEX

- **FUNDORT:** Im Eintrag nach rechts drücken oder den Reiter antippen. Die Karte zeigt die Orte, die Liste daneben Begegnungsart, Level und Häufigkeit. Mit HOCH und RUNTER geht es durch die Orte.
- **Häufigkeit:** Sie gilt je Begegnung dieser Art. „GRAS 25%“ heißt: Jedes vierte wilde Pokémon im Gras dort. Eine Spanne wie 10-25% steht für verschiedene Etagen.
- **Kein wilder Fundort?** Dann steht dort Geschenk, Tausch, Spielhalle, Entwicklung oder die andere Edition.
- **NACH GEBIET:** SELECT oder der Knopf unten rechts. Zeigt je Gebiet, wie viele Arten ihr schon habt. Einmalige Pokémon wie ZAPDOS zählen nicht mit.
- **Ruf:** beim Öffnen und mit A.

## Pokémon-Züchterin

Ab dem Quellorden in AZURIA CITY, im grünen Haus neben dem Supermarkt. Sie hat eigene DITTO, ein Pokémon genügt also.

1. Pokémon abgeben und 500 Schritte laufen. Wer es früher holt, bekommt es ohne Ei zurück.
2. Pokémon (kostenlos) und Ei (500 ¥) abholen, zusammen oder einzeln.
3. Das Ei im Team tragen. Je nach Art schlüpft es meist nach 640 bis 5.120 Schritten als Grundform auf Level 5, die Starter nach 2.560.

- VERTEIDIGUNG und SPEZIAL werden als Anlage vererbt, Attacken nicht.
- Keine Eier gibt es von ARKTOS, ZAPDOS, LAVADOS, MEW und DITTO.
- **Ein besonderes Ei:** Bei MEWTU findet die Züchterin genau **ein** Ei je Spielstand, Rot und Blau zählen getrennt. So eines hat sie noch nie gesehen. Es braucht 10.240 Schritte, mit dem Rad rund 18 Minuten. Wer MEWTU zu früh zurückholt, darf es noch einmal versuchen: Es zählt erst, wenn das Ei abgeholt ist.
- In der PC-Box brütet ein Ei nicht. Tauschen und freilassen kann man es nicht, das geschlüpfte Pokémon schon.
- Geschlüpfte Pokémon zählen für POKéDEX und Bestenliste, Eier nicht.
- **Nach dem Update das Spiel auf jedem Gerät neu laden.** Ältere Versionen kennen keine Eier und würden daraus besiegte Pokémon machen. Einen Stand mit MEWTUs Ei nennt eine alte Seite „nicht lesbar“. Der Stand im Account bleibt dabei unberührt.

Alle Werte stehen oben in `src/game/breeding.js`.

## Steuerung anpassen

Im Titel- oder START-Menü `OPTION` → `STEUERUNG`:

- **TASTATUR:** bis zu drei Tasten je Aktion. Ist eine Taste schon vergeben, tauschen die beiden den Platz. Pfeiltasten, Enter und Esc funktionieren immer, T bleibt für den Chat reserviert.
- **TASTEN-VORLAGEN:** fertige Belegungen (STANDARD, WASD, LINKSHÄNDER).
- **TOUCH-STEUERUNG:** Größe, Linkshänder-Modus und Vibration (Vibration nur, wenn der Browser sie kann; iPhones können es nicht).

Die Einstellungen gehören zum Account und werden sofort gespeichert, unabhängig von SICHERN. Andere Geräte übernehmen sie beim Laden der Seite oder beim Login. Ohne Verbindung merkt sich das Gerät die Änderung und sendet sie später; es gilt die zuletzt gesendete.

## Bestenliste auf dem Fernseher

`http://<Adresse>:8784/scoreboard` (als Container `https://pokemon.home.ma-lindner.de/scoreboard`) zeigt allen im WLAN **ohne Login** links die Bestenliste, rechts die Karte mit allen, die gerade spielen, und darunter die Neuigkeiten. Der Link steht auch im Titelmenü. Handy und Tablet zeigen dasselbe untereinander, dazu das stärkste Pokémon.

- **Am besten:** Laptop per HDMI anschließen und F11 drücken. Der Browser des Fernsehers geht meist auch. Den Bildschirmschoner am Gerät ausschalten, die Seite tut das nicht.
- **Oben rechts steht, wie aktuell das Bild ist:** `Live` (Änderungen erscheinen sofort), `Alle 10 s` (ohne Live-Verbindung) oder `Server weg` (Bild wird grau, unten steht die Uhrzeit des Stands).
- Ab 11 Zeilen blättert die Liste alle 12 Sekunden.

- Wer beide Editionen spielt, hat zwei Zeilen: ROT und BLAU.
- Es zählt der letzte gesicherte Stand **im Account**, von selbst oder mit SICHERN.
- Reihenfolge: Orden, Champ, gefangene Pokémon, höchstes Level. Bei Gleichstand teilen sich Spieler den Platz.
- Pokémon, die früher mit `POKéMON ERHALTEN` erzeugt wurden, zählen nicht, auch nicht nach Entwicklung oder Tausch. Glitch-Pokémon ebenso wenig.
- Die Daten gibt es als JSON unter `/api/scoreboard`.

## Verwalten

```sh
uv run tools/family.py accounts               # Accounts und letzter Spielstand je Edition
uv run tools/family.py set-password Anna      # Passwort vergessen
uv run tools/familytest.py                    # prüft den Server mit einer Wegwerf-Datenbank
```

## Daten und Backup

- Alles liegt in `data/claudered.db` (SQLite). Die Datei entsteht beim ersten Start und wird von Git ignoriert.
- Einmal am Tag entsteht eine Kopie in `data/backups/`, beim Start oder im laufenden Betrieb. Die letzten 14 bleiben erhalten. Schlägt das im Betrieb fehl, steht `backup failed` im Protokoll, und der Server versucht es alle 10 Minuten wieder.
- `before-editions-claudered.db` in diesem Ordner ist der Stand vor der Umstellung auf zwei Editionen. Der erste Start danach legt sie einmalig an.
- `before-history-claudered.db` ist der Stand vor den automatischen Sicherungen, ebenfalls einmalig.
- Frühere Stände brauchen im ungünstigsten Fall rund 2,5 MB je Account und Edition, meist viel weniger.
- Wiederherstellen: Server beenden, dann z. B. `cp data/backups/claudered-2026-12-26.db data/claudered.db`.
- `git clean -x` löscht ignorierte Dateien, also auch die Datenbank.

## Sicherheit

- Passwörter liegen nur als gesalzener scrypt-Hash in der Datenbank.
- **HTTPS** gibt es nur [als Container](#als-container) hinter Caddy. Auf dem Laptop laufen Passwörter unverschlüsselt durchs WLAN: Keine nehmen, die ihr woanders nutzt.
- Keine Portfreigabe im Router einrichten. Zusätzlich lehnt der Server direkte Verbindungen von öffentlichen Adressen ab.
- Newsletter und Statistik des Originals sind abgeschaltet, es wird nichts nach außen gesendet.
- Manche Browser erlauben Gamepads nur über HTTPS. Als Container geht das auf jedem Gerät, sonst nur am Laptop selbst über `http://localhost:8784`.

## Nach einem Update des Spiels

Server neu starten. Offene Spiele zeigen dann **„Neue Version des Spiels“**, sobald man zurückkehrt, spätestens nach 5 Minuten. Nie im Kampf oder während eines Textes.

- **Antippen** sichert und lädt neu. Weiter geht es im Titelmenü mit `WEITERSPIELEN`.
- **„Nicht alles ist gesichert“:** Ohne Account oder mit ausgeschaltetem `AUTOSAVE` erst `SICHERN`, dann noch einmal tippen.
- **×** blendet den Hinweis aus, bis man das nächste Mal zum Spiel zurückkehrt.
- Seiten von vor dieser Funktion kennen den Hinweis nicht, die einmal von Hand neu laden.

Bis dahin läuft die alte Version weiter. Link-Kämpfe rechnen auf beiden Geräten mit; ein Gerät mit altem Stand lehnt der Server deshalb für die Social Zone ab.
