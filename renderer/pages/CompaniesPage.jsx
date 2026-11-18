import React, { useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { formatDay, formatRelative } from '../../src/dateFormat.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'
import { useToast } from '../appContext.js'
import { formatAddress } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { ExternalLink } from '../components/links.jsx'
import CompanyForm from '../forms/CompanyForm.jsx'

// --- Firmen (Review Punkt 13) ------------------------------------------------

export default function CompaniesPage() {
  const companiesResource = useResource('companies')
  const companies = companiesResource.data || []
  const { loading, error } = companiesResource
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)
  const [deleteError, setDeleteError] = useState(null)
  const flash = useToast()
  const { changed, removeItem } = useDataActions()

  return (
    <div>
      <header>
        <h1>Firmen</h1>
        <p>Arbeitgeber mit Anschrift. Bewerbungen und Kontakte verweisen auf ihre Firma; neue Firmen entstehen auch beim Anlegen einer Bewerbung.</p>
        <div className="actions">
          <button
            className="btn btn-primary"
            onClick={() => { setEditItem(null); setShowForm(true) }}
          >Firma hinzufügen</button>
        </div>
      </header>
      {showForm && (
        <Modal label="Neue Firma" onClose={() => setShowForm(false)}>
          <CompanyForm
            onCancel={() => setShowForm(false)}
            onSaved={() => { setShowForm(false); flash('Firma gespeichert') }}
          />
        </Modal>
      )}
      {loading && <p>Lädt…</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        companies.length === 0 ? (
          <EmptyState title="Noch keine Firmen" text="Firmen entstehen automatisch, wenn du eine Bewerbung einträgst. Du kannst sie auch direkt anlegen, z. B. mit Anschrift für den Nachweis.">
            <button type="button" className="btn btn-primary" onClick={() => { setEditItem(null); setShowForm(true) }}>Firma hinzufügen</button>
          </EmptyState>
        ) : (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Firma</th>
                  <th>Anschrift</th>
                  <th>Website</th>
                  <th>Bewerbungen</th>
                  <th>Kontakte</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {companies.map(c => {
                  const address = formatAddress(c)
                  return (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{address.length ? address.map((line, i) => <div key={i}>{line}</div>) : '–'}</td>
                      <td>{c.website ? <ExternalLink value={c.website} label="Website" /> : '–'}</td>
                      <td>
                        {c.application_count}
                        {c.last_applied_at ? <span className="panel-subtitle"> · zuletzt {formatDay(c.last_applied_at)} ({formatRelative(c.last_applied_at)})</span> : null}
                      </td>
                      <td>{c.contact_count}</td>
                      <td>
                        <div className="actions">
                          <button className="btn" onClick={() => { setShowForm(false); setEditItem(c) }}>Bearbeiten</button>
                          <button
                            className="btn btn-danger"
                            disabled={c.application_count > 0}
                            title={c.application_count > 0 ? 'Firmen mit Bewerbungen können nicht gelöscht werden' : undefined}
                            onClick={() => { setDeleteError(null); setConfirmItem(c) }}
                          >Löschen</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}
      {editItem && (
        <Modal label="Firma bearbeiten" onClose={() => setEditItem(null)}>
          <CompanyForm
            item={editItem}
            onCancel={() => setEditItem(null)}
            onSaved={() => { setEditItem(null); flash('Firma aktualisiert') }}
          />
        </Modal>
      )}
      {confirmItem && (
        <Modal label="Firma löschen?" role="alertdialog" onClose={() => setConfirmItem(null)}>
          <h2>Firma löschen?</h2>
          <p>
            Möchtest du die Firma „{confirmItem.name}“ wirklich löschen?
            {confirmItem.contact_count > 0
              ? ` ${confirmItem.contact_count === 1 ? 'Der Kontakt bleibt' : `Die ${confirmItem.contact_count} Kontakte bleiben`} ohne Firma erhalten.`
              : ''}
          </p>
          {deleteError && <p className="form-error">{deleteError}</p>}
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirmItem(null)}>Abbrechen</button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await window.api.deleteCompany(confirmItem.id)
                  setConfirmItem(null)
                  removeItem('companies', confirmItem.id)
                  changed('company')
                  flash('Firma gelöscht')
                } catch (e) {
                  setDeleteError(userMessage(e))
                }
              }}
            >Löschen</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
