import React, { useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'
import { useOpenDetail, useToast } from '../appContext.js'
import { applicationLabel } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { ContactMail, ContactPhone, ExternalLink } from '../components/links.jsx'
import ContactForm from '../forms/ContactForm.jsx'

export default function ContactsPage() {
  const contactsResource = useResource('contacts')
  const appsResource = useResource('applications')
  const contacts = contactsResource.data || []
  const applications = appsResource.data || []
  const loading = contactsResource.loading || appsResource.loading
  const [actionError, setError] = useState(null)
  const error = contactsResource.error || appsResource.error || actionError
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)
  const openDetail = useOpenDetail()
  const flash = useToast()
  const { changed, removeItem } = useDataActions()

  return (
    <div>
      <header>
        <h1>Kontakte</h1>
        <p>Ansprechpersonen gehören zu einer Firma und können mit mehreren Bewerbungen verknüpft sein.</p>
        <div className="actions">
          <button
            className="btn btn-primary"
            onClick={() => { setEditItem(null); setShowForm(true) }}
          >Kontakt hinzufügen</button>
        </div>
      </header>
      {showForm && (
        <Modal label="Neuer Kontakt" onClose={() => setShowForm(false)}>
          <ContactForm
            applications={applications}
            onCancel={() => setShowForm(false)}
            onSaved={() => {
              setShowForm(false)
              flash('Kontakt gespeichert')
            }}
          />
        </Modal>
      )}
      {loading && <p>Lädt…</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        contacts.length === 0 ? (
          <EmptyState title="Noch keine Kontakte" text="Speichere Ansprechpersonen wie Recruiter oder Teamleitungen und verknüpfe sie mit deinen Bewerbungen.">
            <button type="button" className="btn btn-primary" onClick={() => { setEditItem(null); setShowForm(true) }}>Ersten Kontakt hinzufügen</button>
          </EmptyState>
        ) : (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Firma</th>
                  <th>Bewerbungen</th>
                  <th>Position</th>
                  <th>E-Mail</th>
                  <th>Telefon</th>
                  <th>LinkedIn</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.company_name || '–'}</td>
                    <td>
                      {(c.applications || []).length === 0 ? '–' : (
                        <div className="link-list">
                          {c.applications.map(app => (
                            <button key={app.id} type="button" className="link link-button" onClick={() => openDetail(app.id)}>
                              {applicationLabel(app)}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>{c.title || ''}</td>
                    <td><ContactMail value={c.email} /></td>
                    <td><ContactPhone value={c.phone} /></td>
                    <td>{c.linkedin ? <ExternalLink value={c.linkedin} label="Profil" /> : ''}</td>
                    <td>
                      <div className="actions">
                        <button
                          className="btn"
                          onClick={() => { setShowForm(false); setEditItem(c) }}
                        >Bearbeiten</button>
                        <button className="btn btn-danger" onClick={() => setConfirmItem(c)}>Löschen</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {editItem && (
        <Modal label="Kontakt bearbeiten" onClose={() => setEditItem(null)}>
          <ContactForm
            applications={applications}
            item={editItem}
            onCancel={() => setEditItem(null)}
            onSaved={() => {
              setEditItem(null)
              flash('Kontakt aktualisiert')
            }}
          />
        </Modal>
      )}
      {confirmItem && (
        <Modal label="Kontakt löschen?" role="alertdialog" onClose={() => setConfirmItem(null)}>
          <h2>Kontakt löschen?</h2>
          <p>
            Möchtest du den Kontakt „{confirmItem.name}“ wirklich löschen? Er verschwindet auch aus
            {(confirmItem.applications || []).length === 1 ? ' der verknüpften Bewerbung' : ` ${(confirmItem.applications || []).length} verknüpften Bewerbungen`}.
            Diese Aktion kann nicht rückgängig gemacht werden.
          </p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirmItem(null)}>Abbrechen</button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await window.api.deleteContact(confirmItem.id)
                  setConfirmItem(null)
                  removeItem('contacts', confirmItem.id)
                  changed('contact')
                  flash('Kontakt gelöscht')
                } catch (e) {
                  setError(userMessage(e))
                }
              }}
            >Löschen</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
