# Bewerbungs-Cockpit

**Behalte den Überblick über deine Bewerbungen und erstelle mit einem Klick den Nachweis für das Jobcenter oder die Agentur für Arbeit.**

Das Bewerbungs-Cockpit ist ein Programm für deinen Computer. Du trägst dort ein, wo du dich beworben hast, und die App erinnert dich an Fristen, zeigt dir deinen Fortschritt und erstellt am Monatsende die Liste deiner Eigenbemühungen als PDF.

Alle Daten bleiben auf deinem Rechner. Es gibt kein Konto, keine Anmeldung und keine Cloud.

---

## Inhalt

- [Was kann die App?](#was-kann-die-app)
- [Installation](#installation)
- [Erste Schritte](#erste-schritte)
- [Die Bereiche im Überblick](#die-bereiche-im-überblick)
- [Den Nachweis erstellen](#den-nachweis-erstellen)
- [Tipps und Tastenkürzel](#tipps-und-tastenkürzel)
- [Wo liegen meine Daten? (Sicherung)](#wo-liegen-meine-daten-sicherung)
- [Häufige Fragen](#häufige-fragen)
- [Für Entwickler](#für-entwickler)

---

## Was kann die App?

- **Bewerbungen festhalten:** Firma, Stelle, Link zur Anzeige, Datum, Fundstelle, Kennziffer, Gehalt, Arbeitsort, Notizen und eigene Schlagworte (Tags).
- **Status verfolgen:** Von „Geplant“ über „Beworben“ und „Vorstellungsgespräch“ bis „Angebot“, „Eingestellt“ oder „Absage erhalten“. Jeder Wechsel wird mit Datum gespeichert.
- **Fristen nicht verpassen:** Bewerbungsschluss, Nachfass-Termine, Rückmeldefristen bei Vermittlungsvorschlägen und Gesprächstermine erscheinen im Dashboard. Fällige Punkte meldet die App zusätzlich als Benachrichtigung auf dem Desktop.
- **Nachweis für das Amt:** Bewerbungen eines Zeitraums als PDF (im Stil des Vordrucks „Nachweis über Eigenbemühungen“) oder als Excel-Liste (CSV) speichern.
- **Dashboard mit Monatsziel:** Wie viele Bewerbungen sind offen, wie viele hast du diese Woche verschickt, wie oft kommt eine Antwort oder Einladung? Lege fest, wie viele Bewerbungen du pro Monat schaffen willst, und sieh deinen Fortschritt.
- **Firmen und Ansprechpartner:** Anschrift der Firma, Kontakte mit E-Mail, Telefon und LinkedIn. Ein Kontakt kann zu mehreren Bewerbungen gehören, zum Beispiel eine Recruiterin, die mehrere Stellen betreut.
- **Aktivitäten:** Telefoninterview, Vorstellungsgespräch, Assessment, Nachfassen und mehr, jeweils mit Ort oder Link, Teilnehmern und Ergebnis. Termine lassen sich als Kalenderdatei (`.ics`) für Outlook, Google Kalender oder das Handy speichern.
- **Dokumente:** Anschreiben, Lebenslauf, Stellenanzeige oder Zeugnisse direkt an die Bewerbung hängen. Den Text der Stellenanzeige kannst du zusätzlich hineinkopieren, falls die Anzeige später offline geht.
- **Suchen und Filtern:** Nach Firma, Stelle, Notizen oder Tags suchen, nach Status, Zeitraum oder Fundstelle filtern und erledigte Bewerbungen archivieren.
- **Detailansicht mit Zeitstrahl:** Ein Klick auf eine Bewerbung zeigt alles auf einen Blick, inklusive eines Zeitstrahls aller Ereignisse.
- **Datensicherung und Import:** Alle Daten samt Dokumenten in einer Datei sichern und wiederherstellen, bestehende Excel-Listen als CSV übernehmen.
- **Helles und dunkles Design:** wählbar oder automatisch wie im Betriebssystem eingestellt.

---

## Installation

Du musst nichts programmieren und nichts zusätzlich installieren.

1. Öffne die Seite **[Releases](https://github.com/SaschaB88/Bewerbungsnachweise/releases)** (rechts auf der GitHub-Seite des Projekts).
2. Lade beim obersten (neuesten) Eintrag die Datei für dein System herunter:
   - Windows: `bewerbungs-cockpit-windows-vX.Y.Z.zip`
   - Linux: `bewerbungs-cockpit-linux-vX.Y.Z.zip`

   Für macOS gibt es derzeit keinen fertigen Download.
3. Entpacke die ZIP-Datei an einen Ort deiner Wahl, zum Beispiel in `Dokumente\Bewerbungs-Cockpit`. (Windows: Rechtsklick auf die Datei, dann „Alle extrahieren …“.)
4. Starte die App:
   - **Windows:** Ordner `win-unpacked` öffnen und `Bewerbungs-Cockpit.exe` doppelklicken. Tipp: Rechtsklick auf die Datei, dann „Senden an“ und „Desktop (Verknüpfung erstellen)“.
   - **Linux:** Ordner `linux-unpacked` öffnen und `bewerbungs-cockpit` starten.

**Warnhinweis beim ersten Start?** Die App ist nicht kostenpflichtig signiert, deshalb warnt Windows beim ersten Öffnen („Der Computer wurde durch Windows geschützt“). Auf **Weitere Informationen** und dann **Trotzdem ausführen** klicken.

**Auf eine neue Version wechseln:** Neue ZIP-Datei herunterladen und entpacken, fertig. Deine Daten liegen getrennt vom Programm und bleiben erhalten (siehe [Wo liegen meine Daten?](#wo-liegen-meine-daten-sicherung)). Den alten Programmordner kannst du danach löschen.

---

## Erste Schritte

1. **Deine Angaben eintragen:** Links auf **Nachweis** klicken und Name, Kundennummer und BG-Nummer eintragen. Sie erscheinen oben auf dem PDF-Nachweis.
2. **Erste Bewerbung eintragen:** Auf **Bewerbung eintragen** klicken (oder `Strg+N` drücken). Pflicht ist nur der Firmenname, alles andere kannst du später ergänzen.
3. **Monatsziel festlegen (optional):** Im **Dashboard** bei „Monatsziel“ auf **Ziel festlegen** klicken, zum Beispiel 5 Bewerbungen pro Monat.
4. **Status aktuell halten:** Kommt eine Antwort, änderst du den Status direkt in der Liste. Das Datum wird automatisch gespeichert.

> Tipp: Eine Bewerbung, die du erst vorhast, legst du mit dem Status **Geplant** an. Sobald du sie auf einen anderen Status setzt, trägt die App das heutige Datum als „Beworben am“ ein.

---

## Die Bereiche im Überblick

Links in der Seitenleiste findest du sieben Bereiche.

### Dashboard
Deine Startseite mit
- **Kennzahlen:** offene Bewerbungen, diese Woche beworben, Antwortquote, Einladungsquote und durchschnittliche Tage bis zur Antwort.
- **Als Nächstes:** alles, was überfällig ist, heute ansteht oder in den nächsten 7 Tagen fällig wird. Dazu kommt ein Hinweis **„Nachfassen?“** für Bewerbungen, die seit 14 Tagen ohne Rückmeldung und ohne Aktivität sind. Termine lassen sich hier direkt als `.ics` speichern. Nachfass-Erinnerungen und -Hinweise lassen sich abhaken (**Erledigt** legt die Aktivität „Nachfassen“ an und leert das Datum) oder mit **+3 Tage** / **+1 Woche** ab heute verschieben.
- **Monatsziel** mit Fortschrittsbalken.
- **Offen nach Status** und **Verlauf aller Bewerbungen** als Übersicht.

### Deine Bewerbungen
Die Liste aller Bewerbungen.
- Oben suchen (`Strg+F`) und filtern: nach Status, Zeitraum („Beworben von/bis“), Fundstelle und Tags. „Archivierte ausblenden“ blendet erledigte Bewerbungen aus. **Filter zurücksetzen** zeigt wieder alles.
- Spaltenüberschrift anklicken, um zu sortieren.
- Den **Status** direkt in der Tabelle ändern.
- Wartet eine Bewerbung seit mindestens 6 Wochen ohne Antwort und ohne Aktivität, schlägt die App **„Keine Rückmeldung?“** vor. Ein Klick setzt den Status entsprechend.
- Ein Klick auf eine Zeile öffnet die **Detailansicht** mit Zeitstrahl, Kontakten, Firma, weiteren Bewerbungen bei derselben Firma, allen Nachweis-Angaben und den Dokumenten.

### Firmen
Firmen entstehen automatisch, sobald du eine Bewerbung einträgst. Hier ergänzt du Website und **Anschrift**. Die Anschrift wird für den Nachweis verwendet, wenn an der Bewerbung keine abweichende Adresse (zum Beispiel einer Niederlassung) steht.

### Kontakte
Ansprechpartner mit Position, E-Mail, Telefon und LinkedIn. Jeder Kontakt gehört zu einer Firma und kann mit mehreren Bewerbungen verknüpft werden.

### Aktivitäten
Alles, was nach dem Abschicken passiert: Eingangsbestätigung, Telefoninterview, Vorstellungsgespräch, Assessment, Nachfassen, Absage oder etwas Eigenes (zum Beispiel „Probearbeit“). Mit Datum, Uhrzeit, Ort oder Videocall-Link, Teilnehmern und Ergebnis. Über **.ics** speicherst du einen Termin für deinen Kalender.

### Nachweis
Hier erstellst du die Liste für das Amt, siehe nächster Abschnitt.

### Datensicherung
- **Sicherung erstellen:** schreibt alle Daten und angehängten Dokumente in eine einzige Datei (`Bewerbungs-Cockpit-Sicherung_<Datum>.json`).
- **Sicherung wiederherstellen:** ersetzt alle aktuellen Daten durch den Stand einer Sicherung. Vorher zeigt die App, was in der Datei steckt, und hebt den bisherigen Stand auf (`apptracker.json.before-restore` und Ordner `documents.before-restore`).
- **Bewerbungen aus CSV importieren:** für eine Liste, die du bisher in Excel geführt hast. In Excel „Speichern unter“ → „CSV (Trennzeichen-getrennt)“ wählen. Die erste Zeile braucht Überschriften wie „Firma“, „Stelle“, „Datum“, „Status“, „Art der Bewerbung“, „Fundstelle“, „Link“ oder „Notizen“. Auch „CSV UTF-8“ funktioniert. Spalten, die die App nicht kennt, landen in den Notizen. Vor dem Import siehst du eine Vorschau mit allen Zeilen; fehlerhafte Zeilen und Bewerbungen, die es schon gibt, werden übersprungen.

Unten in der Seitenleiste stellst du unter **Darstellung** das Design ein: „Wie System“, „Dunkel“ oder „Hell“.

---

## Den Nachweis erstellen

1. Links auf **Nachweis** klicken.
2. Einmalig **Deine Angaben** (Name, Kundennummer, BG-Nummer) eintragen und speichern.
3. Den **Zeitraum** wählen. Schnellauswahl: **Dieser Monat**, **Letzter Monat** oder **Letzte 3 Monate**.
4. In der **Vorschau** prüfen, ob alles stimmt.
5. **PDF** oder **CSV** (für Excel) wählen und den Speicherort aussuchen.

Gut zu wissen:
- Maßgeblich ist das Datum „Beworben am“.
- Bewerbungen mit dem Status „Geplant“ erscheinen nicht, denn sie sind noch keine Eigenbemühung.
- Archivierte Bewerbungen erscheinen trotzdem, damit der Nachweis vollständig ist.
- Jeder Export wird unter **Bisher erstellte Nachweise** festgehalten (Zeitraum, Datum, Format, Anzahl, enthaltene Bewerbungen). Eingereichte Bewerbungen tragen das Kennzeichen „Im Nachweis vom …“. Wer eine solche Bewerbung löscht oder ihr Bewerbungsdatum ändert, bekommt eine Warnung, und das Dashboard weist auf Monate hin, für die noch kein Nachweis erstellt wurde.
- Hast du die Bewerbung über einen **Vermittlungsvorschlag** der Agentur oder des Jobcenters bekommen, setze in der Bewerbung den Haken dafür und trage die VV-Nummer und die Rückmeldefrist ein. Die App erinnert dich dann an die Frist.

---

## Tipps und Tastenkürzel

| Taste | Wirkung |
|---|---|
| `Strg+N` (Mac: `Cmd+N`) | Neue Bewerbung eintragen, von überall in der App |
| `Strg+F` (Mac: `Cmd+F`) | In die Suche der Bewerbungsliste springen |
| `Esc` | Dialog oder Detailansicht schließen, Suchfeld leeren |

- **Erinnerungen:** Solange die App geöffnet ist, prüft sie stündlich, ob etwas fällig ist, und meldet sich mit einer Desktop-Benachrichtigung. Ist sie geschlossen, siehst du alles beim nächsten Start unter „Als Nächstes“.
- **Tags** wie `remote`, `Wunschfirma` oder `Quereinstieg` helfen beim späteren Filtern.
- **Stellenanzeige sichern:** In der Detailansicht kannst du den Text der Anzeige einfügen oder die Anzeige als PDF anhängen, bevor sie offline geht.
- **Archivieren statt löschen:** Erledigte Bewerbungen archivieren. Sie verschwinden aus der Liste, bleiben aber im Nachweis.

---

## Wo liegen meine Daten? (Sicherung)

Alle Daten liegen in einem Ordner auf deinem Rechner, getrennt vom Programm:

| System | Ordner |
|---|---|
| Windows | `%APPDATA%\Bewerbungs-Cockpit` (in die Adresszeile des Explorers eingeben) |
| Linux | `~/.config/Bewerbungs-Cockpit` |

Darin findest du:
- `apptracker.json`: alle Bewerbungen, Firmen, Kontakte, Aktivitäten und Einstellungen.
- `apptracker.json.bak1` bis `.bak5`: automatische Sicherungen der letzten Sitzungen.
- Ordner `documents`: Kopien deiner angehängten Dateien.

**Sicherung:** Am einfachsten über **Datensicherung → Sicherung erstellen**, das erfasst auch alle Dokumente. Alternativ den ganzen Ordner kopieren, zum Beispiel auf einen USB-Stick. Die automatischen `.bak`-Dateien sichern nur die Daten, nicht die angehängten Dokumente.

**Umzug auf einen neuen Rechner:** App dort installieren, die Sicherungsdatei mitnehmen und unter **Datensicherung → Sicherung wiederherstellen** einspielen.

---

## Häufige Fragen

**Brauche ich Internet?**
Nein. Die App arbeitet komplett offline. Internet brauchst du nur, um Links zu Stellenanzeigen oder Firmen-Websites zu öffnen.

**Werden meine Daten irgendwohin geschickt?**
Nein. Alles bleibt auf deinem Rechner.

**Die App meldet beim Start, dass die Datei beschädigt war. Was nun?**
Die App hat die beschädigte Datei beiseitegelegt (`apptracker.json.corrupt-…`) und automatisch die letzte funktionierende Sicherung geladen. Prüfe kurz, ob deine letzten Einträge da sind.

**Bei einem Dokument steht „Datei fehlt“.**
Die Datei liegt nicht mehr im Ordner `documents`, zum Beispiel nach dem Wiederherstellen einer alten Sicherung. Hänge sie in der Detailansicht neu an.

**Welche Dateien kann ich anhängen?**
PDF, Word, OpenDocument, Text, Bilder und gespeicherte Webseiten, je Datei höchstens 25 MB. Programme und Dokumente mit Makros sind aus Sicherheitsgründen nicht erlaubt.

**Wie öffne ich die CSV-Datei?**
Per Doppelklick in Excel oder LibreOffice. Die Spalten und Umlaute werden direkt richtig angezeigt.

---

## Für Entwickler

Ab hier geht es um den Quellcode. Zum Benutzen der App brauchst du diesen Teil nicht.

### Technik
- Oberfläche: React (Vite), Desktop-Hülle: Electron
- Datenspeicher: eine JSON-Datei, keine Datenbank und keine nativen Module
- Tests: eingebauter Test-Runner von Node.js (`node --test`) für die Logik, Vitest + Testing Library für die React-Formulare, Playwright für einen E2E-Rundgang durch die Electron-App

### Voraussetzungen
- Node.js (die Release-Builds laufen mit Node 24) und npm
- Git

### Befehle
```
npm install              # Abhängigkeiten installieren
npm test                 # Logik- und Formular-Tests (test:unit + test:ui)
npm run test:unit        # nur node --test (test/)
npm run test:ui          # nur Vitest (renderer/__tests__/)
npm run test:e2e         # Oberfläche bauen, dann Playwright-Rundgang (e2e/)

npm run dev              # Vite-Dev-Server nur für die Oberfläche
npm run start:electron   # Electron-Fenster starten (vorher build:renderer, sonst Ersatzseite)
npm start                # Startet Electron, ohne Electron fällt es auf eine HTML-Ausgabe zurück

npm run build:renderer   # Oberfläche nach dist/ bauen
npm run build            # Oberfläche bauen und Electron-App paketieren (Ausgabe in release/)

npm run db:migrate       # JSON-Datei anlegen, falls nötig
npm run db:seed          # Beispieldaten einfügen
```
Konsolen-Fallback erzwingen: `node -e "require('./src/boot').boot({forceFallback:true})"`

Entwicklungsläufe (`electron .`) verwenden einen eigenen Datenordner mit der Endung `-dev`, damit Testdaten nicht in der Datenbank der installierten App landen.

Der E2E-Rundgang startet die App jedes Mal mit einem frischen Datenordner im Temp-Verzeichnis (Umgebungsvariable `BEWERBUNGS_COCKPIT_USER_DATA`, wirkt nur ungepackt) und löscht ihn danach. Echte Daten und das `-dev`-Profil bleiben unberührt. Falls Electron nach `npm install` nicht entpackt ist (z. B. unter neueren Node-Versionen), einmal `node node_modules/electron/install.js` ausführen.

### Projektaufbau
- `electron/main.js`: Fenster, IPC, Datenzugriff, Erinnerungs-Timer, PDF-Export, Dokumentablage
- `preload/index.js`: sichere Brücke zwischen Oberfläche und Main-Prozess (keine Node-APIs im Renderer)
- `renderer/`: React-Oberfläche
  - `App.jsx`: Rahmen, Navigation, Tastenkürzel, Toasts
  - `pages/`: eine Datei je Seite (Dashboard, Bewerbungen, Firmen, Kontakte, Aktivitäten, Nachweis, Datensicherung)
  - `components/`: Dialog (`Modal.jsx` mit Fokusfalle), Detailseite, Statusauswahl, Dokumente, „Als Nächstes“, Monatsziel usw.
  - `forms/`: ein Formular je Datentyp, Anlegen und Bearbeiten gemeinsam
  - `hooks/`: Auswahllisten per IPC (`options.js`), Zustand über Seitenwechsel hinweg (`useSessionState.js`)
  - `lib/format.js`: Anzeige-Helfer (Anschrift, Aktivitätstyp usw.)
  - `DataStore.jsx`: gemeinsamer Datenstore (Context + `useReducer`); nach einer Änderung werden nur die betroffenen Listen neu geladen
  - `appContext.js`: app-weite Kontexte für Toasts und „Neue Bewerbung“
  - `style.css`
- `src/db.js`: JSON-Speicher mit atomarem Schreiben (Temp-Datei + Umbenennen), Backups `.bak1` bis `.bak5` und Wiederherstellung bei beschädigter Datei
- `src/statusWorkflow.js`: Status und erlaubte Übergänge; die Statusliste selbst steht in `src/statusOptions.json` (auch Ersatzliste im Renderer)
- `src/httpUrl.mjs`: eine Prüfung für http(s)-Links in Renderer und Main-Prozess
- `src/reminders.js`: Fristen, „Als Nächstes“, Desktop-Benachrichtigungen, `.ics`-Export
- `src/reminderActions.js`: Erinnerungen abhaken und verschieben
- `src/proofExport.js`: Nachweis als PDF (HTML für `printToPDF`) und CSV (Semikolon, UTF-8 mit BOM, Schutz vor CSV-Injection)
- `src/dashboardStats.js`, `src/monthlyGoal.js`: Kennzahlen und Monatsziel
- `src/applicationFilter.mjs`, `src/applicationTimeline.mjs`: Suche/Filter/Sortierung und Zeitstrahl
- `src/applicationFields.js`, `src/applicationForm.mjs`, `src/activityTypes.js`: Felder und Pflichtfeld-Prüfung der Bewerbung, feste Aktivitätstypen
- `src/dataStore.mjs`: Logik des Renderer-Datenstores (welche Änderung welche Listen betrifft), ohne React und daher per `node --test` prüfbar
- `src/focusTrap.mjs`, `src/shortcuts.mjs`: Fokusbehandlung in Dialogen (Tab bleibt im Dialog) und Tastenkürzel
- `src/toasts.mjs`, `src/userMessage.mjs`, `src/dateFormat.mjs`, `src/theme.mjs`: Toasts, deutsche Fehlermeldungen, Datumsanzeige (de-DE) und helles/dunkles Design
- `src/htmlSafety.js`, `src/rendererCsp.mjs`: HTML-Escaping im Main-Prozess und Content-Security-Policy des Fensters
- `src/deleteImpact.js`: Warntext beim Löschen einer Bewerbung
- `src/documentStore.js`, `src/documentService.js`: Dokumentablage unter `userData/documents/<Bewerbungs-ID>/`; geöffnet wird nur über `shell.openPath` auf geprüfte Pfade
- `src/backup.js`: Sicherung als JSON mit allen Dokumenten (Base64 + SHA-256), Prüfung und Wiederherstellen mit Vorher-Kopie und Rücktausch bei Fehlern
- `src/csvImport.js`: CSV-Import (UTF-8/Windows-1252, `;`/`,`/Tab), Spaltenzuordnung über Überschriften, Vorschau mit Probelauf, Import als Transaktion (`runInTransaction` in `src/db.js`)
- `src/boot.js`, `src/dashboard.js`: Startlogik und Ersatzseite, falls `dist/` nicht gebaut ist
- `scripts/`: Start, Migration, Seed
- `test/`: Tests für die Logik (`node --test`)
- `renderer/__tests__/`: Komponententests der Formulare (Vitest, jsdom, `window.api` gemockt)
- `e2e/`: Playwright-Rundgang durch die Electron-App mit eigenem Testprofil
- `db/schema.sql`: nur noch historisch, wird nicht verwendet

### Branches, Versionen und Releases
- Entwickelt wird auf `dev`. Releases entstehen über einen Pull Request von `dev` nach `master`.
- Jeder Push auf `master` startet den Workflow `.github/workflows/release.yml` (manuell auch über „Run workflow“). Er baut Windows und Linux und legt ein GitHub-Release mit den ZIP-Dateien an. macOS wird derzeit nicht gebaut.
- Version: Der Workflow erhöht automatisch die Patch-Version des letzten Tags (`v0.5.0` → `v0.5.1`). Für einen größeren Sprung die Version in `package.json` erhöhen (zum Beispiel auf `0.6.0`); ist sie höher als der letzte Tag, wird genau diese verwendet. Gibt es noch gar keinen Tag, gilt ebenfalls die Version aus `package.json`.
- Commits mit `[skip ci]` in der Nachricht lösen keinen Build aus.
- Die Builds sind nicht signiert (`CSC_IDENTITY_AUTO_DISCOVERY=false`).

### Daten im Detail
- Pfad unter Electron: `app.getPath('userData')/apptracker.json`, außerhalb von Electron `./data/apptracker.json`.
- Vor dem ersten Speichern jeder Sitzung wird der letzte gültige Stand als `apptracker.json.bak1` gesichert, ältere rücken bis `.bak5` nach.
- Ist `apptracker.json` beim Start unlesbar, wird sie als `apptracker.json.corrupt-<Zeitstempel>` gesichert und das jüngste gültige Backup geladen.
- Das Design (hell/dunkel) liegt im `localStorage` des Renderers, nicht in der JSON-Datei.
