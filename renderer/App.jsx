import React, { useEffect, useState } from 'react'
import ProofPage from './ProofPage.jsx'
import {
  DEFAULT_FILTERS, DEFAULT_SORT, filterApplications, sortApplications, nextSort,
  hasActiveFilters, distinctSources, parseTagInput, formatTagInput,
} from '../src/applicationFilter.mjs'
import { buildTimeline, formatTimelineDate, safeHttpUrl, safeMailto, safeTel } from '../src/applicationTimeline.mjs'

export default function App() {
  const [showForm, setShowForm] = useState(false)
  const [notice, setNotice] = useState(null)
  const [page, setPage] = useState('dashboard') // 'dashboard' | 'applications' | 'contacts' | 'actions' | 'proof'
  // Bewerbung, deren Detailseite gerade offen ist (Review Punkt 12).
  const [detailId, setDetailId] = useState(null)
  const closeDetail = React.useCallback(() => setDetailId(null), [])
  const detailContext = React.useMemo(() => ({
    openDetail: (id) => {
      const n = Number(id)
      if (Number.isInteger(n) && n > 0) setDetailId(n)
    },
  }), [])

  return (
    <DetailContext.Provider value={detailContext}>
    <div className="container">
      <div className="layout">
        <aside className="sidebar">
          <div className="nav-title">Navigation</div>
          <nav className="nav">
            <button className={`nav-item ${page==='dashboard'?'active':''}`} onClick={async ()=>{ try { await window.api.focusWindow?.() } catch {} ; setPage('dashboard'); setTimeout(()=>window.dispatchEvent(new Event('hardFocusReset')),10)}}>Dashboard</button>
            <button className={`nav-item ${page==='applications'?'active':''}`} onClick={async ()=>{ try { await window.api.focusWindow?.() } catch {} ; setPage('applications'); setTimeout(()=>window.dispatchEvent(new Event('hardFocusReset')),10)}}>Deine Bewerbungen</button>
            <button className={`nav-item ${page==='contacts'?'active':''}`} onClick={()=>setPage('contacts')}>Kontakte</button>
            <button className={`nav-item ${page==='actions'?'active':''}`} onClick={()=>setPage('actions')}>Aktionen</button>
            <button className={`nav-item ${page==='proof'?'active':''}`} onClick={()=>setPage('proof')}>Nachweis</button>
          </nav>
        </aside>
        <main className="content">
          {page === 'dashboard' && (
            <DashboardView
              showForm={showForm}
              setShowForm={setShowForm}
              notice={notice}
              onCreated={async () => {
                setShowForm(false)
                setNotice('Bewerbung erfolgreich erstellt')
                setTimeout(() => setNotice(null), 2500)
                // Dashboard-Kennzahlen und andere Ansichten neu laden
                window.dispatchEvent(new Event('statsChanged'))
              }}
            />
          )}
          {page === 'applications' && (
            <ApplicationsPage onBack={() => setPage('dashboard')} />
          )}
          {page === 'contacts' && (
            <ContactsPage />
          )}
          {page === 'actions' && (
            <ActionsPage />
          )}
          {page === 'proof' && (
            <ProofPage />
          )}
        </main>
      </div>
      {detailId !== null && (
        <ApplicationDetailPanel key={detailId} applicationId={detailId} onClose={closeDetail} />
      )}
    </div>
    </DetailContext.Provider>
  )
}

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
  const [stats, setStats] = useState(null)
  useEffect(() => {
    const load = async () => {
      try {
        const s = await window.api?.getDashboardStats?.()
        if (s) setStats(s)
      } catch {}
    }
    load()
    window.addEventListener('statsChanged', load)
    return () => window.removeEventListener('statsChanged', load)
  }, [])
  return stats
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

