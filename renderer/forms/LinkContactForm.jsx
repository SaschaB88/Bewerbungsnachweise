import React, { useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'

// Verknüpft einen vorhandenen Kontakt mit einer Bewerbung (Detailpanel).
// Kontakte derselben Firma stehen oben.
export default function LinkContactForm({ application, linkedIds, onLinked, onCancel }) {
  const contactsResource = useResource('contacts')
  const contacts = contactsResource.loading ? null : (contactsResource.data || [])
  const { changed } = useDataActions()
  const [selected, setSelected] = useState('')
  const [actionError, setError] = useState(null)
  const error = contactsResource.error || actionError
  const [submitting, setSubmitting] = useState(false)
  const selectId = React.useId()

  const candidates = (contacts || []).filter(c => !linkedIds.includes(c.id))
  const sameCompany = candidates.filter(c => c.company_id && c.company_id === application.company_id)
  const others = candidates.filter(c => !(c.company_id && c.company_id === application.company_id))
  const optionLabel = (c) => `${c.name}${c.company_name ? ` (${c.company_name})` : ''}`

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    const contact = candidates.find(c => String(c.id) === selected)
    if (!contact) {
      setError('Bitte einen Kontakt auswählen')
      return
    }
    try {
      setSubmitting(true)
      await window.api.linkContact(contact.id, application.id)
      changed('contact')
      onLinked && onLinked(contact.name)
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Vorhandenen Kontakt verknüpfen</h2>
        <p className="panel-subtitle">Zum Beispiel eine Recruiterin, die mehrere Stellen betreut.</p>
      </div>
      {contacts === null && !error && <p>Lädt…</p>}
      {contacts !== null && candidates.length === 0 && <p className="panel-subtitle">Es gibt keine weiteren Kontakte.</p>}
      {candidates.length > 0 && (
        <div className="form-grid">
          <div className="form-row full">
            <label htmlFor={selectId}>Kontakt:</label>
            <select id={selectId} value={selected} onChange={e => setSelected(e.target.value)} autoFocus>
              <option value="">Bitte auswählen</option>
              {sameCompany.length > 0 && (
                <optgroup label={`Bei ${application.company}`}>
                  {sameCompany.map(c => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label="Weitere Kontakte">
                  {others.map(c => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}
                </optgroup>
              )}
            </select>
          </div>
        </div>
      )}
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        <button className="btn btn-primary" type="submit" disabled={submitting || candidates.length === 0}>
          {submitting ? 'Verknüpft…' : 'Verknüpfen'}
        </button>
      </div>
    </form>
  )
}
