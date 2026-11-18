import React, { useEffect, useState } from 'react'
import ProofPage from './ProofPage.jsx'
import {
  DEFAULT_FILTERS, DEFAULT_SORT, filterApplications, sortApplications, nextSort,
  hasActiveFilters, distinctSources, parseTagInput, formatTagInput,
} from '../src/applicationFilter.mjs'
import { activityDetail, buildTimeline, formatTimelineDate, safeHttpUrl, safeMailto, safeTel } from '../src/applicationTimeline.mjs'
import { validateApplicationForm } from '../src/applicationForm.mjs'
import { userMessage } from '../src/userMessage.mjs'
import { formatDay, formatDateTime, formatRelative, machineDate } from '../src/dateFormat.mjs'
import { createToast, toastReducer } from '../src/toasts.mjs'
import { focusFirst, trapTabKey } from '../src/focusTrap.mjs'
import { shortcutFor } from '../src/shortcuts.mjs'
import { THEME_OPTIONS, loadThemePreference, saveThemePreference, resolveTheme } from '../src/theme.mjs'

// Rückmeldungen als Toasts (Review P4): showToast(text, 'success' | 'info' | 'error')
const ToastContext = React.createContext(() => {})
function useToast() {
  return React.useContext(ToastContext)
}

function ToastRegion({ toasts, onDismiss }) {
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : undefined}>
          <span className="toast-message">{t.message}</span>
          <button type="button" className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Meldung schließen">×</button>
        </div>
      ))}
    </div>
  )
}

// Leerer Zustand mit Call-to-Action (Review P4).
function EmptyState({ title, text, children }) {
  return (
    <div className="empty-state">
      <h2 className="empty-state-title">{title}</h2>
      {text && <p className="empty-state-text">{text}</p>}
      {children && <div className="empty-state-actions">{children}</div>}
    </div>
  )
}

// Dialog mit Fokusfalle (Review P4): Esc oder Klick neben den Dialog
// schließt ihn, der Fokus kehrt danach zum auslösenden Element zurück.
function Modal({ label, onClose, children, wide = false, role = 'dialog' }) {
  const ref = React.useRef(null)
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const prev = document.activeElement
    // Formulare setzen ihren Fokus selbst; sonst das erste Bedienelement.
    const t = setTimeout(() => {
      if (ref.current && !ref.current.contains(document.activeElement)) focusFirst(ref.current)
    }, 0)
    return () => {
      clearTimeout(t)
      try { if (prev && document.contains(prev)) prev.focus() } catch {}
    }
  }, [])
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current()
      return
    }
    trapTabKey(e, ref.current)
  }
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div
        ref={ref}
        className={`modal${wide ? ' modal-wide' : ''}`}
        role={role}
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

