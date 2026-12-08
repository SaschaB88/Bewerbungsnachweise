import React, { useEffect, useState } from 'react'
import { buildTimeline, formatTimelineDate } from '../../src/applicationTimeline.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { formatDay } from '../../src/dateFormat.mjs'
import { trapTabKey } from '../../src/focusTrap.mjs'
import { useDataActions, useDetailVersion } from '../DataStore.jsx'
import { useOpenDetail, useToast } from '../appContext.js'
import { useApplicationFieldOptions, useStatusOptions } from '../hooks/options.js'
import { formatAddress, todayDayString } from '../lib/format.js'
import { restoreFocus } from './Modal.jsx'
import DateText from './DateText.jsx'
import StatusQuickSelect from './StatusQuickSelect.jsx'
import DocumentsSection from './DocumentsSection.jsx'
import { ContactMail, ContactPhone, ExternalLink } from './links.jsx'
import ActivityForm from '../forms/ActivityForm.jsx'
import ContactForm from '../forms/ContactForm.jsx'
import LinkContactForm from '../forms/LinkContactForm.jsx'

// Detailseite einer Bewerbung (Review Punkt 12)
//
// Seitenpanel im Renderer statt eines eigenen Fensters. Alle Werte werden als
// React-Text ausgegeben (automatisch maskiert, kein dangerouslySetInnerHTML).
// Links entstehen nur aus geprüften Werten (safeHttpUrl, safeMailto, safeTel);
// http(s)-Links öffnet der Main-Prozess über setWindowOpenHandler im
// Standardbrowser, nie in einem App-Fenster.

function DetailField({ label, children, full = false }) {
  const empty = children === null || children === undefined || children === '' || children === false
  return (
    <div className={`detail-field${full ? ' full' : ''}`}>
      <div className="detail-label">{label}</div>
      <div className="detail-value">{empty ? '–' : children}</div>
    </div>
  )
}

const TIMELINE_KIND_LABELS = {
  created: 'Erfasst',
  applied: 'Bewerbung',
  status: 'Status',
  activity: 'Aktivität',
  follow_up: 'Frist',
  deadline: 'Frist',
  closed: 'Abschluss',
}

// Tag (JJJJ-MM-TT, Ortszeit) eines ISO-Zeitpunkts.
function dayOf(iso) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Datum eines Statuswechsels korrigieren (F2).
function StatusDateEditor({ entry, onSave }) {
  const [editing, setEditing] = useState(false)
  const [day, setDay] = useState('')
  const [saving, setSaving] = useState(false)
  if (!editing) {
    return (
      <div className="timeline-edit">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => { setDay(dayOf(entry.at)); setEditing(true) }}>Datum ändern</button>
      </div>
    )
  }
  async function submit(e) {
    e.preventDefault()
    if (!day) return
    if (day === dayOf(entry.at)) { setEditing(false); return }
    setSaving(true)
    const ok = await onSave(entry.historyIndex, day)
    setSaving(false)
    if (ok) setEditing(false)
  }
  return (
    <form className="timeline-edit" onSubmit={submit}>
      <input type="date" value={day} max={todayDayString()} required aria-label="Datum des Statuswechsels" onChange={e => setDay(e.target.value)} />
      <button type="submit" className="btn btn-primary btn-small" disabled={saving}>Speichern</button>
      <button type="button" className="btn btn-ghost btn-small" disabled={saving} onClick={() => setEditing(false)}>Abbrechen</button>
    </form>
  )
}