function OverviewPanel({ stats }) {
  if (!stats) return null
  if (stats.total === 0) {
    return (
      <section className="panel overview-panel" style={{ marginTop: 16 }}>
        <h2 className="panel-title">Übersicht</h2>
        <p className="panel-subtitle">Noch keine Bewerbungen erfasst. Trage die erste über „Bewerbung eintragen“ ein.</p>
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

// Monatsziel (Review Punkt 7): Fortschrittsbalken für die Mindestzahl an
// Bewerbungen im laufenden Monat. Zählung und Text kommen aus
// src/monthlyGoal.js im Main-Prozess.
function MonthlyGoalPanel() {
  const [progress, setProgress] = useState(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState(null)

  async function load() {
    try {
      const p = await window.api?.getMonthlyGoal?.()
      if (p) setProgress(p)
    } catch {}
  }

  useEffect(() => {
    load()
    const onStatsChanged = () => { load() }
    window.addEventListener('statsChanged', onStatsChanged)
    return () => window.removeEventListener('statsChanged', onStatsChanged)
  }, [])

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
      await load()
    } catch (err) {
      const msg = err?.message || String(err)
      setError(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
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

const NEXT_UP_GROUPS = [
  { key: 'overdue', title: 'Überfällig' },
  { key: 'today', title: 'Heute' },
  { key: 'week', title: 'Nächste 7 Tage' },
  { key: 'hint', title: 'Nachfassen?' },
]

// "Als Nächstes" (Review Punkt 9): Fristen, Termine und Nachfass-Hinweise.
// Zusammenstellung und Texte kommen aus src/reminders.js im Main-Prozess.
function NextUpPanel() {
  const openDetail = useOpenDetail()
  const [data, setData] = useState(null)
  const [message, setMessage] = useState(null)

  async function load() {
    try {
      const d = await window.api?.getReminders?.()
      if (d) setData(d)
    } catch {}
  }

  useEffect(() => {
    load()
    const onStatsChanged = () => { load() }
    window.addEventListener('statsChanged', onStatsChanged)
    return () => window.removeEventListener('statsChanged', onStatsChanged)
  }, [])

  async function exportIcs(item) {
    setMessage(null)
    try {
      const res = await window.api.exportActivityIcs(item.activity_id)
      if (res?.ok) setMessage(`Kalenderdatei gespeichert: ${res.path}`)
    } catch (err) {
      const msg = err?.message || String(err)
      setMessage(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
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
      {message && <p className="goal-hint">{message}</p>}
    </section>
  )
}

function DashboardView({ showForm, setShowForm, notice, onCreated }) {
  const stats = useDashboardStats()
  return (
    <>
      <header>
        <h1>Dein Dashboard</h1>
        <p>Deine Leistungskennzahlen:</p>
        <div className="actions">
          <button className="btn btn-primary" onClick={() => setShowForm(v => !v)}>{showForm ? 'Schließen' : 'Bewerbung eintragen'}</button>
        </div>
        {notice && <p className="notice">{notice}</p>}
      </header>
      <KpiCards stats={stats} />
      <MonthlyGoalPanel />
      <NextUpPanel />
      <OverviewPanel stats={stats} />
      {showForm && (
        <section style={{ marginTop: 20 }}>
          <div className="panel">
            <AddApplicationForm onCreated={onCreated} />
          </div>
        </section>
      )}
    </>
  )
}

function ApplicationsPage({ onBack }) {
  const openDetail = useOpenDetail()
  const [apps, setApps] = useState([])
  const statusOptions = useStatusOptions()
  const [tags, setTags] = useState([])
  // Suche, Filter und Sortierung (Review Punkt 11) bleiben für die Sitzung
  // erhalten, auch wenn man zwischendurch eine andere Seite öffnet.
  const [filters, setFilters] = useSessionState('applications.filters', DEFAULT_FILTERS)
  const [sort, setSort] = useSessionState('applications.sort', DEFAULT_SORT)
  const searchRef = React.useRef(null)
  const reloadTags = async () => {
    try {
      const rows = await (window.api?.listTags?.() || Promise.resolve([]))
      setTags(Array.isArray(rows) ? rows : [])
    } catch {}
  }
  const reloadApps = async () => {
    try {
      const rows = await (window.api?.listApplications?.() || Promise.resolve([]))
      setApps(rows)
    } catch {}
    reloadTags()
  }
  const statusOrder = statusOptions.map(o => o.value)
  const visibleApps = sortApplications(filterApplications(apps, filters), sort, statusOrder)
  const sources = distinctSources(apps)
  const archivedCount = apps.filter(a => a.archived === true).length
  const filtersActive = hasActiveFilters(filters)
  const setFilter = (name, value) => setFilters(prev => ({ ...prev, [name]: value }))

  // Strg+F springt in die Suche.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        try { searchRef.current?.focus(); searchRef.current?.select() } catch {}
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)
  // { id, loading, message } – what else gets deleted together with confirmItem
  const [deleteImpact, setDeleteImpact] = useState(null)

  const askDelete = async (item) => {
    setConfirmItem(item)
    setDeleteImpact({ id: item.id, loading: true, message: null })
    let message
    try {
      const impact = await window.api.getApplicationDeleteImpact(item.id)
      message = impact ? impact.message : null
    } catch {
      // Counts unavailable: still warn that dependent records go with it.
      message = 'Zugehörige Kontakte und Aktivitäten werden dabei ebenfalls gelöscht.'
    }
    setDeleteImpact(prev => (prev && prev.id === item.id ? { ...prev, loading: false, message } : prev))
  }

  const closeDeleteDialog = () => {
    setConfirmItem(null)
    setDeleteImpact(null)
  }

  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const rows = await (window.api?.listApplications?.() || Promise.resolve([]))
        if (mounted) setApps(rows)
      } catch (e) {
        if (mounted) setError(e?.message || String(e))
      } finally {
        if (mounted) setLoading(false)
      }
    }
    load()
    reloadTags()
    // Änderungen an anderer Stelle (z. B. Status in der Detailseite) neu laden.
    const onStatsChanged = () => { if (mounted) reloadApps() }
    window.addEventListener('statsChanged', onStatsChanged)
    return () => {
      mounted = false
      window.removeEventListener('statsChanged', onStatsChanged)
    }
  }, [])

  const sortHeader = (key, label) => {
    const active = sort.key === key
    const arrow = active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''
    return (
      <th aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="th-sort" onClick={() => setSort(prev => nextSort(prev, key))}>
          {label}{arrow}
        </button>
      </th>
    )
  }

  return (
    <div>
      <header>
        <h1>Deine Bewerbungen</h1>
        <p>Alle Bewerbungen in deiner Datenbank.</p>
        <div className="actions">
          <button className="btn btn-primary" onClick={async () => {
            try { await window.api.focusWindow?.() } catch {}
            setShowForm(v => !v)
            setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')) }, 10)
          }}>{showForm ? 'Schließen' : 'Bewerbung eintragen'}</button>
          <button className="btn btn-ghost" onClick={onBack}>Zurück zum Dashboard</button>
        </div>
      </header>
      {notice && <p className="notice">{notice}</p>}
      {showForm && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <AddApplicationForm tagOptions={tags} onCreated={async () => {
            setShowForm(false)
            setNotice('Bewerbung erfolgreich erstellt')
            setTimeout(() => setNotice(null), 2500)
            await reloadApps()
          }} />
        </div>
      )}
  {loading && <p>Lade…</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        apps.length === 0 ? (
          <p>Keine Bewerbungen vorhanden.</p>
        ) : (
          <div className="panel">
            <div className="filter-bar" role="search">
              <div className="filter-field filter-search">
                <label htmlFor="app-filter-query">Suche</label>
                <input
                  id="app-filter-query"
                  ref={searchRef}
                  type="search"
                  placeholder="Firma, Rolle, Notizen, Tags … (Strg+F)"
                  value={filters.query}
                  onChange={e => setFilter('query', e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape' && filters.query) { e.preventDefault(); setFilter('query', '') } }}
                />
              </div>
              <div className="filter-field">
                <label htmlFor="app-filter-status">Status</label>
                <select id="app-filter-status" value={filters.status} onChange={e => setFilter('status', e.target.value)}>
                  <option value="">Alle</option>
                  {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="filter-field">
                <label htmlFor="app-filter-from">Beworben von</label>
                <input id="app-filter-from" type="date" value={filters.from} max={filters.to || undefined} onChange={e => setFilter('from', e.target.value)} />
              </div>
              <div className="filter-field">
                <label htmlFor="app-filter-to">bis</label>
                <input id="app-filter-to" type="date" value={filters.to} min={filters.from || undefined} onChange={e => setFilter('to', e.target.value)} />
              </div>
              <div className="filter-field">
                <label htmlFor="app-filter-source">Fundstelle</label>
                <select id="app-filter-source" value={filters.source} onChange={e => setFilter('source', e.target.value)}>
                  <option value="">Alle</option>
                  {filters.source && !sources.some(x => x.toLowerCase() === filters.source.toLowerCase()) && (
                    <option value={filters.source}>{filters.source}</option>
                  )}
                  {sources.map(x => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
              <div className="filter-field">
                <label htmlFor="app-filter-tag">Tag</label>
                <select id="app-filter-tag" value={filters.tag} onChange={e => setFilter('tag', e.target.value)}>
                  <option value="">Alle</option>
                  {filters.tag && !tags.some(t => t.name.toLowerCase() === filters.tag.toLowerCase()) && (
                    <option value={filters.tag}>{filters.tag}</option>
                  )}
                  {tags.map(t => <option key={t.id} value={t.name}>{t.name} ({t.count})</option>)}
                </select>
              </div>
              <div className="filter-field filter-check">
                <label htmlFor="app-filter-archived">
                  <input id="app-filter-archived" type="checkbox" checked={filters.hideArchived} onChange={e => setFilter('hideArchived', e.target.checked)} />
                  Archivierte ausblenden{archivedCount ? ` (${archivedCount})` : ''}
                </label>
              </div>
            </div>
            <div className="filter-summary">
              <span aria-live="polite">{visibleApps.length === apps.length ? `${apps.length} Bewerbungen` : `${visibleApps.length} von ${apps.length} Bewerbungen`}</span>
              {filtersActive && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setFilters({ ...DEFAULT_FILTERS })}>Filter zurücksetzen</button>
              )}
            </div>
            {visibleApps.length === 0 ? (
              <p className="filter-empty">Keine Bewerbung passt zu Suche und Filtern.</p>
            ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  {sortHeader('company', 'Unternehmen')}
                  {sortHeader('role', 'Rolle')}
                  {sortHeader('status', 'Status')}
                  <th>URL</th>
                  {sortHeader('applied_at', 'Beworben am')}
                  {sortHeader('created_at', 'Erstellt')}
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {visibleApps.map(a => {
                  const clickable = !showForm && !editItem
                  const rowProps = clickable ? {
                    className: 'row-clickable',
                    onClick: (e) => {
                      const tag = e.target.tagName.toLowerCase()
                      if (tag === 'button' || tag === 'a' || tag === 'select' || tag === 'option' || e.target.closest('button') || e.target.closest('a') || e.target.closest('select')) return
                      openDetail(a.id)
                    }
                  } : {}
                  return (
                    <tr key={a.id} {...rowProps}>
                      <td>{a.id}</td>
                      <td>
                        {a.company}{a.archived && <> <span className="badge">Archiviert</span></>}
                        {Array.isArray(a.tags) && a.tags.length > 0 && (
                          <div className="tag-list">
                            {a.tags.map(t => (
                              <button
                                key={t}
                                type="button"
                                className="tag"
                                title={`Nur Bewerbungen mit Tag „${t}“ zeigen`}
                                onClick={(e) => { e.stopPropagation(); setFilter('tag', t) }}
                              >{t}</button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>{a.role || ''}</td>
                      <td><StatusQuickSelect app={a} options={statusOptions} onChanged={reloadApps} disabled={editItem?.id === a.id} /></td>
                      <td>
                        {a.url ? <a className="link" href={a.url} target="_blank" rel="noreferrer">Link</a> : ''}
                      </td>
                      <td>{formatDay(a.applied_at)}</td>
                      <td>{new Date(a.created_at).toLocaleString()}</td>
                      <td>
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={(e) => { e.stopPropagation(); setEditItem(a); }}
                          >Bearbeiten</button>
                          <button
                            className="btn btn-danger"
                            onClick={(e) => { e.stopPropagation(); askDelete(a) }}
                          >Löschen</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            )}
          </div>
        )
      )}
      {editItem && (
        <div className="panel" style={{ marginTop: 16 }}>
          <EditApplicationForm
            item={editItem}
            tagOptions={tags}
            onCancel={() => setEditItem(null)}
            onSaved={async () => {
              setEditItem(null)
              setNotice('Bewerbung aktualisiert')
              setTimeout(() => setNotice(null), 2500)
              await reloadApps()
            }}
          />
        </div>
      )}

      {confirmItem && (
        <div className="modal-backdrop" onClick={closeDeleteDialog}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>Eintrag löschen?</h2>
            <p>Möchtest du die Bewerbung “{confirmItem.company}” wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.</p>
            {deleteImpact?.loading && <p>Prüfe zugehörige Kontakte und Aktivitäten…</p>}
            {deleteImpact && !deleteImpact.loading && deleteImpact.message && (
              <p><strong>{deleteImpact.message}</strong></p>
            )}
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={closeDeleteDialog}>Abbrechen</button>
              <button
                className="btn btn-danger"
                disabled={!!deleteImpact?.loading}
                onClick={async () => {
                  try {
                    await window.api.deleteApplication(confirmItem.id)
                    closeDeleteDialog()
                    setApps(prev => prev.filter(x => x.id !== confirmItem.id))
                    reloadTags()
                    setNotice('Bewerbung gelöscht')
                    setTimeout(() => setNotice(null), 2000)
                    // Notify dashboard to refresh KPIs
                    try { window.dispatchEvent(new Event('statsChanged')) } catch {}
                    // Reset focus state after deletion
                    try { document.activeElement && document.activeElement.blur() } catch {}
                    try { await window.api.focusWindow?.() } catch {}
                    setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')) }, 10)
                  } catch (e) {
                    setError(e?.message || String(e))
                  }
                }}
              >Löschen</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ContactsPage() {
  const [contacts, setContacts] = useState([])
  const [applications, setApplications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)

  const mountedRef = React.useRef(true)

  const load = React.useCallback(async (withSpinner = false) => {
    if (withSpinner) setLoading(true)
    if (mountedRef.current) setError(null)
    try {
      const contactPromise = window.api?.listContacts?.() || Promise.resolve([])
      const appPromise = window.api?.listApplications?.() || Promise.resolve([])
      const [contactRows, appRows] = await Promise.all([contactPromise, appPromise])
      if (!mountedRef.current) return
      setContacts(contactRows)
      setApplications(appRows)
    } catch (err) {
      if (mountedRef.current) setError(err?.message || String(err))
    } finally {
      if (withSpinner && mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(true)
    const onStatsChanged = () => { load(false) }
    window.addEventListener('statsChanged', onStatsChanged)
    return () => {
      mountedRef.current = false
      window.removeEventListener('statsChanged', onStatsChanged)
    }
  }, [load])

  const hasApplications = applications.length > 0

  return (
    <div>
      <header>
        <h1>Kontakte</h1>
        <p>Verwalte Ansprechpartner zu deinen Bewerbungen.</p>
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={!hasApplications && !showForm}
            onClick={async () => {
              if (!hasApplications && !showForm) return
              try { await window.api.focusWindow?.() } catch {}
              setEditItem(null)
              setShowForm(v => !v)
              setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')) }, 10)
            }}
          >{showForm ? 'Schliessen' : 'Kontakt hinzufuegen'}</button>
        </div>
        {!hasApplications && (
          <p className="notice" style={{ marginTop: 12 }}>Lege zuerst eine Bewerbung an, um Kontakte zu erfassen.</p>
        )}
      </header>
      {notice && <p className="notice">{notice}</p>}
      {showForm && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <AddContactForm
            applications={applications}
            onCreated={async () => {
              setShowForm(false)
              setNotice('Kontakt gespeichert')
              setTimeout(() => setNotice(null), 2500)
              await load(false)
              try { window.dispatchEvent(new Event('statsChanged')) } catch {}
            }}
          />
        </div>
      )}
      {loading && <p>Laedt...</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        contacts.length === 0 ? (
          <p>Keine Kontakte gespeichert.</p>
        ) : (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Unternehmen</th>
                  <th>Position</th>
                  <th>Email</th>
                  <th>Telefon</th>
                  <th>LinkedIn</th>
                  <th>Erstellt</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => {
                  const companyLabel = c.application_company
                    ? (c.application_role ? `${c.application_company} (${c.application_role})` : c.application_company)
                    : '-'
                  return (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{companyLabel}</td>
                      <td>{c.title || ''}</td>
                      <td>
                        {c.email ? (
                          <a className="link" href={`mailto:${c.email}`}>{c.email}</a>
                        ) : ''}
                      </td>
                      <td>{c.phone || ''}</td>
                      <td>
                        {c.linkedin ? (
                          <a className="link" href={c.linkedin} target="_blank" rel="noreferrer">Profil</a>
                        ) : ''}
                      </td>
                      <td>{c.created_at ? new Date(c.created_at).toLocaleString() : ''}</td>
                      <td>
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={() => {
                              setShowForm(false)
                              setEditItem(c)
                              setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')) }, 10)
                            }}
                          >Bearbeiten</button>
                          <button
                            className="btn btn-danger"
                            onClick={() => setConfirmItem(c)}
                          >Loeschen</button>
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
        <div className="panel" style={{ marginTop: 16 }}>
          <EditContactForm
            applications={applications}
            item={editItem}
            onCancel={() => setEditItem(null)}
            onSaved={async () => {
              setEditItem(null)
              setNotice('Kontakt aktualisiert')
              setTimeout(() => setNotice(null), 2500)
              await load(false)
              try { window.dispatchEvent(new Event('statsChanged')) } catch {}
            }}
          />
        </div>
      )}
      {confirmItem && (
        <div className="modal-backdrop" onClick={() => setConfirmItem(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>Kontakt loeschen?</h2>
            <p>Moechtest du den Kontakt "{confirmItem.name}" wirklich loeschen? Diese Aktion kann nicht rueckgaengig gemacht werden.</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setConfirmItem(null)}>Abbrechen</button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  try {
                    await window.api.deleteContact(confirmItem.id)
                    setConfirmItem(null)
                    setContacts(prev => prev.filter(x => x.id !== confirmItem.id))
                    setNotice('Kontakt geloescht')
                    setTimeout(() => setNotice(null), 2000)
                    try { window.dispatchEvent(new Event('statsChanged')) } catch {}
                    await load(false)
                    try { await window.api.focusWindow?.() } catch {}
                    try { document.activeElement && document.activeElement.blur() } catch {}
                  } catch (e) {
                    setError(e?.message || String(e))
                  }
                }}
              >Loeschen</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function AddContactForm({ applications, onCreated }) {
  const [form, setForm] = useState({
    applicationId: applications.length ? String(applications[0].id) : '',
    name: '',
    title: '',
    email: '',
    phone: '',
    linkedin: '',
  })
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const nameRef = React.useRef(null)

  function isValidHttpUrl(u) {
    if (!u) return false
    try {
      const parsed = new URL(u)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch { return false }
  }

  useEffect(() => {
    setTimeout(() => { try { nameRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { nameRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  useEffect(() => {
    if (!applications.length) return
    setForm(prev => {
      if (prev.applicationId) return prev
      return { ...prev, applicationId: String(applications[0].id) }
    })
  }, [applications])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!applications.length) {
      setError('Bitte zuerst eine Bewerbung anlegen')
      return
    }
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswaehlen')
      return
    }
    const trimmedName = form.name.trim()
    if (!trimmedName) {
      setError('Name ist erforderlich')
      return
    }
    const trimmedLinked = form.linkedin.trim()
    if (trimmedLinked && !isValidHttpUrl(trimmedLinked)) {
      setError('LinkedIn muss eine gueltige URL sein')
      return
    }
    try {
      setSubmitting(true)
      await window.api.createContact({
        applicationId: Number(form.applicationId),
        name: trimmedName,
        title: form.title.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        linkedin: trimmedLinked || undefined,
      })
      setForm(prev => ({
        ...prev,
        name: '',
        title: '',
        email: '',
        phone: '',
        linkedin: '',
      }))
      onCreated && onCreated()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Neuer Kontakt</h2>
        <p className="panel-subtitle">Lege eine Ansprechperson fuer eine Bewerbung an.</p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label>Bewerbung*:</label>
          <select
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            disabled={!applications.length}
            required
          >
            <option value="">Bitte auswaehlen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Name*:</label>
          <input
            ref={nameRef}
            name="name"
            value={form.name}
            onChange={onChange}
            placeholder="z. B. Alex Doe"
            required
          />
        </div>
        <div className="form-row">
          <label>Position:</label>
          <input
            name="title"
            value={form.title}
            onChange={onChange}
            placeholder="z. B. Recruiter"
          />
        </div>
        <div className="form-row">
          <label>Email:</label>
          <input
            type="email"
            name="email"
            value={form.email}
            onChange={onChange}
            placeholder="alex@example.com"
          />
        </div>
        <div className="form-row">
          <label>Telefon:</label>
          <input
            name="phone"
            value={form.phone}
            onChange={onChange}
            placeholder="+49 ..."
          />
        </div>
        <div className="form-row full">
          <label>LinkedIn:</label>
          <input
            name="linkedin"
            value={form.linkedin}
            onChange={onChange}
            placeholder="https://www.linkedin.com/in/..."
          />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary" type="submit" disabled={submitting || !applications.length}>
          {submitting ? 'Speichert...' : 'Kontakt speichern'}
        </button>
      </div>
    </form>
  )
}

function EditContactForm({ applications, item, onCancel, onSaved }) {
  const [form, setForm] = useState({
    applicationId: item.application_id ? String(item.application_id) : '',
    name: item.name || '',
    title: item.title || '',
    email: item.email || '',
    phone: item.phone || '',
    linkedin: item.linkedin || '',
  })
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const nameRef = React.useRef(null)

  function isValidHttpUrl(u) {
    if (!u) return false
    try {
      const parsed = new URL(u)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch { return false }
  }

  useEffect(() => {
    setTimeout(() => { try { nameRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { nameRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  useEffect(() => {
    setForm({
      applicationId: item.application_id ? String(item.application_id) : '',
      name: item.name || '',
      title: item.title || '',
      email: item.email || '',
      phone: item.phone || '',
      linkedin: item.linkedin || '',
    })
  }, [item])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswaehlen')
      return
    }
    const trimmedName = form.name.trim()
    if (!trimmedName) {
      setError('Name ist erforderlich')
      return
    }
    const trimmedLinked = form.linkedin.trim()
    if (trimmedLinked && !isValidHttpUrl(trimmedLinked)) {
      setError('LinkedIn muss eine gueltige URL sein')
      return
    }
    try {
      setSubmitting(true)
      await window.api.updateContact({
        id: item.id,
        applicationId: Number(form.applicationId),
        name: trimmedName,
        title: form.title.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        linkedin: trimmedLinked || undefined,
      })
      onSaved && onSaved()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Kontakt bearbeiten</h2>
        <p className="panel-subtitle">Aktualisiere die Daten der Kontaktperson.</p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label>Bewerbung*:</label>
          <select
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            required
          >
            <option value="">Bitte auswaehlen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Name*:</label>
          <input
            ref={nameRef}
            name="name"
            value={form.name}
            onChange={onChange}
            required
          />
        </div>
        <div className="form-row">
          <label>Position:</label>
          <input
            name="title"
            value={form.title}
            onChange={onChange}
          />
        </div>
        <div className="form-row">
          <label>Email:</label>
          <input
            type="email"
            name="email"
            value={form.email}
            onChange={onChange}
          />
        </div>
        <div className="form-row">
          <label>Telefon:</label>
          <input
            name="phone"
            value={form.phone}
            onChange={onChange}
          />
        </div>
        <div className="form-row full">
          <label>LinkedIn:</label>
          <input
            name="linkedin"
            value={form.linkedin}
            onChange={onChange}
            placeholder="https://www.linkedin.com/in/..."
          />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert...' : 'Kontakt speichern'}
        </button>
      </div>
    </form>
  )
}
function toDateTimeLocalValue(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = parsed.getFullYear();
  const month = pad(parsed.getMonth() + 1);
  const day = pad(parsed.getDate());
  const hours = pad(parsed.getHours());
  const minutes = pad(parsed.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

// Aktivitäten mit Datum ab heute gelten als Termine (Review Punkt 9).
function isUpcoming(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d >= today;
}

function ActionsPage() {
  const openDetail = useOpenDetail();
  const [activities, setActivities] = useState([]);
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [confirmItem, setConfirmItem] = useState(null);

  const mountedRef = React.useRef(true);

  const load = React.useCallback(async (withSpinner = false) => {
    if (withSpinner) setLoading(true);
    if (mountedRef.current) setError(null);
    try {
      const activityPromise = window.api?.listActivities?.() || Promise.resolve([]);
      const appPromise = window.api?.listApplications?.() || Promise.resolve([]);
      const [activityRows, appRows] = await Promise.all([activityPromise, appPromise]);
      if (!mountedRef.current) return;
      setActivities(activityRows);
      setApplications(appRows);
    } catch (err) {
      if (mountedRef.current) setError(err?.message || String(err));
    } finally {
      if (withSpinner && mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load(true);
    const onStatsChanged = () => { load(false); };
    window.addEventListener('statsChanged', onStatsChanged);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('statsChanged', onStatsChanged);
    };
  }, [load]);

  const hasApplications = applications.length > 0;
  const rowClickable = !showForm && !editItem;

  return (
    <div>
      <header>
        <h1>Aktivitaeten</h1>
        <p>Verwalte Follow-ups, Gespraeche und weitere Aktionen.</p>
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={!hasApplications && !showForm}
            onClick={async () => {
              if (!hasApplications && !showForm) return;
              try { await window.api.focusWindow?.(); } catch {}
              setEditItem(null);
              setShowForm(v => !v);
              setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')); }, 10);
            }}
          >{showForm ? 'Schliessen' : 'Aktivitaet erfassen'}</button>
        </div>
        {!hasApplications && (
          <p className="notice" style={{ marginTop: 12 }}>Lege zuerst eine Bewerbung an, um Aktivitaeten zu erfassen.</p>
        )}
      </header>
      {notice && <p className="notice">{notice}</p>}
      {showForm && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <AddActivityForm
            applications={applications}
            onCreated={async () => {
              setShowForm(false);
              setNotice('Aktivitaet gespeichert');
              setTimeout(() => setNotice(null), 2500);
              await load(false);
              try { window.dispatchEvent(new Event('statsChanged')); } catch {}
            }}
          />
        </div>
      )}
      {loading && <p>Laedt...</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        activities.length === 0 ? (
          <p>Keine Aktivitaeten gespeichert.</p>
        ) : (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Typ</th>
                  <th>Bewerbung</th>
                  <th>Datum</th>
                  <th>Notizen</th>
                  <th>Erstellt</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {activities.map(act => {
                  const companyLabel = act.application_company
                    ? (act.application_role ? `${act.application_company} (${act.application_role})` : act.application_company)
                    : '-';
                  const formattedDate = act.date ? new Date(act.date).toLocaleString() : '';
                  const createdAt = act.created_at ? new Date(act.created_at).toLocaleString() : '';
                  const rowProps = rowClickable ? {
                    className: 'row-clickable',
                    onClick: (event) => {
                      const tag = event.target.tagName.toLowerCase();
                      if (tag === 'button' || event.target.closest('button') || event.target.closest('a')) return;
                      openDetail(act.application_id);
                    },
                  } : {};
                  return (
                    <tr key={act.id} {...rowProps}>
                      <td>{act.type}</td>
                      <td>{companyLabel}</td>
                      <td>{formattedDate}{isUpcoming(act.date) && <> <span className="badge">Termin</span></>}</td>
                      <td className="prewrap">{act.notes || ''}</td>
                      <td>{createdAt}</td>
                      <td>
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={() => {
                              setShowForm(false);
                              setEditItem(act);
                              setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')); }, 10);
                            }}
                          >Bearbeiten</button>
                          {isUpcoming(act.date) && (
                            <button
                              className="btn"
                              title="Termin als Kalenderdatei (.ics) speichern"
                              onClick={async () => {
                                try {
                                  const res = await window.api.exportActivityIcs(act.id);
                                  if (res?.ok) {
                                    setNotice('Kalenderdatei gespeichert');
                                    setTimeout(() => setNotice(null), 2500);
                                  }
                                } catch (e) {
                                  setError(e?.message || String(e));
                                }
                              }}
                            >Kalender</button>
                          )}
                          <button
                            className="btn btn-danger"
                            onClick={() => setConfirmItem(act)}
                          >Loeschen</button>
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
        <div className="panel" style={{ marginTop: 16 }}>
          <EditActivityForm
            applications={applications}
            item={editItem}
            onCancel={() => setEditItem(null)}
            onSaved={async () => {
              setEditItem(null);
              setNotice('Aktivitaet aktualisiert');
              setTimeout(() => setNotice(null), 2500);
              await load(false);
              try { window.dispatchEvent(new Event('statsChanged')); } catch {}
            }}
          />
        </div>
      )}
      {confirmItem && (
        <div className="modal-backdrop" onClick={() => setConfirmItem(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <h2>Aktivitaet loeschen?</h2>
            <p>Moechtest du die Aktivitaet "{confirmItem.type}" wirklich loeschen? Diese Aktion kann nicht rueckgaengig gemacht werden.</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setConfirmItem(null)}>Abbrechen</button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  try {
                    await window.api.deleteActivity(confirmItem.id);
                    setConfirmItem(null);
                    setActivities(prev => prev.filter(a => a.id !== confirmItem.id));
                    setNotice('Aktivitaet geloescht');
                    setTimeout(() => setNotice(null), 2000);
                    await load(false);
                    try { window.dispatchEvent(new Event('statsChanged')); } catch {}
                    try { await window.api.focusWindow?.(); } catch {}
                    try { document.activeElement && document.activeElement.blur(); } catch {}
                  } catch (err) {
                    setError(err?.message || String(err));
                  }
                }}
              >Loeschen</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AddActivityForm({ applications, onCreated }) {
  const [form, setForm] = useState({
    applicationId: applications.length ? String(applications[0].id) : '',
    type: '',
    date: '',
    notes: '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const typeRef = React.useRef(null);

  useEffect(() => {
    setTimeout(() => { try { typeRef.current?.focus(); } catch {} }, 0);
    const onHardFocus = () => { try { typeRef.current?.focus(); } catch {} };
    window.addEventListener('hardFocusReset', onHardFocus);
    return () => window.removeEventListener('hardFocusReset', onHardFocus);
  }, []);

  useEffect(() => {
    if (!applications.length) return;
    setForm(prev => {
      if (prev.applicationId) return prev;
      return { ...prev, applicationId: String(applications[0].id) };
    });
  }, [applications]);

  function onChange(event) {
    const { name, value } = event.target;
    setForm(prev => ({ ...prev, [name]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!applications.length) {
      setError('Bitte zuerst eine Bewerbung anlegen');
      return;
    }
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswaehlen');
      return;
    }
    const type = form.type.trim();
    if (!type) {
      setError('Typ ist erforderlich');
      return;
    }
    const dateValue = form.date.trim();
    let isoDate = null;
    if (dateValue) {
      const parsed = new Date(dateValue);
      if (Number.isNaN(parsed.getTime())) {
        setError('Bitte gueltiges Datum angeben');
        return;
      }
      isoDate = parsed.toISOString();
    }
    const notes = form.notes.trim();
    try {
      setSubmitting(true);
      await window.api.createActivity({
        applicationId: Number(form.applicationId),
        type,
        date: isoDate || undefined,
        notes: notes || undefined,
      });
      setForm(prev => ({
        ...prev,
        type: '',
        date: '',
        notes: '',
      }));
      onCreated && onCreated();
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Neue Aktivitaet</h2>
        <p className="panel-subtitle">Dokumentiere einen Schritt in deinem Bewerbungsprozess.</p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label>Bewerbung*:</label>
          <select
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            disabled={!applications.length}
            required
          >
            <option value="">Bitte auswaehlen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Typ*:</label>
          <input
            ref={typeRef}
            name="type"
            value={form.type}
            onChange={onChange}
            placeholder="z. B. Telefoninterview"
            required
          />
        </div>
        <div className="form-row">
          <label>Datum:</label>
          <input
            type="datetime-local"
            name="date"
            value={form.date}
            onChange={onChange}
          />
        </div>
        <div className="form-row full">
          <label>Notizen:</label>
          <textarea
            name="notes"
            value={form.notes}
            onChange={onChange}
            rows={4}
            placeholder="Optionale Notizen"
          />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary" type="submit" disabled={submitting || !applications.length}>
          {submitting ? 'Speichert...' : 'Aktivitaet speichern'}
        </button>
      </div>
    </form>
  );
}

function EditActivityForm({ applications, item, onCancel, onSaved }) {
  const [form, setForm] = useState({
    applicationId: item.application_id ? String(item.application_id) : '',
    type: item.type || '',
    date: toDateTimeLocalValue(item.date),
    notes: item.notes || '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const typeRef = React.useRef(null);

  useEffect(() => {
    setTimeout(() => { try { typeRef.current?.focus(); } catch {} }, 0);
    const onHardFocus = () => { try { typeRef.current?.focus(); } catch {} };
    window.addEventListener('hardFocusReset', onHardFocus);
    return () => window.removeEventListener('hardFocusReset', onHardFocus);
  }, []);

  useEffect(() => {
    setForm({
      applicationId: item.application_id ? String(item.application_id) : '',
      type: item.type || '',
      date: toDateTimeLocalValue(item.date),
      notes: item.notes || '',
    });
  }, [item]);

  function onChange(event) {
    const { name, value } = event.target;
    setForm(prev => ({ ...prev, [name]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswaehlen');
      return;
    }
    const type = form.type.trim();
    if (!type) {
      setError('Typ ist erforderlich');
      return;
    }
    const dateValue = form.date.trim();
    let isoDate = null;
    if (dateValue) {
      const parsed = new Date(dateValue);
      if (Number.isNaN(parsed.getTime())) {
        setError('Bitte gueltiges Datum angeben');
        return;
      }
      isoDate = parsed.toISOString();
    }
    const notes = form.notes.trim();
    const notesPayload = notes ? notes : null;
    try {
      setSubmitting(true);
      await window.api.updateActivity({
        id: item.id,
        applicationId: Number(form.applicationId),
        type,
        date: dateValue ? isoDate : null,
        notes: notesPayload,
      });
      onSaved && onSaved();
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Aktivitaet bearbeiten</h2>
        <p className="panel-subtitle">Passe die Details deiner Aktivitaet an.</p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label>Bewerbung*:</label>
          <select
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            required
          >
            <option value="">Bitte auswaehlen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Typ*:</label>
          <input
            ref={typeRef}
            name="type"
            value={form.type}
            onChange={onChange}
            required
          />
        </div>
        <div className="form-row">
          <label>Datum:</label>
          <input
            type="datetime-local"
            name="date"
            value={form.date}
            onChange={onChange}
          />
        </div>
        <div className="form-row full">
          <label>Notizen:</label>
          <textarea
            name="notes"
            value={form.notes}
            onChange={onChange}
            rows={4}
          />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert...' : 'Aktivitaet speichern'}
        </button>
      </div>
    </form>
  );
}


// --- Zusätzliche Bewerbungsfelder (Nachweis beim Amt) ---------------------
// Die Auswahllisten kommen aus src/applicationFields.js über IPC, damit
// Schlüssel und Bezeichnungen nur an einer Stelle gepflegt werden.

const EMPTY_FIELD_OPTIONS = { channels: [], sources: [], workModes: [], employmentTypes: [], results: [] }

// Status-Schlüssel mit Anzeigetext (Quelle: src/statusWorkflow.js, per IPC).
// Diese Liste greift nur, falls der Main-Prozess nicht antwortet.
const DEFAULT_STATUS_OPTIONS = [
  { value: 'planned', label: 'Geplant' },
  { value: 'applied', label: 'Beworben' },
  { value: 'acknowledged', label: 'Eingangsbestätigung' },
  { value: 'interview', label: 'Vorstellungsgespräch' },
  { value: 'offer', label: 'Angebot' },
  { value: 'hired', label: 'Eingestellt' },
  { value: 'rejected', label: 'Absage erhalten' },
  { value: 'withdrawn', label: 'Zurückgezogen' },
  { value: 'no_response', label: 'Keine Rückmeldung' },
  { value: 'on_hold', label: 'Zurückgestellt' },
]

function useStatusOptions() {
  const [options, setOptions] = useState(DEFAULT_STATUS_OPTIONS)
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getStatusOptions?.())
      .then(o => { if (alive && Array.isArray(o) && o.length) setOptions(o) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return options
}

// Schnelländerung des Status direkt in der Tabelle (Review Punkt 8).
// Verlässt eine Bewerbung "Geplant" ohne Bewerbungsdatum, wird wie im
// Formular der heutige Tag eingetragen.
// disabled: während die Bewerbung im Formular bearbeitet wird, damit Tabelle
// und Formular den Status nicht gegeneinander ändern.
function StatusQuickSelect({ app, options, onChanged, disabled = false }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Gewählter Status, bis die Tabelle neu geladen ist. Ohne das springt die
  // Auswahl während des Speicherns sichtbar auf den alten Wert zurück.
  const [pending, setPending] = useState(null)
  const shown = pending || app.status

  useEffect(() => { setPending(null) }, [app.status])

  async function change(next) {
    if (!next || next === shown) return
    setPending(next)
    setSaving(true)
    setError(null)
    try {
      const payload = { id: app.id, status: next }
      if (app.status === 'planned' && next !== 'planned' && !app.applied_at) payload.applied_at = todayDayString()
      await window.api.updateApplication(payload)
      try { window.dispatchEvent(new Event('statsChanged')) } catch {}
      onChanged && (await onChanged())
    } catch (err) {
      setPending(null)
      setError(err?.message || String(err))
    } finally {
      setSaving(false)
    }
  }

  const label = (options.find(o => o.value === shown) || {}).label || shown
  return (
    <div className="status-cell" onClick={e => e.stopPropagation()}>
      <select
        className={`badge status-select status-${shown}`}
        aria-label={`Status für ${app.company} ändern`}
        title={disabled ? 'Status im Formular unten ändern' : `Status: ${label}`}
        value={shown}
        disabled={saving || disabled}
        onChange={e => change(e.target.value)}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {app.no_response_suggested && (
        <button
          type="button"
          className="btn btn-hint"
          disabled={saving}
          title="Seit mehreren Wochen keine Antwort und keine Aktivität"
          onClick={() => change('no_response')}
        >Keine Rückmeldung?</button>
      )}
      {error && <div className="form-error">{error}</div>}
    </div>
  )
}

// useState, das den Wert in sessionStorage ablegt (überlebt Seitenwechsel,
// nicht aber einen Neustart der App).
function useSessionState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.sessionStorage?.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') return { ...initial, ...parsed }
      }
    } catch {}
    return initial
  })
  useEffect(() => {
    try { window.sessionStorage?.setItem(key, JSON.stringify(value)) } catch {}
  }, [key, value])
  return [value, setValue]
}

// Tags als kommagetrennter Text (Review Punkt 11). Vorhandene Tags stehen
// darunter und lassen sich per Klick anhängen.
function TagField({ value, onChange, options = [], id }) {
  const current = parseTagInput(value).map(t => t.toLowerCase())
  const suggestions = options.filter(t => !current.includes(t.name.toLowerCase())).slice(0, 12)
  const add = (name) => {
    const list = parseTagInput(value)
    list.push(name)
    onChange({ target: { name: 'tags', type: 'text', value: formatTagInput(list) } })
  }
  return (
    <div className="form-row full">
      <label htmlFor={id}>Tags (mit Komma trennen):</label>
      <input id={id} name="tags" value={value} onChange={onChange} placeholder="z. B. remote, Wunschfirma, Quereinstieg" />
      {suggestions.length > 0 && (
        <div className="tag-list">
          {suggestions.map(t => (
            <button key={t.id} type="button" className="tag tag-suggestion" onClick={() => add(t.name)} title="Tag hinzufügen">+ {t.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function useApplicationFieldOptions() {
  const [options, setOptions] = useState(EMPTY_FIELD_OPTIONS)
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getApplicationFieldOptions?.())
      .then(o => { if (alive && o) setOptions({ ...EMPTY_FIELD_OPTIONS, ...o }) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return options
}

// "2026-11-03" -> "03.11.2026"
function formatDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  return m ? `${m[3]}.${m[2]}.${m[1]}` : ''
}

function todayDayString() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const EXTRA_TEXT_FIELDS = [
  'applied_at', 'channel', 'source', 'vv_number', 'vv_response_due',
  'employer_street', 'employer_zip', 'employer_city', 'location', 'work_mode',
  'employment_type', 'salary_range', 'reference_number', 'result', 'closed_at',
  'deadline', 'follow_up_at',
]

// Formularwerte aus einer gespeicherten Bewerbung (oder leer für eine neue).
function applicationExtraFormValues(item = {}) {
  const values = {}
  for (const name of EXTRA_TEXT_FIELDS) values[name] = item[name] || ''
  values.placement_proposal = item.placement_proposal === true
  values.archived = item.archived === true
  return values
}

// Nutzlast für create/update. Leere Strings leeren ein Feld im Backend.
function applicationExtraPayload(form) {
  const payload = {}
  for (const name of EXTRA_TEXT_FIELDS) payload[name] = (form[name] || '').trim()
  payload.placement_proposal = !!form.placement_proposal
  payload.archived = !!form.archived
  if (!payload.placement_proposal) {
    payload.vv_number = ''
    payload.vv_response_due = ''
  }
  return payload
}

// Gemeinsame Änderungslogik beider Formulare: Checkboxen liefern checked, und
// beim Wechsel von "Geplant" auf einen anderen Status wird ein leeres
// Bewerbungsdatum mit heute vorbelegt.
function applyApplicationFormChange(prev, e) {
  const { name, type, value, checked } = e.target
  const next = { ...prev, [name]: type === 'checkbox' ? checked : value }
  if (name === 'status' && value !== 'planned' && !prev.applied_at) {
    next.applied_at = todayDayString()
  }
  return next
}

function ApplicationExtraFields({ form, onChange, options, idPrefix, showArchived = true }) {
  const id = (name) => `${idPrefix}-${name}`
  const select = (name, label, list) => (
    <div className="form-row">
      <label htmlFor={id(name)}>{label}:</label>
      <select id={id(name)} name={name} value={form[name]} onChange={onChange}>
        <option value="">–</option>
        {list.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
  const text = (name, label, props = {}) => (
    <div className={`form-row${props.full ? ' full' : ''}`}>
      <label htmlFor={id(name)}>{label}:</label>
      <input id={id(name)} name={name} value={form[name]} onChange={onChange} placeholder={props.placeholder} list={props.list} />
    </div>
  )
  const date = (name, label) => (
    <div className="form-row">
      <label htmlFor={id(name)}>{label}:</label>
      <input id={id(name)} type="date" name={name} value={form[name]} onChange={onChange} />
    </div>
  )
  return (
    <>
      <h3 className="form-section-title">Nachweis</h3>
      {date('applied_at', 'Beworben am')}
      {select('channel', 'Art der Bewerbung', options.channels)}
      {text('source', 'Fundstelle', { placeholder: 'z. B. Jobbörse der BA', list: id('sources') })}
      <datalist id={id('sources')}>
        {options.sources.map(s => <option key={s} value={s} />)}
      </datalist>
      {text('reference_number', 'Kennziffer', { placeholder: 'Referenz aus der Anzeige' })}
      <div className="form-row full checkbox">
        <label htmlFor={id('placement_proposal')}>
          <input id={id('placement_proposal')} type="checkbox" name="placement_proposal" checked={form.placement_proposal} onChange={onChange} />
          Vermittlungsvorschlag der Agentur / des Jobcenters
        </label>
      </div>
      {form.placement_proposal && text('vv_number', 'VV-Nummer')}
      {form.placement_proposal && date('vv_response_due', 'Rückmeldung bis')}

      <h3 className="form-section-title">Fristen</h3>
      {date('deadline', 'Bewerbungsschluss')}
      {date('follow_up_at', 'Nachfassen am')}

      <h3 className="form-section-title">Arbeitgeber und Stelle</h3>
      {text('employer_street', 'Straße und Hausnummer', { full: true })}
      {text('employer_zip', 'PLZ')}
      {text('employer_city', 'Ort')}
      {text('location', 'Arbeitsort')}
      {select('work_mode', 'Vor Ort / Remote', options.workModes)}
      {select('employment_type', 'Anstellungsart', options.employmentTypes)}
      {text('salary_range', 'Gehaltsrahmen', { placeholder: 'z. B. 50.000–60.000 € p. a.' })}

      <h3 className="form-section-title">Ergebnis</h3>
      {select('result', 'Ergebnis', options.results)}
      {date('closed_at', 'Abgeschlossen am')}
      {showArchived && (
        <div className="form-row full checkbox">
          <label htmlFor={id('archived')}>
            <input id={id('archived')} type="checkbox" name="archived" checked={form.archived} onChange={onChange} />
            Archiviert
          </label>
        </div>
      )}
    </>
  )
}

function AddApplicationForm({ onCreated, tagOptions = [] }) {
  const statusOptions = useStatusOptions()
  const [form, setForm] = useState({
    company: '',
    role: '',
    status: 'planned',
    url: '',
    notes: '',
    tags: '',
    ...applicationExtraFormValues(),
  })
  const fieldOptions = useApplicationFieldOptions()
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const companyRef = React.useRef(null)

  function isValidHttpUrl(u) {
    if (!u) return false
    try {
      const parsed = new URL(u)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch { return false }
  }

  useEffect(() => {
    // Autofocus company on mount
    setTimeout(() => { try { companyRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { companyRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  function onChange(e) {
    setForm(prev => applyApplicationFormChange(prev, e))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!form.company.trim()) {
      setError("Unternehmen ist erforderlich")
      return
    }
    if (!statusOptions.some(o => o.value === form.status)) {
      setError("Ungültiger Status ausgewählt")
      return
    }
    if (form.url && form.url.trim() && !isValidHttpUrl(form.url.trim())) {
      setError("Bitte eine gültige URL angeben (http/https)")
      return
    }
    try {
      setSubmitting(true)
      await window.api.createApplication({
        company: form.company,
        role: form.role || undefined,
        status: form.status,
        url: form.url || undefined,
        notes: form.notes || undefined,
        tags: parseTagInput(form.tags),
        ...applicationExtraPayload(form),
      })
      try { window.dispatchEvent(new Event('statsChanged')) } catch {}
      setForm({ company: '', role: '', status: 'planned', url: '', notes: '', tags: '', ...applicationExtraFormValues() })
      onCreated && onCreated()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Neue Bewerbung</h2>
        <p className="panel-subtitle">Gib Details ein, um eine Bewerbung hinzuzufügen.</p>
      </div>
      <div className="form-grid">
        <div className="form-row">
          <label>Unternehmen*:</label>
          <input ref={companyRef} placeholder="z. B. OpenAI" name="company" value={form.company} onChange={onChange} required />
        </div>
        <div className="form-row">
          <label>Rolle*:</label>
          <input placeholder="z. B. Software Engineer" name="role" value={form.role} onChange={onChange} required />
        </div>
        <div className="form-row">
          <label>Status*:</label>
          <select name="status" value={form.status} onChange={onChange} required>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label>URL:</label>
          <input type="url" placeholder="https://..." name="url" value={form.url} onChange={onChange} pattern="https?://.*" title="Gültige URL beginnend mit http:// oder https://" />
        </div>
        <div className="form-row full">
          <label>Notizen:</label>
          <textarea placeholder="Optionale Notizen" name="notes" value={form.notes} onChange={onChange} rows={4} />
        </div>
        <TagField id="new-app-tags" value={form.tags} onChange={onChange} options={tagOptions} />
        <ApplicationExtraFields form={form} onChange={onChange} options={fieldOptions} idPrefix="new-app" showArchived={false} />
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>{submitting ? 'Speichert…' : 'Bewerbung speichern'}</button>
      </div>
    </form>
  )
}

function EditApplicationForm({ item, onCancel, onSaved, tagOptions = [] }) {
  const statusOptions = useStatusOptions()
  const [form, setForm] = useState({
    company: item.company || '',
    role: item.role || '',
    status: item.status || 'planned',
    url: item.url || '',
    notes: item.notes || '',
    tags: formatTagInput(item.tags),
    ...applicationExtraFormValues(item),
  })
  const fieldOptions = useApplicationFieldOptions()
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const companyRef = React.useRef(null)

  function isValidHttpUrl(u) {
    if (!u) return false
    try {
      const parsed = new URL(u)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch { return false }
  }

  useEffect(() => {
    setTimeout(() => { try { companyRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { companyRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  function onChange(e) {
    setForm(prev => applyApplicationFormChange(prev, e))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!form.company.trim()) {
      setError("Unternehmen ist erforderlich")
      return
    }
    if (!statusOptions.some(o => o.value === form.status)) {
      setError("Ungültiger Status ausgewählt")
      return
    }
    if (form.url && form.url.trim() && !isValidHttpUrl(form.url.trim())) {
      setError("Bitte eine gültige URL angeben (http/https)")
      return
    }
    try {
      setSubmitting(true)
      await window.api.updateApplication({
        id: item.id,
        company: form.company,
        role: form.role || undefined,
        // Status nur senden, wenn er im Formular geändert wurde. Sonst würde
        // ein zwischendurch in der Tabelle gesetzter Status (Schnellauswahl)
        // mit dem alten Wert überschrieben.
        ...(form.status !== item.status ? { status: form.status } : {}),
        // Leere Strings statt undefined, damit geleerte Felder auch gespeichert werden.
        url: form.url,
        notes: form.notes,
        tags: parseTagInput(form.tags),
        ...applicationExtraPayload(form),
      })
      try { window.dispatchEvent(new Event('statsChanged')) } catch {}
      onSaved && onSaved()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Bewerbung bearbeiten</h2>
        <p className="panel-subtitle">Felder aktualisieren und Änderungen speichern.</p>
      </div>
      <div className="form-grid">
        <div className="form-row">
          <label>Unternehmen*:</label>
          <input ref={companyRef} name="company" value={form.company} onChange={onChange} required />
        </div>
        <div className="form-row">
          <label>Rolle*:</label>
          <input name="role" value={form.role} onChange={onChange} required />
        </div>
        <div className="form-row">
          <label>Status*:</label>
          <select name="status" value={form.status} onChange={onChange} required>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label>URL:</label>
          <input name="url" value={form.url} onChange={onChange} />
        </div>
        <div className="form-row full">
          <label>Notizen:</label>
          <textarea name="notes" value={form.notes} onChange={onChange} rows={4} />
        </div>
        <TagField id={`edit-app-${item.id}-tags`} value={form.tags} onChange={onChange} options={tagOptions} />
        <ApplicationExtraFields form={form} onChange={onChange} options={fieldOptions} idPrefix={`edit-app-${item.id}`} />
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        <button className="btn btn-primary" type="submit" disabled={submitting}>{submitting ? 'Speichert…' : 'Änderungen speichern'}</button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Detailseite einer Bewerbung (Review Punkt 12)
//
// Seitenpanel im Renderer statt eines eigenen Fensters. Alle Werte werden als
// React-Text ausgegeben (automatisch maskiert, kein dangerouslySetInnerHTML).
// Links entstehen nur aus geprüften Werten (safeHttpUrl, safeMailto, safeTel);
// http(s)-Links öffnet der Main-Prozess über setWindowOpenHandler im
// Standardbrowser, nie in einem App-Fenster.

const DetailContext = React.createContext({ openDetail: () => {} })

// Öffnet die Detailseite zu einer Bewerbungs-ID.
function useOpenDetail() {
  return React.useContext(DetailContext).openDetail
}

function ExternalLink({ value, label }) {
  const href = safeHttpUrl(value)
  if (!href) return value ? <span title="Kein gültiger http(s)-Link">{value}</span> : null
  return <a className="link" href={href} target="_blank" rel="noopener noreferrer">{label || value}</a>
}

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

function Timeline({ entries }) {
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
          </div>
        </li>
      ))}
    </ol>
  )
}

function ApplicationDetailPanel({ applicationId, onClose }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [form, setForm] = useState(null) // null | 'activity' | 'contact'
  const [notice, setNotice] = useState(null)
  const statusOptions = useStatusOptions()
  const fieldOptions = useApplicationFieldOptions()
  const closeRef = React.useRef(null)
  const formRef = React.useRef(form)
  formRef.current = form

  const load = React.useCallback(async () => {
    try {
      const full = await window.api.getApplicationFull(applicationId)
      setData(full || null)
      setError(null)
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setLoading(false)
    }
  }, [applicationId])

  useEffect(() => {
    setLoading(true)
    setForm(null)
    setNotice(null)
    load()
    const onChanged = () => { load() }
    window.addEventListener('statsChanged', onChanged)
    return () => window.removeEventListener('statsChanged', onChanged)
  }, [load])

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
      try { prev && prev.focus && prev.focus() } catch {}
    }
  }, [onClose])

  const a = data?.application
  const statusLabel = (key) => (statusOptions.find(o => o.value === key) || {}).label || key
  const label = (list, value) => (list.find(o => o.value === value) || {}).label || value || ''
  const timeline = data ? buildTimeline(data, { statusLabel }) : []
  const contacts = Array.isArray(data?.contacts) ? data.contacts : []
  const tags = (Array.isArray(data?.tags) ? data.tags : []).map(t => t?.name).filter(Boolean)

  const saved = (message) => {
    setForm(null)
    setNotice(message)
    setTimeout(() => setNotice(null), 2500)
    // lädt Panel, Listen und Dashboard neu
    try { window.dispatchEvent(new Event('statsChanged')) } catch {}
  }

  const address = a ? [a.employer_street, [a.employer_zip, a.employer_city].filter(Boolean).join(' ')].filter(Boolean) : []
  const vv = a?.placement_proposal
    ? ['Ja', a.vv_number ? `Nr. ${a.vv_number}` : '', a.vv_response_due ? `Rückmeldung bis ${formatDay(a.vv_response_due)}` : ''].filter(Boolean).join(', ')
    : 'Nein'

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-heading">
            <h2 id="detail-title">{a ? a.company : 'Bewerbung'}</h2>
            {a?.role && <p className="panel-subtitle">{a.role}</p>}
          </div>
          <button ref={closeRef} type="button" className="btn btn-ghost" onClick={onClose} aria-label="Detailansicht schließen">Schließen</button>
        </div>

        {loading && !data && <p>Lade…</p>}
        {error && <p className="form-error">{error}</p>}
        {!loading && !error && !a && <p>Die Bewerbung wurde nicht gefunden.</p>}

        {a && (
          <div className="drawer-content">
            <div className="detail-status-row">
              <StatusQuickSelect app={a} options={statusOptions} onChanged={load} />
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
            </div>
            {notice && <p className="notice">{notice}</p>}
            {/* Die Formulare bekommen nur diese Bewerbung zur Auswahl, sie ist damit vorausgewählt. */}
            {form === 'activity' && (
              <div className="panel detail-form">
                <AddActivityForm applications={[a]} onCreated={() => saved('Aktivität gespeichert')} />
              </div>
            )}
            {form === 'contact' && (
              <div className="panel detail-form">
                <AddContactForm applications={[a]} onCreated={() => saved('Kontakt gespeichert')} />
              </div>
            )}

            <section className="detail-section">
              <h3 className="detail-section-title">Zeitstrahl</h3>
              <Timeline entries={timeline} />
            </section>

            <section className="detail-section">
              <h3 className="detail-section-title">Kontakte</h3>
              {contacts.length === 0 ? (
                <p className="panel-subtitle">Noch keine Kontakte.</p>
              ) : (
                <ul className="detail-contacts">
                  {contacts.map(c => {
                    const mail = safeMailto(c.email)
                    const tel = safeTel(c.phone)
                    return (
                      <li key={c.id} className="detail-contact">
                        <div className="detail-contact-name">{c.name}{c.title ? <span className="panel-subtitle"> · {c.title}</span> : null}</div>
                        <div className="detail-contact-links">
                          {c.email && (mail ? <a className="link" href={mail}>{c.email}</a> : <span>{c.email}</span>)}
                          {c.phone && (tel ? <a className="link" href={tel}>{c.phone}</a> : <span>{c.phone}</span>)}
                          {c.linkedin && <ExternalLink value={c.linkedin} label="LinkedIn" />}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="detail-section">
              <h3 className="detail-section-title">Nachweis und Details</h3>
              <div className="detail-grid">
                <DetailField label="Beworben am">{formatDay(a.applied_at)}</DetailField>
                <DetailField label="Art der Bewerbung">{label(fieldOptions.channels, a.channel)}</DetailField>
                <DetailField label="Fundstelle">{a.source}</DetailField>
                <DetailField label="Kennziffer">{a.reference_number}</DetailField>
                <DetailField label="Vermittlungsvorschlag">{vv}</DetailField>
                <DetailField label="Anschrift Arbeitgeber">
                  {address.length ? address.map((line, i) => <div key={i}>{line}</div>) : null}
                </DetailField>
                <DetailField label="Standort">{[a.location, label(fieldOptions.workModes, a.work_mode)].filter(Boolean).join(', ')}</DetailField>
                <DetailField label="Anstellungsart">{label(fieldOptions.employmentTypes, a.employment_type)}</DetailField>
                <DetailField label="Gehaltsrahmen">{a.salary_range}</DetailField>
                <DetailField label="Ergebnis">{label(fieldOptions.results, a.result)}</DetailField>
                <DetailField label="Bewerbungsschluss">{formatDay(a.deadline)}</DetailField>
                <DetailField label="Nachfassen am">{formatDay(a.follow_up_at)}</DetailField>
                <DetailField label="Abgeschlossen am">{formatDay(a.closed_at)}</DetailField>
                <DetailField label="Zuletzt geändert">{a.updated_at ? formatTimelineDate(a.updated_at) : ''}</DetailField>
                <DetailField label="Notizen" full>{a.notes ? <div className="prewrap">{a.notes}</div> : null}</DetailField>
              </div>
            </section>
          </div>
        )}
      </aside>
    </div>
  )
}
