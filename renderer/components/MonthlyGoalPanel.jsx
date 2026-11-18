import React, { useState } from 'react'
import { userMessage } from '../../src/userMessage.mjs'
import { useDataActions, useResource } from '../DataStore.jsx'

// Monatsziel (Review Punkt 7): Fortschrittsbalken für die Mindestzahl an
// Bewerbungen im laufenden Monat. Zählung und Text kommen aus
// src/monthlyGoal.js im Main-Prozess.
export default function MonthlyGoalPanel() {
  const progress = useResource('goal').data
  const { changed } = useDataActions()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState(null)

  function startEdit() {
    setDraft(progress?.goal ? String(progress.goal) : '')
    setError(null)
    setEditing(true)
  }

  async function save(e) {
    e.preventDefault()
    setError(null)
    try {
      await window.api.updateSettings({ monthly_goal: draft.trim() })
      setEditing(false)
      changed('settings')
    } catch (err) {
      setError(userMessage(err))
    }
  }

  if (!progress) return null
  const hasGoal = progress.goal !== null

  return (
    <section className="panel goal-panel" style={{ marginTop: 16 }}>
      <div className="goal-header">
        <div>
          <h2 className="panel-title">Monatsziel</h2>
          <p className="panel-subtitle">{progress.text}</p>
        </div>
        {!editing && (
          <button type="button" className="btn btn-ghost" onClick={startEdit}>{hasGoal ? 'Ziel ändern' : 'Ziel festlegen'}</button>
        )}
      </div>
      {hasGoal && (
        <div
          className={`goal-bar${progress.reached ? ' reached' : ''}`}
          role="progressbar"
          aria-label={`Monatsziel ${progress.monthLabel}`}
          aria-valuemin={0}
          aria-valuemax={progress.goal}
          aria-valuenow={Math.min(progress.count, progress.goal)}
          aria-valuetext={progress.text}
        >
          <div className="goal-bar-fill" style={{ width: `${progress.percent}%` }} />
        </div>
      )}
      {editing && (
        <form className="goal-form" onSubmit={save}>
          <label htmlFor="monthly-goal-input">Bewerbungen pro Monat:</label>
          <input
            id="monthly-goal-input"
            type="number"
            min="0"
            max="999"
            step="1"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="z. B. 5"
            autoFocus
          />
          <button type="submit" className="btn btn-primary">Speichern</button>
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Abbrechen</button>
          <span className="goal-hint">Leer oder 0 entfernt das Ziel.</span>
        </form>
      )}
      {error && <p className="form-error">{error}</p>}
    </section>
  )
}
