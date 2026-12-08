import React, { useState } from 'react'
import { validateApplicationForm } from '../../src/applicationForm.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { useApplicationFieldOptions, useStatusOptions } from '../hooks/options.js'
import CompanyDatalist from '../components/CompanyDatalist.jsx'
import ApplicationExtraFields from './ApplicationExtraFields.jsx'
import TagField from './TagField.jsx'
import { todayDayString } from '../lib/format.js'
import { formatDay } from '../../src/dateFormat.mjs'
import { applicationFormValues, applicationPayload, applyApplicationFormChange } from './applicationFormState.js'

// Ein Formular zum Anlegen (ohne item) und Bearbeiten (mit item) einer
// Bewerbung. Nach dem Anlegen ist das Formular wieder leer.
export default function ApplicationForm({ item = null, onSaved, onCancel, tagOptions = [] }) {
  const isEdit = Boolean(item)
  const statusOptions = useStatusOptions()
  const fieldOptions = useApplicationFieldOptions()
  const [form, setForm] = useState(() => applicationFormValues(item))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  // Bewerbung steht schon in einem Nachweis und ihr Datum wurde geändert (F3):
  // erst beim zweiten Klick auf Speichern wird tatsächlich gespeichert.
  const [proofAck, setProofAck] = useState(false)
  const proofs = item?.proof_submissions || []
  const dateChangedInProof = isEdit && proofs.length > 0 && (form.applied_at || '') !== (item.applied_at || '')
  const { changed } = useDataActions()
  // IDs wie bisher: "new-app-…" beim Anlegen, "edit-app-<id>-…" beim Bearbeiten.
  const idPrefix = isEdit ? `edit-app-${item.id}` : 'new-app'
  const fid = (name) => `${idPrefix}-${name}`
  const datalistId = isEdit ? 'company-options-edit' : 'company-options-new'

  function onChange(e) {
    if (e.target.name === 'applied_at') setProofAck(false)
    setForm(prev => applyApplicationFormChange(prev, e))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    const invalid = validateApplicationForm(form, statusOptions)
    if (invalid) {
      setError(invalid)
      return
    }
    if (dateChangedInProof && !proofAck) {
      setProofAck(true)
      return
    }
    try {
      setSubmitting(true)
      const payload = applicationPayload(form, item)
      if (isEdit) {
        await window.api.updateApplication(payload)
      } else {
        await window.api.createApplication(payload)
        setForm(applicationFormValues(null))
      }
      changed('application')
      onSaved && onSaved()
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">{isEdit ? 'Bewerbung bearbeiten' : 'Neue Bewerbung'}</h2>
        <p className="panel-subtitle">
          {isEdit ? 'Felder aktualisieren und Änderungen speichern.' : 'Gib Details ein, um eine Bewerbung hinzuzufügen.'}
        </p>
      </div>
      <div className="form-grid">
        <div className="form-row">
          <label htmlFor={fid('company')}>Unternehmen*:</label>
          <input id={fid('company')} autoFocus placeholder="z. B. OpenAI" name="company" value={form.company} onChange={onChange} list={datalistId} autoComplete="off" required />
          <CompanyDatalist id={datalistId} />
        </div>
        <div className="form-row">
          <label htmlFor={fid('role')}>Rolle:</label>
          <input id={fid('role')} placeholder="z. B. Software Engineer (leer bei Initiativbewerbung)" name="role" value={form.role} onChange={onChange} />
        </div>
        <div className="form-row">
          <label htmlFor={fid('status')}>Status*:</label>
          <select id={fid('status')} name="status" value={form.status} onChange={onChange} required>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        {isEdit && form.status !== item.status && (
          <div className="form-row">
            <label htmlFor={fid('status_changed_at')}>Statuswechsel am:</label>
            <input id={fid('status_changed_at')} type="date" name="status_changed_at" value={form.status_changed_at} max={todayDayString()} onChange={onChange} />
          </div>
        )}
        <div className="form-row">
          <label htmlFor={fid('url')}>URL:</label>
          <input id={fid('url')} type="url" placeholder="https://..." name="url" value={form.url} onChange={onChange} pattern="https?://.*" title="Gültige URL beginnend mit http:// oder https://" />
        </div>
        <div className="form-row full">
          <label htmlFor={fid('notes')}>Notizen:</label>
          <textarea id={fid('notes')} placeholder="Optionale Notizen" name="notes" value={form.notes} onChange={onChange} rows={4} />
        </div>
        <TagField id={fid('tags')} value={form.tags} onChange={onChange} options={tagOptions} />
        <ApplicationExtraFields form={form} onChange={onChange} options={fieldOptions} idPrefix={idPrefix} showArchived={isEdit} />
      </div>
      {dateChangedInProof && (
        <p className="notice notice-warning" role="alert">
          Diese Bewerbung steht schon im Nachweis vom {formatDay(proofs[0].day)}
          {proofs.length > 1 ? ` (und ${proofs.length - 1} weiteren)` : ''}. Das neue Bewerbungsdatum
          erscheint dort nicht; der Nachweis beim Amt zeigt weiter {formatDay(item.applied_at)}.
          {proofAck ? ' Klicke noch einmal auf „Trotzdem speichern“, wenn die Änderung gewollt ist.' : ''}
        </p>
      )}
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert…' : (proofAck && dateChangedInProof ? 'Trotzdem speichern' : (isEdit ? 'Änderungen speichern' : 'Bewerbung speichern'))}
        </button>
      </div>
    </form>
  )
}
