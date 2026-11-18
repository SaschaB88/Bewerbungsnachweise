import React, { useEffect, useRef, useState } from 'react'
import { userMessage } from '../src/userMessage.mjs'
import { formatDay, formatDateTime } from '../src/dateFormat.mjs'
import { useDataActions } from './DataStore.jsx'

// Datensicherung (Review: Backup, Import und Export).
// Sicherung als JSON mit allen Dokumenten, Wiederherstellen daraus und
// CSV-Import aus einer Excel-Liste. Dateien wählt der Main-Prozess im Dialog;
// die Seite bestätigt eine geprüfte Auswahl nur über ein Token.

// Höchstens so viele Zeilen zeigt die Vorschau an; importiert wird alles.
const PREVIEW_ROWS = 200

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`
}

function countsText(c) {
  if (!c) return ''
  return [
    plural(c.applications, 'Bewerbung', 'Bewerbungen'),
    plural(c.companies, 'Firma', 'Firmen'),
    plural(c.contacts, 'Kontakt', 'Kontakte'),
    plural(c.activities, 'Aktivität', 'Aktivitäten'),
    plural(c.documents, 'Dokument', 'Dokumente'),
  ].join(', ')
}

export default function DataPage({ toast = () => {} }) {
  const { changed } = useDataActions()
  const [busy, setBusy] = useState(null) // 'backup' | 'choose-restore' | 'restore' | 'choose-csv' | 'import' | null
  const [backupResult, setBackupResult] = useState(null)
  const [backupError, setBackupError] = useState(null)
  const [restore, setRestore] = useState(null) // { token, fileName, summary }
  const [restoreResult, setRestoreResult] = useState(null)
  const [restoreError, setRestoreError] = useState(null)
  const [csv, setCsv] = useState(null) // Vorschau aus dem Main-Prozess
  const [csvError, setCsvError] = useState(null)
  const [statusOptions, setStatusOptions] = useState([])
  const restoreConfirmRef = useRef(null)
  const csvPreviewRef = useRef(null)

  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getStatusOptions?.())
      .then(o => { if (alive && Array.isArray(o)) setStatusOptions(o) })
      .catch(() => {})
    // Eine offene Auswahl verfällt beim Verlassen der Seite.
    return () => { alive = false; window.api?.cancelPendingImport?.() }
  }, [])

  // Nach dem Laden einer Auswahl den Fokus auf die Rückfrage setzen, damit
  // Tastatur- und Screenreader-Nutzer sie direkt erreichen.
  useEffect(() => { if (restore) restoreConfirmRef.current?.focus() }, [restore])
  useEffect(() => { if (csv) csvPreviewRef.current?.focus() }, [csv])

  const statusLabel = (key) => (statusOptions.find(o => o.value === key) || {}).label || key

  async function runBackup() {
    setBackupError(null)
    setBackupResult(null)
    setBusy('backup')
    try {
      const res = await window.api.exportBackup()
      if (res?.ok) {
        setBackupResult(res)
        toast('Sicherung gespeichert')
      }
    } catch (err) {
      setBackupError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function chooseRestore() {
    setRestoreError(null)
    setRestoreResult(null)
    setRestore(null)
    setBusy('choose-restore')
    try {
      const res = await window.api.chooseRestoreFile()
      if (res?.ok) setRestore(res)
    } catch (err) {
      setRestoreError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function confirmRestore() {
    if (!restore) return
    setRestoreError(null)
    setBusy('restore')
    try {
      const res = await window.api.restoreBackup(restore.token)
      setRestore(null)
      setRestoreResult(res)
      changed('restore')
      toast('Sicherung wiederhergestellt')
    } catch (err) {
      setRestore(null)
      setRestoreError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function chooseCsv() {
    setCsvError(null)
    setCsv(null)
    setBusy('choose-csv')
    try {
      const res = await window.api.chooseImportCsv()
      if (res?.ok) setCsv(res)
    } catch (err) {
      setCsvError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function confirmCsv() {
    if (!csv) return
    setCsvError(null)
    setBusy('import')
    try {
      const res = await window.api.importCsv(csv.token)
      setCsv(null)
      changed('application')
      toast(`${plural(res.imported, 'Bewerbung', 'Bewerbungen')} importiert`)
    } catch (err) {
      setCsv(null)
      setCsvError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  function cancelPending(kind) {
    window.api?.cancelPendingImport?.()
    if (kind === 'restore') setRestore(null)
    else setCsv(null)
  }

  const summary = restore?.summary
  const mapped = csv ? csv.columns.filter(c => c.field && c.field !== '_ignore') : []
  const unmapped = csv ? csv.columns.filter(c => !c.field) : []

  return (
    <div>
      <header>
        <h1>Datensicherung</h1>
        <p>Alle Daten sichern, eine Sicherung zurückspielen oder Bewerbungen aus einer Excel-Liste übernehmen.</p>
      </header>

      <section className="panel" aria-labelledby="backup-title" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <h2 id="backup-title" className="panel-title">Sicherung erstellen</h2>
          <p className="panel-subtitle">
            Speichert Bewerbungen, Firmen, Kontakte, Aktivitäten, Einstellungen und alle angehängten Dokumente in einer Datei.
            Bewahre sie z. B. auf einem USB-Stick oder in deiner Cloud auf.
          </p>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={runBackup}>
            {busy === 'backup' ? 'Sichere…' : 'Sicherung speichern…'}
          </button>
        </div>
        {backupResult && (
          <p className="notice" role="status">
            Gesichert: {countsText(backupResult.counts)}. Gespeichert unter {backupResult.path}
          </p>
        )}
        {backupResult?.missingDocuments?.length > 0 && (
          <p className="form-error">
            Diese Dokumente fehlen im Dokumentordner und sind nicht in der Sicherung: {backupResult.missingDocuments.join(', ')}
          </p>
        )}
        {backupError && <p className="form-error" role="alert">{backupError}</p>}
      </section>

      <section className="panel" aria-labelledby="restore-title" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <h2 id="restore-title" className="panel-title">Sicherung wiederherstellen</h2>
          <p className="panel-subtitle">
            Ersetzt alle aktuellen Daten und Dokumente durch den Stand der Sicherung. Der bisherige Stand wird vorher aufgehoben.
            Auch eine apptracker.json (z. B. eine automatische .bak-Kopie) kann gewählt werden, dann ohne Dokumente.
          </p>
        </div>
        {!restore && (
          <div className="form-actions">
            <button type="button" className="btn" disabled={!!busy} onClick={chooseRestore}>
              {busy === 'choose-restore' ? 'Prüfe Datei…' : 'Sicherung auswählen…'}
            </button>
          </div>
        )}
        {restore && (
          <div className="confirm-box" role="group" aria-labelledby="restore-confirm-title" tabIndex={-1} ref={restoreConfirmRef}>
            <p id="restore-confirm-title"><strong>{restore.fileName}</strong>
              {summary.createdAt ? ` vom ${formatDateTime(summary.createdAt)}` : ''}
            </p>
            <p>Enthält: {countsText(summary.counts)}.</p>
            {summary.documentsWithoutFile > 0 && (
              <p className="form-error">
                {plural(summary.documentsWithoutFile, 'Dokument ist', 'Dokumente sind')} nur als Eintrag enthalten, ohne Datei.
              </p>
            )}
            <p className="form-error">Alle aktuellen Daten werden durch diesen Stand ersetzt.</p>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" disabled={busy === 'restore'} onClick={() => cancelPending('restore')}>Abbrechen</button>
              <button type="button" className="btn btn-danger" disabled={busy === 'restore'} onClick={confirmRestore}>
                {busy === 'restore' ? 'Stelle wieder her…' : 'Daten ersetzen'}
              </button>
            </div>
          </div>
        )}
        {restoreResult && (
          <p className="notice" role="status">
            Wiederhergestellt: {countsText(restoreResult.counts)}.
            {restoreResult.previousDatabase && ` Der vorherige Stand liegt unter ${restoreResult.previousDatabase}.`}
          </p>
        )}
        {restoreError && <p className="form-error" role="alert">{restoreError}</p>}
      </section>

      <section className="panel" aria-labelledby="csv-title">
        <div className="panel-header">
          <h2 id="csv-title" className="panel-title">Bewerbungen aus CSV importieren</h2>
          <p className="panel-subtitle">
            Für eine bestehende Excel-Liste: in Excel „Speichern unter“ → „CSV (Trennzeichen-getrennt)“ oder „CSV UTF-8“.
            Die erste Zeile braucht Überschriften wie Firma, Stelle, Datum, Status, Art der Bewerbung, Fundstelle, Link oder Notizen.
            Andere Spalten landen in den Notizen. Bereits vorhandene Bewerbungen (gleiche Firma, Stelle und Datum) werden übersprungen.
          </p>
        </div>
        {!csv && (
          <div className="form-actions">
            <button type="button" className="btn" disabled={!!busy} onClick={chooseCsv}>
              {busy === 'choose-csv' ? 'Lese Datei…' : 'CSV-Datei auswählen…'}
            </button>
          </div>
        )}
        {csvError && <p className="form-error" role="alert">{csvError}</p>}
        {csv && (
          <div className="confirm-box" role="group" aria-labelledby="csv-preview-title" tabIndex={-1} ref={csvPreviewRef}>
            <p id="csv-preview-title">
              <strong>{csv.fileName}</strong>: {plural(csv.counts.total, 'Zeile', 'Zeilen')},
              davon {plural(csv.counts.importable, 'Bewerbung', 'Bewerbungen')} zum Import
              {csv.counts.duplicates > 0 && `, ${csv.counts.duplicates} schon vorhanden`}
              {csv.counts.errors > 0 && `, ${plural(csv.counts.errors, 'Zeile', 'Zeilen')} mit Fehlern`}.
            </p>
            <p>
              Erkannte Spalten: {mapped.map(c => `${c.header} → ${c.label}`).join(', ') || 'keine'}
              {unmapped.length > 0 && <><br />In die Notizen: {unmapped.map(c => c.header).join(', ')}</>}
            </p>
            <div className="table-scroll">
              <table className="table">
                <caption className="sr-only">Vorschau der CSV-Zeilen</caption>
                <thead>
                  <tr>
                    <th scope="col">Zeile</th>
                    <th scope="col">Unternehmen</th>
                    <th scope="col">Stelle</th>
                    <th scope="col">Beworben am</th>
                    <th scope="col">Status</th>
                    <th scope="col">Hinweis</th>
                  </tr>
                </thead>
                <tbody>
                  {csv.rows.slice(0, PREVIEW_ROWS).map(r => (
                    <tr key={r.line} className={r.errors.length || r.duplicate ? 'row-skipped' : undefined}>
                      <td>{r.line}</td>
                      <td>{r.company}</td>
                      <td>{r.role}</td>
                      <td>{r.applied_at ? formatDay(r.applied_at) : ''}</td>
                      <td>{statusLabel(r.status)}</td>
                      <td>
                        {r.errors.length > 0 && <span className="form-error">Wird übersprungen: {r.errors.map(e => userMessage(e)).join('; ')}</span>}
                        {!r.errors.length && r.duplicate && <span className="muted">Schon vorhanden, wird übersprungen</span>}
                        {!r.errors.length && !r.duplicate && r.warnings.length > 0 && <span className="muted">{r.warnings.join('; ')}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {csv.rows.length > PREVIEW_ROWS && <p className="muted">Angezeigt sind die ersten {PREVIEW_ROWS} Zeilen.</p>}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" disabled={busy === 'import'} onClick={() => cancelPending('csv')}>Abbrechen</button>
              <button type="button" className="btn btn-primary" disabled={busy === 'import' || csv.counts.importable === 0} onClick={confirmCsv}>
                {busy === 'import' ? 'Importiere…' : `${plural(csv.counts.importable, 'Bewerbung', 'Bewerbungen')} importieren`}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
