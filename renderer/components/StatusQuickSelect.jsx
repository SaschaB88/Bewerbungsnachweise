import React, { useEffect, useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { todayDayString } from '../lib/format.js'

// Schnelländerung des Status direkt in der Tabelle (Review Punkt 8).
// Verlässt eine Bewerbung "Geplant" ohne Bewerbungsdatum, wird wie im
// Formular der heutige Tag eingetragen.
// disabled: während die Bewerbung im Formular bearbeitet wird, damit Tabelle
// und Formular den Status nicht gegeneinander ändern.
export default function StatusQuickSelect({ app, options, disabled = false }) {
  const { changed } = useDataActions()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Gewählter Status, bis die Tabelle neu geladen ist. Ohne das springt die
  // Auswahl während des Speicherns sichtbar auf den alten Wert zurück.
  const [pending, setPending] = useState(null)
  const shown = pending || app.status

  useEffect(() => { setPending(null) }, [app.status])

  async function change(next) {
    if (!next || next === shown) return
    setPending(next)
    setSaving(true)
    setError(null)
    try {
      const payload = { id: app.id, status: next }
      if (app.status === 'planned' && next !== 'planned' && !app.applied_at) payload.applied_at = todayDayString()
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
        onChange={e => change(e.target.value)}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {app.no_response_suggested && (
        <button
          type="button"
          className="btn btn-hint"
          disabled={saving}
          title="Seit mehreren Wochen keine Antwort und keine Aktivität"
          onClick={() => change('no_response')}
        >Keine Rückmeldung?</button>
      )}
      {error && <div className="form-error">{error}</div>}
    </div>
  )
}
