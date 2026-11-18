// Datumsanzeige in der Oberfläche (Review P4): immer de-DE, unabhängig von
// der Systemsprache, dazu eine relative Angabe wie "vor 3 Tagen".
//
// Reine Kalendertage ("2026-11-03") werden als lokales Datum gelesen, nicht
// als UTC-Mitternacht, damit sie nicht um einen Tag verrutschen.
//
// ES-Modul ohne DOM-Abhängigkeit, damit es auch die Node-Tests laden können.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const pad = (n) => String(n).padStart(2, '0')

// Date aus "JJJJ-MM-TT" (lokal) oder einem ISO-Zeitstempel; sonst null.
export function parseDateValue(value) {
  if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value
  if (typeof value !== 'string' || !value.trim()) return null
  const m = DAY_RE.exec(value.trim())
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    return d.getMonth() === Number(m[2]) - 1 ? d : null
  }
  const d = new Date(value)
  return Number.isNaN(d.valueOf()) ? null : d
}

export function isDayValue(value) {
  return typeof value === 'string' && DAY_RE.test(value.trim())
}

// "03.11.2026"
export function formatDay(value) {
  const d = parseDateValue(value)
  return d ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` : ''
}

// "03.11.2026, 14:30"; reine Kalendertage ohne Uhrzeit.
export function formatDateTime(value) {
  const d = parseDateValue(value)
  if (!d) return ''
  if (isDayValue(value)) return formatDay(value)
  return `${formatDay(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

// Ganze Kalendertage von now bis value (negativ = Vergangenheit).
export function dayDifference(value, now = new Date()) {
  const d = parseDateValue(value)
  if (!d) return null
  return Math.round((startOfDay(d) - startOfDay(now)) / 86400000)
}

// "heute", "gestern", "vorgestern", "morgen", "vor 3 Tagen", "in 2 Wochen",
// "vor 4 Monaten", "vor 1 Jahr"; '' für ungültige Werte.
export function formatRelative(value, now = new Date()) {
  const days = dayDifference(value, now)
  if (days === null) return ''
  const rtf = new Intl.RelativeTimeFormat('de-DE', { numeric: 'auto' })
  const abs = Math.abs(days)
  if (abs < 7) return rtf.format(days, 'day')
  if (abs < 30) return rtf.format(Math.trunc(days / 7), 'week')
  if (abs < 365) return rtf.format(Math.trunc(days / 30), 'month')
  return rtf.format(Math.trunc(days / 365), 'year')
}

// ISO-Wert für das datetime-Attribut von <time>.
export function machineDate(value) {
  if (isDayValue(value)) return value.trim()
  const d = parseDateValue(value)
  return d ? d.toISOString() : ''
}