function Timeline({ entries, onEditStatusDate }) {
  if (!entries.length) return <p className="panel-subtitle">Noch keine Einträge.</p>
  return (
    <ol className="timeline">
      {entries.map(e => (
        <li key={e.key} className={`timeline-item timeline-${e.kind}${e.upcoming ? ' is-upcoming' : ''}`}>
          <span className="timeline-dot" aria-hidden="true" />
          <div className="timeline-body">
            <div className="timeline-head">
              <span className="timeline-title">{e.title}</span>
              {e.upcoming && <span className="badge">{e.kind === 'activity' ? 'Termin' : 'Offen'}</span>}
            </div>
            <div className="timeline-meta">
              {TIMELINE_KIND_LABELS[e.kind]} · {formatTimelineDate(e.at)}{e.undated ? ' (erfasst, ohne Datum)' : ''}
            </div>
            {e.detail && <div className="timeline-detail prewrap">{e.detail}</div>}
            {e.kind === 'status' && Number.isInteger(e.historyIndex) && <StatusDateEditor entry={e} onSave={onEditStatusDate} />}
          </div>
        </li>
      ))}
    </ol>
  )
}

export default function ApplicationDetailPanel({ applicationId, onClose }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [form, setForm] = useState(null) // null | 'activity' | 'contact' | 'link'
  const showToast = useToast()
  const { changed } = useDataActions()
  const statusOptions = useStatusOptions()
  const fieldOptions = useApplicationFieldOptions()
  const closeRef = React.useRef(null)
  const drawerRef = React.useRef(null)
  const formRef = React.useRef(form)
  formRef.current = form
  // Steigt bei jeder Änderung, die diese Seite betrifft (Store, siehe AFFECTS).
  const detailVersion = useDetailVersion()

  useEffect(() => {
    let alive = true
    Promise.resolve(window.api.getApplicationFull(applicationId))
      .then(full => { if (alive) { setData(full || null); setError(null) } })
      .catch(err => { if (alive) setError(userMessage(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [applicationId, detailVersion])

  // Beim Öffnen wandert der Fokus ins Panel, beim Schließen zurück.
  // Esc schließt erst ein offenes Formular, dann das Panel.
  useEffect(() => {
    const prev = document.activeElement
    try { closeRef.current?.focus() } catch {}
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (formRef.current) setForm(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      restoreFocus(prev)
    }
  }, [onClose])

  const a = data?.application
  const statusLabel = (key) => (statusOptions.find(o => o.value === key) || {}).label || key
  const label = (list, value) => (list.find(o => o.value === value) || {}).label || value || ''
  const timeline = data ? buildTimeline(data, { statusLabel }) : []
  const contacts = Array.isArray(data?.contacts) ? data.contacts : []
  const company = data?.company || null
  const otherApplications = Array.isArray(data?.other_applications) ? data.other_applications : []
  const openDetail = useOpenDetail()
  const tags = (Array.isArray(data?.tags) ? data.tags : []).map(t => t?.name).filter(Boolean)

  // Die Formulare melden ihre Änderung selbst an den Store; der lädt dieses
  // Panel und die betroffenen Listen neu.
  const saved = (message) => {
    setForm(null)
    showToast(message)
  }

  // Eigene (abweichende) Anschrift der Bewerbung, sonst die der Firma.
  const ownAddress = formatAddress(a, 'employer_')
  const address = ownAddress.length ? ownAddress : formatAddress(company)

  // Korrigiert das Datum eines Statuswechsels; true bei Erfolg.
  async function editStatusDate(index, day) {
    try {
      await window.api.updateStatusHistoryEntry({ id: a.id, index, at: day })
      changed('application')
      showToast('Datum des Statuswechsels geändert')
      return true
    } catch (err) {
      setError(userMessage(err))
      return false
    }
  }

  async function unlinkContact(contact) {
    try {
      await window.api.unlinkContact(contact.id, a.id)
      changed('contact')
      saved(`Verknüpfung mit ${contact.name} gelöst`)
    } catch (err) {
      setError(userMessage(err))
    }
  }
  const vv = a?.placement_proposal
    ? ['Ja', a.vv_number ? `Nr. ${a.vv_number}` : '', a.vv_response_due ? `Rückmeldung bis ${formatDay(a.vv_response_due)}` : ''].filter(Boolean).join(', ')
    : 'Nein'

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        ref={drawerRef}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => trapTabKey(e, drawerRef.current)}
      >
        <div className="drawer-header">
          <div className="drawer-heading">
            <h2 id="detail-title">{a ? a.company : 'Bewerbung'}</h2>
            {a?.role && <p className="panel-subtitle">{a.role}</p>}
          </div>
          <button ref={closeRef} type="button" className="btn btn-ghost" onClick={onClose} aria-label="Detailansicht schließen">Schließen</button>
        </div>

        {loading && !data && <p>Lädt…</p>}
        {error && <p className="form-error">{error}</p>}
        {!loading && !error && !a && <p>Die Bewerbung wurde nicht gefunden.</p>}

        {a && (
          <div className="drawer-content">
            <div className="detail-status-row">
              <StatusQuickSelect app={a} options={statusOptions} />
              {a.archived && <span className="badge">Archiviert</span>}
              {a.url && <ExternalLink value={a.url} label="Stellenanzeige öffnen" />}
            </div>
            {tags.length > 0 && (
              <div className="tag-list">{tags.map(t => <span key={t} className="tag tag-static">{t}</span>)}</div>
            )}

            <div className="detail-actions">
              <button type="button" className={`btn ${form === 'activity' ? 'btn-primary' : ''}`} aria-expanded={form === 'activity'} onClick={() => setForm(f => (f === 'activity' ? null : 'activity'))}>
                Aktivität hinzufügen
              </button>
              <button type="button" className={`btn ${form === 'contact' ? 'btn-primary' : ''}`} aria-expanded={form === 'contact'} onClick={() => setForm(f => (f === 'contact' ? null : 'contact'))}>
                Kontakt hinzufügen
              </button>
              <button type="button" className={`btn ${form === 'link' ? 'btn-primary' : ''}`} aria-expanded={form === 'link'} onClick={() => setForm(f => (f === 'link' ? null : 'link'))}>
                Vorhandenen Kontakt verknüpfen
              </button>
            </div>
            {/* Die Formulare bekommen nur diese Bewerbung zur Auswahl, sie ist damit vorausgewählt. */}
            {form === 'activity' && (
              <div className="panel detail-form">
                <ActivityForm applications={[a]} onSaved={() => saved('Aktivität gespeichert')} />
              </div>
            )}
            {form === 'contact' && (
              <div className="panel detail-form">
                <ContactForm fixedApplication={a} onCancel={() => setForm(null)} onSaved={() => saved('Kontakt gespeichert')} />
              </div>
            )}
            {form === 'link' && (
              <div className="panel detail-form">
                <LinkContactForm application={a} linkedIds={contacts.map(c => c.id)} onCancel={() => setForm(null)} onLinked={(name) => saved(`${name} verknüpft`)} />
              </div>
            )}

            <section className="detail-section">
              <h3 className="detail-section-title">Zeitstrahl</h3>
              <Timeline entries={timeline} onEditStatusDate={editStatusDate} />
            </section>

            <section className="detail-section">
              <h3 className="detail-section-title">Kontakte</h3>
              {contacts.length === 0 ? (
                <p className="panel-subtitle">Noch keine Kontakte.</p>
              ) : (
                <ul className="detail-contacts">
                  {contacts.map(c => {
                    const otherCount = (c.application_ids || []).filter(id => id !== a.id).length
                    return (
                      <li key={c.id} className="detail-contact">
                        <div className="detail-contact-head">
                          <div className="detail-contact-name">
                            {c.name}{c.title ? <span className="panel-subtitle"> · {c.title}</span> : null}
                            {c.company_id && c.company_id !== a.company_id && c.company_name ? <span className="panel-subtitle"> · {c.company_name}</span> : null}
                          </div>
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => unlinkContact(c)} aria-label={`Verknüpfung mit ${c.name} lösen`}>Lösen</button>
                        </div>
                        <div className="detail-contact-links">
                          <ContactMail value={c.email} />
                          <ContactPhone value={c.phone} />
                          {c.linkedin && <ExternalLink value={c.linkedin} label="LinkedIn" />}
                        </div>
                        {otherCount > 0 && (
                          <div className="panel-subtitle">Auch verknüpft mit {otherCount === 1 ? 'einer weiteren Bewerbung' : `${otherCount} weiteren Bewerbungen`}.</div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <DocumentsSection application={a} documents={Array.isArray(data?.documents) ? data.documents : []} onChanged={saved} onError={setError} />

            <section className="detail-section">
              <h3 className="detail-section-title">Firma</h3>
              {company ? (
                <div className="detail-grid">
                  <DetailField label="Name">{company.name}</DetailField>
                  <DetailField label="Website">{company.website ? <ExternalLink value={company.website} label="Website öffnen" /> : null}</DetailField>
                  <DetailField label="Anschrift der Firma">
                    {formatAddress(company).length ? formatAddress(company).map((line, i) => <div key={i}>{line}</div>) : null}
                  </DetailField>
                  {company.notes && <DetailField label="Notizen zur Firma" full><div className="prewrap">{company.notes}</div></DetailField>}
                </div>
              ) : <p className="panel-subtitle">Keine Firma zugeordnet.</p>}
              <h4 className="detail-subtitle">Weitere Bewerbungen bei dieser Firma</h4>
              {otherApplications.length === 0 ? (
                <p className="panel-subtitle">Keine weiteren Bewerbungen.</p>
              ) : (
                <ul className="detail-related">
                  {otherApplications.map(o => (
                    <li key={o.id}>
                      <button type="button" className="link link-button" onClick={() => openDetail(o.id)}>
                        {o.role || 'Ohne Rolle'}
                      </button>
                      <span className="panel-subtitle">
                        {' · '}{statusLabel(o.status)}
                        {o.applied_at ? ` · beworben am ${formatDay(o.applied_at)}` : ''}
                        {o.result ? ` · ${label(fieldOptions.results, o.result)}` : ''}
                        {o.archived ? ' · archiviert' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="detail-section">
              <h3 className="detail-section-title">Nachweis und Details</h3>
              <div className="detail-grid">
                <DetailField label="Beworben am">{a.applied_at ? <DateText value={a.applied_at} /> : null}</DetailField>
                <DetailField label="Im Nachweis enthalten">
                  {a.proof_submissions?.length ? a.proof_submissions.map(p => (
                    <div key={p.id}>vom {formatDay(p.day)} ({p.format_label}, Zeitraum {p.period_label})</div>
                  )) : null}
                </DetailField>
                <DetailField label="Art der Bewerbung">{label(fieldOptions.channels, a.channel)}</DetailField>
                <DetailField label="Fundstelle">{a.source}</DetailField>
                <DetailField label="Kennziffer">{a.reference_number}</DetailField>
                <DetailField label="Vermittlungsvorschlag">{vv}</DetailField>
                <DetailField label={ownAddress.length ? 'Anschrift Arbeitgeber (abweichend)' : 'Anschrift Arbeitgeber'}>
                  {address.length ? address.map((line, i) => <div key={i}>{line}</div>) : null}
                </DetailField>
                <DetailField label="Standort">{[a.location, label(fieldOptions.workModes, a.work_mode)].filter(Boolean).join(', ')}</DetailField>
                <DetailField label="Anstellungsart">{label(fieldOptions.employmentTypes, a.employment_type)}</DetailField>
                <DetailField label="Gehaltsrahmen">{a.salary_range}</DetailField>
                <DetailField label="Ergebnis">{label(fieldOptions.results, a.result)}</DetailField>
                <DetailField label="Bewerbungsschluss">{formatDay(a.deadline)}</DetailField>
                <DetailField label="Nachfassen am">{formatDay(a.follow_up_at)}</DetailField>
                <DetailField label="Abgeschlossen am">{formatDay(a.closed_at)}</DetailField>
                <DetailField label="Zuletzt geändert">{a.updated_at ? <DateText value={a.updated_at} /> : null}</DetailField>
                <DetailField label="Notizen" full>{a.notes ? <div className="prewrap">{a.notes}</div> : null}</DetailField>
              </div>
            </section>
          </div>
        )}
      </aside>
    </div>
  )
}
