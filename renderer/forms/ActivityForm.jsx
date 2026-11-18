import React, { useEffect, useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { useActivityTypeOptions } from '../hooks/options.js'

function toDateTimeLocalValue(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = parsed.getFullYear();
  const month = pad(parsed.getMonth() + 1);
  const day = pad(parsed.getDate());
  const hours = pad(parsed.getHours());
  const minutes = pad(parsed.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function activityFormState(item, applications) {
  return {
    applicationId: item?.application_id
      ? String(item.application_id)
      : (applications.length ? String(applications[0].id) : ''),
    type: item?.type || '',
    typeDetail: item?.type_detail || '',
    date: item ? toDateTimeLocalValue(item.date) : '',
    location: item?.location || '',
    participants: item?.participants || '',
    outcome: item?.outcome || '',
    notes: item?.notes || '',
  }
}

// Formular zum Erfassen (ohne item) und Bearbeiten (mit item) einer Aktivität.
export default function ActivityForm({ applications, item = null, onCancel, onSaved }) {
  const typeOptions = useActivityTypeOptions()
  const isEdit = Boolean(item)
  const [form, setForm] = useState(() => activityFormState(item, applications))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const { changed } = useDataActions()
  const idBase = React.useId()
  const fid = (name) => `${idBase}-activity-${name}`

  useEffect(() => {
    if (item) setForm(activityFormState(item, applications))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item])

  useEffect(() => {
    if (isEdit || !applications.length) return
    setForm(prev => (prev.applicationId ? prev : { ...prev, applicationId: String(applications[0].id) }))
  }, [applications, isEdit])

  function onChange(event) {
    const { name, value } = event.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(event) {
    event.preventDefault()
    setError(null)
    if (!applications.length) {
      setError('Bitte zuerst eine Bewerbung anlegen')
      return
    }
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswählen')
      return
    }
    if (!typeOptions.some(o => o.value === form.type)) {
      setError('Bitte eine Art auswählen')
      return
    }
    const dateValue = form.date.trim()
    let isoDate = null
    if (dateValue) {
      const parsed = new Date(dateValue)
      if (Number.isNaN(parsed.getTime())) {
        setError('Bitte gültiges Datum angeben')
        return
      }
      isoDate = parsed.toISOString()
    }
    const text = name => form[name].trim() || null
    const payload = {
      applicationId: Number(form.applicationId),
      type: form.type,
      typeDetail: form.type === 'other' ? text('typeDetail') : null,
      date: isoDate,
      location: text('location'),
      participants: text('participants'),
      outcome: text('outcome'),
      notes: text('notes'),
    }
    try {
      setSubmitting(true)
      if (isEdit) {
        await window.api.updateActivity({ id: item.id, ...payload })
      } else {
        await window.api.createActivity(payload)
        setForm(prev => ({ ...activityFormState(null, applications), applicationId: prev.applicationId }))
      }
      changed('activity')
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
        <h2 className="panel-title">{isEdit ? 'Aktivität bearbeiten' : 'Neue Aktivität'}</h2>
        <p className="panel-subtitle">
          {isEdit ? 'Passe die Details deiner Aktivität an.' : 'Dokumentiere einen Schritt in deinem Bewerbungsprozess.'}
        </p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label htmlFor={fid('application')}>Bewerbung*:</label>
          <select
            id={fid('application')}
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            disabled={!applications.length}
            required
          >
            <option value="">Bitte auswählen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('type')}>Art*:</label>
          <select
            id={fid('type')}
            autoFocus
            name="type"
            value={form.type}
            onChange={onChange}
            required
          >
            <option value="">Bitte auswählen</option>
            {typeOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('date')}>Datum:</label>
          <input
            id={fid('date')}
            type="datetime-local"
            name="date"
            value={form.date}
            onChange={onChange}
          />
        </div>
        {form.type === 'other' && (
          <div className="form-row full">
            <label htmlFor={fid('type-detail')}>Bezeichnung:</label>
            <input
              id={fid('type-detail')}
              name="typeDetail"
              value={form.typeDetail}
              onChange={onChange}
              maxLength={500}
              placeholder="z. B. Probearbeit"
            />
          </div>
        )}
        <div className="form-row">
          <label htmlFor={fid('location')}>Ort/Link:</label>
          <input
            id={fid('location')}
            name="location"
            value={form.location}
            onChange={onChange}
            maxLength={500}
            placeholder="Adresse oder Link zum Videocall"
          />
        </div>
        <div className="form-row">
          <label htmlFor={fid('participants')}>Teilnehmer:</label>
          <input
            id={fid('participants')}
            name="participants"
            value={form.participants}
            onChange={onChange}
            maxLength={500}
            placeholder="z. B. Frau Meier (HR), Teamleitung"
          />
        </div>
        <div className="form-row full">
          <label htmlFor={fid('outcome')}>Ergebnis:</label>
          <input
            id={fid('outcome')}
            name="outcome"
            value={form.outcome}
            onChange={onChange}
            maxLength={500}
            placeholder="z. B. Einladung zur zweiten Runde"
          />
        </div>
        <div className="form-row full">
          <label htmlFor={fid('notes')}>Notizen:</label>
          <textarea
            id={fid('notes')}
            name="notes"
            value={form.notes}
            onChange={onChange}
            rows={4}
            placeholder="Optionale Notizen"
          />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        )}
        <button className="btn btn-primary" type="submit" disabled={submitting || !applications.length}>
          {submitting ? 'Speichert…' : 'Aktivität speichern'}
        </button>
      </div>
    </form>
  )
}
