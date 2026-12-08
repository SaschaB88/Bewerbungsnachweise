import React, { useEffect, useState } from 'react'
import { createToast, toastReducer } from '../src/toasts.mjs'
import { shortcutFor } from '../src/shortcuts.mjs'
import { DataProvider } from './DataStore.jsx'
import { DetailContext, NewApplicationContext, ToastContext } from './appContext.js'
import ToastRegion from './components/ToastRegion.jsx'
import ThemeSwitcher from './components/ThemeSwitcher.jsx'
import NewApplicationModal from './components/NewApplicationModal.jsx'
import ApplicationDetailPanel from './components/ApplicationDetailPanel.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import ApplicationsPage from './pages/ApplicationsPage.jsx'
import CompaniesPage from './pages/CompaniesPage.jsx'
import ContactsPage from './pages/ContactsPage.jsx'
import ActivitiesPage from './pages/ActivitiesPage.jsx'
import ProofPage from './pages/ProofPage.jsx'
import DataPage from './pages/DataPage.jsx'

// Rahmen der App: Navigation, Seitenwechsel, Tastenkürzel, Toasts, Dialog
// "Neue Bewerbung" und Detailseite. Seiten liegen in pages/, wiederverwendbare
// Bausteine in components/, Formulare in forms/.

export default function App() {
  return (
    <DataProvider>
      <AppShell />
    </DataProvider>
  )
}

function AppShell() {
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
  const [page, setPage] = useState('dashboard') // 'dashboard' | 'applications' | 'companies' | 'contacts' | 'actions' (Aktivitäten) | 'proof' | 'data' (Datensicherung)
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
            <button className={`nav-item ${page==='dashboard'?'active':''}`} aria-current={page==='dashboard' ? 'page' : undefined} onClick={()=>setPage('dashboard')}>Dashboard</button>
            <button className={`nav-item ${page==='applications'?'active':''}`} aria-current={page==='applications' ? 'page' : undefined} onClick={()=>setPage('applications')}>Deine Bewerbungen</button>
            <button className={`nav-item ${page==='companies'?'active':''}`} aria-current={page==='companies' ? 'page' : undefined} onClick={()=>setPage('companies')}>Firmen</button>
            <button className={`nav-item ${page==='contacts'?'active':''}`} aria-current={page==='contacts' ? 'page' : undefined} onClick={()=>setPage('contacts')}>Kontakte</button>
            <button className={`nav-item ${page==='actions'?'active':''}`} aria-current={page==='actions' ? 'page' : undefined} onClick={()=>setPage('actions')}>Aktivitäten</button>
            <button className={`nav-item ${page==='proof'?'active':''}`} aria-current={page==='proof' ? 'page' : undefined} onClick={()=>setPage('proof')}>Nachweis</button>
            <button className={`nav-item ${page==='data'?'active':''}`} aria-current={page==='data' ? 'page' : undefined} onClick={()=>setPage('data')}>Datensicherung</button>
          </nav>
          <ThemeSwitcher />
        </aside>
        <main className="content" tabIndex={-1}>
          {page === 'dashboard' && (
            <DashboardPage onOpenProof={() => setPage('proof')} />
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
            <ActivitiesPage />
          )}
          {page === 'proof' && (
            <ProofPage />
          )}
          {page === 'data' && (
            <DataPage toast={showToast} />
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
