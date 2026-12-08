import React, { useEffect, useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { formatDay } from '../../src/dateFormat.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'

// Nachweis-Export (Review Punkt 6).
// Vorschau, PDF und CSV kommen alle aus src/proofExport.js im Main-Prozess,
// damit die Seite genau das zeigt, was auch exportiert wird.

function dayString(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Kalendermonat relativ zum aktuellen (0 = dieser, -1 = letzter).
function monthPeriodOf(offset = 0) {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
  return { from: dayString(first), to: dayString(last) }
}

const EMPTY_SETTINGS = { applicant_name: '', customer_number: '', bg_number: '' }

function settingsFormValues(s) {
  const out = { ...EMPTY_SETTINGS }
  for (const key of Object.keys(EMPTY_SETTINGS)) out[key] = (s && s[key]) || ''
  return out
}

export default function ProofPage() {
  const [settings, setSettings] = useState(EMPTY_SETTINGS)
  const [settingsNotice, setSettingsNotice] = useState(null)
  const [settingsError, setSettingsError] = useState(null)
  const [period, setPeriod] = useState(() => monthPeriodOf(0))
  const [reloadKey, setReloadKey] = useState(0)
  const [report, setReport] = useState(null)
  const [previewError, setPreviewError] = useState(null)
  const [exportNotice, setExportNotice] = useState(null)
  const [exportError, setExportError] = useState(null)
  const [busy, setBusy] = useState(null) // 'pdf' | 'csv' | null
  const { changed } = useDataActions()
  const history = useResource('proofs').data || []

  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getSettings?.())
      .then(s => { if (alive && s) setSettings(settingsFormValues(s)) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    setPreviewError(null)
    if (!period.from || !period.to) { setReport(null); return }
    Promise.resolve(window.api?.getProofPreview?.(period))
      .then(r => { if (alive) setReport(r || null) })
      .catch(err => { if (alive) { setReport(null); setPreviewError(userMessage(err)) } })
    return () => { alive = false }
  }, [period.from, period.to, reloadKey])

  async function saveSettings(e) {
    e.preventDefault()
    setSettingsError(null)
    try {
      await window.api.updateSettings(settings)
      setSettingsNotice('Angaben gespeichert')
      setTimeout(() => setSettingsNotice(null), 2500)
      setReloadKey(k => k + 1)
    } catch (err) {
      setSettingsError(userMessage(err))
    }
  }

  async function runExport(format) {
    setExportError(null)
    setExportNotice(null)
    setBusy(format)
    try {
      const res = await window.api.exportProof({ ...period, format })
      if (res?.ok) {
        setExportNotice(`${res.count} ${res.count === 1 ? 'Bewerbung' : 'Bewerbungen'} gespeichert unter ${res.path}`)
        if (res.recorded === false) {
          setExportError('Die Datei wurde gespeichert, der Export konnte aber nicht in der Nachweis-Historie festgehalten werden.')
        }
        changed('proof')
        setReloadKey(k => k + 1)
      } else if (res?.reason === 'empty') {
        setExportError('Im gewählten Zeitraum gibt es keine Bewerbungen.')
      }
    } catch (err) {
      setExportError(userMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const onSettingsChange = e => setSettings(prev => ({ ...prev, [e.target.name]: e.target.value }))
  const onPeriodChange = e => setPeriod(prev => ({ ...prev, [e.target.name]: e.target.value }))
  const rows = report?.rows || []
  const countText = `${rows.length} ${rows.length === 1 ? 'Bewerbung' : 'Bewerbungen'}`

  return (
    <div>
      <header>
        <h1>Nachweis über Eigenbemühungen</h1>
        <p>Bewerbungen eines Zeitraums für das Jobcenter oder die Agentur für Arbeit exportieren.</p>
      </header>

      <form className="panel" onSubmit={saveSettings} style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <h2 className="panel-title">Deine Angaben</h2>
          <p className="panel-subtitle">Erscheinen in der Kopfzeile des PDF-Nachweises.</p>
        </div>
        <div className="form-grid">
          <div className="form-row full">
            <label htmlFor="proof-applicant_name">Name:</label>
            <input id="proof-applicant_name" name="applicant_name" value={settings.applicant_name} onChange={onSettingsChange} placeholder="Vorname Nachname" />
          </div>
          <div className="form-row">
            <label htmlFor="proof-customer_number">Kundennummer:</label>
            <input id="proof-customer_number" name="customer_number" value={settings.customer_number} onChange={onSettingsChange} />
          </div>
          <div className="form-row">
            <label htmlFor="proof-bg_number">BG-Nummer:</label>
            <input id="proof-bg_number" name="bg_number" value={settings.bg_number} onChange={onSettingsChange} />
          </div>
        </div>
        {settingsError && <p className="form-error">{settingsError}</p>}
        <div className="form-actions">
          {settingsNotice && <span className="notice" style={{ margin: 0, alignSelf: 'center' }}>{settingsNotice}</span>}
          <button type="submit" className="btn btn-primary">Angaben speichern</button>
        </div>
      </form>

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Zeitraum und Export</h2>
          <p className="panel-subtitle">Maßgeblich ist das Bewerbungsdatum. Geplante Bewerbungen werden nicht aufgeführt, archivierte schon.</p>
        </div>
        <div className="form-grid">
          <div className="form-row">
            <label htmlFor="proof-from">Von:</label>
            <input id="proof-from" type="date" name="from" value={period.from} onChange={onPeriodChange} />
          </div>
          <div className="form-row">
            <label htmlFor="proof-to">Bis:</label>
            <input id="proof-to" type="date" name="to" value={period.to} onChange={onPeriodChange} />
          </div>
        </div>
        <div className="actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setPeriod(monthPeriodOf(0))}>Dieser Monat</button>
          <button type="button" className="btn btn-ghost" onClick={() => setPeriod(monthPeriodOf(-1))}>Letzter Monat</button>
          <button type="button" className="btn btn-ghost" onClick={() => setPeriod({ from: monthPeriodOf(-2).from, to: monthPeriodOf(0).to })}>Letzte 3 Monate</button>
        </div>
        {previewError && <p className="form-error">{previewError}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" disabled={!rows.length || !!busy} onClick={() => runExport('pdf')}>
            {busy === 'pdf' ? 'Erstelle PDF…' : 'Als PDF exportieren'}
          </button>
          <button type="button" className="btn" disabled={!rows.length || !!busy} onClick={() => runExport('csv')}>
            {busy === 'csv' ? 'Erstelle CSV…' : 'Als CSV (Excel) exportieren'}
          </button>
        </div>
        {exportNotice && <p className="notice">{exportNotice}</p>}
        {exportError && <p className="form-error">{exportError}</p>}
        {report?.previous && (
          <p className="notice notice-warning">
            Für diesen Zeitraum wurde am {formatDay(report.previous.day)} schon ein Nachweis ({report.previous.format_label}, {report.previous.count} {report.previous.count === 1 ? 'Bewerbung' : 'Bewerbungen'}) erstellt.
            {report.previous.added || report.previous.removed
              ? ` Seitdem: ${report.previous.added} neu, ${report.previous.removed} nicht mehr enthalten. Ein neuer Export weicht deshalb vom Stand beim Amt ab.`
              : ' Der aktuelle Stand enthält dieselben Bewerbungen.'}
          </p>
        )}
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-header">
          <h2 className="panel-title">Bisher erstellte Nachweise</h2>
          <p className="panel-subtitle">Jeder Export wird festgehalten, damit klar bleibt, was beim Amt eingereicht wurde.</p>
        </div>
        {history.length === 0 ? (
          <p>Noch kein Nachweis erstellt.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Erstellt am</th><th>Zeitraum</th><th>Format</th><th>Bewerbungen</th></tr>
            </thead>
            <tbody>
              {history.map(h => (
                <tr key={h.id}>
                  <td>{formatDay(h.day)}</td>
                  <td>{h.period_label}</td>
                  <td>{h.format_label}</td>
                  <td>{h.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {report && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-header">
            <h2 className="panel-title">Vorschau</h2>
            <p className="panel-subtitle">{countText} vom {report.periodLabel}</p>
          </div>
          {rows.length === 0 ? (
            <p>Keine Bewerbungen im gewählten Zeitraum.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Datum</th>
                  <th>Arbeitgeber mit Anschrift</th>
                  <th>Stelle</th>
                  <th>Art der Bewerbung</th>
                  <th>Ergebnis / Stand</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const address = [r.street, [r.zip, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
                  return (
                    <tr key={r.number}>
                      <td>{r.number}</td>
                      <td>{r.date}</td>
                      <td>
                        <strong>{r.company}</strong>
                        {address && <div className="proof-sub">{address}</div>}
                      </td>
                      <td>
                        {r.role}
                        {r.placement && <div className="proof-sub">Vermittlungsvorschlag: {r.placement}</div>}
                      </td>
                      <td>{r.channel}</td>
                      <td>{r.result}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}
