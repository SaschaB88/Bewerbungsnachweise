// Gemeinsamer Datenstand des Renderers (Review: Datenfluss).
//
// Statt dass jede Seite ihre Listen selbst lädt und nach jeder Änderung über
// ein globales "statsChanged"-Event alles neu holt, liegen die Listen einmal
// in einem Store (React Context + useReducer, siehe renderer/DataStore.jsx).
// Eine Änderung meldet nur, WAS sich geändert hat; neu geladen werden nur die
// davon betroffenen Listen, und davon nur die, die gerade angezeigt werden.
// Alles andere wird als veraltet markiert und beim nächsten Anzeigen geladen.
//
// Diese Datei enthält nur die reine Logik (ohne React und ohne window.api),
// damit die Node-Tests sie prüfen können.

// Listen und Kennzahlen, die der Store verwaltet.
export const RESOURCES = [
  'applications', 'tags', 'companies', 'contacts', 'activities',
  'stats', 'goal', 'reminders', 'proofs', 'proofStatus',
]

// Welche Daten eine Änderung betrifft. 'detail' steht für die offene
// Detailseite einer Bewerbung.
// - Bewerbung: Firmen entstehen über den Namen, Zähler und Bezeichnungen in
//   Kontakten und Aktivitäten hängen an der Bewerbung, beim Löschen gehen
//   Aktivitäten mit.
// - Firma: Firmenname steht in Bewerbungen und Kontakten.
// - Kontakt: Kontaktzahl der Firma.
// - Aktivität: Termine, Nachfass-Hinweis in der Liste, Kennzahlen.
export const AFFECTS = {
  application: ['applications', 'tags', 'companies', 'contacts', 'activities', 'stats', 'goal', 'reminders', 'proofStatus', 'detail'],
  company: ['companies', 'applications', 'contacts', 'detail'],
  contact: ['contacts', 'companies', 'detail'],
  activity: ['activities', 'applications', 'stats', 'reminders', 'detail'],
  document: ['detail'],
  // Ein Nachweis wurde exportiert: Historie, Kennzeichen an den Bewerbungen
  // und der Dashboard-Hinweis ändern sich.
  proof: ['proofs', 'proofStatus', 'applications', 'detail'],
  settings: ['goal'],
  // Zeit vergangen (Tageswechsel, Fenster wieder im Fokus): alles, was vom
  // heutigen Datum abhängt, ist möglicherweise veraltet.
  time: ['stats', 'goal', 'reminders', 'proofStatus'],
  // Wiederherstellen einer Sicherung ersetzt alles.
  restore: [...RESOURCES, 'detail'],
}

export function affectedBy(kind) {
  const list = AFFECTS[kind]
  if (!list) throw new Error(`Unbekannte Änderung: ${kind}`)
  return list
}

const EMPTY_RESOURCE = Object.freeze({ data: null, loaded: false, loading: false, stale: false, error: null, request: 0 })

export function initialDataState() {
  const resources = {}
  for (const name of RESOURCES) resources[name] = EMPTY_RESOURCE
  return { resources, detailVersion: 0 }
}

function updateResource(state, name, patch) {
  const current = state.resources[name]
  if (!current) return state
  return { ...state, resources: { ...state.resources, [name]: { ...current, ...patch } } }
}

// Aktionen:
//   { type: 'load/start', name, request }   – Laden beginnt (request: laufende Nummer)
//   { type: 'load/done', name, request, data }
//   { type: 'load/error', name, request, error }
//   { type: 'changed', kind }                – Daten wurden geändert (siehe AFFECTS)
//   { type: 'remove', name, id }             – Eintrag sofort aus einer Liste nehmen
// Antworten älterer Anfragen (request kleiner als die zuletzt gestartete)
// werden verworfen, damit ein langsamer Ladevorgang keinen neueren überschreibt.
export function dataReducer(state, action) {
  switch (action.type) {
    case 'load/start':
      return updateResource(state, action.name, { loading: true, stale: false, request: action.request })
    case 'load/done': {
      const res = state.resources[action.name]
      if (!res || action.request !== res.request) return state
      return updateResource(state, action.name, { data: action.data, loaded: true, loading: false, error: null })
    }
    case 'load/error': {
      const res = state.resources[action.name]
      if (!res || action.request !== res.request) return state
      return updateResource(state, action.name, { loading: false, error: action.error })
    }
    case 'changed': {
      let next = state
      for (const name of affectedBy(action.kind)) {
        if (name === 'detail') next = { ...next, detailVersion: next.detailVersion + 1 }
        else if (next.resources[name].loaded || next.resources[name].loading) next = updateResource(next, name, { stale: true })
      }
      return next
    }
    case 'remove': {
      const res = state.resources[action.name]
      if (!res || !Array.isArray(res.data)) return state
      return updateResource(state, action.name, { data: res.data.filter(x => x.id !== action.id) })
    }
    default:
      return state
  }
}

// Muss ein Bildschirm, der diese Daten anzeigt, (neu) laden?
export function needsLoad(resource) {
  if (!resource || resource.loading) return false
  return !resource.loaded && !resource.error ? true : resource.stale
}

// Kalendertag in lokaler Zeit ("2026-12-04") zum Erkennen des Tageswechsels.
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}
