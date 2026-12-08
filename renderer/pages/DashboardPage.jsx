import React from 'react'
import { useResource } from '../DataStore.jsx'
import { useNewApplication } from '../appContext.js'
import EmptyState from '../components/EmptyState.jsx'
import MonthlyGoalPanel from '../components/MonthlyGoalPanel.jsx'
import NextUpPanel from '../components/NextUpPanel.jsx'
import ProofStatusPanel from '../components/ProofStatusPanel.jsx'

function Card({ label, value, hint }) {
  return (
    <div className="card">
      <div className="kpi-label">{label}</div>
      <div className="kpi">{String(value)}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  )
}

// Dashboard-Kennzahlen (Review Punkt 10). Berechnung und Texte kommen aus
// src/dashboardStats.js im Main-Prozess.
function useDashboardStats() {
  return useResource('stats').data
}

function KpiCards({ stats }) {
  if (!stats) return null
  const t = stats.texts
  return (
    <section className="kpi-grid">
      <Card label="Offene Bewerbungen" value={stats.open} hint={t.openHint} />
      <Card label="Diese Woche beworben" value={stats.thisWeek} hint={t.weekTrend} />
      <Card label="Antwortquote" value={t.responseRate} hint={t.rateBase} />
      <Card label="Einladungsquote" value={t.interviewRate} hint={t.rateBase} />
      <Card label="Ø Tage bis Antwort" value={t.avgDaysToResponse} hint={t.avgBase} />
    </section>
  )
}

// Horizontale Balken, Breite relativ zum größten Wert (bzw. zu `base`).
function BarList({ items, base, ariaLabel }) {
  const max = base || Math.max(1, ...items.map(i => i.count))
  return (
    <ul className="bar-list" aria-label={ariaLabel}>
      {items.map(item => (
        <li key={item.key} className="bar-row">
          <span className="bar-label">{item.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${Math.round((item.count / max) * 100)}%` }} />
          </span>
          <span className="bar-value">{item.count}{item.percent !== undefined && item.percent !== null ? ` (${item.percent} %)` : ''}</span>
        </li>
      ))}
    </ul>
  )
}

function OverviewPanel({ stats, onNew }) {
  if (!stats) return null
  if (stats.total === 0) {
    return (
      <section className="panel overview-panel" style={{ marginTop: 16 }}>
        <EmptyState title="Noch keine Bewerbungen" text="Trage deine erste Bewerbung ein. Danach siehst du hier Status, Quoten und den Verlauf.">
          <button type="button" className="btn btn-primary" onClick={onNew}>Erste Bewerbung eintragen</button>
        </EmptyState>
      </section>
    )
  }
  return (
    <section className="panel overview-panel" style={{ marginTop: 16 }}>
      <div className="overview-grid">
        <div>
          <h2 className="panel-title">Offen nach Status</h2>
          {stats.openByStatus.length ? (
            <BarList
              ariaLabel="Offene Bewerbungen nach Status"
              items={stats.openByStatus.map(s => ({ key: s.status, label: s.label, count: s.count }))}
            />
          ) : (
            <p className="panel-subtitle">Keine offenen Bewerbungen.</p>
          )}
        </div>
        <div>
          <h2 className="panel-title">Verlauf aller Bewerbungen</h2>
          {stats.sent ? (
            <BarList ariaLabel="Funnel" base={stats.sent} items={stats.funnel} />
          ) : (
            <p className="panel-subtitle">Noch nichts abgeschickt.</p>
          )}
        </div>
      </div>
    </section>
  )
}

export default function DashboardPage({ onOpenProof }) {
  const stats = useDashboardStats()
  const openNewApplication = useNewApplication()
  return (
    <>
      <header>
        <h1>Dein Dashboard</h1>
        <p>Deine Leistungskennzahlen:</p>
        <div className="actions">
          <button className="btn btn-primary" onClick={openNewApplication} title="Strg+N">Bewerbung eintragen</button>
        </div>
      </header>
      <KpiCards stats={stats} />
      <MonthlyGoalPanel />
      <NextUpPanel />
      <ProofStatusPanel onOpenProof={onOpenProof} />
      <OverviewPanel stats={stats} onNew={openNewApplication} />
    </>
  )
}
