// Detailseite einer Bewerbung (Review Punkt 12): Zeitstrahl aus Erfassung,
// Bewerbungsdatum, Statuswechseln, Aktivitäten und Fristen sowie die
// Link-Prüfung für die Anzeige im Renderer.
//
// ES-Modul ohne Electron- oder DOM-Abhängigkeit, damit es sowohl von Vite im
// Renderer als auch von den Node-Tests geladen werden kann.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

// Gibt die normalisierte URL zurück, wenn sie http(s) ist, sonst null.
// Gegenstück zu safeExternalUrl in src/htmlSafety.js (Main-Prozess). Im
// Renderer werden nur so geprüfte Werte als Link (href) ausgegeben; alles
// andere (javascript:, data:, file: ...) erscheint als reiner Text.
export function safeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  let parsed
  try {
    parsed = new URL(value.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed.href
}

// Detailtext einer Aktivität im Zeitstrahl: Ergebnis, Ort/Link, Teilnehmer
// (Review Punkt 15) und Notizen, je eine Zeile.
export function activityDetail(act) {
  if (!act) return ''
  return [
    act.outcome ? `Ergebnis: ${act.outcome}` : '',
    act.location ? `Ort/Link: ${act.location}` : '',
    act.participants ? `Teilnehmer: ${act.participants}` : '',
    act.notes || '',
  ].filter(Boolean).join('\n')
}

// mailto:-Link nur für schlichte Adressen (keine Parameter, keine Leerzeichen).
export function safeMailto(value) {
  if (typeof value !== 'string') return null
  const v = value.trim()
  if (!/^[^\s@?&#/:]+@[^\s@?&#/:]+\.[^\s@?&#/:]+$/.test(v)) return null
  return `mailto:${v}`
}

// tel:-Link nur für Ziffern, Leerzeichen und übliche Trennzeichen.
export function safeTel(value) {
  if (typeof value !== 'string') return null
  const v = value.trim()
  if (!/^\+?[0-9 ()/.-]{3,}$/.test(v) || !/[0-9]/.test(v)) return null
  return `tel:${v.replace(/[^0-9+]/g, '')}`
}

// Zeitpunkt in Millisekunden. Reine Tage ("2026-11-03") gelten als lokaler
// Tagesbeginn. NaN bei ungültigen Werten.
function toMillis(value) {
  if (!value) return NaN
  const m = DAY_RE.exec(String(value))
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
  return new Date(value).getTime()
}

function startOfDay(now) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// "2026-11-03" -> "03.11.2026"; ISO-Zeitpunkt -> "03.11.2026, 14:30".
export function formatTimelineDate(value) {
  if (!value) return ''
  const m = DAY_RE.exec(String(value))
  if (m) return `${m[3]}.${m[2]}.${m[1]}`
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const pad = n => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Reihenfolge bei gleichem Zeitpunkt (aufsteigend = früher im Ablauf).
const KIND_ORDER = { created: 0, applied: 1, status: 2, activity: 3, follow_up: 4, deadline: 5, closed: 6 }

// Baut den Zeitstrahl einer Bewerbung aus getApplicationFull().
//
// Rückgabe: Einträge, neueste zuerst (kommende Termine und Fristen stehen
// damit oben), je { key, kind, at, dateOnly, title, detail, upcoming }.
// kind: created | applied | status | activity | follow_up | deadline | closed
//
// Optionen:
//   statusLabel(key) -> Anzeigetext (Standard: Schlüssel selbst)
//   now              -> Bezugszeitpunkt für "upcoming" (Standard: jetzt)
export function buildTimeline(full, { statusLabel = k => k, now = Date.now() } = {}) {
  const a = full && full.application
  if (!a) return []
  const today = startOfDay(now)
  const entries = []
  const push = (entry) => {
    const ms = toMillis(entry.at)
    if (Number.isNaN(ms)) return
    entries.push({ ...entry, ms, dateOnly: DAY_RE.test(String(entry.at)) })
  }

  push({ key: 'created', kind: 'created', at: a.created_at, title: 'Erfasst', detail: '' })
  if (a.applied_at) push({ key: 'applied', kind: 'applied', at: a.applied_at, title: 'Beworben', detail: '' })

  const history = Array.isArray(a.status_history) ? a.status_history : []
  history.forEach((h, i) => {
    if (!h || !h.to) return
    const title = h.from
      ? `Status: ${statusLabel(h.from)} → ${statusLabel(h.to)}`
      : `Status: ${statusLabel(h.to)}`
    push({ key: `status-${i}`, kind: 'status', at: h.at, title, detail: '' })
  })

  const activities = Array.isArray(full.activities) ? full.activities : []
  for (const act of activities) {
    if (!act) continue
    // Aktivitäten ohne Datum stehen beim Zeitpunkt ihrer Erfassung.
    push({
      key: `activity-${act.id}`,
      kind: 'activity',
      at: act.date || act.created_at,
      title: act.type_label || act.type || 'Aktivität',
      detail: activityDetail(act),
      undated: !act.date,
      activityId: act.id,
    })
  }

  if (a.follow_up_at) push({ key: 'follow_up', kind: 'follow_up', at: a.follow_up_at, title: 'Nachfassen', detail: '' })
  if (a.deadline) push({ key: 'deadline', kind: 'deadline', at: a.deadline, title: 'Bewerbungsschluss', detail: '' })
  if (a.closed_at) push({ key: 'closed', kind: 'closed', at: a.closed_at, title: 'Abgeschlossen', detail: '' })

  for (const e of entries) {
    // Nur Fristen und Termine können "offen" sein. Fristen zählen am ganzen
    // Tag als offen, Termine bis zu ihrem Zeitpunkt.
    const canBeUpcoming = e.kind === 'deadline' || e.kind === 'follow_up' || (e.kind === 'activity' && !e.undated)
    e.upcoming = canBeUpcoming && (e.dateOnly ? e.ms >= today : e.ms >= Number(now))
  }

  entries.sort((x, y) => (y.ms - x.ms) || (KIND_ORDER[y.kind] - KIND_ORDER[x.kind]))
  return entries.map(({ ms, ...rest }) => rest)
}
