import React, { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { dataReducer, initialDataState, needsLoad, dayKey } from '../src/dataStore.mjs'
import { userMessage } from '../src/userMessage.mjs'

// Store für Listen und Kennzahlen (Logik in src/dataStore.mjs).
//
//   const { data, loading, error } = useResource('applications')
//   const { changed, removeItem } = useDataActions()
//   changed('contact')   // nach dem Speichern: betroffene Listen neu laden
//
// Ersetzt das frühere window-Event "statsChanged", bei dem jede Seite nach
// jeder Änderung alles neu geladen hat.

const LOADERS = {
  applications: () => window.api?.listApplications?.(),
  tags: () => window.api?.listTags?.(),
  companies: () => window.api?.listCompanies?.(),
  contacts: () => window.api?.listContacts?.(),
  activities: () => window.api?.listActivities?.(),
  stats: () => window.api?.getDashboardStats?.(),
  goal: () => window.api?.getMonthlyGoal?.(),
  reminders: () => window.api?.getReminders?.(),
  proofs: () => window.api?.listProofSubmissions?.(),
  proofStatus: () => window.api?.getProofStatus?.(),
}

// Listen kommen immer als Array an, auch wenn die API fehlt.
const LIST_RESOURCES = new Set(['applications', 'tags', 'companies', 'contacts', 'activities', 'proofs', 'proofStatus'])

const StateContext = React.createContext(null)
const ActionsContext = React.createContext(null)

export function DataProvider({ children }) {
  const [state, dispatch] = useReducer(dataReducer, undefined, initialDataState)
  const requestRef = useRef(0)
  // Laufende Anfragen: zeigen zwei Bildschirme dieselbe Liste, wird sie nur
  // einmal geladen.
  const pendingRef = useRef(new Set())

  const load = useCallback(async (name) => {
    if (pendingRef.current.has(name)) return
    pendingRef.current.add(name)
    const request = ++requestRef.current
    dispatch({ type: 'load/start', name, request })
    try {
      const result = await LOADERS[name]()
      const data = LIST_RESOURCES.has(name) ? (Array.isArray(result) ? result : []) : (result ?? null)
      dispatch({ type: 'load/done', name, request, data })
    } catch (err) {
      dispatch({ type: 'load/error', name, request, error: userMessage(err) })
    } finally {
      pendingRef.current.delete(name)
    }
  }, [])

  // Erinnerungen, Monatsziel und Kennzahlen hängen vom heutigen Datum. Bleibt
  // die App über Nacht offen, wären sie sonst von gestern. Neu laden, wenn das
  // Fenster den Fokus bekommt und wenn der Tag wechselt (Prüfung jede Minute).
  useEffect(() => {
    const refresh = () => dispatch({ type: 'changed', kind: 'time' })
    let today = dayKey()
    const onFocus = () => { today = dayKey(); refresh() }
    const onVisible = () => { if (document.visibilityState === 'visible') onFocus() }
    const timer = setInterval(() => {
      const now = dayKey()
      if (now !== today) { today = now; refresh() }
    }, 60 * 1000)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const actions = useMemo(() => ({
    load,
    changed: (kind) => dispatch({ type: 'changed', kind }),
    removeItem: (name, id) => dispatch({ type: 'remove', name, id }),
  }), [load])

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>
        {children}
      </StateContext.Provider>
    </ActionsContext.Provider>
  )
}

export function useDataActions() {
  return React.useContext(ActionsContext)
}

// Liefert eine Liste aus dem Store und lädt sie, solange sie angezeigt wird
// und noch fehlt oder veraltet ist. Mehrere Bildschirme teilen sich dieselbe
// Anfrage, weil needsLoad während des Ladens false liefert.
export function useResource(name) {
  const state = React.useContext(StateContext)
  const { load } = React.useContext(ActionsContext)
  const res = state.resources[name]
  const due = needsLoad(res)
  useEffect(() => {
    if (due) load(name)
  }, [due, name, load])
  return {
    data: res.data,
    loading: !res.loaded && !res.error,
    error: res.loaded ? null : res.error,
  }
}

// Zähler, der bei jeder Änderung steigt, welche die Detailseite betrifft.
export function useDetailVersion() {
  return React.useContext(StateContext).detailVersion
}