// Helles oder dunkles Design (Review P4, optional). Bei "Wie System" folgt
// die App einem Wechsel im Betriebssystem auch während sie läuft.
function ThemeSwitcher() {
  const [pref, setPref] = useState(() => loadThemePreference(window.localStorage))
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(pref, media ? media.matches : true)
    }
    apply()
    if (pref !== 'system' || !media) return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [pref])
  return (
    <div className="theme-switcher">
      <label htmlFor="theme-select">Darstellung</label>
      <select id="theme-select" value={pref} onChange={e => setPref(saveThemePreference(window.localStorage, e.target.value))}>
        {THEME_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

// Neue Bewerbung von überall: Buttons und Strg+N (Review P4).
const NewApplicationContext = React.createContext(() => {})
function useNewApplication() {
  return React.useContext(NewApplicationContext)
}

function NewApplicationModal({ onClose, onCreated }) {
  const [tags, setTags] = useState([])
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.listTags?.())
      .then(rows => { if (alive && Array.isArray(rows)) setTags(rows) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return (
    <Modal label="Neue Bewerbung" onClose={onClose} wide>
      <AddApplicationForm tagOptions={tags} onCreated={onCreated} onCancel={onClose} />
    </Modal>
  )
}

export default function App() {
  const [newAppOpen, setNewAppOpen] = useState(false)
  // Zähler: jede Erhöhung setzt den Fokus in die Suche der Bewerbungsliste.
  const [searchRequest, setSearchRequest] = useState(0)
  const [toasts, dispatchToast] = React.useReducer(toastReducer, [])
  const showToast = React.useCallback((message, kind = 'success') => {
    const toast = createToast(message, kind)
    dispatchToast({ type: 'add', toast })
    setTimeout(() => dispatchToast({ type: 'remove', id: toast.id }), toast.duration)
  }, [])
  const dismissToast = React.useCallback((id) => dispatchToast({ type: 'remove', id }), [])
  const [page, setPage] = useState('dashboard') // 'dashboard' | 'applications' | 'companies' | 'contacts' | 'actions' (Aktivitäten) | 'proof'
  // Bewerbung, deren Detailseite gerade offen ist (Review Punkt 12).
  const [detailId, setDetailId] = useState(null)
  const closeDetail = React.useCallback(() => setDetailId(null), [])
  const detailContext = React.useMemo(() => ({
    openDetail: (id) => {
      const n = Number(id)
      if (Number.isInteger(n) && n > 0) setDetailId(n)
    },
  }), [])
  const openNewApplication = React.useCallback(() => setNewAppOpen(true), [])

  // Strg+N und Strg+F gelten überall, solange kein Dialog offen ist.
  useEffect(() => {
    const onKey = (e) => {
      const action = shortcutFor(e)
      if (!action) return
      if (document.querySelector('.modal-backdrop')) return
      e.preventDefault()
      if (action === 'new-application') {
        setNewAppOpen(true)
      } else if (action === 'search') {
        setDetailId(null)
        setPage('applications')
        setSearchRequest(n => n + 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <ToastContext.Provider value={showToast}>
    <NewApplicationContext.Provider value={openNewApplication}>
    <DetailContext.Provider value={detailContext}>
    <div className="container">
      <div className="layout">
        <aside className="sidebar">
          <div className="nav-title">Navigation</div>
          <nav className="nav" aria-label="Hauptnavigation">
            <button className={`nav-item ${page==='dashboard'?'active':''}`} aria-current={page==='dashboard' ? 'page' : undefined} onClick={async ()=>{ try { await window.api.focusWindow?.() } catch {} ; setPage('dashboard'); setTimeout(()=>window.dispatchEvent(new Event('hardFocusReset')),10)}}>Dashboard</button>
            <button className={`nav-item ${page==='applications'?'active':''}`} aria-current={page==='applications' ? 'page' : undefined} onClick={async ()=>{ try { await window.api.focusWindow?.() } catch {} ; setPage('applications'); setTimeout(()=>window.dispatchEvent(new Event('hardFocusReset')),10)}}>Deine Bewerbungen</button>
            <button className={`nav-item ${page==='companies'?'active':''}`} aria-current={page==='companies' ? 'page' : undefined} onClick={()=>setPage('companies')}>Firmen</button>
            <button className={`nav-item ${page==='contacts'?'active':''}`} aria-current={page==='contacts' ? 'page' : undefined} onClick={()=>setPage('contacts')}>Kontakte</button>
            <button className={`nav-item ${page==='actions'?'active':''}`} aria-current={page==='actions' ? 'page' : undefined} onClick={()=>setPage('actions')}>Aktivitäten</button>
            <button className={`nav-item ${page==='proof'?'active':''}`} aria-current={page==='proof' ? 'page' : undefined} onClick={()=>setPage('proof')}>Nachweis</button>
          </nav>
          <ThemeSwitcher />
        </aside>
        <main className="content">
          {page === 'dashboard' && (
            <DashboardView />
          )}
          {page === 'applications' && (
            <ApplicationsPage onBack={() => setPage('dashboard')} searchRequest={searchRequest} />
          )}
          {page === 'companies' && (
            <CompaniesPage />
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
      {newAppOpen && (
        <NewApplicationModal
          onClose={() => setNewAppOpen(false)}
          onCreated={() => {
            setNewAppOpen(false)
            showToast('Bewerbung erstellt')
            // Dashboard-Kennzahlen und Listen neu laden
            window.dispatchEvent(new Event('statsChanged'))
          }}
        />
      )}
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
    </DetailContext.Provider>
    </NewApplicationContext.Provider>
    </ToastContext.Provider>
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
  const showToast = useToast()
  const [data, setData] = useState(null)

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

function DashboardView() {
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
      <OverviewPanel stats={stats} onNew={openNewApplication} />
    </>
  )
}

function ApplicationsPage({ onBack, searchRequest = 0 }) {
  const openDetail = useOpenDetail()
  const showToast = useToast()
  const openNewApplication = useNewApplication()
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

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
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
      message = 'Zugehörige Aktivitäten und Dokumente werden dabei ebenfalls gelöscht. Kontakte bleiben erhalten.'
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
        if (mounted) setError(userMessage(e))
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

  // Strg+F (in App ausgewertet) springt in die Suche, auch direkt nach dem
  // Seitenwechsel, sobald die Liste geladen ist.
  useEffect(() => {
    if (!searchRequest || loading) return
    try { searchRef.current?.focus(); searchRef.current?.select() } catch {}
  }, [searchRequest, loading])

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
          <button className="btn btn-primary" onClick={openNewApplication} title="Strg+N">Bewerbung eintragen</button>
          <button className="btn btn-ghost" onClick={onBack}>Zurück zum Dashboard</button>
        </div>
      </header>
      {loading && <p>Lädt…</p>}
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {!loading && !error && (
        apps.length === 0 ? (
          <EmptyState title="Noch keine Bewerbungen" text="Hier erscheinen alle Bewerbungen mit Status, Fristen und Nachweis-Angaben.">
            <button type="button" className="btn btn-primary" onClick={openNewApplication}>Erste Bewerbung eintragen</button>
          </EmptyState>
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
              <EmptyState title="Keine Treffer" text="Keine Bewerbung passt zu Suche und Filtern.">
                <button type="button" className="btn" onClick={() => setFilters({ ...DEFAULT_FILTERS })}>Filter zurücksetzen</button>
              </EmptyState>
            ) : (
            <table className="table">
              <thead>
                <tr>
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
                  const rowProps = {
                    className: 'row-clickable',
                    onClick: (e) => {
                      const tag = e.target.tagName.toLowerCase()
                      if (tag === 'button' || tag === 'a' || tag === 'select' || tag === 'option' || e.target.closest('button') || e.target.closest('a') || e.target.closest('select')) return
                      openDetail(a.id)
                    }
                  }
                  return (
                    <tr key={a.id} {...rowProps}>
                      <td>
                        {/* Per Tastatur erreichbar; der Klick auf die Zeile bleibt für die Maus. */}
                        <button type="button" className="link link-button row-link" onClick={() => openDetail(a.id)} aria-label={`Details zu ${applicationLabel(a)} öffnen`}>{a.company}</button>
                        {a.archived && <> <span className="badge">Archiviert</span></>}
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
                      <td><DateText value={a.applied_at} /></td>
                      <td><DateText value={a.created_at} primary="relative" /></td>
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
        <Modal label="Bewerbung bearbeiten" onClose={() => setEditItem(null)} wide>
          <EditApplicationForm
            item={editItem}
            tagOptions={tags}
            onCancel={() => setEditItem(null)}
            onSaved={async () => {
              setEditItem(null)
              showToast('Bewerbung aktualisiert')
              await reloadApps()
            }}
          />
        </Modal>
      )}

      {confirmItem && (
        <Modal label="Bewerbung löschen?" role="alertdialog" onClose={closeDeleteDialog}>
          <h2>Bewerbung löschen?</h2>
          <p>Möchtest du die Bewerbung „{confirmItem.company}“ wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.</p>
          {deleteImpact?.loading && <p>Prüfe zugehörige Aktivitäten und Kontakte…</p>}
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
                  showToast('Bewerbung gelöscht')
                  // Notify dashboard to refresh KPIs
                  try { window.dispatchEvent(new Event('statsChanged')) } catch {}
                  // Reset focus state after deletion
                  try { document.activeElement && document.activeElement.blur() } catch {}
                  try { await window.api.focusWindow?.() } catch {}
                  setTimeout(() => { window.dispatchEvent(new Event('hardFocusReset')) }, 10)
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

// Firmen für Auswahllisten; lädt bei jeder Datenänderung neu (Review Punkt 13).
function useCompanies() {
  const [companies, setCompanies] = useState([])
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const rows = await window.api?.listCompanies?.()
        if (alive) setCompanies(Array.isArray(rows) ? rows : [])
      } catch {
        if (alive) setCompanies([])
      }
    }
    load()
    window.addEventListener('statsChanged', load)
    return () => { alive = false; window.removeEventListener('statsChanged', load) }
  }, [])
  return companies
}

// Vorschläge für das Feld "Unternehmen": vorhandene Firmen werden über den
// Namen wiederverwendet, ein neuer Name legt eine neue Firma an.
function CompanyDatalist({ id }) {
  const companies = useCompanies()
  return (
    <datalist id={id}>
      {companies.map(c => <option key={c.id} value={c.name} />)}
    </datalist>
  )
}

function formatAddress(entity, prefix = '') {
  if (!entity) return []
  const street = entity[`${prefix}street`]
  const zipCity = [entity[`${prefix}zip`], entity[`${prefix}city`]].filter(Boolean).join(' ')
  return [street, zipCity].filter(Boolean)
}

function applicationLabel(app) {
  return `${app.company}${app.role ? ` (${app.role})` : ''}`
}

function ContactsPage() {
  const [contacts, setContacts] = useState([])
  const [applications, setApplications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)
  const openDetail = useOpenDetail()
  const flash = useToast()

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
      if (mountedRef.current) setError(userMessage(err))
    } finally {
      if (withSpinner && mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load(true)
    const onStatsChanged = () => { load(false) }
    window.addEventListener('statsChanged', onStatsChanged)
    return () => {
      mountedRef.current = false
      window.removeEventListener('statsChanged', onStatsChanged)
    }
  }, [load])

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
            onSaved={async () => {
              setShowForm(false)
              flash('Kontakt gespeichert')
              try { window.dispatchEvent(new Event('statsChanged')) } catch {}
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
            onSaved={async () => {
              setEditItem(null)
              flash('Kontakt aktualisiert')
              try { window.dispatchEvent(new Event('statsChanged')) } catch {}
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
                  setContacts(prev => prev.filter(x => x.id !== confirmItem.id))
                  flash('Kontakt gelöscht')
                  try { window.dispatchEvent(new Event('statsChanged')) } catch {}
                  try { await window.api.focusWindow?.() } catch {}
                  try { document.activeElement && document.activeElement.blur() } catch {}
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

function contactFormValues(item, fixedApplication) {
  return {
    companyId: item?.company_id ? String(item.company_id)
      : (fixedApplication?.company_id ? String(fixedApplication.company_id) : ''),
    applicationIds: item ? (item.application_ids || []) : (fixedApplication ? [fixedApplication.id] : []),
    name: item?.name || '',
    title: item?.title || '',
    email: item?.email || '',
    phone: item?.phone || '',
    linkedin: item?.linkedin || '',
  }
}

// Formular zum Anlegen (ohne item) und Bearbeiten eines Kontakts. Mit
// fixedApplication (Detailpanel) ist die Bewerbung fest vorgegeben.
function ContactForm({ item = null, applications = [], fixedApplication = null, onSaved, onCancel }) {
  const companies = useCompanies()
  const [form, setForm] = useState(() => contactFormValues(item, fixedApplication))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const nameRef = React.useRef(null)
  const idBase = React.useId()
  const fid = (name) => `${idBase}-${name}`

  useEffect(() => {
    setTimeout(() => { try { nameRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { nameRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  useEffect(() => { setForm(contactFormValues(item, fixedApplication)) }, [item, fixedApplication])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  function toggleApplication(id) {
    setForm(prev => ({
      ...prev,
      applicationIds: prev.applicationIds.includes(id)
        ? prev.applicationIds.filter(x => x !== id)
        : [...prev.applicationIds, id],
    }))
  }

  // Bewerbungen der gewählten Firma zuerst, dann alphabetisch.
  const selectedCompany = Number(form.companyId) || 0
  const sortedApplications = applications.slice().sort((a, b) => {
    const am = a.company_id === selectedCompany ? 0 : 1
    const bm = b.company_id === selectedCompany ? 0 : 1
    if (am !== bm) return am - bm
    return applicationLabel(a).localeCompare(applicationLabel(b), 'de-DE', { sensitivity: 'base' })
  })

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    const trimmedName = form.name.trim()
    if (!trimmedName) {
      setError('Name ist erforderlich')
      return
    }
    const trimmedLinked = form.linkedin.trim()
    if (trimmedLinked && !safeHttpUrl(trimmedLinked)) {
      setError('LinkedIn muss eine gültige http(s)-URL sein')
      return
    }
    const payload = {
      company_id: form.companyId ? Number(form.companyId) : null,
      application_ids: form.applicationIds,
      name: trimmedName,
      title: form.title.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      linkedin: trimmedLinked,
    }
    try {
      setSubmitting(true)
      if (item) await window.api.updateContact({ id: item.id, ...payload })
      else await window.api.createContact(payload)
      if (!item) setForm(contactFormValues(null, fixedApplication))
      onSaved && onSaved()
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">{item ? 'Kontakt bearbeiten' : 'Neuer Kontakt'}</h2>
        <p className="panel-subtitle">
          {fixedApplication
            ? `Wird mit „${applicationLabel(fixedApplication)}“ verknüpft.`
            : 'Ordne die Person einer Firma zu und verknüpfe sie mit beliebig vielen Bewerbungen.'}
        </p>
      </div>
      <div className="form-grid">
        <div className="form-row">
          <label htmlFor={fid('name')}>Name*:</label>
          <input id={fid('name')} ref={nameRef} name="name" value={form.name} onChange={onChange} placeholder="z. B. Alex Doe" required />
        </div>
        <div className="form-row">
          <label htmlFor={fid('companyId')}>Firma:</label>
          <select id={fid('companyId')} name="companyId" value={form.companyId} onChange={onChange}>
            <option value="">Ohne Firma</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('title')}>Position:</label>
          <input id={fid('title')} name="title" value={form.title} onChange={onChange} placeholder="z. B. Recruiter" />
        </div>
        <div className="form-row">
          <label htmlFor={fid('email')}>E-Mail:</label>
          <input id={fid('email')} type="email" name="email" value={form.email} onChange={onChange} placeholder="alex@example.com" />
        </div>
        <div className="form-row">
          <label htmlFor={fid('phone')}>Telefon:</label>
          <input id={fid('phone')} type="tel" name="phone" value={form.phone} onChange={onChange} placeholder="+49 ..." />
        </div>
        <div className="form-row">
          <label htmlFor={fid('linkedin')}>LinkedIn:</label>
          <input id={fid('linkedin')} name="linkedin" value={form.linkedin} onChange={onChange} placeholder="https://www.linkedin.com/in/..." />
        </div>
        {!fixedApplication && (
          <fieldset className="form-row full checkbox-list">
            <legend>Bewerbungen</legend>
            {sortedApplications.length === 0 ? (
              <p className="panel-subtitle">Noch keine Bewerbungen vorhanden.</p>
            ) : sortedApplications.map(app => (
              <label key={app.id} htmlFor={fid(`app-${app.id}`)}>
                <input
                  id={fid(`app-${app.id}`)}
                  type="checkbox"
                  checked={form.applicationIds.includes(app.id)}
                  onChange={() => toggleApplication(app.id)}
                />
                {applicationLabel(app)}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert…' : 'Kontakt speichern'}
        </button>
      </div>
    </form>
  )
}

// --- Firmen (Review Punkt 13) ------------------------------------------------

function CompaniesPage() {
  const [companies, setCompanies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editItem, setEditItem] = useState(null)
  const [confirmItem, setConfirmItem] = useState(null)
  const [deleteError, setDeleteError] = useState(null)
  const flash = useToast()

  const load = React.useCallback(async () => {
    try {
      const rows = await window.api?.listCompanies?.()
      setCompanies(Array.isArray(rows) ? rows : [])
      setError(null)
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener('statsChanged', load)
    return () => window.removeEventListener('statsChanged', load)
  }, [load])

  const changed = (message) => {
    flash(message)
    try { window.dispatchEvent(new Event('statsChanged')) } catch {}
  }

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
            onSaved={() => { setShowForm(false); changed('Firma gespeichert') }}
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
            onSaved={() => { setEditItem(null); changed('Firma aktualisiert') }}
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
                  changed('Firma gelöscht')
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

const COMPANY_FORM_FIELDS = ['name', 'street', 'zip', 'city', 'website', 'notes']

function companyFormValues(item) {
  const out = {}
  for (const name of COMPANY_FORM_FIELDS) out[name] = item?.[name] || ''
  return out
}

function CompanyForm({ item = null, onSaved, onCancel }) {
  const [form, setForm] = useState(() => companyFormValues(item))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const idBase = React.useId()
  const fid = (name) => `${idBase}-${name}`
  const nameRef = React.useRef(null)

  useEffect(() => { setForm(companyFormValues(item)) }, [item])
  useEffect(() => { setTimeout(() => { try { nameRef.current?.focus() } catch {} }, 0) }, [])

  function onChange(e) {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!form.name.trim()) {
      setError('Name ist erforderlich')
      return
    }
    if (form.website.trim() && !safeHttpUrl(form.website.trim())) {
      setError('Website muss eine gültige http(s)-URL sein')
      return
    }
    const payload = {}
    for (const name of COMPANY_FORM_FIELDS) payload[name] = form[name].trim()
    try {
      setSubmitting(true)
      if (item) await window.api.updateCompany({ id: item.id, ...payload })
      else await window.api.createCompany(payload)
      onSaved && onSaved()
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const text = (name, label, opts = {}) => (
    <div className={`form-row${opts.full ? ' full' : ''}`}>
      <label htmlFor={fid(name)}>{label}:</label>
      <input id={fid(name)} ref={name === 'name' ? nameRef : undefined} name={name} value={form[name]} onChange={onChange} placeholder={opts.placeholder} required={opts.required} />
    </div>
  )

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">{item ? 'Firma bearbeiten' : 'Neue Firma'}</h2>
        <p className="panel-subtitle">
          {item ? 'Ein neuer Name gilt auch für alle Bewerbungen dieser Firma.' : 'Die Anschrift wird für den Nachweis verwendet, wenn eine Bewerbung keine eigene hat.'}
        </p>
      </div>
      <div className="form-grid">
        {text('name', 'Name*', { required: true, placeholder: 'z. B. Muster GmbH' })}
        {text('website', 'Website', { placeholder: 'https://…' })}
        {text('street', 'Straße und Hausnummer', { full: true })}
        {text('zip', 'PLZ')}
        {text('city', 'Ort')}
        <div className="form-row full">
          <label htmlFor={fid('notes')}>Notizen:</label>
          <textarea id={fid('notes')} name="notes" value={form.notes} onChange={onChange} rows={3} />
        </div>
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Speichert…' : 'Firma speichern'}
        </button>
      </div>
    </form>
  )
}

// Verknüpft einen vorhandenen Kontakt mit einer Bewerbung (Detailpanel).
// Kontakte derselben Firma stehen oben.
function LinkContactForm({ application, linkedIds, onLinked, onCancel }) {
  const [contacts, setContacts] = useState(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const selectId = React.useId()

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const rows = await window.api?.listContacts?.()
        if (alive) setContacts(Array.isArray(rows) ? rows : [])
      } catch (err) {
        if (alive) setError(userMessage(err))
      }
    })()
    return () => { alive = false }
  }, [])

  const candidates = (contacts || []).filter(c => !linkedIds.includes(c.id))
  const sameCompany = candidates.filter(c => c.company_id && c.company_id === application.company_id)
  const others = candidates.filter(c => !(c.company_id && c.company_id === application.company_id))
  const optionLabel = (c) => `${c.name}${c.company_name ? ` (${c.company_name})` : ''}`

  async function onSubmit(e) {
    e.preventDefault()
    setError(null)
    const contact = candidates.find(c => String(c.id) === selected)
    if (!contact) {
      setError('Bitte einen Kontakt auswählen')
      return
    }
    try {
      setSubmitting(true)
      await window.api.linkContact(contact.id, application.id)
      onLinked && onLinked(contact.name)
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">Vorhandenen Kontakt verknüpfen</h2>
        <p className="panel-subtitle">Zum Beispiel eine Recruiterin, die mehrere Stellen betreut.</p>
      </div>
      {contacts === null && !error && <p>Lädt…</p>}
      {contacts !== null && candidates.length === 0 && <p className="panel-subtitle">Es gibt keine weiteren Kontakte.</p>}
      {candidates.length > 0 && (
        <div className="form-grid">
          <div className="form-row full">
            <label htmlFor={selectId}>Kontakt:</label>
            <select id={selectId} value={selected} onChange={e => setSelected(e.target.value)} autoFocus>
              <option value="">Bitte auswählen</option>
              {sameCompany.length > 0 && (
                <optgroup label={`Bei ${application.company}`}>
                  {sameCompany.map(c => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label="Weitere Kontakte">
                  {others.map(c => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}
                </optgroup>
              )}
            </select>
          </div>
        </div>
      )}
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        <button className="btn btn-primary" type="submit" disabled={submitting || candidates.length === 0}>
          {submitting ? 'Verknüpft…' : 'Verknüpfen'}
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
  const [showForm, setShowForm] = useState(false);
  const showToast = useToast();
  const openNewApplication = useNewApplication();
  const [editItem, setEditItem] = useState(null);
  const [confirmItem, setConfirmItem] = useState(null);
  const [typeFilter, setTypeFilter] = useState('');
  const typeOptions = useActivityTypeOptions();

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
      if (mountedRef.current) setError(userMessage(err));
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
            onSaved={async () => {
              setShowForm(false);
              showToast('Aktivität gespeichert');
              await load(false);
              try { window.dispatchEvent(new Event('statsChanged')); } catch {}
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
            onSaved={async () => {
              setEditItem(null);
              showToast('Aktivität aktualisiert');
              await load(false);
              try { window.dispatchEvent(new Event('statsChanged')); } catch {}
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
                  setActivities(prev => prev.filter(a => a.id !== confirmItem.id));
                  showToast('Aktivität gelöscht');
                  await load(false);
                  try { window.dispatchEvent(new Event('statsChanged')); } catch {}
                  try { await window.api.focusWindow?.(); } catch {}
                  try { document.activeElement && document.activeElement.blur(); } catch {}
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

// Aktivitätstypen (Quelle: src/activityTypes.js, per IPC). Diese Liste greift
// nur, falls der Main-Prozess nicht antwortet.
const DEFAULT_ACTIVITY_TYPE_OPTIONS = [
  { value: 'phone_interview', label: 'Telefoninterview' },
  { value: 'interview', label: 'Vorstellungsgespräch' },
  { value: 'assessment', label: 'Assessment' },
  { value: 'follow_up', label: 'Nachfassen' },
  { value: 'acknowledgement', label: 'Eingangsbestätigung' },
  { value: 'rejection', label: 'Absage erhalten' },
  { value: 'other', label: 'Sonstiges' },
]

function useActivityTypeOptions() {
  const [options, setOptions] = useState(DEFAULT_ACTIVITY_TYPE_OPTIONS)
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getActivityTypeOptions?.())
      .then(o => { if (alive && Array.isArray(o) && o.length) setOptions(o) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return options
}

// Anzeigetext einer Aktivität; type_label kommt aus der Datenbank.
function activityLabel(act, options = DEFAULT_ACTIVITY_TYPE_OPTIONS) {
  if (!act) return ''
  if (act.type_label) return act.type_label
  if (act.type === 'other' && act.type_detail) return act.type_detail
  return (options.find(o => o.value === act.type) || {}).label || act.type || ''
}

function activityFormState(item, applications) {
  return {
    applicationId: item?.application_id
      ? String(item.application_id)
      : (applications.length ? String(applications[0].id) : ''),
    type: item?.type || '',
    typeDetail: item?.type_detail || '',
    date: item ? toDateTimeLocalValue(item.date) : '',
    location: item?.location || '',
    participants: item?.participants || '',
    outcome: item?.outcome || '',
    notes: item?.notes || '',
  }
}

// Formular zum Erfassen (ohne item) und Bearbeiten (mit item) einer Aktivität.
function ActivityForm({ applications, item = null, onCancel, onSaved }) {
  const typeOptions = useActivityTypeOptions()
  const isEdit = Boolean(item)
  const [form, setForm] = useState(() => activityFormState(item, applications))
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const typeRef = React.useRef(null)
  const idBase = React.useId()
  const fid = (name) => `${idBase}-activity-${name}`

  useEffect(() => {
    setTimeout(() => { try { typeRef.current?.focus() } catch {} }, 0)
    const onHardFocus = () => { try { typeRef.current?.focus() } catch {} }
    window.addEventListener('hardFocusReset', onHardFocus)
    return () => window.removeEventListener('hardFocusReset', onHardFocus)
  }, [])

  useEffect(() => {
    if (item) setForm(activityFormState(item, applications))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item])

  useEffect(() => {
    if (isEdit || !applications.length) return
    setForm(prev => (prev.applicationId ? prev : { ...prev, applicationId: String(applications[0].id) }))
  }, [applications, isEdit])

  function onChange(event) {
    const { name, value } = event.target
    setForm(prev => ({ ...prev, [name]: value }))
  }

  async function onSubmit(event) {
    event.preventDefault()
    setError(null)
    if (!applications.length) {
      setError('Bitte zuerst eine Bewerbung anlegen')
      return
    }
    if (!form.applicationId) {
      setError('Bitte eine Bewerbung auswählen')
      return
    }
    if (!typeOptions.some(o => o.value === form.type)) {
      setError('Bitte eine Art auswählen')
      return
    }
    const dateValue = form.date.trim()
    let isoDate = null
    if (dateValue) {
      const parsed = new Date(dateValue)
      if (Number.isNaN(parsed.getTime())) {
        setError('Bitte gültiges Datum angeben')
        return
      }
      isoDate = parsed.toISOString()
    }
    const text = name => form[name].trim() || null
    const payload = {
      applicationId: Number(form.applicationId),
      type: form.type,
      typeDetail: form.type === 'other' ? text('typeDetail') : null,
      date: isoDate,
      location: text('location'),
      participants: text('participants'),
      outcome: text('outcome'),
      notes: text('notes'),
    }
    try {
      setSubmitting(true)
      if (isEdit) {
        await window.api.updateActivity({ id: item.id, ...payload })
      } else {
        await window.api.createActivity(payload)
        setForm(prev => ({ ...activityFormState(null, applications), applicationId: prev.applicationId }))
      }
      onSaved && onSaved()
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="panel-header">
        <h2 className="panel-title">{isEdit ? 'Aktivität bearbeiten' : 'Neue Aktivität'}</h2>
        <p className="panel-subtitle">
          {isEdit ? 'Passe die Details deiner Aktivität an.' : 'Dokumentiere einen Schritt in deinem Bewerbungsprozess.'}
        </p>
      </div>
      <div className="form-grid">
        <div className="form-row full">
          <label htmlFor={fid('application')}>Bewerbung*:</label>
          <select
            id={fid('application')}
            name="applicationId"
            value={form.applicationId}
            onChange={onChange}
            disabled={!applications.length}
            required
          >
            <option value="">Bitte auswählen</option>
            {applications.map(app => (
              <option key={app.id} value={app.id}>{app.company}{app.role ? ` (${app.role})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('type')}>Art*:</label>
          <select
            id={fid('type')}
            ref={typeRef}
            name="type"
            value={form.type}
            onChange={onChange}
            required
          >
            <option value="">Bitte auswählen</option>
            {typeOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={fid('date')}>Datum:</label>
          <input
            id={fid('date')}
            type="datetime-local"
            name="date"
            value={form.date}
            onChange={onChange}
          />
        </div>
        {form.type === 'other' && (
          <div className="form-row full">
            <label htmlFor={fid('type-detail')}>Bezeichnung:</label>
            <input
              id={fid('type-detail')}
              name="typeDetail"
              value={form.typeDetail}
              onChange={onChange}
              maxLength={500}
              placeholder="z. B. Probearbeit"
            />
          </div>
        )}
        <div className="form-row">
          <label htmlFor={fid('location')}>Ort/Link:</label>
          <input
            id={fid('location')}
            name="location"
            value={form.location}
            onChange={onChange}
            maxLength={500}
            placeholder="Adresse oder Link zum Videocall"
          />
        </div>
        <div className="form-row">
          <label htmlFor={fid('participants')}>Teilnehmer:</label>
          <input
            id={fid('participants')}
            name="participants"
            value={form.participants}
            onChange={onChange}
            maxLength={500}
            placeholder="z. B. Frau Meier (HR), Teamleitung"
          />
        </div>
        <div className="form-row full">
          <label htmlFor={fid('outcome')}>Ergebnis:</label>
          <input
            id={fid('outcome')}
            name="outcome"
            value={form.outcome}
            onChange={onChange}
            maxLength={500}
            placeholder="z. B. Einladung zur zweiten Runde"
          />
        </div>
        <div className="form-row full">
          <label htmlFor={fid('notes')}>Notizen:</label>
          <textarea
            id={fid('notes')}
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
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>
        )}
        <button className="btn btn-primary" type="submit" disabled={submitting || !applications.length}>
          {submitting ? 'Speichert…' : 'Aktivität speichern'}
        </button>
      </div>
    </form>
  )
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
      setError(userMessage(err))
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

// Datum in de-DE mit relativer Angabe (Review P4). primary="relative"
// zeigt "vor 3 Tagen" und das genaue Datum als Tooltip.
function DateText({ value, primary = 'absolute' }) {
  const absolute = formatDateTime(value)
  if (!absolute) return null
  const relative = formatRelative(value)
  if (primary === 'relative') {
    return <time dateTime={machineDate(value)} title={absolute}>{relative}</time>
  }
  return (
    <time dateTime={machineDate(value)} title={relative}>
      {absolute}{relative && <span className="date-relative"> · {relative}</span>}
    </time>
  )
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
      <p className="form-row full panel-subtitle">Die Anschrift nur eintragen, wenn sie von der Anschrift der Firma abweicht (z. B. Niederlassung). Sonst gilt die Firmenanschrift von der Seite „Firmen“.</p>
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

function AddApplicationForm({ onCreated, onCancel, tagOptions = [] }) {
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
    const invalid = validateApplicationForm(form, statusOptions)
    if (invalid) {
      setError(invalid)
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
      setError(userMessage(err))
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
          <label htmlFor="new-app-company">Unternehmen*:</label>
          <input id="new-app-company" ref={companyRef} placeholder="z. B. OpenAI" name="company" value={form.company} onChange={onChange} list="company-options-new" autoComplete="off" required />
          <CompanyDatalist id="company-options-new" />
        </div>
        <div className="form-row">
          <label htmlFor="new-app-role">Rolle:</label>
          <input id="new-app-role" placeholder="z. B. Software Engineer (leer bei Initiativbewerbung)" name="role" value={form.role} onChange={onChange} />
        </div>
        <div className="form-row">
          <label htmlFor="new-app-status">Status*:</label>
          <select id="new-app-status" name="status" value={form.status} onChange={onChange} required>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="new-app-url">URL:</label>
          <input id="new-app-url" type="url" placeholder="https://..." name="url" value={form.url} onChange={onChange} pattern="https?://.*" title="Gültige URL beginnend mit http:// oder https://" />
        </div>
        <div className="form-row full">
          <label htmlFor="new-app-notes">Notizen:</label>
          <textarea id="new-app-notes" placeholder="Optionale Notizen" name="notes" value={form.notes} onChange={onChange} rows={4} />
        </div>
        <TagField id="new-app-tags" value={form.tags} onChange={onChange} options={tagOptions} />
        <ApplicationExtraFields form={form} onChange={onChange} options={fieldOptions} idPrefix="new-app" showArchived={false} />
      </div>
      <div className="form-actions">
        {error && <div className="form-error">{error}</div>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={submitting}>Abbrechen</button>}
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
    const invalid = validateApplicationForm(form, statusOptions)
    if (invalid) {
      setError(invalid)
      return
    }
    try {
      setSubmitting(true)
      await window.api.updateApplication({
        id: item.id,
        company: form.company,
        // Leerer String leert die Rolle (sie ist freiwillig).
        role: form.role,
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
      setError(userMessage(err))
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
          <label htmlFor={`edit-app-${item.id}-company`}>Unternehmen*:</label>
          <input id={`edit-app-${item.id}-company`} ref={companyRef} name="company" value={form.company} onChange={onChange} list="company-options-edit" autoComplete="off" required />
          <CompanyDatalist id="company-options-edit" />
        </div>
        <div className="form-row">
          <label htmlFor={`edit-app-${item.id}-role`}>Rolle:</label>
          <input id={`edit-app-${item.id}-role`} name="role" value={form.role} onChange={onChange} />
        </div>
        <div className="form-row">
          <label htmlFor={`edit-app-${item.id}-status`}>Status*:</label>
          <select id={`edit-app-${item.id}-status`} name="status" value={form.status} onChange={onChange} required>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor={`edit-app-${item.id}-url`}>URL:</label>
          <input id={`edit-app-${item.id}-url`} name="url" value={form.url} onChange={onChange} />
        </div>
        <div className="form-row full">
          <label htmlFor={`edit-app-${item.id}-notes`}>Notizen:</label>
          <textarea id={`edit-app-${item.id}-notes`} name="notes" value={form.notes} onChange={onChange} rows={4} />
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
  const [form, setForm] = useState(null) // null | 'activity' | 'contact' | 'link'
  const showToast = useToast()
  const statusOptions = useStatusOptions()
  const fieldOptions = useApplicationFieldOptions()
  const closeRef = React.useRef(null)
  const drawerRef = React.useRef(null)
  const formRef = React.useRef(form)
  formRef.current = form

  const load = React.useCallback(async () => {
    try {
      const full = await window.api.getApplicationFull(applicationId)
      setData(full || null)
      setError(null)
    } catch (err) {
      setError(userMessage(err))
    } finally {
      setLoading(false)
    }
  }, [applicationId])

  useEffect(() => {
    setLoading(true)
    setForm(null)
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
  const company = data?.company || null
  const otherApplications = Array.isArray(data?.other_applications) ? data.other_applications : []
  const openDetail = useOpenDetail()
  const tags = (Array.isArray(data?.tags) ? data.tags : []).map(t => t?.name).filter(Boolean)

  const saved = (message) => {
    setForm(null)
    showToast(message)
    // lädt Panel, Listen und Dashboard neu
    try { window.dispatchEvent(new Event('statsChanged')) } catch {}
  }

  // Eigene (abweichende) Anschrift der Bewerbung, sonst die der Firma.
  const ownAddress = formatAddress(a, 'employer_')
  const address = ownAddress.length ? ownAddress : formatAddress(company)

  async function unlinkContact(contact) {
    try {
      await window.api.unlinkContact(contact.id, a.id)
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
              <Timeline entries={timeline} />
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

// Dokumente pro Bewerbung (Review Punkt 14). Der Renderer kennt nur IDs; die
// Dateien wählt, kopiert und öffnet der Main-Prozess.
const DEFAULT_DOCUMENT_KINDS = [
  { value: 'cover_letter', label: 'Anschreiben' },
  { value: 'cv', label: 'Lebenslauf' },
  { value: 'job_ad', label: 'Stellenanzeige' },
  { value: 'certificate', label: 'Zeugnis / Nachweis' },
  { value: 'other', label: 'Sonstiges' },
]

function useDocumentKinds() {
  const [kinds, setKinds] = useState(DEFAULT_DOCUMENT_KINDS)
  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const list = await window.api?.getDocumentKinds?.()
        if (mounted && Array.isArray(list) && list.length) setKinds(list)
      } catch {}
    }
    load()
    return () => { mounted = false }
  }, [])
  return kinds
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}

function DocumentsSection({ application, documents, onChanged, onError }) {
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
      if (count > 0) onChanged(count === 1 ? 'Dokument angehängt' : `${count} Dokumente angehängt`)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function changeKind(doc, value) {
    await run(async () => {
      await window.api.updateDocument({ id: doc.id, kind: value })
      onChanged('Art geändert')
    })
  }

  async function remove(doc) {
    setConfirmId(null)
    await run(async () => {
      await window.api.deleteDocument(doc.id)
      onChanged(`„${doc.original_name}“ entfernt`)
    })
  }

  async function saveAdText(e) {
    e.preventDefault()
    await run(async () => {
      await window.api.updateApplication({ id: application.id, job_ad_text: adText })
      onChanged('Anzeigentext gespeichert')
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

// Kontaktlinks nur aus geprüften Werten (safeMailto, safeTel).
function ContactPhone({ value }) {
  if (!value) return null
  const tel = safeTel(value)
  return tel ? <a className="link" href={tel}>{value}</a> : <span>{value}</span>
}

function ContactMail({ value }) {
  if (!value) return null
  const mail = safeMailto(value)
  return mail ? <a className="link" href={mail}>{value}</a> : <span>{value}</span>
}
