import React from 'react'
import { useResource } from '../DataStore.jsx'

// Hinweis im Dashboard (Review 2, F3): für welche abgeschlossenen Monate noch
// kein (aktueller) Nachweis erstellt wurde. Prüfung in src/proofHistory.js.
export default function ProofStatusPanel({ onOpenProof }) {
  const months = useResource('proofStatus').data
  if (!months || months.length === 0) return null
  return (
    <section className="panel proof-status-panel" style={{ marginTop: 16 }} aria-label="Nachweis">
      <div className="goal-header">
        <div>
          <h2 className="panel-title">Nachweis</h2>
          <ul className="proof-status-list">
            {months.map(m => <li key={m.from}>{m.text}</li>)}
          </ul>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onOpenProof && onOpenProof(months[0])}>Zum Nachweis</button>
      </div>
    </section>
  )
}
