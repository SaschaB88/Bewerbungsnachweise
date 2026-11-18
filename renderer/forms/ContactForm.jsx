import React, { useEffect, useState } from 'react'
import { safeHttpUrl } from '../../src/httpUrl.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { useCompanies } from '../hooks/options.js'
import { applicationLabel } from '../lib/format.js'

function contactFormValues(item, fixedApplication) {
  return {
    companyId: item?.company_id ? String(item.company_id)
      : (fixedApplication?.company_id ? String(fixedApplication.company_id) : ''),
    applicationIds: item ? (item.application_ids || []) : (fixedApplication ? [fixedApplication.id] : []),
    name: item?.name || '',
    title: item?.title || '',
    email: item?.email || '',
    phone: item?.phone || '',
    linkedin: item?.linkedin || '',
  }
}

// Formular zum Anlegen (ohne item) und Bearbeiten eines Kontakts. Mit
// fixedApplication (Detailpanel) ist die Bewerbung fest vorgegeben.
export default function ContactForm({ item = null, applications = [], fixedApplication = null, onSaved, onCancel }) {
  const companies = useCompanies()
  const { changed } = useDataActions()
  const [form, setForm] = useState(() => contactFormValues(item, fixedApplication))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const idBase = React.useId()
  const fid = (name) => `${idBase}-${name}`

  useEffect(() => { setForm(contactFormValues(item, fixedApplication)) }, [item, fixedApplication])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  function toggleApplication(id) {
    setForm(prev => ({
      ...prev,
      applicationIds: prev.applicationIds.includes(id)
        ? prev.applicationIds.filter(x => x !== id)
        : [...prev.applicationIds, id],
    }))
  }

  // Bewerbungen der gewählten Firma zuerst, dann alphabetisch.
  const selectedCompany = Number(form.companyId) || 0
  const sortedApplications = applications.slice().sort((a, b) => {
    const am = a.company_id === selectedCompany ? 0 : 1
    const bm = b.company_id === selectedCompany ? 0 : 1
    if (am !== bm) return am - bm
    return applicationLabel(a).localeCompare(applicationLabel(b), 'de-DE', { sensitivity: 'base' })
  })

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    const trimmedName = form.name.trim()
    if (!trimmedName) {
      setError('Name ist erforderlich')
      return
    }
    const trimmedLinked = form.linkedin.trim()
    if (trimmedLinked && !safeHttpUrl(trimmedLinked)) {
      setError('LinkedIn muss eine gültige http(s)-URL sein')
      return
    }
    const payload = {
      company_id: form.companyId ? Number(form.companyId) : null,
      application_ids: form.applicationIds,
      name: trimmedName,
      title: form.title.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      linkedin: trimmedLinked,
    }
    try {
      setSubmitting(true)
      if (item) await window.api.updateContact({ id: item.id, ...payload })
      else await window.api.createContact(payload)
      if (!item) setForm(contactFormValues(null, fixedApplication))
      changed('contact')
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
        <h2 className="panel-title">{item ? 'Kontakt bearbeiten' : 'Neuer Kontakt'}</h2>
        <p className="panel-subtitle">
          {fixedApplication
            ? `Wird mit „${applicationLabel(fixedApplication)}“ verknüpft.`
            : 'Ordne die Person einer Firma zu und verknüpfe sie mit beliebig vielen Bewerbungen.'}
        </p>
      </div>
      <div className="form-grid">
        <div className="form-row">
          <label htmlFor={fid('name')}>Name*:</label>
          <input id={fid('name')} autoFocus name="name" value={form.name} onChange={onChange} placeholder="z. B. Alex Doe" required />
        </div>
        <div className="form-row">
          <label htmlFor={fid('companyId')}>Firma:</label>
          <select id={fid('companyId')} name="companyId" value={form.companyId} onChange={onChange}>
            <option value="">Ohne Firma</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('title')}>Position:</label>
          <input id={fid('title')} name="title" value={form.title} onChange={onChange} placeholder="z. B. Recruiter" />
        </div>
        <div className="form-row">
          <label htmlFor={fid('email')}>E-Mail:</label>
          <input id={fid('email')} type="email" name="email" value={form.email} onChange={onChange} placeholder="alex@example.com" />
        </div>
        <div className="form-row">
          <label htmlFor={fid('phone')}>Telefon:</label>
          <input id={fid('phone')} type="tel" name="phone" value={form.phone} onChange={onChange} placeholder="+49 ..." />
        </div>
        <div className="form-row">
          <label htmlFor={fid('linkedin')}>LinkedIn:</label>
          <input id={fid('linkedin')} name="linkedin" value={form.linkedin} onChange={onChange} placeholder="https://www.linkedin.com/in/..." />
        </div>
        {!fixedApplication && (
          <fieldset className="form-row full checkbox-list">
            <legend>Bewerbungen</legend>
            {sortedApplications.length === 0 ? (
              <p className="panel-subtitle">Noch keine Bewerbungen vorhanden.</p>
            ) : sortedApplications.map(app => (
              <label key={app.id} htmlFor={fid(`app-${app.id}`)}>
                <input
                  id={fid(`app-${app.id}`)}
                  type="checkbox"
                  checked={form.applicationIds.includes(app.id)}
                  onChange={() => toggleApplication(app.id)}
                />
                {applicationLabel(app)}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert…' : 'Kontakt speichern'}
        </button>
      </div>
    </form>
  )
}
