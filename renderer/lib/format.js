import { DEFAULT_ACTIVITY_TYPE_OPTIONS } from '../hooks/options.js'

// Kleine Anzeige-Helfer, die mehrere Seiten und Formulare teilen.

// Anschrift als Zeilen [Straße, "PLZ Ort"]; prefix z. B. 'employer_'.
export function formatAddress(entity, prefix = '') {
  if (!entity) return []
  const street = entity[`${prefix}street`]
  const zipCity = [entity[`${prefix}zip`], entity[`${prefix}city`]].filter(Boolean).join(' ')
  return [street, zipCity].filter(Boolean)
}

export function applicationLabel(app) {
  return `${app.company}${app.role ? ` (${app.role})` : ''}`
}

// Anzeigetext einer Aktivität; type_label kommt aus der Datenbank.
export function activityLabel(act, options = DEFAULT_ACTIVITY_TYPE_OPTIONS) {
  if (!act) return ''
  if (act.type_label) return act.type_label
  if (act.type === 'other' && act.type_detail) return act.type_detail
  return (options.find(o => o.value === act.type) || {}).label || act.type || ''
}

// Heutiges Datum als YYYY-MM-DD (lokale Zeit).
export function todayDayString() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}
