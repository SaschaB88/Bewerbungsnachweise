import React, { useState } from 'react'
import { activityDetail } from '../../src/applicationTimeline.mjs'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'
import { useNewApplication, useOpenDetail, useToast } from '../appContext.js'
import { useActivityTypeOptions } from '../hooks/options.js'
import { activityLabel } from '../lib/format.js'
import Modal from '../components/Modal.jsx'
import EmptyState from '../components/EmptyState.jsx'
import DateText from '../components/DateText.jsx'
import ActivityForm from '../forms/ActivityForm.jsx'

// Aktivitäten mit Datum ab heute gelten als Termine (Review Punkt 9).
function isUpcoming(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d >= today;
}

export default function ActivitiesPage() {
  const openDetail = useOpenDetail();
  const activitiesResource = useResource('activities');
  const appsResource = useResource('applications');
  const activities = activitiesResource.data || [];
  const applications = appsResource.data || [];
  const loading = activitiesResource.loading || appsResource.loading;
  const [actionError, setError] = useState(null);
  const error = activitiesResource.error || appsResource.error || actionError;
  const { changed, removeItem } = useDataActions();
  const [showForm, setShowForm] = useState(false);
  const showToast = useToast();
  const openNewApplication = useNewApplication();
  const [editItem, setEditItem] = useState(null);
  const [confirmItem, setConfirmItem] = useState(null);
  const [typeFilter, setTypeFilter] = useState('');
  const typeOptions = useActivityTypeOptions();

  const hasApplications = applications.length > 0;
  // Auswertung nach Art (Review Punkt 15): Anzahl je Typ und Filter.
  const typeCounts = activities.reduce((acc, act) => {
    acc[act.type] = (acc[act.type] || 0) + 1;
    return acc;
  }, {});
  const visibleActivities = typeFilter ? activities.filter(act => act.type === typeFilter) : activities;

  return (
    <div>
      <header>
        <h1>Aktivitäten</h1>
        <p>Gespräche, Nachfassen und weitere Schritte zu deinen Bewerbungen.</p>
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={!hasApplications}
            onClick={() => { setEditItem(null); setShowForm(true); }}
          >Aktivität erfassen</button>
        </div>
      </header>
      {showForm && (
        <Modal label="Neue Aktivität" onClose={() => setShowForm(false)}>
          <ActivityForm
            applications={applications}
            onCancel={() => setShowForm(false)}
            onSaved={() => {
              setShowForm(false);
              showToast('Aktivität gespeichert');
            }}
          />
        </Modal>
      )}
      {loading && <p>Lädt…</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        activities.length === 0 ? (
          hasApplications ? (
            <EmptyState title="Noch keine Aktivitäten" text="Halte Telefonate, Vorstellungsgespräche und Nachfassen fest. Termine in der Zukunft erscheinen auf dem Dashboard unter „Als Nächstes“.">
              <button type="button" className="btn btn-primary" onClick={() => { setEditItem(null); setShowForm(true); }}>Erste Aktivität erfassen</button>
            </EmptyState>
          ) : (
            <EmptyState title="Noch keine Bewerbungen" text="Aktivitäten gehören immer zu einer Bewerbung. Lege zuerst eine Bewerbung an.">
              <button type="button" className="btn btn-primary" onClick={openNewApplication}>Erste Bewerbung eintragen</button>
            </EmptyState>
          )
        ) : (
          <div className="panel">
            <div className="actions" style={{ marginBottom: 12 }}>
              <label htmlFor="activity-type-filter">Art:</label>
              <select
                id="activity-type-filter"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
              >
                <option value="">Alle ({activities.length})</option>
                {typeOptions.map(o => (
                  <option key={o.value} value={o.value}>{o.label} ({typeCounts[o.value] || 0})</option>
                ))}
              </select>
            </div>
            {visibleActivities.length === 0 && <p>Keine Aktivitäten dieser Art.</p>}
            <table className="table">
              <thead>
                <tr>
                  <th>Art</th>
                  <th>Bewerbung</th>
                  <th>Datum</th>
                  <th>Details</th>
                  <th>Erstellt</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {visibleActivities.map(act => {
                  const companyLabel = act.application_company
                    ? (act.application_role ? `${act.application_company} (${act.application_role})` : act.application_company)
                    : '-';
                  const rowProps = {
                    className: 'row-clickable',
                    onClick: (event) => {
                      const tag = event.target.tagName.toLowerCase();
                      if (tag === 'button' || event.target.closest('button') || event.target.closest('a')) return;
                      openDetail(act.application_id);
                    },
                  };
                  return (
                    <tr key={act.id} {...rowProps}>
                      <td>{activityLabel(act, typeOptions)}</td>
                      <td>
                        {act.application_company ? (
                          <button type="button" className="link link-button row-link" onClick={() => openDetail(act.application_id)} aria-label={`Details zu ${companyLabel} öffnen`}>{companyLabel}</button>
                        ) : companyLabel}
                      </td>
                      <td><DateText value={act.date} />{isUpcoming(act.date) && <> <span className="badge">Termin</span></>}</td>
                      <td className="prewrap">{activityDetail(act)}</td>
                      <td><DateText value={act.created_at} primary="relative" /></td>
                      <td>
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={() => { setShowForm(false); setEditItem(act); }}
                          >Bearbeiten</button>
                          {isUpcoming(act.date) && (
                            <button
                              className="btn"
                              title="Termin als Kalenderdatei (.ics) speichern"
                              onClick={async () => {
                                try {
                                  const res = await window.api.exportActivityIcs(act.id);
                                  if (res?.ok) showToast('Kalenderdatei gespeichert');
                                } catch (e) {
                                  setError(userMessage(e));
                                }
                              }}
                            >Kalender</button>
                          )}
                          <button
                            className="btn btn-danger"
                            onClick={() => setConfirmItem(act)}
                          >Löschen</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
      {editItem && (
        <Modal label="Aktivität bearbeiten" onClose={() => setEditItem(null)}>
          <ActivityForm
            applications={applications}
            item={editItem}
            onCancel={() => setEditItem(null)}
            onSaved={() => {
              setEditItem(null);
              showToast('Aktivität aktualisiert');
            }}
          />
        </Modal>
      )}
      {confirmItem && (
        <Modal label="Aktivität löschen?" role="alertdialog" onClose={() => setConfirmItem(null)}>
          <h2>Aktivität löschen?</h2>
          <p>Möchtest du die Aktivität „{activityLabel(confirmItem, typeOptions)}“ wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirmItem(null)}>Abbrechen</button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await window.api.deleteActivity(confirmItem.id);
                  setConfirmItem(null);
                  removeItem('activities', confirmItem.id);
                  changed('activity');
                  showToast('Aktivität gelöscht');
                } catch (err) {
                  setError(userMessage(err));
                }
              }}
            >Löschen</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
