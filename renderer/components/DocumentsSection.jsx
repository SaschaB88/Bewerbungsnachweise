import React, { useEffect, useState } from 'react'
import { formatTimelineDate } from '../../src/applicationTimeline.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions } from '../DataStore.jsx'
import { useDocumentKinds } from '../hooks/options.js'
import { formatFileSize } from '../lib/format.js'

// Dokumente pro Bewerbung (Review Punkt 14). Der Renderer kennt nur IDs; die
// Dateien wählt, kopiert und öffnet der Main-Prozess.

export default function DocumentsSection({ application, documents, onChanged, onError }) {
  const kinds = useDocumentKinds()
  const [kind, setKind] = useState('cover_letter')
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState([])
  const [confirmId, setConfirmId] = useState(null)
  const [adText, setAdText] = useState(application.job_ad_text || '')
  const [adOpen, setAdOpen] = useState(!!application.job_ad_text)
  const kindLabel = (value) => (kinds.find(o => o.value === value) || {}).label || value

  useEffect(() => {
    setAdText(application.job_ad_text || '')
  }, [application.id, application.job_ad_text])

  const fail = (err) => onError(userMessage(err))
  const { changed } = useDataActions()
  // Dokumente und Anzeigentext betreffen nur die Detailseite.
  const done = (message) => {
    changed('document')
    onChanged(message)
  }

  async function run(action) {
    try { await action() } catch (err) { fail(err) }
  }

  async function attach() {
    setBusy(true)
    setProblems([])
    try {
      const res = await window.api.attachDocuments(application.id, kind)
      if (res?.reason === 'canceled') return
      setProblems(Array.isArray(res?.errors) ? res.errors : [])
      const count = Array.isArray(res?.added) ? res.added.length : 0
      if (count > 0) done(count === 1 ? 'Dokument angehängt' : `${count} Dokumente angehängt`)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function changeKind(doc, value) {
    await run(async () => {
      await window.api.updateDocument({ id: doc.id, kind: value })
      done('Art geändert')
    })
  }

  async function remove(doc) {
    setConfirmId(null)
    await run(async () => {
      await window.api.deleteDocument(doc.id)
      done(`„${doc.original_name}“ entfernt`)
    })
  }

  async function saveAdText(e) {
    e.preventDefault()
    await run(async () => {
      await window.api.updateApplication({ id: application.id, job_ad_text: adText })
      done('Anzeigentext gespeichert')
    })
  }

  const adChanged = adText.trim() !== (application.job_ad_text || '').trim()

  return (
    <section className="detail-section">
      <h3 className="detail-section-title">Dokumente</h3>
      <div className="document-attach">
        <label htmlFor="doc-kind">Art:</label>
        <select id="doc-kind" value={kind} onChange={e => setKind(e.target.value)}>
          {kinds.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" className="btn" onClick={attach} disabled={busy}>{busy ? 'Kopiere…' : 'Datei anhängen…'}</button>
      </div>
      <p className="panel-subtitle">PDF, Word, OpenDocument, Text, Bilder oder gespeicherte Webseiten, je Datei höchstens 25 MB. Die App legt eine Kopie in ihrem Datenordner ab.</p>
      {problems.length > 0 && (
        <ul className="form-error document-problems">
          {problems.map((p, i) => <li key={i}>{p.name}: {p.message}</li>)}
        </ul>
      )}
      {documents.length === 0 ? (
        <p className="panel-subtitle">Noch keine Dokumente.</p>
      ) : (
        <ul className="detail-documents">
          {documents.map(doc => (
            <li key={doc.id} className="detail-contact">
              <div className="detail-contact-head">
                <div className="detail-contact-name detail-document-name">
                  {doc.original_name}
                  {doc.missing && <span className="badge badge-warning">Datei fehlt</span>}
                </div>
                <select aria-label={`Art von ${doc.original_name}`} value={doc.kind} onChange={e => changeKind(doc, e.target.value)}>
                  {kinds.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="panel-subtitle">{kindLabel(doc.kind)} · {formatFileSize(doc.size)} · hinzugefügt {formatTimelineDate(doc.created_at)}</div>
              <div className="detail-document-actions">
                <button type="button" className="btn btn-small" disabled={doc.missing} onClick={() => run(() => window.api.openDocument(doc.id))}>Öffnen</button>
                <button type="button" className="btn btn-ghost btn-small" disabled={doc.missing} onClick={() => run(() => window.api.showDocumentInFolder(doc.id))}>Im Ordner zeigen</button>
                {confirmId === doc.id ? (
                  <>
                    <span className="panel-subtitle">Datei endgültig löschen?</span>
                    <button type="button" className="btn btn-danger btn-small" onClick={() => remove(doc)}>Ja, löschen</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmId(null)}>Abbrechen</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmId(doc.id)} aria-label={`${doc.original_name} entfernen`}>Entfernen</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <h4 className="detail-subtitle">
        <button type="button" className="link link-button" aria-expanded={adOpen} onClick={() => setAdOpen(o => !o)}>
          {adOpen ? '▾' : '▸'} Anzeigentext{application.job_ad_text ? '' : ' (leer)'}
        </button>
      </h4>
      {adOpen && (
        <form onSubmit={saveAdText} className="document-ad-text">
          <textarea
            aria-label="Anzeigentext"
            value={adText}
            onChange={e => setAdText(e.target.value)}
            rows={8}
            maxLength={50000}
            placeholder="Text der Stellenanzeige hier hineinkopieren, falls die Anzeige offline geht."
          />
          <div className="detail-document-actions">
            <button type="submit" className="btn btn-primary btn-small" disabled={!adChanged}>Anzeigentext speichern</button>
            {adChanged && <button type="button" className="btn btn-ghost btn-small" onClick={() => setAdText(application.job_ad_text || '')}>Verwerfen</button>}
          </div>
        </form>
      )}
    </section>
  )
}
