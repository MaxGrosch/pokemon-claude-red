# Hinweise für die Arbeit an diesem Repo

## Betrieb

- **`main` ist der Produktionsstand.** Er läuft als Container auf dem Raspberry Pi der Familie, mit echten Spielständen. Entwickelt wird auf Branches, nach `main` kommt nur Geprüftes.
- Compose-Datei, Caddy und Update-Befehl liegen in einem anderen Repo. Es verlässt sich auf:
  - Start mit `python3 tools/family.py`, HTTP auf Port 8784
  - Datenbank `CLAUDERED_DB=/data/claudered.db`, Sicherungen in `/data/backups/`. `update-*.db` und `before-*.db` dort nie aufräumen.
  - Benutzer 1000:1000, schreibgeschütztes Dateisystem. Beschreibbar sind nur `/data`, `/tmp` und `/app/dist-lan`.
  - `python3` mit sqlite3 sowie `sh` im Image
- Der Server nutzt nur die Python-Standardbibliothek (ab 3.10). Der Laptop-Betrieb mit `uv run tools/family.py` muss weiter gehen.

## Datenbank-Migrationen

Es gibt kein Framework. Die Migrationen stehen in `connect()` in `tools/serve.py` und in `prepare()` in `tools/trade.py`.

1. **Beim Start**, bevor der Server Anfragen annimmt.
2. **Transaktional:** `BEGIN IMMEDIATE` … `COMMIT`, bei jedem Fehler `ROLLBACK`. Achtung: `executescript()` schließt eine offene Transaktion vorher ab, das `BEGIN IMMEDIATE;` gehört deshalb in das Skript selbst.
3. **Wiederholbar:** erst prüfen, ob die Änderung schon da ist (`IF NOT EXISTS`, `PRAGMA table_info`). Ein zweiter Start ändert nichts.
4. **Ein Fehler beendet den Prozess mit Exit-Code ungleich 0.** Nie abfangen und weiterlaufen: Der Updater stellt daraufhin die alte Version samt Datenbank wieder her.
5. **Test mit einer alten Datenbank** in `tools/familytest.py`: Daten bleiben erhalten, der zweite Start ändert nichts, ein Fehler auf halbem Weg lässt alles beim Alten.

## Tests für den Server

```sh
python3 tools/familytest.py; python3 tools/historytest.py; python3 tools/livetest.py; python3 tools/tradetest.py
```
