import React, { useEffect, useState } from 'react'
import { safeHttpUrl } from '../../src/httpUrl.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'

const COMPANY_FORM_FIELDS = ['name', 'street', 'zip', 'city', 'website', 'notes']

function companyFormValues(item) {
  const out = {}
  for (const name of COMPANY_FORM_FIELDS) out[name] = item?.[name] || ''
  return out
}

export default function CompanyForm({ item = null, onSaved, onCancel }) {
  const [form, setForm] = useState(() => companyFormValues(item))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const idBase = React.useId()
  const fid = (name) => `${idBase}-${name}`
  const { changed } = useDataActions()

  useEffect(() => { setForm(companyFormValues(item)) }, [item])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!form.name.trim()) {
      setError('Name ist erforderlich')
      return
    }
    if (form.website.trim() && !safeHttpUrl(form.website.trim())) {
      setError('Website muss eine gültige http(s)-URL sein')
      return
    }
    const payload = {}
    for (const name of COMPANY_FORM_FIELDS) payload[name] = form[name].trim()
    try {
      setSubmitting(true)
      if (item) await window.api.updateCompany({ id: item.id, ...payload })
      else await window.api.createCompany(payload)
      changed('company')
      onSaved && onSaved()
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const text = (name, label, opts = {}) => (
    <div className={`form-row${opts.full ? ' full' : ''}`}>
      <label htmlFor={fid(name)}>{label}:</label>
      <input id={fid(name)} autoFocus={name === 'name'} name={name} value={form[name]} onChange={onChange} placeholder={opts.placeholder} required={opts.required} />
    </div>
  )

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">{item ? 'Firma bearbeiten' : 'Neue Firma'}</h2>
        <p className="panel-subtitle">
          {item ? 'Ein neuer Name gilt auch für alle Bewerbungen dieser Firma.' : 'Die Anschrift wird für den Nachweis verwendet, wenn eine Bewerbung keine eigene hat.'}
        </p>
      </div>
      <div className="form-grid">
        {text('name', 'Name*', { required: true, placeholder: 'z. B. Muster GmbH' })}
        {text('website', 'Website', { placeholder: 'https://…' })}
        {text('street', 'Straße und Hausnummer', { full: true })}
        {text('zip', 'PLZ')}
        {text('city', 'Ort')}
        <div className="form-row full">
          <label htmlFor={fid('notes')}>Notizen:</label>
          <textarea id={fid('notes')} name="notes" value={form.notes} onChange={onChange} rows={3} />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert…' : 'Firma speichern'}
        </button>
      </div>
    </form>
  )
}
