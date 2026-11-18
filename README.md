# Bewerbungs-Cockpit

Verwalte deine Bewerbungen lokal, schnell und sicher:
- Bewerbungen mit Status, Notizen und Links anlegen
- Status direkt in der Tabelle ändern; jeder Wechsel landet mit Datum im Statusverlauf
- Fristen (Bewerbungsschluss, Nachfassen) und Termine im Dashboard-Block „Als Nächstes“, mit Desktop-Benachrichtigung und `.ics`-Export
- Firmen mit Anschrift; Kontakte gehören zu einer Firma und lassen sich mit mehreren Bewerbungen verknüpfen; die Detailansicht zeigt frühere Bewerbungen bei derselben Firma
- Aktivitäten erfassen: Art aus einer festen Liste (Telefoninterview, Vorstellungsgespräch, Assessment, Nachfassen, Eingangsbestätigung, Absage erhalten, Sonstiges mit eigener Bezeichnung), dazu Ort/Link, Teilnehmer und Ergebnis; die Aktivitätenliste lässt sich nach Art filtern
- React-Oberfläche (Vite) + Electron-Shell; JSON-Datei als Datenspeicher

## Schnellstart
```
npm install
npm test               # Node.js Tests ausführen

# App starten
npm run start:electron # Öffnet das Electron-Fenster (falls Electron installiert ist)
npm start              # Startet die App; mit Electron -> Fenster, sonst HTML in Konsole

# Renderer (React) im Dev-Modus
npm run dev            # Vite-Dev-Server für die Renderer-UI
```
Hinweis: Um den Konsolen‑Fallback explizit zu erzwingen, kannst du folgendes ausführen:
`node -e "require('./src/boot').boot({forceFallback:true})"`.

## Build
- `npm run build:renderer` – baut den React‑Renderer nach `dist/`.
- `npm run build` – baut Renderer und paketiert die Electron‑App (Ausgabe unter `release/`).

## Daten & Persistenz
- Treiber: JSON-Datei (kein SQLite).
- Standardpfad: `./data/apptracker.json`.
- Unter Electron: Speicherung im `userData`‑Verzeichnis der App (z. B. `%APPDATA%/...`).
- Schreiben ist atomar (Temp-Datei + Umbenennen), ein Absturz hinterlässt keine halbe Datei.
- Backups: Vor dem ersten Speichern jeder Sitzung wird der letzte gültige Stand als `apptracker.json.bak1` gesichert; ältere rücken bis `.bak5` nach.
- Dokumente pro Bewerbung (Anschreiben, Lebenslauf, Stellenanzeige …) werden als Kopie unter `userData/documents/<Bewerbungs-ID>/<Dokument-ID>-<Dateiname>` abgelegt, die Metadaten stehen in `apptracker.json`. Erlaubt sind nur Betrachter-Formate (PDF, Word, OpenDocument, Text, Bilder, gespeicherte Webseiten; keine ausführbaren Dateien oder Makro-Dokumente), höchstens 25 MB je Datei. Geöffnet wird nur über `shell.openPath` auf geprüfte Pfade innerhalb dieses Ordners.
- Die `.bak`-Backups enthalten nur `apptracker.json`, nicht die Dateien im Ordner `documents`. Für eine vollständige Sicherung den ganzen `userData`-Ordner kopieren. Fehlt nach dem Wiederherstellen eine Datei, zeigt die Detailansicht „Datei fehlt“.
- Ist `apptracker.json` beim Start unlesbar, wird sie als `apptracker.json.corrupt-<Zeitstempel>` gesichert, die Daten werden aus dem jüngsten gültigen Backup geladen und die App zeigt einen Hinweis.
- Initialisieren/Seed:
  - `npm run db:migrate` – legt die JSON‑Datei (falls nötig) an.
  - `npm run db:seed` – füllt Beispieldaten ein.

## Architektur
- `electron/main.js` – Fenster, IPC, DB‑Zugriff, Fallback‑HTML wenn kein Build vorhanden ist
- `preload/index.js` – sichere Bridge (keine Node‑APIs im Renderer)
- `renderer/` – React‑UI (Vite)
- `src/boot.js` – Startlogik; startet Electron oder fällt auf HTML‑Ausgabe zurück
- `src/dashboard.js` – Ersatzseite mit echten Zählungen, falls die Oberfläche (dist) nicht gebaut ist
- `src/db.js` – leichtgewichtiger JSON‑Store inkl. Seeds
- `scripts/` – Start, Migration/Seed

## Hinweise
- Keine nativen Module – einfache Installation, keine zusätzliche Toolchain notwendig.
- Daten bleiben lokal – ideal für Bewerbungs‑Tracking ohne Cloud.
- Die Datei `db/schema.sql` ist aktuell nur historisch und wird nicht verwendet (JSON‑Speicher aktiv).

