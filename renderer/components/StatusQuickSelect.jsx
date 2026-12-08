import React, { useEffect, useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { todayDayString } from '../lib/format.js'

// Schnelländerung des Status direkt in der Tabelle (Review Punkt 8).
// Nach der Auswahl fragt eine Zeile das Datum des Wechsels ab (F2, Standard
// heute), damit z. B. eine Absage von vor fünf Tagen richtig in Zeitstrahl und
// "Ø Tage bis Antwort" landet. Verlässt eine Bewerbung "Geplant" ohne
// Bewerbungsdatum, wird dieses Datum auch als Bewerbungsdatum eingetragen.
// disabled: während die Bewerbung im Formular bearbeitet wird, damit Tabelle
// und Formular den Status nicht gegeneinander ändern.
export default function StatusQuickSelect({ app, options, disabled = false }) {
  const { changed } = useDataActions()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Gewählter Status, bis die Tabelle neu geladen ist. Ohne das springt die
  // Auswahl während des Speicherns sichtbar auf den alten Wert zurück.
  const [pending, setPending] = useState(null)
  // Gewählter, noch nicht bestätigter Wechsel: { status, date }.
  const [draft, setDraft] = useState(null)
  const shown = draft ? draft.status : pending || app.status

  useEffect(() => { setPending(null) }, [app.status])

  function choose(next) {
    if (!next || next === (pending || app.status)) return
    setError(null)
    setDraft({ status: next, date: todayDayString() })
  }

  async function applyChange(e) {
    e.preventDefault()
    if (!draft || !draft.date) return
    const { status: next, date } = draft
    setDraft(null)
    setPending(next)
    setSaving(true)
    setError(null)
    try {
      const payload = { id: app.id, status: next, status_changed_at: date }
      if (app.status === 'planned' && next !== 'planned' && !app.applied_at) payload.applied_at = date
      await window.api.updateApplication(payload)
      changed('application')
    } catch (err) {
      setPending(null)
      setError(userMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const label = (options.find(o => o.value === shown) || {}).label || shown
  return (
    <div className="status-cell" onClick={e => e.stopPropagation()}>
      <select
        className={`badge status-select status-${shown}`}
        aria-label={`Status für ${app.company} ändern`}
        title={disabled ? 'Status im Formular unten ändern' : `Status: ${label}`}
        value={shown}
        disabled={saving || disabled}
        onChange={e => choose(e.target.value)}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {!draft && app.no_response_suggested && (
        <button
          type="button"
          className="btn btn-hint"
          disabled={saving}
          title="Seit mehreren Wochen keine Antwort und keine Aktivität"
          onClick={() => choose('no_response')}
        >Keine Rückmeldung?</button>
      )}
      {draft && (
        <form className="status-date-form" onSubmit={applyChange}>
          <div className="status-date-field">
            <span>Wechsel am</span>
            <input
              type="date"
              value={draft.date}
              max={todayDayString()}
              required
              aria-label={`Datum des Statuswechsels für ${app.company}`}
              onChange={e => setDraft(d => ({ ...d, date: e.target.value }))}
            />
          </div>
          <span className="status-date-actions">
            <button type="submit" className="btn btn-primary btn-small">Übernehmen</button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setDraft(null)}>Abbrechen</button>
          </span>
        </form>
      )}
      {error && <div className="form-error">{error}</div>}
    </div>
  )
}
