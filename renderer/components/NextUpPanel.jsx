import React from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { formatDay } from '../../src/dateFormat.mjs'
import { useResource } from '../DataStore.jsx'
import { useOpenDetail, useToast } from '../appContext.js'

const NEXT_UP_GROUPS = [
  { key: 'overdue', title: 'Überfällig' },
  { key: 'today', title: 'Heute' },
  { key: 'week', title: 'Nächste 7 Tage' },
  { key: 'hint', title: 'Nachfassen?' },
]

// "Als Nächstes" (Review Punkt 9): Fristen, Termine und Nachfass-Hinweise.
// Zusammenstellung und Texte kommen aus src/reminders.js im Main-Prozess.
export default function NextUpPanel() {
  const openDetail = useOpenDetail()
  const showToast = useToast()
  const data = useResource('reminders').data

  async function exportIcs(item) {
    try {
      const res = await window.api.exportActivityIcs(item.activity_id)
      if (res?.ok) showToast(`Kalenderdatei gespeichert: ${res.path}`)
    } catch (err) {
      showToast(userMessage(err), 'error')
    }
  }

  if (!data) return null

  return (
    <section className="panel next-up-panel" style={{ marginTop: 16 }}>
      <h2 className="panel-title">Als Nächstes</h2>
      {data.total === 0 ? (
        <p className="panel-subtitle">Keine offenen Fristen oder Termine in den nächsten 7 Tagen.</p>
      ) : (
        NEXT_UP_GROUPS.filter(g => data.groups[g.key]?.length).map(g => (
          <div key={g.key} className={`next-up-group next-up-${g.key}`}>
            <h3 className="next-up-title">{g.title} <span className="badge">{data.groups[g.key].length}</span></h3>
            <ul className="next-up-list">
              {data.groups[g.key].map(item => (
                <li key={item.key} className="next-up-item">
                  <span className={`next-up-kind kind-${item.kind}`}>{item.kind === 'appointment' ? item.title : item.label}</span>
                  <button
                    type="button"
                    className="link next-up-company"
                    onClick={() => openDetail(item.application_id)}
                  >{item.company}{item.role ? ` (${item.role})` : ''}</button>
                  <span className="next-up-when">{item.day ? `${formatDay(item.day)}, ` : ''}{item.when}</span>
                  {item.kind === 'appointment' && (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => exportIcs(item)}>.ics</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}
