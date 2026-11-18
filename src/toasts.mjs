// Kurze Rückmeldungen als Toasts statt einer Textzeile im Seitenkopf
// (Review P4). Reiner Zustand ohne React, damit die Node-Tests ihn prüfen
// können; renderer/App.jsx hält die Liste per useReducer und zeigt sie an.

export const MAX_TOASTS = 3
export const TOAST_DURATION_MS = { success: 3000, info: 4000, error: 6000 }

let nextId = 1

export function createToast(message, kind = 'success') {
  const k = Object.prototype.hasOwnProperty.call(TOAST_DURATION_MS, kind) ? kind : 'info'
  return { id: nextId++, message: String(message ?? ''), kind: k, duration: TOAST_DURATION_MS[k] }
}

// action: { type: 'add', toast } | { type: 'remove', id }
// Gleiche Meldungen direkt hintereinander ersetzen sich (kein Stapel aus
// "Gespeichert"), höchstens MAX_TOASTS sind gleichzeitig sichtbar.
export function toastReducer(state, action) {
  if (!action) return state
  if (action.type === 'add' && action.toast && action.toast.message) {
    const rest = state.filter(t => !(t.message === action.toast.message && t.kind === action.toast.kind))
    return [...rest, action.toast].slice(-MAX_TOASTS)
  }
  if (action.type === 'remove') return state.filter(t => t.id !== action.id)
  return state
}
